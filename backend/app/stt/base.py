"""Abstract STT engine adapter contract and verified model catalog."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path

import numpy as np


@dataclass(frozen=True)
class STTModelSpec:
    id: str
    display_name: str
    repository: str
    approximate_download_mb: int
    estimated_ram_mb_cpu: int
    min_vram_gb: float
    hindi_quality: str
    hinglish_quality: str
    speed_rating: str
    recommended_for_low_ram: bool
    notes: str


# Exact sizes verified live from HuggingFace API (Systran/faster-whisper-*).
STT_MODEL_CATALOG: dict[str, STTModelSpec] = {
    "tiny": STTModelSpec(
        id="tiny",
        display_name="Whisper Tiny (faster-whisper)",
        repository="Systran/faster-whisper-tiny",
        approximate_download_mb=75,
        estimated_ram_mb_cpu=400,
        min_vram_gb=1.0,
        hindi_quality="low",
        hinglish_quality="low",
        speed_rating="ultra-fast",
        recommended_for_low_ram=True,
        notes="Fastest English test model; weak accuracy for Hindi and mixed Hinglish speech.",
    ),
    "base": STTModelSpec(
        id="base",
        display_name="Whisper Base (faster-whisper)",
        repository="Systran/faster-whisper-base",
        approximate_download_mb=141,
        estimated_ram_mb_cpu=500,
        min_vram_gb=1.0,
        hindi_quality="basic",
        hinglish_quality="basic",
        speed_rating="very-fast",
        recommended_for_low_ram=True,
        notes="Lightweight starter model for fast dictation on constrained RAM; decent English, basic Hindi.",
    ),
    "small": STTModelSpec(
        id="small",
        display_name="Whisper Small (faster-whisper)",
        repository="Systran/faster-whisper-small",
        approximate_download_mb=464,
        estimated_ram_mb_cpu=1050,
        min_vram_gb=2.0,
        hindi_quality="good",
        hinglish_quality="moderate-good",
        speed_rating="fast",
        recommended_for_low_ram=True,
        notes="Best speed-vs-accuracy balance for Hindi, English, and Hinglish on this PC.",
    ),
    "medium": STTModelSpec(
        id="medium",
        display_name="Whisper Medium (faster-whisper)",
        repository="Systran/faster-whisper-medium",
        approximate_download_mb=1460,
        estimated_ram_mb_cpu=2600,
        min_vram_gb=4.0,
        hindi_quality="strong",
        hinglish_quality="good",
        speed_rating="moderate",
        recommended_for_low_ram=False,
        notes="Stronger Hindi/Hinglish recognition; close background apps when free RAM is below 3 GB.",
    ),
    "large-v3": STTModelSpec(
        id="large-v3",
        display_name="Whisper Large v3 (faster-whisper)",
        repository="Systran/faster-whisper-large-v3",
        approximate_download_mb=2948,
        estimated_ram_mb_cpu=4800,
        min_vram_gb=6.0,
        hindi_quality="excellent",
        hinglish_quality="strong",
        speed_rating="slow",
        recommended_for_low_ram=False,
        notes="Highest accuracy, but exceeds 4 GB VRAM (GTX 1650) and requires substantial free RAM.",
    ),
}


@dataclass
class STTModelStatus:
    id: str
    display_name: str
    repository: str
    package_installed: bool
    weights_downloaded: bool
    is_loaded: bool
    ready: bool
    device_active: str | None
    approximate_download_mb: int
    estimated_ram_mb_cpu: int
    min_vram_gb: float
    hindi_quality: str
    hinglish_quality: str
    speed_rating: str
    recommended_for_low_ram: bool
    notes: str
    missing_items: list[str] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


@dataclass
class TranscriptSegment:
    start_sec: float
    end_sec: float
    text: str
    avg_logprob: float | None = None
    no_speech_prob: float | None = None


@dataclass
class TranscriptionResult:
    text: str
    language: str | None
    language_probability: float | None
    duration_sec: float
    inference_ms: float
    model_id: str
    device_used: str
    compute_type: str
    segments: list[TranscriptSegment] = field(default_factory=list)


class STTModelUnavailableError(RuntimeError):
    """Raised when faster-whisper is missing or selected model weights are not downloaded."""

    def __init__(self, message: str, missing_items: list[str] | None = None) -> None:
        super().__init__(message)
        self.missing_items = missing_items or []


class STTEngineAdapter(ABC):
    """Contract for pluggable local STT engines (faster-whisper, whisper.cpp, etc.)."""

    @abstractmethod
    def list_statuses(self, ram_available_gb: float | None = None, vram_total_mb: int | None = None) -> list[STTModelStatus]:
        ...

    @abstractmethod
    def load_model(self, model_id: str) -> None:
        ...

    @abstractmethod
    def transcribe_audio(
        self,
        audio: np.ndarray | Path,
        *,
        model_id: str,
        language: str = "auto",
        custom_vocabulary: list[str] | None = None,
        vad_filter: bool = True,
        is_partial: bool = False,
    ) -> TranscriptionResult:
        ...

    @abstractmethod
    def get_active_info(self) -> tuple[str | None, str | None, str | None]:
        """Return (loaded_model_id, device_used, compute_type)."""
        ...

    @abstractmethod
    def unload(self) -> None:
        ...
