"""REST API routes implementing all PRD Section 11 endpoints plus settings and reference playback."""

from __future__ import annotations

import logging
import uuid
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy import text
from sqlalchemy.orm import Session

from app.api.deps import get_app_settings, get_audio_service, get_job_manager, get_registry
from app.core.config import Settings
from app.core.hardware import inspect_hardware
from app.core.security import safe_resolve_under, sanitize_filename, to_relative_key, validate_upload_bytes
from app.engines.base import EngineUnavailableError
from app.engines.registry import ModelRegistry
from app.models.database import get_db
from app.models.db_models import Generation, GenerationChunk, MediaAsset, Project, UserSettings, Voice
from app.schemas.api import (
    AudioMergeRequest,
    ChunkPreviewSchema,
    ChunkReorderRequest,
    ChunkUpdateRequest,
    GenerationChunkResponse,
    GPUInfoSchema,
    HardwareReportSchema,
    HealthResponse,
    JobMergeRequest,
    JobResponse,
    MediaAssetResponse,
    ModelCapabilitiesSchema,
    ModelInfoResponse,
    ProjectCreateRequest,
    ProjectDetailResponse,
    ProjectResponse,
    ProjectUpdateRequest,
    RetryJobRequest,
    TextSegmentSchema,
    TTSGenerateRequest,
    TTSPreviewRequest,
    TTSPreviewResponse,
    UserSettingsResponse,
    UserSettingsUpdateRequest,
    VoiceResponse,
)
from app.services.audio_service import AudioProcessingError, AudioService
from app.services.chunker import chunk_script
from app.services.job_manager import JobManager
from app.services.text_preprocessor import preprocess_script

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api")


def _serialize_chunk(ch: GenerationChunk) -> GenerationChunkResponse:
    return GenerationChunkResponse(
        id=ch.id,
        generation_id=ch.generation_id,
        sequence_number=ch.sequence_number,
        input_text=ch.input_text,
        style=ch.style,
        status=ch.status,
        duration=ch.duration,
        error_message=ch.error_message,
        retry_count=ch.retry_count,
        download_url=f"/api/audio/{ch.id}/download" if ch.output_audio_path else None,
        created_at=ch.created_at,
        updated_at=ch.updated_at,
    )


def _serialize_job(gen: Generation, warnings: list[str] | None = None) -> JobResponse:
    chunks = sorted(gen.chunks, key=lambda c: c.sequence_number)
    return JobResponse(
        id=gen.id,
        project_id=gen.project_id,
        voice_id=gen.voice_id,
        model_id=gen.model_id,
        language=gen.language,
        style=gen.style,
        speed=gen.speed,
        expressiveness=gen.expressiveness,
        exaggeration=gen.exaggeration,
        similarity=gen.similarity,
        output_format=gen.output_format,
        input_text=gen.input_text,
        normalized_text=gen.normalized_text,
        status=gen.status,
        progress=gen.progress,
        duration=gen.duration,
        error_message=gen.error_message,
        download_url=f"/api/audio/{gen.id}/download" if gen.output_audio_path else None,
        chunks=[_serialize_chunk(c) for c in chunks],
        warnings=warnings or [],
        created_at=gen.created_at,
        updated_at=gen.updated_at,
    )


def _get_or_create_settings(db: Session, cfg: Settings) -> UserSettings:
    row = db.query(UserSettings).filter(UserSettings.id == 1).first()
    if row is None:
        row = UserSettings(
            id=1,
            preferred_language=cfg.default_language,
            default_voice_id=cfg.default_voice_id,
            default_model=cfg.default_model_id,
            default_speed=1.0,
        )
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


@router.get("/health", response_model=HealthResponse, tags=["system"])
def health_check(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    registry: ModelRegistry = Depends(get_registry),
    jobs: JobManager = Depends(get_job_manager),
) -> HealthResponse:
    db_ok = True
    try:
        db.execute(text("SELECT 1"))
    except Exception:
        db_ok = False

    hw = inspect_hardware(settings)
    ready_models = registry.list_ready_model_ids(hw)
    warnings = list(hw.warnings)
    if not ready_models:
        warnings.append(
            "No TTS model weights are installed yet. Speech generation will return 503 until a model is downloaded."
        )

    return HealthResponse(
        status="ok" if (db_ok and hw.ffmpeg_available) else "degraded",
        app_name=settings.app_name,
        version=settings.app_version,
        database_ok=db_ok,
        ffmpeg_ok=hw.ffmpeg_available and hw.ffprobe_available,
        ready_models=ready_models,
        active_jobs=jobs.active_job_count(),
        hardware=HardwareReportSchema(
            os_name=hw.os_name,
            os_version=hw.os_version,
            python_version=hw.python_version,
            cpu_count_physical=hw.cpu_count_physical,
            cpu_count_logical=hw.cpu_count_logical,
            ram_total_gb=hw.ram_total_gb,
            ram_available_gb=hw.ram_available_gb,
            storage_free_gb=hw.storage_free_gb,
            models_disk_free_gb=hw.models_disk_free_gb,
            ffmpeg_available=hw.ffmpeg_available,
            ffmpeg_version=hw.ffmpeg_version,
            ffprobe_available=hw.ffprobe_available,
            gpu=GPUInfoSchema(**hw.gpu.__dict__),
            recommended_device=hw.recommended_device,
            warnings=hw.warnings,
        ),
        warnings=warnings,
    )


