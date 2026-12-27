"""Real-time 16 kHz mono PCM microphone capture with in-memory ring buffer and disconnect recovery."""

from __future__ import annotations

import logging
import math
import threading
import time
from collections import deque
from dataclasses import dataclass

import numpy as np

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class AudioInputDevice:
    index: int
    name: str
    max_input_channels: int
    default_samplerate: float
    is_default: bool


@dataclass
class CaptureSnapshot:
    state: str  # idle | listening | paused | error
    device_index: int | None
    device_name: str | None
    sample_rate: int
    duration_sec: float
    rms_level: float
    db_level: float
    buffered_samples: int
    dropped_frames: int
    error_message: str | None


class MicrophoneError(RuntimeError):
    """Raised when microphone enumeration or stream capture fails."""


class MicrophoneCaptureService:
    """Captures 16 kHz mono float32 PCM strictly in memory while dictation is active.

    Never writes unnecessary temporary WAV files and never captures when idle.
    """

    def __init__(self, sample_rate: int = 16000, buffer_seconds: int = 60, pre_roll_ms: int = 300) -> None:
        self.sample_rate = sample_rate
        self.max_samples = sample_rate * max(10, buffer_seconds)
        self.pre_roll_samples = int(sample_rate * (pre_roll_ms / 1000.0))

        self._lock = threading.RLock()
        self._stream = None
        self._state = "idle"
        self._device_index: int | None = None
        self._device_name: str | None = None
        self._stream_sample_rate: int = sample_rate
        self._gain: float = 1.0
        self._buffer: deque[np.ndarray] = deque()
        self._buffered_samples = 0
        self._total_samples_captured = 0
        self._dropped_frames = 0
        self._rms_level = 0.0
        self._db_level = -60.0
        self._error_message: str | None = None
        self._started_at: float | None = None

    @staticmethod
    def list_input_devices() -> list[AudioInputDevice]:
        try:
            import sounddevice as sd  # type: ignore

            devices = sd.query_devices()
            raw_default = sd.default.device
            try:
                default_in = int(raw_default[0]) if raw_default is not None else -1
            except (TypeError, IndexError, ValueError):
                default_in = -1
        except Exception as exc:
            logger.warning("Failed to query audio input devices", extra={"error": str(exc)})
            return []

        result: list[AudioInputDevice] = []
        for idx, dev in enumerate(devices):
            ch = int(dev.get("max_input_channels") or 0)
            if ch <= 0:
                continue
            result.append(
                AudioInputDevice(
                    index=idx,
                    name=str(dev.get("name", f"Input Device {idx}")),
                    max_input_channels=ch,
                    default_samplerate=float(dev.get("default_samplerate") or 16000.0),
                    is_default=(default_in >= 0 and idx == default_in),
                )
            )
        return result

    def _on_audio(self, indata: np.ndarray, frames: int, _time_info, status) -> None:
        if status:
            logger.warning("Audio input stream status", extra={"status": str(status)})
            if getattr(status, "input_overflow", False):
                with self._lock:
                    self._dropped_frames += frames
        if indata is None or frames == 0:
            return

        mono = np.asarray(indata[:, 0] if indata.ndim > 1 else indata, dtype=np.float32).copy()
        if self._stream_sample_rate != self.sample_rate and mono.size > 1:
            n_out = max(1, int(round(mono.size * (self.sample_rate / float(self._stream_sample_rate)))))
            x_old = np.arange(mono.size, dtype=np.float32)
            x_new = np.linspace(0.0, float(mono.size - 1), n_out, dtype=np.float32)
            mono = np.interp(x_new, x_old, mono).astype(np.float32)
        if self._gain != 1.0:
            mono = np.clip(mono * self._gain, -1.0, 1.0).astype(np.float32)
        rms = float(np.sqrt(np.mean(np.square(mono)))) if mono.size else 0.0
        db = 20.0 * math.log10(max(rms, 1e-4))

        with self._lock:
            self._rms_level = round(min(1.0, rms * 4.0), 4)
            self._db_level = round(max(-60.0, min(0.0, db)), 1)
            if self._state != "listening":
                return
            self._buffer.append(mono)
            self._buffered_samples += mono.size
            self._total_samples_captured += mono.size
            while self._buffered_samples > self.max_samples and self._buffer:
                popped = self._buffer.popleft()
                self._buffered_samples -= popped.size

    def _on_finished(self) -> None:
        with self._lock:
            if self._state in {"listening", "paused"}:
                self._state = "error"
                self._error_message = "Microphone stream stopped unexpectedly (device disconnected?)."

    def start(self, device_index: int | None = None, block_ms: int = 100, gain: float = 1.0) -> CaptureSnapshot:
        try:
            import sounddevice as sd  # type: ignore
        except ImportError as exc:
            raise MicrophoneError("sounddevice is not installed. Install backend/requirements-stt.txt.") from exc

        devices = self.list_input_devices()
        if not devices:
            with self._lock:
                self._state = "error"
                self._error_message = "No microphone input device detected."
            raise MicrophoneError("No microphone input device detected on this machine.")

        chosen = None
        if device_index is not None:
            chosen = next((d for d in devices if d.index == device_index), None)
            if chosen is None:
                raise MicrophoneError(f"Microphone device index {device_index} not found.")
        else:
            chosen = next((d for d in devices if d.is_default), devices[0])

        self.stop(clear_buffer=True)
        clamped_gain = max(0.1, min(3.0, float(gain)))

        stream = None
        open_sr = self.sample_rate
        candidate_rates = [self.sample_rate]
        native_sr = int(round(chosen.default_samplerate or self.sample_rate))
        if native_sr != self.sample_rate and native_sr >= 8000:
            candidate_rates.append(native_sr)
        candidate_channels = [1]
        if chosen.max_input_channels >= 2:
            candidate_channels.append(2)

        last_exc: Exception | None = None
        for sr in candidate_rates:
            blocksize = max(256, int(sr * (block_ms / 1000.0)))
            for ch in candidate_channels:
                try:
                    self._stream_sample_rate = sr
                    self._gain = clamped_gain
                    stream = sd.InputStream(
                        samplerate=sr,
                        blocksize=blocksize,
                        device=chosen.index,
                        channels=ch,
                        dtype="float32",
                        callback=self._on_audio,
                        finished_callback=self._on_finished,
                    )
                    stream.start()
                    open_sr = sr
                    break
                except Exception as exc:
                    last_exc = exc
                    stream = None
            if stream is not None:
                break

        if stream is None:
            with self._lock:
                self._state = "error"
                self._error_message = f"Failed to open microphone '{chosen.name}': {last_exc}"
            raise MicrophoneError(self._error_message) from last_exc

        logger.info(
            "Opened microphone stream",
            extra={"device_index": chosen.index, "device_name": chosen.name, "stream_sr": open_sr, "gain": clamped_gain},
        )

        with self._lock:
            self._stream = stream
            self._state = "listening"
            self._device_index = chosen.index
            self._device_name = chosen.name
            self._stream_sample_rate = open_sr
            self._gain = clamped_gain
            self._buffer.clear()
            self._buffered_samples = 0
            self._total_samples_captured = 0
            self._dropped_frames = 0
            self._error_message = None
            self._started_at = time.monotonic()
            return self.get_snapshot()

    def pause(self) -> CaptureSnapshot:
        with self._lock:
            if self._state == "listening":
                self._state = "paused"
                self._rms_level = 0.0
                self._db_level = -60.0
            return self.get_snapshot()

    def resume(self) -> CaptureSnapshot:
        with self._lock:
            if self._state == "paused":
                self._state = "listening"
            return self.get_snapshot()

    def drain_audio(self) -> np.ndarray:
        """Return buffered PCM audio accumulated so far without stopping capture."""
        with self._lock:
            if not self._buffer:
                return np.empty(0, dtype=np.float32)
            chunk = np.concatenate(list(self._buffer))
            self._buffer.clear()
            self._buffered_samples = 0
            return chunk

    def stop(self, *, clear_buffer: bool = False) -> tuple[CaptureSnapshot, np.ndarray]:
        with self._lock:
            stream = self._stream
            self._stream = None
            if self._state != "error":
                self._state = "idle"
            self._rms_level = 0.0
            self._db_level = -60.0
            captured = (
                np.empty(0, dtype=np.float32)
                if clear_buffer or not self._buffer
                else np.concatenate(list(self._buffer))
            )
            if clear_buffer:
                self._buffer.clear()
                self._buffered_samples = 0
            else:
                self._buffer.clear()
                self._buffered_samples = 0
            snap = self.get_snapshot()

        if stream is not None:
            try:
                stream.stop()
                stream.close()
            except Exception:
                pass
        return snap, captured

    def get_snapshot(self) -> CaptureSnapshot:
        with self._lock:
            duration = round(self._total_samples_captured / float(self.sample_rate), 2)
            return CaptureSnapshot(
                state=self._state,
                device_index=self._device_index,
                device_name=self._device_name,
                sample_rate=self.sample_rate,
                duration_sec=duration,
                rms_level=self._rms_level,
                db_level=self._db_level,
                buffered_samples=self._buffered_samples,
                dropped_frames=self._dropped_frames,
                error_message=self._error_message,
            )
