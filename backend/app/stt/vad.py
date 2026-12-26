"""Stateful streaming Silero VAD v6 powered by existing onnxruntime (zero PyTorch required)."""

from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from pathlib import Path

import numpy as np


@dataclass
class VadConfig:
    sample_rate: int = 16000
    threshold: float = 0.5
    neg_threshold: float = 0.35
    pre_roll_ms: int = 320
    min_silence_ms: int = 750
    min_speech_ms: int = 200
    max_utterance_sec: float = 18.0


@dataclass
class VadFrameResult:
    probability: float
    is_speaking: bool
    speech_started: bool = False
    completed_utterance: np.ndarray | None = None
    active_utterance: np.ndarray | None = None


class StreamingSileroVAD:
    """Frame-by-frame Silero VAD v6 (512 samples @ 16 kHz + 64-sample context overlap).

    Maintains a pre-roll ring buffer so initial syllables aren't clipped, and trailing
    silence hangover so the final word isn't cut off when the speaker stops.
    """

    FRAME_SAMPLES = 512
    CONTEXT_SAMPLES = 64

    def __init__(self, config: VadConfig | None = None) -> None:
        self.config = config or VadConfig()
        if self.config.sample_rate != 16000:
            raise ValueError("Silero VAD v6 streaming requires 16000 Hz mono PCM audio.")

        import faster_whisper
        import onnxruntime as ort

        assets_dir = Path(faster_whisper.__file__).resolve().parent / "assets"
        vad_path = assets_dir / "silero_vad_v6.onnx"
        if not vad_path.is_file():
            matches = sorted(assets_dir.glob("silero_vad*.onnx"))
            if not matches:
                raise FileNotFoundError(f"Bundled Silero VAD ONNX model not found in {assets_dir}")
            vad_path = matches[0]

        opts = ort.SessionOptions()
        opts.inter_op_num_threads = 1
        opts.intra_op_num_threads = 1
        opts.enable_cpu_mem_arena = False
        opts.log_severity_level = 4
        self._session = ort.InferenceSession(str(vad_path), providers=["CPUExecutionProvider"], sess_options=opts)

        self._h = np.zeros((1, 1, 128), dtype=np.float32)
        self._c = np.zeros((1, 1, 128), dtype=np.float32)
        self._context = np.zeros(self.CONTEXT_SAMPLES, dtype=np.float32)
        self._pending = np.empty(0, dtype=np.float32)

        pre_roll_frames = max(1, int(round((self.config.pre_roll_ms / 1000.0) * 16000 / self.FRAME_SAMPLES)))
        self._pre_roll: deque[np.ndarray] = deque(maxlen=pre_roll_frames)
        self._min_silence_samples = int(self.config.min_silence_ms * 16)
        self._min_speech_samples = int(self.config.min_speech_ms * 16)
        self._max_utterance_samples = int(self.config.max_utterance_sec * 16000)

        self._in_speech = False
        self._speech_chunks: list[np.ndarray] = []
        self._speech_samples = 0
        self._silence_samples = 0
        self._last_prob = 0.0

    def reset(self) -> None:
        self._h.fill(0.0)
        self._c.fill(0.0)
        self._context.fill(0.0)
        self._pending = np.empty(0, dtype=np.float32)
        self._pre_roll.clear()
        self._in_speech = False
        self._speech_chunks.clear()
        self._speech_samples = 0
        self._silence_samples = 0
        self._last_prob = 0.0

    def _infer_prob(self, frame: np.ndarray) -> float:
        inp = np.concatenate([self._context, frame]).reshape(1, self.CONTEXT_SAMPLES + self.FRAME_SAMPLES)
        prob_arr, hn, cn = self._session.run(None, {"input": inp, "h": self._h, "c": self._c})
        self._h = hn
        self._c = cn
        self._context = frame[-self.CONTEXT_SAMPLES:].copy()
        return float(np.asarray(prob_arr).reshape(-1)[0])

    @property
    def is_speaking(self) -> bool:
        return self._in_speech

    def get_active_audio(self) -> np.ndarray:
        if not self._speech_chunks:
            return np.empty(0, dtype=np.float32)
        return np.concatenate(self._speech_chunks)

    def push_audio(self, samples: np.ndarray) -> list[VadFrameResult]:
        """Feed arbitrary-length 16 kHz mono float32 PCM samples and return VAD transitions."""
        if samples.size == 0:
            return []
        mono = np.asarray(samples, dtype=np.float32).reshape(-1)
        self._pending = np.concatenate([self._pending, mono]) if self._pending.size else mono
        events: list[VadFrameResult] = []

        while self._pending.size >= self.FRAME_SAMPLES:
            frame = self._pending[: self.FRAME_SAMPLES]
            self._pending = self._pending[self.FRAME_SAMPLES :]
            prob = self._infer_prob(frame)
            self._last_prob = prob

            if not self._in_speech:
                self._pre_roll.append(frame.copy())
                if prob >= self.config.threshold:
                    self._in_speech = True
                    self._silence_samples = 0
                    self._speech_chunks = list(self._pre_roll)
                    self._speech_samples = sum(c.size for c in self._speech_chunks)
                    self._pre_roll.clear()
                    events.append(VadFrameResult(probability=prob, is_speaking=True, speech_started=True))
                else:
                    events.append(VadFrameResult(probability=prob, is_speaking=False))
            else:
                self._speech_chunks.append(frame.copy())
                self._speech_samples += frame.size

                if prob >= self.config.neg_threshold:
                    self._silence_samples = 0
                else:
                    self._silence_samples += frame.size

                ended_by_silence = self._silence_samples >= self._min_silence_samples
                ended_by_max_len = self._speech_samples >= self._max_utterance_samples
                if ended_by_silence or ended_by_max_len:
                    utt = np.concatenate(self._speech_chunks)
                    valid_speech = (self._speech_samples - self._silence_samples) >= self._min_speech_samples
                    self._in_speech = False
                    self._speech_chunks.clear()
                    self._speech_samples = 0
                    self._silence_samples = 0
                    events.append(
                        VadFrameResult(
                            probability=prob,
                            is_speaking=False,
                            completed_utterance=utt if (valid_speech or ended_by_max_len) else None,
                        )
                    )
                else:
                    events.append(VadFrameResult(probability=prob, is_speaking=True))
        return events

    def flush(self) -> np.ndarray | None:
        """Flush any active utterance cleanly on stop without losing the trailing syllable."""
        chunks = list(self._speech_chunks)
        if self._pending.size > 0 and self._in_speech:
            chunks.append(self._pending.copy())
        self._pending = np.empty(0, dtype=np.float32)
        self._speech_chunks.clear()
        self._in_speech = False
        self._speech_samples = 0
        self._silence_samples = 0
        if not chunks:
            return None
        audio = np.concatenate(chunks)
        if audio.size < self._min_speech_samples:
            return None
        return audio