@router.get("/models", response_model=list[ModelInfoResponse], tags=["models"])
def list_models(
    settings: Settings = Depends(get_app_settings),
    registry: ModelRegistry = Depends(get_registry),
) -> list[ModelInfoResponse]:
    hw = inspect_hardware(settings)
    out: list[ModelInfoResponse] = []
    for st in registry.list_statuses(hw):
        out.append(
            ModelInfoResponse(
                id=st.id,
                name=st.name,
                version=st.version,
                license=st.license,
                repository=st.repository,
                runtime=st.runtime,
                package_installed=st.package_installed,
                weights_downloaded=st.weights_downloaded,
                is_loaded=st.is_loaded,
                ready=st.ready,
                approximate_download_mb=st.approximate_download_mb,
                approximate_disk_mb=st.approximate_disk_mb,
                min_ram_gb=st.min_ram_gb,
                min_vram_gb=st.min_vram_gb,
                recommended_for_host=st.recommended_for_host,
                missing_items=st.missing_items,
                warnings=st.warnings,
                capabilities=ModelCapabilitiesSchema(**st.capabilities.__dict__),
            )
        )
    return out


@router.get("/voices", response_model=list[VoiceResponse], tags=["voices"])
def list_voices(
    language: str | None = None,
    model_id: str | None = None,
    db: Session = Depends(get_db),
    registry: ModelRegistry = Depends(get_registry),
) -> list[VoiceResponse]:
    ready_ids = set(registry.list_ready_model_ids())
    results: list[VoiceResponse] = []
    for m_id, spec, supports_cloning in registry.list_all_builtin_voices():
        if model_id and m_id != model_id:
            continue
        if language and language != "hinglish" and spec.language != language:
            continue
        results.append(
            VoiceResponse(
                id=spec.id,
                name=spec.name,
                language=spec.language,
                model_id=m_id,
                is_custom=False,
                gender=spec.gender,
                description=spec.description,
                voice_type=spec.voice_type,
                consent_confirmed=True,
                supports_cloning=supports_cloning,
                preview_available=(m_id in ready_ids),
            )
        )

    q = db.query(Voice).filter(Voice.is_custom.is_(True))
    if model_id:
        q = q.filter(Voice.model_id == model_id)
    if language and language != "hinglish":
        q = q.filter(Voice.language == language)
    for v in q.order_by(Voice.created_at.desc()).all():
        results.append(
            VoiceResponse(
                id=v.id,
                name=v.name,
                language=v.language,
                model_id=v.model_id,
                is_custom=True,
                gender=v.gender,
                description=v.description,
                voice_type=v.voice_type,
                consent_confirmed=v.consent_confirmed,
                duration_sec=v.duration_sec,
                supports_cloning=True,
                preview_available=bool(v.reference_audio_path),
                created_at=v.created_at,
            )
        )
    return results


