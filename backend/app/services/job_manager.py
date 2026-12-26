"""Background TTS job orchestration, chunk retry, and startup failed-job recovery."""

from __future__ import annotations

import logging
import threading
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

from sqlalchemy.orm import Session

from app.core.config import Settings
from app.core.security import safe_resolve_under, to_relative_key
from app.engines.base import SynthesisRequest
from app.engines.registry import ModelRegistry
from app.models.database import get_session_factory
from app.models.db_models import Generation, GenerationChunk, Voice
from app.services.audio_service import AudioService

logger = logging.getLogger(__name__)


class JobManager:
    """Runs long-running TTS synthesis jobs sequentially in a bounded background pool."""

    def __init__(self, settings: Settings, registry: ModelRegistry, audio_service: AudioService) -> None:
        self._settings = settings
        self._registry = registry
        self._audio = audio_service
        self._executor = ThreadPoolExecutor(max_workers=settings.job_max_workers, thread_name_prefix="tts_job")
        self._lock = threading.Lock()
        self._active_jobs: set[str] = set()

    def active_job_count(self) -> int:
        with self._lock:
            return len(self._active_jobs)

    def recover_stale_jobs(self) -> int:
        """Mark interrupted queued/processing jobs as failed after an unexpected restart."""
        session = get_session_factory()()
        try:
            stale = (
                session.query(Generation)
                .filter(Generation.status.in_(["queued", "processing"]))
                .all()
            )
            for gen in stale:
                gen.status = "failed"
                gen.error_message = "Job was interrupted by server restart. Use retry to resume."
                for ch in gen.chunks:
                    if ch.status in {"queued", "processing"}:
                        ch.status = "failed"
                        ch.error_message = "Interrupted by server restart."
            session.commit()
            if stale:
                logger.warning("Recovered interrupted jobs", extra={"count": len(stale)})
            return len(stale)
        finally:
            session.close()

    def enqueue(self, generation_id: str, *, chunk_ids: list[str] | None = None, silence_ms: int = 250) -> None:
        with self._lock:
            if generation_id in self._active_jobs:
                return
            self._active_jobs.add(generation_id)
        self._executor.submit(self._run_job, generation_id, chunk_ids, silence_ms)

    def _run_job(self, generation_id: str, chunk_ids: list[str] | None, silence_ms: int) -> None:
        session: Session = get_session_factory()()
        try:
            gen = session.query(Generation).filter(Generation.id == generation_id).first()
            if gen is None:
                return

            adapter = self._registry.get_adapter(gen.model_id)
            reference_audio_path: Path | None = None
            voice = session.query(Voice).filter(Voice.id == gen.voice_id).first()
            if voice and voice.is_custom and voice.reference_audio_path:
                reference_audio_path = safe_resolve_under(self._settings.resolved_storage_dir, voice.reference_audio_path)

            gen.status = "processing"
            gen.error_message = None
            session.commit()

            chunks = sorted(gen.chunks, key=lambda c: c.sequence_number)
            target_set = set(chunk_ids) if chunk_ids else None
            work_chunks = [c for c in chunks if target_set is None or c.id in target_set]
            total = max(1, len(chunks))

            gen_dir = self._settings.outputs_dir / gen.id
            gen_dir.mkdir(parents=True, exist_ok=True)

            for chunk in work_chunks:
                chunk.status = "processing"
                chunk.error_message = None
                session.commit()
                try:
                    chunk_wav = gen_dir / f"chunk_{chunk.sequence_number:04d}.wav"
                    result = adapter.synthesize(
                        SynthesisRequest(
                            text=chunk.input_text,
                            voice_id=gen.voice_id,
                            language=gen.language,
                            output_wav_path=chunk_wav,
                            style=chunk.style or gen.style,
                            speed=gen.speed,
                            expressiveness=gen.expressiveness,
                            exaggeration=gen.exaggeration,
                            similarity=gen.similarity,
                            reference_audio_path=reference_audio_path,
                        )
                    )
                    probe = self._audio.probe_media(result.output_wav_path)
                    if not probe.has_audio_stream or probe.duration_sec <= 0:
                        raise RuntimeError("Generated chunk audio is empty or unreadable.")

                    chunk.output_audio_path = to_relative_key(self._settings.resolved_storage_dir, result.output_wav_path)
                    chunk.duration = probe.duration_sec
                    chunk.status = "completed"
                    chunk.error_message = None
                except Exception as exc:
                    chunk.status = "failed"
                    chunk.retry_count += 1
                    chunk.error_message = str(exc)[:500]
                    logger.exception("Chunk synthesis failed", extra={"generation_id": gen.id, "chunk_id": chunk.id})
                finally:
                    completed_count = sum(1 for c in chunks if c.status == "completed")
                    gen.progress = round(completed_count / total, 3)
                    session.commit()

            failed_chunks = [c for c in chunks if c.status != "completed" or not c.output_audio_path]
            if failed_chunks:
                gen.status = "partial_failed" if len(failed_chunks) < len(chunks) else "failed"
                gen.error_message = f"{len(failed_chunks)} of {len(chunks)} chunk(s) failed. Retry failed chunks."
                session.commit()
                return

            # Merge all chunks cleanly with FFmpeg
            chunk_paths = [
                safe_resolve_under(self._settings.resolved_storage_dir, c.output_audio_path)  # type: ignore[arg-type]
                for c in chunks
            ]
            ext = "mp3" if gen.output_format == "mp3" else "wav"
            final_path = gen_dir / f"final.{ext}"
            probe = self._audio.merge_audio_files(
                chunk_paths,
                final_path,
                output_format=ext,
                silence_ms=silence_ms,
                normalize_loudness=True,
            )
            gen.output_audio_path = to_relative_key(self._settings.resolved_storage_dir, final_path)
            gen.duration = probe.duration_sec
            gen.progress = 1.0
            gen.status = "completed"
            gen.error_message = None
            session.commit()
            logger.info("Generation completed", extra={"generation_id": gen.id, "duration_sec": probe.duration_sec})
        except Exception as exc:
            logger.exception("Generation job crashed", extra={"generation_id": generation_id})
            try:
                gen = session.query(Generation).filter(Generation.id == generation_id).first()
                if gen is not None:
                    gen.status = "failed"
                    gen.error_message = str(exc)[:500]
                    session.commit()
            except Exception:
                session.rollback()
        finally:
            session.close()
            with self._lock:
                self._active_jobs.discard(generation_id)

    def shutdown(self) -> None:
        self._executor.shutdown(wait=False, cancel_futures=True)
