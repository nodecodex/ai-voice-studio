"""SQLAlchemy ORM schema for AI Voice Studio (matching PRD Section 12)."""

from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, DateTime, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.database import Base


def _uuid() -> str:
    return str(uuid.uuid4())


def _utcnow() -> datetime:
    return datetime.now(timezone.utc)


class UserSettings(Base):
    __tablename__ = "user_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    preferred_language: Mapped[str] = mapped_column(String(16), default="hi", nullable=False)
    default_voice_id: Mapped[str | None] = mapped_column(String(128), nullable=True)
    default_model: Mapped[str] = mapped_column(String(128), default="kokoro-v1.0-onnx", nullable=False)
    default_speed: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )


class Project(Base):
    __tablename__ = "projects"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    original_script: Mapped[str] = mapped_column(Text, default="", nullable=False)
    language: Mapped[str] = mapped_column(String(16), default="hi", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="draft", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    generations: Mapped[list[Generation]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="Generation.created_at.desc()"
    )


class Voice(Base):
    __tablename__ = "voices"

    id: Mapped[str] = mapped_column(String(128), primary_key=True, default=_uuid)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    language: Mapped[str] = mapped_column(String(32), nullable=False)
    model_id: Mapped[str] = mapped_column(String(128), nullable=False)
    reference_audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    is_custom: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    gender: Mapped[str] = mapped_column(String(24), default="unspecified", nullable=False)
    description: Mapped[str] = mapped_column(Text, default="", nullable=False)
    voice_type: Mapped[str] = mapped_column(String(32), default="reference", nullable=False)
    consent_confirmed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    duration_sec: Mapped[float | None] = mapped_column(Float, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)


class Generation(Base):
    __tablename__ = "generations"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    project_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True
    )
    voice_id: Mapped[str] = mapped_column(String(128), nullable=False)
    model_id: Mapped[str] = mapped_column(String(128), nullable=False)
    language: Mapped[str] = mapped_column(String(16), default="hi", nullable=False)
    style: Mapped[str] = mapped_column(String(32), default="natural", nullable=False)
    speed: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    expressiveness: Mapped[float | None] = mapped_column(Float, nullable=True)
    exaggeration: Mapped[float | None] = mapped_column(Float, nullable=True)
    similarity: Mapped[float | None] = mapped_column(Float, nullable=True)
    output_format: Mapped[str] = mapped_column(String(12), default="wav", nullable=False)
    input_text: Mapped[str] = mapped_column(Text, nullable=False)
    normalized_text: Mapped[str] = mapped_column(Text, default="", nullable=False)
    output_audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="queued", nullable=False, index=True)
    progress: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    duration: Mapped[float | None] = mapped_column(Float, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    project: Mapped[Project | None] = relationship(back_populates="generations")
    chunks: Mapped[list[GenerationChunk]] = relationship(
        back_populates="generation",
        cascade="all, delete-orphan",
        order_by="GenerationChunk.sequence_number.asc()",
    )


class GenerationChunk(Base):
    __tablename__ = "generation_chunks"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    generation_id: Mapped[str] = mapped_column(
        String(36), ForeignKey("generations.id", ondelete="CASCADE"), nullable=False, index=True
    )
    sequence_number: Mapped[int] = mapped_column(Integer, nullable=False)
    input_text: Mapped[str] = mapped_column(Text, nullable=False)
    style: Mapped[str] = mapped_column(String(32), default="natural", nullable=False)
    output_audio_path: Mapped[str | None] = mapped_column(String(512), nullable=True)
    status: Mapped[str] = mapped_column(String(32), default="queued", nullable=False)
    duration: Mapped[float | None] = mapped_column(Float, nullable=True)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    retry_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )

    generation: Mapped[Generation] = relationship(back_populates="chunks")


class MediaAsset(Base):
    """DB-tracked merged audio or dubbing-extracted audio for safe ID-based downloads."""

    __tablename__ = "media_assets"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    asset_type: Mapped[str] = mapped_column(String(32), nullable=False)  # merged | dubbing_extracted
    filename: Mapped[str] = mapped_column(String(200), nullable=False)
    storage_path: Mapped[str] = mapped_column(String(512), nullable=False)
    mime_type: Mapped[str] = mapped_column(String(64), default="audio/wav", nullable=False)
    duration: Mapped[float | None] = mapped_column(Float, nullable=True)
    project_id: Mapped[str | None] = mapped_column(
        String(36), ForeignKey("projects.id", ondelete="SET NULL"), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)


class Transcription(Base):
    """Saved STT dictation record (matching STT PRD Section 11)."""

    __tablename__ = "transcriptions"

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=_uuid)
    title: Mapped[str] = mapped_column(String(200), default="Untitled Dictation", nullable=False)
    transcript_raw: Mapped[str] = mapped_column(Text, default="", nullable=False)
    transcript_enhanced: Mapped[str | None] = mapped_column(Text, nullable=True)
    language: Mapped[str] = mapped_column(String(16), default="auto", nullable=False)
    model_name: Mapped[str] = mapped_column(String(64), default="small", nullable=False)
    duration: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )


class STTSettings(Base):
    """Persisted Voice Typing & Global Dictation settings (PRD Section 10)."""

    __tablename__ = "stt_settings"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, default=1)
    # Audio
    input_device_index: Mapped[int | None] = mapped_column(Integer, nullable=True)
    sample_rate: Mapped[int] = mapped_column(Integer, default=16000, nullable=False)
    mic_sensitivity: Mapped[float] = mapped_column(Float, default=1.0, nullable=False)
    # Recognition
    model_name: Mapped[str] = mapped_column(String(64), default="small", nullable=False)
    language: Mapped[str] = mapped_column(String(16), default="hinglish", nullable=False)
    auto_detect: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    vad_threshold: Mapped[float] = mapped_column(Float, default=0.5, nullable=False)
    chunk_ms: Mapped[int] = mapped_column(Integer, default=100, nullable=False)
    partial_interval_ms: Mapped[int] = mapped_column(Integer, default=1100, nullable=False)
    silence_ms: Mapped[int] = mapped_column(Integer, default=750, nullable=False)
    # Dictation / Global Companion
    shortcut: Mapped[str] = mapped_column(String(64), default="ctrl+space", nullable=False)
    shortcut_mode: Mapped[str] = mapped_column(String(24), default="toggle", nullable=False)
    auto_insert_text: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    copy_to_clipboard: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    recording_sounds: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    overlay_visible: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    overlay_always_on_top: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    # Formatting (OFF by default!)
    enhance_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    add_punctuation: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    remove_fillers: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    grammar_cleanup: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    format_paragraphs: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    format_lists: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    custom_vocabulary: Mapped[str] = mapped_column(
        Text, default="Next.js, Python, FastAPI, SQLite, FFmpeg, VS Code", nullable=False
    )
    # Privacy
    retain_audio: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    save_history: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=_utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=_utcnow, onupdate=_utcnow, nullable=False
    )