@router.post("/voices/upload", response_model=VoiceResponse, status_code=status.HTTP_201_CREATED, tags=["voices"])
async def upload_voice_reference(
    name: str = Form(..., min_length=1, max_length=120),
    language: str = Form("hi"),
    model_id: str = Form("chatterbox-multilingual-v3-hi"),
    gender: str = Form("unspecified"),
    description: str = Form(""),
    consent_confirmed: bool = Form(False),
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    registry: ModelRegistry = Depends(get_registry),
    audio: AudioService = Depends(get_audio_service),
) -> VoiceResponse:
    if not consent_confirmed:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="You must confirm authorization/permission to use this voice recording before saving it.",
        )
    if language not in {"hi", "en", "hinglish"}:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Language must be hi, en, or hinglish.")
    try:
        adapter = registry.get_adapter(model_id)
    except EngineUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    if not adapter.capabilities.supports_voice_cloning:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Model '{model_id}' does not support custom voice reference cloning.",
        )

    raw_bytes = await file.read(settings.max_audio_upload_bytes + 1)
    ext = validate_upload_bytes(
        filename=file.filename,
        content_type=file.content_type,
        data=raw_bytes,
        max_bytes=settings.max_audio_upload_bytes,
        allow_video=False,
    )

    voice_id = str(uuid.uuid4())
    safe_base = sanitize_filename(Path(file.filename or "reference").stem, "reference")
    raw_target = settings.voices_dir / f"{voice_id}_{safe_base}_raw{ext}"
    norm_target = settings.voices_dir / f"{voice_id}_{safe_base}.wav"
    settings.voices_dir.mkdir(parents=True, exist_ok=True)
    raw_target.write_bytes(raw_bytes)

    try:
        probe = audio.probe_media(raw_target)
        if not probe.has_audio_stream:
            raise AudioProcessingError("Uploaded file contains no audio stream.")
        if probe.duration_sec < settings.min_voice_ref_duration_sec:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Voice reference too short ({probe.duration_sec}s). Minimum is {settings.min_voice_ref_duration_sec}s.",
            )
        if probe.duration_sec > settings.max_voice_ref_duration_sec:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Voice reference too long ({probe.duration_sec}s). Maximum is {settings.max_voice_ref_duration_sec}s.",
            )
        norm_probe = audio.normalize_to_wav(raw_target, norm_target, normalize_loudness=True)
    except HTTPException:
        raw_target.unlink(missing_ok=True)
        norm_target.unlink(missing_ok=True)
        raise
    except AudioProcessingError as exc:
        raw_target.unlink(missing_ok=True)
        norm_target.unlink(missing_ok=True)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    finally:
        raw_target.unlink(missing_ok=True)

    voice = Voice(
        id=voice_id,
        name=name.strip(),
        language=language,
        model_id=model_id,
        reference_audio_path=to_relative_key(settings.resolved_storage_dir, norm_target),
        is_custom=True,
        gender=gender.strip().lower()[:24] or "unspecified",
        description=description.strip()[:1000],
        voice_type="custom_reference",
        consent_confirmed=True,
        duration_sec=norm_probe.duration_sec,
    )
    db.add(voice)
    db.commit()
    db.refresh(voice)
    logger.info("Saved authorized voice reference", extra={"voice_id": voice.id, "duration_sec": voice.duration_sec})

    return VoiceResponse(
        id=voice.id,
        name=voice.name,
        language=voice.language,
        model_id=voice.model_id,
        is_custom=True,
        gender=voice.gender,
        description=voice.description,
        voice_type=voice.voice_type,
        consent_confirmed=True,
        duration_sec=voice.duration_sec,
        supports_cloning=True,
        preview_available=True,
        created_at=voice.created_at,
    )


