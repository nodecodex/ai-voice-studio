"""FastAPI dependency helpers backed by app.state singletons."""

from __future__ import annotations

from fastapi import Request

from app.core.config import Settings
from app.engines.registry import ModelRegistry
from app.services.audio_service import AudioService
from app.services.job_manager import JobManager


def get_app_settings(request: Request) -> Settings:
    return request.app.state.settings


def get_registry(request: Request) -> ModelRegistry:
    return request.app.state.registry


def get_audio_service(request: Request) -> AudioService:
    return request.app.state.audio_service


def get_job_manager(request: Request) -> JobManager:
    return request.app.state.job_manager
