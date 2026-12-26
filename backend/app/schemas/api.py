"""Pydantic v2 request and response schemas for AI Voice Studio API."""

from __future__ import annotations

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

LanguageCode = Literal["hi", "en", "hinglish"]
OutputFormat = Literal["wav", "mp3"]
SpeakingStyle = Literal[
    "natural",
    "conversational",
    "professional",
    "cinematic",
    "storytelling",
    "documentary",
    "excited",
    "sad",
    "serious",
    "motivational",
    "calm",
    "dramatic",
]


class GPUInfoSchema(BaseModel):
    detected: bool
    name: str | None = None
    vram_total_mb: int | None = None
    vram_free_mb: int | None = None
    driver_version: str | None = None
    cuda_available: bool = False


class HardwareReportSchema(BaseModel):
    os_name: str
    os_version: str
    python_version: str
    cpu_count_physical: int | None = None
    cpu_count_logical: int | None = None
    ram_total_gb: float
    ram_available_gb: float
    storage_free_gb: float
    models_disk_free_gb: float
    ffmpeg_available: bool
    ffmpeg_version: str | None = None
    ffprobe_available: bool
    gpu: GPUInfoSchema
    recommended_device: str
    warnings: list[str]


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    app_name: str
    version: str
    database_ok: bool
    ffmpeg_ok: bool
    ready_models: list[str]
    active_jobs: int
    hardware: HardwareReportSchema
    warnings: list[str]


class ModelCapabilitiesSchema(BaseModel):
    supports_voice_cloning: bool
    supports_emotion_exaggeration: bool
    supports_voice_similarity: bool
    supports_speed_control: bool
    supports_native_styles: bool
    supported_languages: list[str]
    supported_output_formats: list[str]
    notes: str = ""


class ModelInfoResponse(BaseModel):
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
    capabilities: ModelCapabilitiesSchema


class VoiceResponse(BaseModel):
    id: str
    name: str
    language: str
    model_id: str
    is_custom: bool
    gender: str
    description: str
    voice_type: str
    consent_confirmed: bool
    duration_sec: float | None = None
    supports_cloning: bool = False
    preview_available: bool = False
    created_at: datetime | None = None

    model_config = ConfigDict(from_attributes=True)


class TTSPreviewRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=50000)
    language: LanguageCode = "hi"
    transliterate_roman_hindi: bool = False
    chunk_max_chars: int = Field(default=280, ge=60, le=1200)
    speed: float = Field(default=1.0, ge=0.5, le=2.0)


class TextSegmentSchema(BaseModel):
    text: str
    script: Literal["devanagari", "latin", "mixed", "numeric", "punctuation"]
    detected_language: Literal["hi", "en", "hinglish", "neutral"]


class ChunkPreviewSchema(BaseModel):
    sequence_number: int
    text: str
    char_count: int
    word_count: int
    detected_language: str
    estimated_duration_sec: float


class TTSPreviewResponse(BaseModel):
    original_text: str
    normalized_text: str
    language: LanguageCode
    char_count: int
    word_count: int
    estimated_duration_sec: float
    transliteration_applied: bool
    transliteration_note: str | None = None
    segments: list[TextSegmentSchema]
    chunks: list[ChunkPreviewSchema]
    warnings: list[str]


class TTSGenerateRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=50000)
    language: LanguageCode = "hi"
    model_id: str | None = None
    voice_id: str = Field(..., min_length=1, max_length=128)
    project_id: str | None = None
    style: SpeakingStyle = "natural"
    speed: float = Field(default=1.0, ge=0.5, le=2.0)
    expressiveness: float | None = Field(default=None, ge=0.0, le=1.0)
    exaggeration: float | None = Field(default=None, ge=0.0, le=1.5)
    similarity: float | None = Field(default=None, ge=0.0, le=1.0)
    output_format: OutputFormat = "wav"
    transliterate_roman_hindi: bool = False
    chunk_max_chars: int = Field(default=280, ge=60, le=1200)
    silence_ms: int = Field(default=250, ge=0, le=2000)

    @field_validator("text")
    @classmethod
    def _strip_empty(cls, value: str) -> str:
        stripped = value.strip()
        if not stripped:
            raise ValueError("Script text cannot be blank.")
        return stripped


class GenerationChunkResponse(BaseModel):
    id: str
    generation_id: str
    sequence_number: int
    input_text: str
    style: str
    status: str
    duration: float | None = None
    error_message: str | None = None
    retry_count: int = 0
    download_url: str | None = None
    created_at: datetime
    updated_at: datetime


class JobResponse(BaseModel):
    id: str
    project_id: str | None = None
    voice_id: str
    model_id: str
    language: str
    style: str
    speed: float
    expressiveness: float | None = None
    exaggeration: float | None = None
    similarity: float | None = None
    output_format: str
    input_text: str
    normalized_text: str
    status: str
    progress: float
    duration: float | None = None
    error_message: str | None = None
    download_url: str | None = None
    chunks: list[GenerationChunkResponse] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)
    created_at: datetime
    updated_at: datetime


class RetryJobRequest(BaseModel):
    chunk_ids: list[str] | None = None
    style_override: SpeakingStyle | None = None


class ChunkUpdateRequest(BaseModel):
    input_text: str | None = Field(default=None, min_length=1, max_length=2000)
    style: SpeakingStyle | None = None
    regenerate: bool = False


class ChunkReorderRequest(BaseModel):
    chunk_ids: list[str] = Field(..., min_length=1, max_length=500)


class JobMergeRequest(BaseModel):
    output_format: OutputFormat = "wav"
    silence_ms: int = Field(default=250, ge=0, le=3000)
    normalize_loudness: bool = True


class ProjectCreateRequest(BaseModel):
    title: str = Field(..., min_length=1, max_length=200)
    original_script: str = Field(default="", max_length=50000)
    language: LanguageCode = "hi"
    status: Literal["draft", "active", "completed", "archived"] = "draft"


class ProjectUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    original_script: str | None = Field(default=None, max_length=50000)
    language: LanguageCode | None = None
    status: Literal["draft", "active", "completed", "archived"] | None = None


class ProjectResponse(BaseModel):
    id: str
    title: str
    original_script: str
    language: str
    status: str
    generation_count: int = 0
    created_at: datetime
    updated_at: datetime


class ProjectDetailResponse(ProjectResponse):
    generations: list[JobResponse] = Field(default_factory=list)


class AudioMergeRequest(BaseModel):
    audio_ids: list[str] = Field(..., min_length=1, max_length=200)
    output_format: OutputFormat = "wav"
    silence_ms: int = Field(default=250, ge=0, le=3000)
    normalize_loudness: bool = True
    project_id: str | None = None
    title: str | None = Field(default=None, max_length=120)


class MediaAssetResponse(BaseModel):
    id: str
    asset_type: str
    filename: str
    mime_type: str
    duration: float | None = None
    download_url: str
    project_id: str | None = None
    created_at: datetime


class UserSettingsResponse(BaseModel):
    id: int
    preferred_language: LanguageCode
    default_voice_id: str | None = None
    default_model: str
    default_speed: float
    created_at: datetime
    updated_at: datetime


class UserSettingsUpdateRequest(BaseModel):
    preferred_language: LanguageCode | None = None
    default_voice_id: str | None = Field(default=None, max_length=128)
    default_model: str | None = Field(default=None, max_length=128)
    default_speed: float | None = Field(default=None, ge=0.5, le=2.0)