@router.get("/voices/{voice_id}/reference", tags=["voices"])
def stream_voice_reference(
    voice_id: str,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> FileResponse:
    voice = db.query(Voice).filter(Voice.id == voice_id, Voice.is_custom.is_(True)).first()
    if voice is None or not voice.reference_audio_path:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Voice reference not found.")
    path = safe_resolve_under(settings.resolved_storage_dir, voice.reference_audio_path)
    if not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Voice reference file missing on disk.")
    return FileResponse(path, media_type="audio/wav", filename=f"{sanitize_filename(voice.name, 'voice')}.wav")


@router.delete("/voices/{voice_id}", status_code=status.HTTP_200_OK, tags=["voices"])
def delete_voice(
    voice_id: str,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> dict[str, str]:
    voice = db.query(Voice).filter(Voice.id == voice_id, Voice.is_custom.is_(True)).first()
    if voice is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Custom voice not found (built-in voices cannot be deleted).")
    if voice.reference_audio_path:
        try:
            ref_path = safe_resolve_under(settings.resolved_storage_dir, voice.reference_audio_path)
            ref_path.unlink(missing_ok=True)
        except HTTPException:
            pass
    db.delete(voice)
    db.commit()
    return {"deleted": voice_id}


@router.get("/voices/{voice_id}/sample", tags=["voices"])
def preview_builtin_voice_sample(
    voice_id: str,
    settings: Settings = Depends(get_app_settings),
    registry: ModelRegistry = Depends(get_registry),
) -> FileResponse:
    """Synthesize (and cache locally) a short preview clip for a built-in voice."""
    from app.engines.base import SynthesisRequest

    matched_model: str | None = None
    matched_lang = "en"
    for m_id, spec, _cloning in registry.list_all_builtin_voices():
        if spec.id == voice_id:
            matched_model = m_id
            matched_lang = spec.language
            break
    if matched_model is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Built-in voice not found.")

    cache_dir = settings.voices_dir / "previews"
    cache_dir.mkdir(parents=True, exist_ok=True)
    safe_vid = sanitize_filename(voice_id, "voice")
    sample_path = cache_dir / f"{safe_vid}.wav"
    if sample_path.is_file() and sample_path.stat().st_size >= 1000:
        return FileResponse(sample_path, media_type="audio/wav", filename=f"{safe_vid}_preview.wav")

    adapter = registry.get_adapter(matched_model)
    st = adapter.get_status(inspect_hardware(settings))
    if not st.ready:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Model '{adapter.display_name}' is not ready yet.",
        )

    sample_text = (
        "नमस्ते, मैं आपकी स्क्रिप्ट को साफ और प्राकृतिक हिंदी आवाज़ में पढ़ने के लिए तैयार हूँ।"
        if matched_lang == "hi"
        else "Hello, I am ready to narrate your script locally with clear, natural speech."
    )
    adapter.synthesize(
        SynthesisRequest(
            text=sample_text,
            voice_id=voice_id,
            language=matched_lang,
            output_wav_path=sample_path,
            style="natural",
            speed=1.0,
        )
    )
    return FileResponse(sample_path, media_type="audio/wav", filename=f"{safe_vid}_preview.wav")


@router.get("/generations", response_model=list[JobResponse], tags=["jobs"])
def list_generations(limit: int = 50, db: Session = Depends(get_db)) -> list[JobResponse]:
    bounded = max(1, min(limit, 200))
    rows = db.query(Generation).order_by(Generation.created_at.desc()).limit(bounded).all()
    return [_serialize_job(g) for g in rows]


@router.delete("/generations/{job_id}", status_code=status.HTTP_200_OK, tags=["jobs"])
def delete_generation(
    job_id: str,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> dict[str, str]:
    import shutil

    gen = db.query(Generation).filter(Generation.id == job_id).first()
    if gen is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Generation not found.")
    gen_dir = settings.outputs_dir / gen.id
    if gen_dir.is_dir():
        try:
            safe_resolve_under(settings.resolved_storage_dir, f"outputs/{gen.id}")
            shutil.rmtree(gen_dir, ignore_errors=True)
        except HTTPException:
            pass
    db.delete(gen)
    db.commit()
    return {"deleted": job_id}


@router.post("/tts/preview", response_model=TTSPreviewResponse, tags=["tts"])
def preview_tts_script(
    payload: TTSPreviewRequest,
    settings: Settings = Depends(get_app_settings),
) -> TTSPreviewResponse:
    if len(payload.text) > settings.max_script_chars:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Script exceeds maximum length of {settings.max_script_chars} characters.",
        )
    prep = preprocess_script(
        payload.text,
        language=payload.language,
        transliterate_roman_hindi=payload.transliterate_roman_hindi,
        speed=payload.speed,
    )
    chunks = chunk_script(
        prep.normalized_text,
        max_chars=payload.chunk_max_chars,
        language=payload.language,
        speed=payload.speed,
    )
    return TTSPreviewResponse(
        original_text=prep.original_text,
        normalized_text=prep.normalized_text,
        language=payload.language,
        char_count=prep.char_count,
        word_count=prep.word_count,
        estimated_duration_sec=prep.estimated_duration_sec,
        transliteration_applied=prep.transliteration_applied,
        transliteration_note=prep.transliteration_note,
        segments=[TextSegmentSchema(**s.__dict__) for s in prep.segments],
        chunks=[ChunkPreviewSchema(**c.__dict__) for c in chunks],
        warnings=prep.warnings,
    )


@router.post("/tts/generate", response_model=JobResponse, status_code=status.HTTP_202_ACCEPTED, tags=["tts"])
def generate_speech(
    payload: TTSGenerateRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    registry: ModelRegistry = Depends(get_registry),
    jobs: JobManager = Depends(get_job_manager),
) -> JobResponse:
    if len(payload.text) > settings.max_script_chars:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Script exceeds maximum length of {settings.max_script_chars} characters.",
        )

    model_id = payload.model_id or settings.default_model_id
    try:
        adapter = registry.get_adapter(model_id)
    except EngineUnavailableError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    hw = inspect_hardware(settings)
    engine_status = adapter.get_status(hw)
    if not engine_status.ready:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "message": (
                    f"Model '{adapter.display_name}' is not installed or weights are not downloaded yet. "
                    "No mock audio was generated."
                ),
                "model_id": model_id,
                "approximate_download_mb": engine_status.approximate_download_mb,
                "missing_items": engine_status.missing_items,
            },
        )

    # Verify voice exists (built-in or custom) and belongs to compatible model
    builtin_ids = {v.id for v in adapter.list_builtin_voices()}
    custom_voice = db.query(Voice).filter(Voice.id == payload.voice_id, Voice.is_custom.is_(True)).first()
    if payload.voice_id not in builtin_ids:
        if custom_voice is None:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Voice '{payload.voice_id}' is not available for model '{model_id}'.",
            )
        if not adapter.capabilities.supports_voice_cloning:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail=f"Model '{model_id}' does not support custom cloned voices.",
            )

    if payload.project_id:
        project = db.query(Project).filter(Project.id == payload.project_id).first()
        if project is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Referenced project not found.")

    prep = preprocess_script(
        payload.text,
        language=payload.language,
        transliterate_roman_hindi=payload.transliterate_roman_hindi,
        speed=payload.speed,
    )
    text_chunks = chunk_script(
        prep.normalized_text,
        max_chars=payload.chunk_max_chars,
        language=payload.language,
        speed=payload.speed,
    )
    if not text_chunks:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="No synthesizable text found.")

    warnings = list(prep.warnings)
    if payload.exaggeration is not None and not adapter.capabilities.supports_emotion_exaggeration:
        warnings.append(f"{adapter.display_name} does not support emotion exaggeration; value will be ignored.")
    if payload.similarity is not None and not adapter.capabilities.supports_voice_similarity:
        warnings.append(f"{adapter.display_name} does not support voice similarity; value will be ignored.")

    gen = Generation(
        project_id=payload.project_id,
        voice_id=payload.voice_id,
        model_id=model_id,
        language=payload.language,
        style=payload.style,
        speed=payload.speed,
        expressiveness=payload.expressiveness,
        exaggeration=payload.exaggeration,
        similarity=payload.similarity,
        output_format=payload.output_format,
        input_text=payload.text,
        normalized_text=prep.normalized_text,
        status="queued",
        progress=0.0,
    )
    db.add(gen)
    db.flush()

    for ch in text_chunks:
        db.add(
            GenerationChunk(
                generation_id=gen.id,
                sequence_number=ch.sequence_number,
                input_text=ch.text,
                style=payload.style,
                status="queued",
            )
        )
    db.commit()
    db.refresh(gen)

    jobs.enqueue(gen.id, silence_ms=payload.silence_ms)
    return _serialize_job(gen, warnings=warnings)


