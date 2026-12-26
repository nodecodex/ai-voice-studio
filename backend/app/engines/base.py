"""Abstract base class and shared data structures for local TTS engine adapters."""

from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path

from app.core.hardware import HardwareReport

# Speaking style speed/pause profiles (used honestly where native style conditioning is unavailable).
SPEAKING_STYLE_PROFILES: dict[str, dict[str, float | int]] = {
    "natural": {"speed_mult": 1.0, "pause_ms": 250, "exaggeration": 0.45},
    "conversational": {"speed_mult": 1.03, "pause_ms": 200, "exaggeration": 0.5},
    "professional": {"speed_mult": 0.96, "pause_ms": 280, "exaggeration": 0.3},
    "cinematic": {"speed_mult": 0.88, "pause_ms": 420, "exaggeration": 0.72},
    "storytelling": {"speed_mult": 0.92, "pause_ms": 340, "exaggeration": 0.65},
    "documentary": {"speed_mult": 0.93, "pause_ms": 320, "exaggeration": 0.35},
    "excited": {"speed_mult": 1.12, "pause_ms": 160, "exaggeration": 0.88},
    "sad": {"speed_mult": 0.86, "pause_ms": 450, "exaggeration": 0.6},
    "serious": {"speed_mult": 0.91, "pause_ms": 350, "exaggeration": 0.38},
    "motivational": {"speed_mult": 1.02, "pause_ms": 300, "exaggeration": 0.82},
    "calm": {"speed_mult": 0.89, "pause_ms": 380, "exaggeration": 0.25},
    "dramatic": {"speed_mult": 0.87, "pause_ms": 460, "exaggeration": 0.9},
}


@dataclass(frozen=True)
class ModelCapabilities:
    supports_voice_cloning: bool
    supports_emotion_exaggeration: bool
    supports_voice_similarity: bool
    supports_speed_control: bool
    supports_native_styles: bool
    supported_languages: list[str]
    supported_output_formats: list[str] = field(default_factory=lambda: ["wav", "mp3"])
    notes: str = ""


@dataclass(frozen=True)
class BuiltinVoiceSpec:
    id: str
    name: str
    language: str
    gender: str
    description: str
    voice_type: str = "builtin"


@dataclass
class EngineStatus:
    id: str
    name: str
    version: str
    license: str
    repository: str
    runtime: str
    package_installed: bool
    weights_downloaded: bool
    is_loaded: bool
    ready: bool
    approximate_download_mb: int
    approximate_disk_mb: int
    min_ram_gb: float
    min_vram_gb: float
    recommended_for_host: bool
    missing_items: list[str]
    warnings: list[str]
    capabilities: ModelCapabilities


@dataclass
class SynthesisRequest:
    text: str
    voice_id: str
    language: str
    output_wav_path: Path
    style: str = "natural"
    speed: float = 1.0
    expressiveness: float | None = None
    exaggeration: float | None = None
    similarity: float | None = None
    reference_audio_path: Path | None = None


@dataclass
class SynthesisResult:
    output_wav_path: Path
    sample_rate: int
    duration_sec: float
    warnings: list[str] = field(default_factory=list)


class EngineUnavailableError(RuntimeError):
    """Raised when a requested TTS engine is not installed or model weights are missing."""

    def __init__(self, message: str, missing_items: list[str] | None = None) -> None:
        super().__init__(message)
        self.missing_items = missing_items or []


class TTSEngineAdapter(ABC):
    """Contract every local TTS backend must implement."""

    model_id: str
    display_name: str
    version: str
    license_name: str
    repository: str
    capabilities: ModelCapabilities

    @abstractmethod
    def get_status(self, hardware: HardwareReport | None = None) -> EngineStatus:
        """Report real package, weight, hardware, and load status without downloading anything."""

    @abstractmethod
    def list_builtin_voices(self) -> list[BuiltinVoiceSpec]:
        """Return built-in voices provided natively by this model."""

    @abstractmethod
    def load(self) -> None:
        """Load the model into memory once per worker. Raise EngineUnavailableError if missing."""

    @abstractmethod
    def synthesize(self, request: SynthesisRequest) -> SynthesisResult:
        """Generate real speech audio to request.output_wav_path. Never produce mock audio."""

    @abstractmethod
    def unload(self) -> None:
        """Release model resources gracefully on shutdown."""
