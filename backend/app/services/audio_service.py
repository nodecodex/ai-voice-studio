"""Safe FFmpeg/ffprobe audio pipeline: validation, normalization, merging, export, and dubbing extraction."""

from __future__ import annotations

import json
import shutil
import tempfile
from dataclasses import dataclass
from pathlib import Path

from app.core.security import run_safe_subprocess


class AudioProcessingError(RuntimeError):
    """Raised when FFmpeg or ffprobe rejects or fails to process media."""


@dataclass
class MediaProbeResult:
    duration_sec: float
    sample_rate: int | None
    channels: int | None
    codec_name: str | None
    has_audio_stream: bool
    has_video_stream: bool


class AudioService:
    def __init__(self, *, sample_rate: int = 24000, timeout_sec: int = 300) -> None:
        self.sample_rate = sample_rate
        self.timeout_sec = timeout_sec

    def _require_bin(self, name: str) -> str:
        path = shutil.which(name)
        if not path:
            raise AudioProcessingError(f"Required binary '{name}' is not installed or not on PATH.")
        return path

    def probe_media(self, media_path: Path) -> MediaProbeResult:
        ffprobe = self._require_bin("ffprobe")
        proc = run_safe_subprocess(
            [
                ffprobe,
                "-v",
                "error",
                "-print_format",
                "json",
                "-show_format",
                "-show_streams",
                str(media_path),
            ],
            timeout_sec=30,
        )
        if proc.returncode != 0:
            raise AudioProcessingError(f"ffprobe failed to inspect media: {proc.stderr.strip()[:300]}")
        try:
            payload = json.loads(proc.stdout)
        except json.JSONDecodeError as exc:
            raise AudioProcessingError("Invalid metadata returned by ffprobe.") from exc

        streams = payload.get("streams", [])
        audio_stream = next((s for s in streams if s.get("codec_type") == "audio"), None)
        has_video = any(s.get("codec_type") == "video" for s in streams)
        fmt = payload.get("format", {})

        duration = 0.0
        raw_dur = fmt.get("duration") or (audio_stream.get("duration") if audio_stream else None)
        if raw_dur is not None:
            try:
                duration = max(0.0, float(raw_dur))
            except (TypeError, ValueError):
                duration = 0.0

        sample_rate = None
        channels = None
        codec_name = None
        if audio_stream:
            codec_name = audio_stream.get("codec_name")
            if audio_stream.get("sample_rate"):
                sample_rate = int(audio_stream["sample_rate"])
            if audio_stream.get("channels"):
                channels = int(audio_stream["channels"])

        return MediaProbeResult(
            duration_sec=round(duration, 3),
            sample_rate=sample_rate,
            channels=channels,
            codec_name=codec_name,
            has_audio_stream=audio_stream is not None,
            has_video_stream=has_video,
        )

    def normalize_to_wav(
        self,
        input_path: Path,
        output_wav_path: Path,
        *,
        normalize_loudness: bool = False,
        target_sample_rate: int | None = None,
    ) -> MediaProbeResult:
        """Convert any supported audio file to uniform mono PCM_S16LE WAV."""
        ffmpeg = self._require_bin("ffmpeg")
        sr = target_sample_rate or self.sample_rate
        output_wav_path.parent.mkdir(parents=True, exist_ok=True)

        args = [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-i",
            str(input_path),
            "-vn",
            "-ac",
            "1",
            "-ar",
            str(sr),
        ]
        if normalize_loudness:
            args.extend(["-af", "loudnorm=I=-16:TP=-1.5:LRA=11"])
        args.extend(["-c:a", "pcm_s16le", str(output_wav_path)])

        proc = run_safe_subprocess(args, timeout_sec=self.timeout_sec)
        if proc.returncode != 0 or not output_wav_path.is_file():
            raise AudioProcessingError(f"FFmpeg normalization failed: {proc.stderr.strip()[:300]}")
        return self.probe_media(output_wav_path)

    def extract_audio_for_dubbing(self, input_media_path: Path, output_wav_path: Path) -> MediaProbeResult:
        """Extract clean mono PCM WAV audio track from a video or audio file."""
        probe = self.probe_media(input_media_path)
        if not probe.has_audio_stream:
            raise AudioProcessingError("Uploaded file does not contain an audio stream.")
        return self.normalize_to_wav(input_media_path, output_wav_path, normalize_loudness=False)

    def transcode_to_mp3(self, input_wav_path: Path, output_mp3_path: Path, bitrate: str = "192k") -> MediaProbeResult:
        ffmpeg = self._require_bin("ffmpeg")
        output_mp3_path.parent.mkdir(parents=True, exist_ok=True)
        proc = run_safe_subprocess(
            [
                ffmpeg,
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-i",
                str(input_wav_path),
                "-vn",
                "-ac",
                "1",
                "-ar",
                str(self.sample_rate),
                "-c:a",
                "libmp3lame",
                "-b:a",
                bitrate,
                str(output_mp3_path),
            ],
            timeout_sec=self.timeout_sec,
        )
        if proc.returncode != 0 or not output_mp3_path.is_file():
            raise AudioProcessingError(f"FFmpeg MP3 encoding failed: {proc.stderr.strip()[:300]}")
        return self.probe_media(output_mp3_path)

    def merge_audio_files(
        self,
        input_paths: list[Path],
        output_path: Path,
        *,
        output_format: str = "wav",
        silence_ms: int = 250,
        normalize_loudness: bool = True,
    ) -> MediaProbeResult:
        """Properly concatenate audio files via FFmpeg concat filter with uniform sample rate/channels.

        Never concatenates raw WAV bytes.
        """
        if not input_paths:
            raise AudioProcessingError("At least one audio file is required to merge.")
        for path in input_paths:
            if not path.is_file():
                raise AudioProcessingError(f"Missing audio segment file: {path.name}")

        ffmpeg = self._require_bin("ffmpeg")
        sr = self.sample_rate
        output_path.parent.mkdir(parents=True, exist_ok=True)

        with tempfile.TemporaryDirectory(prefix="avs_merge_") as tmp_dir:
            tmp_root = Path(tmp_dir)
            normalized_inputs: list[Path] = []
            for idx, src in enumerate(input_paths):
                dst = tmp_root / f"seg_{idx:04d}.wav"
                self.normalize_to_wav(src, dst, normalize_loudness=False, target_sample_rate=sr)
                normalized_inputs.append(dst)

            # Build silence gap file if requested and more than 1 segment exists
            silence_file: Path | None = None
            if silence_ms > 0 and len(normalized_inputs) > 1:
                silence_file = tmp_root / "silence.wav"
                dur_sec = f"{silence_ms / 1000.0:.3f}"
                sil_proc = run_safe_subprocess(
                    [
                        ffmpeg,
                        "-y",
                        "-hide_banner",
                        "-loglevel",
                        "error",
                        "-f",
                        "lavfi",
                        "-i",
                        f"anullsrc=r={sr}:cl=mono",
                        "-t",
                        dur_sec,
                        "-c:a",
                        "pcm_s16le",
                        str(silence_file),
                    ],
                    timeout_sec=30,
                )
                if sil_proc.returncode != 0 or not silence_file.is_file():
                    raise AudioProcessingError(f"Failed to generate silence gap: {sil_proc.stderr.strip()[:200]}")

            # Build FFmpeg concat demuxer list file (all segments share identical codec/sr/channels)
            sequence: list[Path] = []
            for idx, seg in enumerate(normalized_inputs):
                sequence.append(seg)
                if silence_file is not None and idx < len(normalized_inputs) - 1:
                    sequence.append(silence_file)

            list_file = tmp_root / "concat_list.txt"
            lines = [f"file '{p.as_posix().replace(chr(39), chr(39) + chr(92) + chr(39) + chr(39))}'" for p in sequence]
            list_file.write_text("\n".join(lines), encoding="utf-8")

            merged_wav = tmp_root / "merged.wav"
            args = [
                ffmpeg,
                "-y",
                "-hide_banner",
                "-loglevel",
                "error",
                "-f",
                "concat",
                "-safe",
                "0",
                "-i",
                str(list_file),
            ]
            if normalize_loudness:
                args.extend(["-af", "loudnorm=I=-16:TP=-1.5:LRA=11"])
            args.extend(["-ac", "1", "-ar", str(sr), "-c:a", "pcm_s16le", str(merged_wav)])

            merge_proc = run_safe_subprocess(args, timeout_sec=self.timeout_sec)
            if merge_proc.returncode != 0 or not merged_wav.is_file():
                raise AudioProcessingError(f"FFmpeg merge failed: {merge_proc.stderr.strip()[:300]}")

            if output_format.lower() == "mp3":
                return self.transcode_to_mp3(merged_wav, output_path)
            shutil.copyfile(merged_wav, output_path)
            return self.probe_media(output_path)