@router.get("/jobs/{job_id}", response_model=JobResponse, tags=["jobs"])
def get_job(job_id: str, db: Session = Depends(get_db)) -> JobResponse:
    gen = db.query(Generation).filter(Generation.id == job_id).first()
    if gen is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    return _serialize_job(gen)


@router.post("/jobs/{job_id}/retry", response_model=JobResponse, status_code=status.HTTP_202_ACCEPTED, tags=["jobs"])
def retry_job(
    job_id: str,
    payload: RetryJobRequest | None = None,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    registry: ModelRegistry = Depends(get_registry),
    jobs: JobManager = Depends(get_job_manager),
) -> JobResponse:
    gen = db.query(Generation).filter(Generation.id == job_id).first()
    if gen is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")

    adapter = registry.get_adapter(gen.model_id)
    if not adapter.get_status(inspect_hardware(settings)).ready:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=f"Model '{gen.model_id}' is not ready yet; download weights before retrying.",
        )

    req = payload or RetryJobRequest()
    if req.chunk_ids:
        targets = [c for c in gen.chunks if c.id in set(req.chunk_ids)]
        if not targets:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="None of the specified chunk_ids belong to this job.")
    else:
        targets = [c for c in gen.chunks if c.status != "completed"] or list(gen.chunks)

    for ch in targets:
        ch.status = "queued"
        ch.error_message = None
        if req.style_override:
            ch.style = req.style_override

    gen.status = "queued"
    gen.error_message = None
    db.commit()
    db.refresh(gen)

    jobs.enqueue(gen.id, chunk_ids=[c.id for c in targets])
    return _serialize_job(gen)


@router.patch("/jobs/{job_id}/chunks/{chunk_id}", response_model=JobResponse, tags=["jobs"])
def update_chunk(
    job_id: str,
    chunk_id: str,
    payload: ChunkUpdateRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    registry: ModelRegistry = Depends(get_registry),
    jobs: JobManager = Depends(get_job_manager),
) -> JobResponse:
    gen = db.query(Generation).filter(Generation.id == job_id).first()
    if gen is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    chunk = next((c for c in gen.chunks if c.id == chunk_id), None)
    if chunk is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chunk not found in this job.")

    changed = False
    if payload.input_text is not None:
        stripped = payload.input_text.strip()
        if not stripped:
            raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Chunk text cannot be blank.")
        if stripped != chunk.input_text:
            chunk.input_text = stripped
            changed = True
    if payload.style is not None and payload.style != chunk.style:
        chunk.style = payload.style
        changed = True

    if payload.regenerate:
        adapter = registry.get_adapter(gen.model_id)
        if not adapter.get_status(inspect_hardware(settings)).ready:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Model '{gen.model_id}' is not ready yet; download weights before regenerating.",
            )
        chunk.status = "queued"
        chunk.error_message = None
        gen.status = "queued"
        gen.error_message = None
        db.commit()
        db.refresh(gen)
        jobs.enqueue(gen.id, chunk_ids=[chunk.id])
        return _serialize_job(gen)

    if changed:
        # Mark job as needing merge/regeneration since chunk edits are newer than final audio
        chunk.error_message = None
        gen.normalized_text = "\n\n".join(c.input_text for c in sorted(gen.chunks, key=lambda x: x.sequence_number))
        db.commit()
        db.refresh(gen)
    return _serialize_job(gen)


