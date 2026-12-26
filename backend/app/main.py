"""FastAPI application entrypoint for AI Voice Studio."""

from __future__ import annotations

import logging
import time
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.api.routes import router as api_router
from app.core.config import Settings, get_settings
from app.core.logging import configure_logging
from app.engines.registry import ModelRegistry
from app.models.database import init_db
from app.services.audio_service import AudioService
from app.services.job_manager import JobManager
from app.stt.registry import STTRegistry
from app.stt.routes import router as stt_router

logger = logging.getLogger(__name__)


def create_app(override_settings: Settings | None = None) -> FastAPI:
    cfg = override_settings or get_settings()
    configure_logging(cfg.log_level)

    @asynccontextmanager
    async def lifespan(app: FastAPI) -> AsyncIterator[None]:
        cfg.ensure_directories()
        init_db(cfg)
        registry = ModelRegistry(cfg)
        audio_service = AudioService(sample_rate=cfg.audio_sample_rate, timeout_sec=cfg.ffmpeg_timeout_sec)
        job_manager = JobManager(cfg, registry, audio_service)
        job_manager.recover_stale_jobs()
        stt_registry = STTRegistry(cfg)

        app.state.settings = cfg
        app.state.registry = registry
        app.state.audio_service = audio_service
        app.state.job_manager = job_manager
        app.state.stt_registry = stt_registry

        logger.info("AI Voice Studio backend started", extra={"host": cfg.backend_host, "port": cfg.backend_port})
        try:
            yield
        finally:
            stt_registry.shutdown()
            job_manager.shutdown()
            registry.unload_all()
            logger.info("AI Voice Studio backend shut down cleanly")

    app = FastAPI(
        title=cfg.app_name,
        version=cfg.app_version,
        description="Local open-source AI Text-to-Speech & Dubbing Studio API (no paid cloud APIs).",
        lifespan=lifespan,
    )

    app.add_middleware(
        CORSMiddleware,
        allow_origins=cfg.allowed_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allow_headers=["*"],
    )

    @app.middleware("http")
    async def request_timing_middleware(request: Request, call_next):
        start = time.perf_counter()
        response = await call_next(request)
        elapsed_ms = round((time.perf_counter() - start) * 1000, 1)
        logger.info(
            "HTTP request",
            extra={
                "method": request.method,
                "path": request.url.path,
                "status_code": response.status_code,
                "elapsed_ms": elapsed_ms,
            },
        )
        return response

    app.include_router(api_router)
    app.include_router(stt_router)
    return app


app = create_app()
