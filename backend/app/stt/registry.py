"""Singleton registry coordinating local STT engine and live microphone capture."""

from __future__ import annotations

from app.core.config import Settings
from app.stt.audio_capture import MicrophoneCaptureService
from app.stt.base import STTEngineAdapter
from app.stt.faster_whisper_engine import FasterWhisperAdapter


class STTRegistry:
    def __init__(self, settings: Settings) -> None:
        self.settings = settings
        self.engine: STTEngineAdapter = FasterWhisperAdapter(settings)
        self.capture = MicrophoneCaptureService(sample_rate=settings.stt_sample_rate)

    def shutdown(self) -> None:
        self.capture.stop(clear_buffer=True)
        self.engine.unload()