@router.delete("/jobs/{job_id}/chunks/{chunk_id}", response_model=JobResponse, tags=["jobs"])
def delete_chunk(
    job_id: str,
    chunk_id: str,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> JobResponse:
    gen = db.query(Generation).filter(Generation.id == job_id).first()
    if gen is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    if len(gen.chunks) <= 1:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete the last remaining chunk. Delete the generation instead.",
        )
    chunk = next((c for c in gen.chunks if c.id == chunk_id), None)
    if chunk is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Chunk not found in this job.")

    if chunk.output_audio_path:
        try:
            chunk_path = safe_resolve_under(settings.resolved_storage_dir, chunk.output_audio_path)
            chunk_path.unlink(missing_ok=True)
        except HTTPException:
            pass

    db.delete(chunk)
    db.flush()
    remaining = sorted(
        db.query(GenerationChunk).filter(GenerationChunk.generation_id == gen.id).all(),
        key=lambda c: c.sequence_number,
    )
    for idx, ch in enumerate(remaining, start=1):
        ch.sequence_number = idx

    completed_count = sum(1 for c in remaining if c.status == "completed" and c.output_audio_path)
    gen.progress = round(completed_count / max(1, len(remaining)), 3)
    gen.normalized_text = "\n\n".join(c.input_text for c in remaining)
    db.commit()
    db.refresh(gen)
    return _serialize_job(gen)


@router.post("/jobs/{job_id}/chunks/reorder", response_model=JobResponse, tags=["jobs"])
def reorder_chunks(
    job_id: str,
    payload: ChunkReorderRequest,
    db: Session = Depends(get_db),
) -> JobResponse:
    gen = db.query(Generation).filter(Generation.id == job_id).first()
    if gen is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")

    existing = {c.id: c for c in gen.chunks}
    if len(payload.chunk_ids) != len(existing) or set(payload.chunk_ids) != set(existing.keys()):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="chunk_ids must contain every chunk ID of this job exactly once.",
        )

    for idx, cid in enumerate(payload.chunk_ids, start=1):
        existing[cid].sequence_number = idx
    gen.normalized_text = "\n\n".join(existing[cid].input_text for cid in payload.chunk_ids)
    db.commit()
    db.refresh(gen)
    return _serialize_job(gen)


@router.post("/jobs/{job_id}/merge", response_model=JobResponse, tags=["jobs"])
def merge_job_chunks(
    job_id: str,
    payload: JobMergeRequest | None = None,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    audio: AudioService = Depends(get_audio_service),
) -> JobResponse:
    gen = db.query(Generation).filter(Generation.id == job_id).first()
    if gen is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Job not found.")
    chunks = sorted(gen.chunks, key=lambda c: c.sequence_number)
    if not chunks:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="This job has no chunks to merge.")

    incomplete = [c.sequence_number for c in chunks if c.status != "completed" or not c.output_audio_path]
    if incomplete:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Cannot merge yet; chunk(s) {incomplete} are not completed. Regenerate or delete them first.",
        )

    req = payload or JobMergeRequest(output_format="mp3" if gen.output_format == "mp3" else "wav")
    chunk_paths: list[Path] = []
    for ch in chunks:
        path = safe_resolve_under(settings.resolved_storage_dir, ch.output_audio_path)  # type: ignore[arg-type]
        if not path.is_file():
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail=f"Audio file for chunk #{ch.sequence_number} is missing on disk. Regenerate it first.",
            )
        chunk_paths.append(path)

    gen_dir = settings.outputs_dir / gen.id
    gen_dir.mkdir(parents=True, exist_ok=True)
    ext = "mp3" if req.output_format == "mp3" else "wav"
    final_path = gen_dir / f"final.{ext}"

    try:
        probe = audio.merge_audio_files(
            chunk_paths,
            final_path,
            output_format=ext,
            silence_ms=req.silence_ms,
            normalize_loudness=req.normalize_loudness,
        )
    except AudioProcessingError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    gen.output_audio_path = to_relative_key(settings.resolved_storage_dir, final_path)
    gen.output_format = ext
    gen.duration = probe.duration_sec
    gen.progress = 1.0
    gen.status = "completed"
    gen.error_message = None
    db.commit()
    db.refresh(gen)
    return _serialize_job(gen)


@router.get("/projects", response_model=list[ProjectResponse], tags=["projects"])
def list_projects(db: Session = Depends(get_db)) -> list[ProjectResponse]:
    rows = db.query(Project).order_by(Project.updated_at.desc()).all()
    return [
        ProjectResponse(
            id=p.id,
            title=p.title,
            original_script=p.original_script,
            language=p.language,
            status=p.status,
            generation_count=len(p.generations),
            created_at=p.created_at,
            updated_at=p.updated_at,
        )
        for p in rows
    ]


