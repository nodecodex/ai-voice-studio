"""Environment-driven application configuration with localhost-safe defaults."""

from __future__ import annotations

from functools import lru_cache
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _project_root() -> Path:
    # backend/app/core/config.py -> project root is 3 levels above backend/
    return Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=str(_project_root() / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
    )

    app_name: str = "AI Voice Studio"
    app_version: str = "0.1.0"
    app_env: str = "development"
    backend_host: str = "127.0.0.1"
    backend_port: int = 8000
    frontend_origin: str = "http://localhost:3000,http://127.0.0.1:3000"
    log_level: str = "INFO"

    # Relative paths resolve against project_root; never hardcode machine-specific paths.
    storage_dir: str = "./backend/storage"
    database_url: str = "sqlite:///./backend/storage/ai_voice_studio.db"
    models_dir: str = "./models/downloaded-models"

    default_model_id: str = "kokoro-v1.0-onnx"
    default_language: str = "hi"
    default_voice_id: str = "hf_alpha"
    torch_device: str = "auto"
    chatterbox_python_bin: str = ""

    # Isolated STT defaults (faster-whisper + sounddevice; zero auto-downloads)
    stt_default_model: str = "small"
    stt_device: str = "auto"
    stt_compute_type: str = "int8"
    stt_sample_rate: int = Field(default=16000, ge=8000, le=48000)

    # Upload and processing limits
    max_audio_upload_mb: int = Field(default=50, ge=1, le=500)
    max_video_upload_mb: int = Field(default=250, ge=1, le=2000)
    min_voice_ref_duration_sec: float = Field(default=2.0, ge=0.5, le=30.0)
    max_voice_ref_duration_sec: float = Field(default=180.0, ge=5.0, le=600.0)
    max_script_chars: int = Field(default=50000, ge=100, le=500000)
    default_chunk_max_chars: int = Field(default=280, ge=60, le=1200)
    audio_sample_rate: int = Field(default=24000, ge=8000, le=48000)
    job_max_workers: int = Field(default=1, ge=1, le=4)
    ffmpeg_timeout_sec: int = Field(default=300, ge=10, le=1800)

    @field_validator("torch_device", "stt_device")
    @classmethod
    def _validate_device(cls, value: str) -> str:
        normalized = value.strip().lower()
        if normalized not in {"auto", "cpu", "cuda"}:
            raise ValueError("Device setting must be one of: auto, cpu, cuda")
        return normalized

    @property
    def project_root(self) -> Path:
        return _project_root()

    @property
    def resolved_storage_dir(self) -> Path:
        p = Path(self.storage_dir)
        return (p if p.is_absolute() else (self.project_root / p)).resolve()

    @property
    def voices_dir(self) -> Path:
        return self.resolved_storage_dir / "voices"

    @property
    def outputs_dir(self) -> Path:
        return self.resolved_storage_dir / "outputs"

    @property
    def projects_dir(self) -> Path:
        return self.resolved_storage_dir / "projects"

    @property
    def resolved_models_dir(self) -> Path:
        p = Path(self.models_dir)
        return (p if p.is_absolute() else (self.project_root / p)).resolve()

    @property
    def resolved_database_url(self) -> str:
        if self.database_url.startswith("sqlite:///./") or self.database_url.startswith("sqlite:///.\\"):
            rel = self.database_url.removeprefix("sqlite:///")
            abs_db = (self.project_root / rel).resolve()
            return f"sqlite:///{abs_db.as_posix()}"
        return self.database_url

    @property
    def allowed_origins(self) -> list[str]:
        configured = [o.strip() for o in self.frontend_origin.split(",") if o.strip()]
        # Always allow local Tauri 2 WebView2 shell and Vite dev server origins (strictly loopback/tauri).
        desktop_origins = [
            "http://localhost:1420",
            "http://127.0.0.1:1420",
            "http://tauri.localhost",
            "https://tauri.localhost",
            "tauri://localhost",
        ]
        seen = set(configured)
        for origin in desktop_origins:
            if origin not in seen:
                configured.append(origin)
                seen.add(origin)
        return configured

    @property
    def max_audio_upload_bytes(self) -> int:
        return self.max_audio_upload_mb * 1024 * 1024

    @property
    def max_video_upload_bytes(self) -> int:
        return self.max_video_upload_mb * 1024 * 1024

    def ensure_directories(self) -> None:
        for directory in (
            self.resolved_storage_dir,
            self.voices_dir,
            self.outputs_dir,
            self.projects_dir,
            self.resolved_models_dir,
        ):
            directory.mkdir(parents=True, exist_ok=True)


@lru_cache
def get_settings() -> Settings:
    return Settings()