@router.post("/projects", response_model=ProjectResponse, status_code=status.HTTP_201_CREATED, tags=["projects"])
def create_project(payload: ProjectCreateRequest, db: Session = Depends(get_db)) -> ProjectResponse:
    proj = Project(
        title=payload.title.strip(),
        original_script=payload.original_script,
        language=payload.language,
        status=payload.status,
    )
    db.add(proj)
    db.commit()
    db.refresh(proj)
    return ProjectResponse(
        id=proj.id,
        title=proj.title,
        original_script=proj.original_script,
        language=proj.language,
        status=proj.status,
        generation_count=0,
        created_at=proj.created_at,
        updated_at=proj.updated_at,
    )


@router.get("/projects/{project_id}", response_model=ProjectDetailResponse, tags=["projects"])
def get_project(project_id: str, db: Session = Depends(get_db)) -> ProjectDetailResponse:
    proj = db.query(Project).filter(Project.id == project_id).first()
    if proj is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    return ProjectDetailResponse(
        id=proj.id,
        title=proj.title,
        original_script=proj.original_script,
        language=proj.language,
        status=proj.status,
        generation_count=len(proj.generations),
        created_at=proj.created_at,
        updated_at=proj.updated_at,
        generations=[_serialize_job(g) for g in proj.generations],
    )


@router.patch("/projects/{project_id}", response_model=ProjectResponse, tags=["projects"])
def update_project(
    project_id: str,
    payload: ProjectUpdateRequest,
    db: Session = Depends(get_db),
) -> ProjectResponse:
    proj = db.query(Project).filter(Project.id == project_id).first()
    if proj is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    if payload.title is not None:
        proj.title = payload.title.strip()
    if payload.original_script is not None:
        proj.original_script = payload.original_script
    if payload.language is not None:
        proj.language = payload.language
    if payload.status is not None:
        proj.status = payload.status
    db.commit()
    db.refresh(proj)
    return ProjectResponse(
        id=proj.id,
        title=proj.title,
        original_script=proj.original_script,
        language=proj.language,
        status=proj.status,
        generation_count=len(proj.generations),
        created_at=proj.created_at,
        updated_at=proj.updated_at,
    )


@router.delete("/projects/{project_id}", status_code=status.HTTP_200_OK, tags=["projects"])
def delete_project(project_id: str, db: Session = Depends(get_db)) -> dict[str, str]:
    proj = db.query(Project).filter(Project.id == project_id).first()
    if proj is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Project not found.")
    db.delete(proj)
    db.commit()
    return {"deleted": project_id}


def _resolve_audio_record(db: Session, settings: Settings, audio_id: str) -> tuple[Path, str, str]:
    """Resolve an audio_id (Generation, GenerationChunk, or MediaAsset) to (path, mime, filename)."""
    gen = db.query(Generation).filter(Generation.id == audio_id).first()
    if gen and gen.output_audio_path:
        path = safe_resolve_under(settings.resolved_storage_dir, gen.output_audio_path)
        ext = path.suffix.lower()
        mime = "audio/mpeg" if ext == ".mp3" else "audio/wav"
        return path, mime, f"generation_{gen.id[:8]}{ext}"

    chunk = db.query(GenerationChunk).filter(GenerationChunk.id == audio_id).first()
    if chunk and chunk.output_audio_path:
        path = safe_resolve_under(settings.resolved_storage_dir, chunk.output_audio_path)
        ext = path.suffix.lower()
        mime = "audio/mpeg" if ext == ".mp3" else "audio/wav"
        return path, mime, f"chunk_{chunk.sequence_number:04d}{ext}"

    asset = db.query(MediaAsset).filter(MediaAsset.id == audio_id).first()
    if asset and asset.storage_path:
        path = safe_resolve_under(settings.resolved_storage_dir, asset.storage_path)
        return path, asset.mime_type, sanitize_filename(asset.filename, f"audio_{asset.id[:8]}.wav")

    raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Audio record not found.")


@router.post("/audio/merge", response_model=MediaAssetResponse, status_code=status.HTTP_201_CREATED, tags=["audio"])
def merge_audio(
    payload: AudioMergeRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    audio: AudioService = Depends(get_audio_service),
) -> MediaAssetResponse:
    input_paths: list[Path] = []
    for audio_id in payload.audio_ids:
        path, _mime, _name = _resolve_audio_record(db, settings, audio_id)
        if not path.is_file():
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Audio file missing for ID '{audio_id}'.")
        input_paths.append(path)

    asset_id = str(uuid.uuid4())
    ext = "mp3" if payload.output_format == "mp3" else "wav"
    display_name = sanitize_filename(payload.title or f"merged_{asset_id[:8]}", f"merged_{asset_id[:8]}")
    if not display_name.lower().endswith(f".{ext}"):
        display_name = f"{display_name}.{ext}"
    output_path = settings.outputs_dir / "merged" / f"{asset_id}.{ext}"

    try:
        probe = audio.merge_audio_files(
            input_paths,
            output_path,
            output_format=ext,
            silence_ms=payload.silence_ms,
            normalize_loudness=payload.normalize_loudness,
        )
    except AudioProcessingError as exc:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc

    mime = "audio/mpeg" if ext == "mp3" else "audio/wav"
    asset = MediaAsset(
        id=asset_id,
        asset_type="merged",
        filename=display_name,
        storage_path=to_relative_key(settings.resolved_storage_dir, output_path),
        mime_type=mime,
        duration=probe.duration_sec,
        project_id=payload.project_id,
    )
    db.add(asset)
    db.commit()
    db.refresh(asset)

    return MediaAssetResponse(
        id=asset.id,
        asset_type=asset.asset_type,
        filename=asset.filename,
        mime_type=asset.mime_type,
        duration=asset.duration,
        download_url=f"/api/audio/{asset.id}/download",
        project_id=asset.project_id,
        created_at=asset.created_at,
    )


@router.get("/audio/{audio_id}/download", tags=["audio"])
def download_audio(
    audio_id: str,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> FileResponse:
    path, mime, filename = _resolve_audio_record(db, settings, audio_id)
    if not path.is_file():
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Audio file not found on disk.")
    return FileResponse(path, media_type=mime, filename=filename)


@router.post("/dubbing/extract-audio", response_model=MediaAssetResponse, status_code=status.HTTP_201_CREATED, tags=["dubbing"])
async def extract_dubbing_audio(
    file: UploadFile = File(...),
    project_id: str | None = Form(None),
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
    audio: AudioService = Depends(get_audio_service),
) -> MediaAssetResponse:
    raw_bytes = await file.read(settings.max_video_upload_bytes + 1)
    ext = validate_upload_bytes(
        filename=file.filename,
        content_type=file.content_type,
        data=raw_bytes,
        max_bytes=settings.max_video_upload_bytes,
        allow_video=True,
    )

    asset_id = str(uuid.uuid4())
    stem = sanitize_filename(Path(file.filename or "media").stem, "media")
    dub_dir = settings.projects_dir / "dubbing"
    dub_dir.mkdir(parents=True, exist_ok=True)
    raw_path = dub_dir / f"{asset_id}_src{ext}"
    wav_path = dub_dir / f"{asset_id}_extracted.wav"
    raw_path.write_bytes(raw_bytes)

    try:
        probe = audio.extract_audio_for_dubbing(raw_path, wav_path)
    except AudioProcessingError as exc:
        wav_path.unlink(missing_ok=True)
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    finally:
        raw_path.unlink(missing_ok=True)

    asset = MediaAsset(
        id=asset_id,
        asset_type="dubbing_extracted",
        filename=f"{stem}_extracted.wav",
        storage_path=to_relative_key(settings.resolved_storage_dir, wav_path),
        mime_type="audio/wav",
        duration=probe.duration_sec,
        project_id=project_id,
    )
    db.add(asset)
    db.commit()
    db.refresh(asset)

    return MediaAssetResponse(
        id=asset.id,
        asset_type=asset.asset_type,
        filename=asset.filename,
        mime_type=asset.mime_type,
        duration=asset.duration,
        download_url=f"/api/audio/{asset.id}/download",
        project_id=asset.project_id,
        created_at=asset.created_at,
    )


@router.get("/settings", response_model=UserSettingsResponse, tags=["settings"])
def get_user_settings(
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> UserSettingsResponse:
    row = _get_or_create_settings(db, settings)
    return UserSettingsResponse(
        id=row.id,
        preferred_language=row.preferred_language,  # type: ignore[arg-type]
        default_voice_id=row.default_voice_id,
        default_model=row.default_model,
        default_speed=row.default_speed,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


@router.put("/settings", response_model=UserSettingsResponse, tags=["settings"])
def update_user_settings(
    payload: UserSettingsUpdateRequest,
    db: Session = Depends(get_db),
    settings: Settings = Depends(get_app_settings),
) -> UserSettingsResponse:
    row = _get_or_create_settings(db, settings)
    if payload.preferred_language is not None:
        row.preferred_language = payload.preferred_language
    if payload.default_voice_id is not None:
        row.default_voice_id = payload.default_voice_id
    if payload.default_model is not None:
        row.default_model = payload.default_model
    if payload.default_speed is not None:
        row.default_speed = payload.default_speed
    db.commit()
    db.refresh(row)
    return UserSettingsResponse(
        id=row.id,
        preferred_language=row.preferred_language,  # type: ignore[arg-type]
        default_voice_id=row.default_voice_id,
        default_model=row.default_model,
        default_speed=row.default_speed,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )
