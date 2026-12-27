"""REST API routes for Speech-to-Text (STT) — strictly isolated under /api/stt."""

from __future__ import annotations

import asyncio
import json
import logging
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Literal

import numpy as np
from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile, WebSocket, WebSocketDisconnect, status
from fastapi.responses import PlainTextResponse
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.core.hardware import inspect_hardware
from app.core.security import sanitize_filename, validate_upload_bytes
from app.models.database import get_db
from app.models.db_models import STTSettings, Transcription
from app.stt.audio_capture import MicrophoneError
from app.stt.base import STTModelUnavailableError
from app.stt.formatter import FormatOptions, enhance_transcript
from app.stt.registry import STTRegistry
from app.stt.streaming import StreamingSessionConfig, StreamingSTTOrchestrator

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/stt", tags=["stt"])


def get_stt_registry(request: Request) -> STTRegistry:
    return request.app.state.stt_registry


class STTModelStatusSchema(BaseModel):
    id: str
    display_name: str
    repository: str
    package_installed: bool
    weights_downloaded: bool
    is_loaded: bool
    ready: bool
    device_active: str | None = None
    approximate_download_mb: int
    estimated_ram_mb_cpu: int
    min_vram_gb: float
    hindi_quality: str
    hinglish_quality: str
    speed_rating: str
    recommended_for_low_ram: bool
    notes: str
    missing_items: list[str]
    warnings: list[str]


class AudioInputDeviceSchema(BaseModel):
    index: int
    name: str
    max_input_channels: int
    default_samplerate: float
    is_default: bool


class CaptureSnapshotSchema(BaseModel):
    state: str
    device_index: int | None = None
    device_name: str | None = None
    sample_rate: int
    duration_sec: float
    rms_level: float
    db_level: float
    buffered_samples: int
    dropped_frames: int
    error_message: str | None = None


class CaptureStartRequest(BaseModel):
    device_index: int | None = None
    block_ms: int = Field(default=100, ge=20, le=500)


class STTStatusSchema(BaseModel):
    default_model_id: str
    loaded_model_id: str | None = None
    device_used: str | None = None
    compute_type: str | None = None
    ready_models: list[str]
    capture: CaptureSnapshotSchema


class TranscriptSegmentSchema(BaseModel):
    start_sec: float
    end_sec: float
    text: str
    avg_logprob: float | None = None
    no_speech_prob: float | None = None


class TranscriptionResponseSchema(BaseModel):
    text: str
    language: str | None = None
    language_probability: float | None = None
    duration_sec: float
    inference_ms: float
    model_id: str
    device_used: str
    compute_type: str
    segments: list[TranscriptSegmentSchema]


@router.get("/models", response_model=list[STTModelStatusSchema])
def list_stt_models(request: Request, stt: STTRegistry = Depends(get_stt_registry)) -> list[STTModelStatusSchema]:
    hw = inspect_hardware(request.app.state.settings)
    statuses = stt.engine.list_statuses(
        ram_available_gb=hw.ram_available_gb,
        vram_total_mb=hw.gpu.vram_total_mb if hw.gpu.detected else None,
    )
    return [STTModelStatusSchema(**st.__dict__) for st in statuses]


@router.get("/devices", response_model=list[AudioInputDeviceSchema])
def list_input_devices(stt: STTRegistry = Depends(get_stt_registry)) -> list[AudioInputDeviceSchema]:
    return [AudioInputDeviceSchema(**d.__dict__) for d in stt.capture.list_input_devices()]


@router.get("/status", response_model=STTStatusSchema)
def get_stt_status(request: Request, stt: STTRegistry = Depends(get_stt_registry)) -> STTStatusSchema:
    loaded, device, compute = stt.engine.get_active_info()
    statuses = stt.engine.list_statuses()
    snap = stt.capture.get_snapshot()
    return STTStatusSchema(
        default_model_id=request.app.state.settings.stt_default_model,
        loaded_model_id=loaded,
        device_used=device,
        compute_type=compute,
        ready_models=[s.id for s in statuses if s.ready],
        capture=CaptureSnapshotSchema(**snap.__dict__),
    )


@router.post("/capture/start", response_model=CaptureSnapshotSchema)
def start_capture(
    payload: CaptureStartRequest | None = None,
    stt: STTRegistry = Depends(get_stt_registry),
) -> CaptureSnapshotSchema:
    req = payload or CaptureStartRequest()
    try:
        snap = stt.capture.start(device_index=req.device_index, block_ms=req.block_ms)
    except MicrophoneError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail=str(exc)) from exc
    return CaptureSnapshotSchema(**snap.__dict__)


@router.post("/capture/pause", response_model=CaptureSnapshotSchema)
def pause_capture(stt: STTRegistry = Depends(get_stt_registry)) -> CaptureSnapshotSchema:
    return CaptureSnapshotSchema(**stt.capture.pause().__dict__)


@router.post("/capture/resume", response_model=CaptureSnapshotSchema)
def resume_capture(stt: STTRegistry = Depends(get_stt_registry)) -> CaptureSnapshotSchema:
    return CaptureSnapshotSchema(**stt.capture.resume().__dict__)


@router.post("/capture/stop", response_model=CaptureSnapshotSchema)
def stop_capture(stt: STTRegistry = Depends(get_stt_registry)) -> CaptureSnapshotSchema:
    snap, _audio = stt.capture.stop(clear_buffer=True)
    return CaptureSnapshotSchema(**snap.__dict__)


@router.post("/transcribe", response_model=TranscriptionResponseSchema)
async def transcribe_file(
    file: UploadFile = File(...),
    model_id: str | None = Form(None),
    language: Literal["auto", "hi", "en", "hinglish"] = Form("auto"),
    custom_vocabulary: str = Form(""),
    vad_filter: bool = Form(True),
    request: Request = None,  # type: ignore[assignment]
    stt: STTRegistry = Depends(get_stt_registry),
) -> TranscriptionResponseSchema:
    settings = request.app.state.settings
    raw_bytes = await file.read(settings.max_audio_upload_bytes + 1)
    ext = validate_upload_bytes(
        filename=file.filename,
        content_type=file.content_type,
        data=raw_bytes,
        max_bytes=settings.max_audio_upload_bytes,
        allow_video=False,
    )

    target_model = model_id or settings.stt_default_model
    vocab_list = [w.strip() for w in custom_vocabulary.split(",") if w.strip()]

    with tempfile.NamedTemporaryFile(suffix=ext, delete=False, prefix="avs_stt_") as tmp:
        tmp.write(raw_bytes)
        tmp_path = Path(tmp.name)

    try:
        result = stt.engine.transcribe_audio(
            tmp_path,
            model_id=target_model,
            language=language,
            custom_vocabulary=vocab_list,
            vad_filter=vad_filter,
        )
    except STTModelUnavailableError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"message": str(exc), "missing_items": exc.missing_items},
        ) from exc
    except Exception as exc:
        logger.exception("STT transcription failed", extra={"model_id": target_model})
        raise HTTPException(status_code=status.HTTP_500_INTERNAL_SERVER_ERROR, detail=str(exc)[:300]) from exc
    finally:
        tmp_path.unlink(missing_ok=True)

    return TranscriptionResponseSchema(
        text=result.text,
        language=result.language,
        language_probability=result.language_probability,
        duration_sec=result.duration_sec,
        inference_ms=result.inference_ms,
        model_id=result.model_id,
        device_used=result.device_used,
        compute_type=result.compute_type,
        segments=[TranscriptSegmentSchema(**s.__dict__) for s in result.segments],
    )


@router.websocket("/ws")
async def stt_streaming_websocket(websocket: WebSocket) -> None:
    """Real-time dictation WebSocket supporting server_mic (Windows) and client_pcm (browser) modes."""
    await websocket.accept()
    stt: STTRegistry = websocket.app.state.stt_registry
    settings = websocket.app.state.settings

    orchestrator: StreamingSTTOrchestrator | None = None
    source_mode = "server_mic"
    active = False
    paused = False
    level_task: asyncio.Task | None = None
    stt_task: asyncio.Task | None = None

    async def send_json(payload: dict) -> None:
        try:
            await websocket.send_json(payload)
        except Exception:
            pass

    async def pump_levels() -> None:
        nonlocal active
        try:
            while active:
                await asyncio.sleep(0.06)
                if paused:
                    continue
                snap = stt.capture.get_snapshot()
                if snap.state == "error":
                    await send_json({"type": "error", "message": snap.error_message or "Microphone disconnected."})
                    active = False
                    break
                await send_json(
                    {
                        "type": "level",
                        "rms": snap.rms_level,
                        "db": snap.db_level,
                        "duration_sec": snap.duration_sec,
                        "is_speaking": orchestrator.vad.is_speaking if orchestrator is not None else False,
                    }
                )
        except asyncio.CancelledError:
            return

    async def pump_stt_audio() -> None:
        try:
            while active:
                await asyncio.sleep(0.1)
                if paused or orchestrator is None:
                    continue
                pcm = stt.capture.drain_audio()
                if pcm.size == 0:
                    continue
                emit_partials = pcm.size <= 48000
                events = await asyncio.to_thread(orchestrator.process_chunk, pcm, emit_partials=emit_partials)
                for ev in events:
                    await send_json(ev.__dict__)
        except asyncio.CancelledError:
            return
        except Exception as exc:
            logger.exception("STT mic streaming pump failed")
            await send_json({"type": "error", "message": str(exc)[:300]})

    try:
        while True:
            msg = await websocket.receive()
            if msg.get("type") == "websocket.disconnect":
                break

            if "bytes" in msg and msg["bytes"] is not None:
                if active and not paused and source_mode == "client_pcm" and orchestrator is not None:
                    raw = msg["bytes"]
                    if len(raw) % 4 == 0 and len(raw) > 0:
                        pcm = np.frombuffer(raw, dtype=np.float32).copy()
                        rms = float(np.sqrt(np.mean(np.square(pcm)))) if pcm.size else 0.0
                        events = await asyncio.to_thread(orchestrator.process_chunk, pcm)
                        await send_json(
                            {
                                "type": "level",
                                "rms": round(min(1.0, rms * 4.0), 4),
                                "db": round(max(-60.0, 20.0 * float(np.log10(max(rms, 1e-4)))), 1),
                                "duration_sec": orchestrator.metrics.total_audio_sec,
                                "is_speaking": orchestrator.vad.is_speaking,
                            }
                        )
                        for ev in events:
                            await send_json(ev.__dict__)
                continue

            text_data = msg.get("text")
            if not text_data:
                continue
            try:
                cmd = json.loads(text_data)
            except json.JSONDecodeError:
                await send_json({"type": "error", "message": "Invalid JSON command."})
                continue

            ctype = cmd.get("type")
            if ctype == "start":
                for t in (level_task, stt_task):
                    if t is not None:
                        t.cancel()
                level_task = None
                stt_task = None
                if source_mode == "server_mic":
                    stt.capture.stop(clear_buffer=True)

                model_id = cmd.get("model_id") or settings.stt_default_model
                source_mode = "client_pcm" if cmd.get("source") == "client_pcm" else "server_mic"
                cfg = StreamingSessionConfig(
                    model_id=model_id,
                    language=str(cmd.get("language") or "auto"),
                    custom_vocabulary=list(cmd.get("custom_vocabulary") or []),
                    vad_threshold=float(cmd.get("vad_threshold") or 0.5),
                    silence_ms=int(cmd.get("silence_ms") or 750),
                    partial_interval_ms=int(cmd.get("partial_interval_ms") or 1100),
                )
                try:
                    await asyncio.to_thread(stt.engine.load_model, model_id)
                except STTModelUnavailableError as exc:
                    await send_json({"type": "error", "message": str(exc), "missing_items": exc.missing_items})
                    continue

                orchestrator = StreamingSTTOrchestrator(stt.engine, cfg)
                paused = False
                active = True

                if source_mode == "server_mic":
                    gain = float(cmd.get("mic_sensitivity") or 1.0)
                    try:
                        snap = stt.capture.start(device_index=cmd.get("device_index"), gain=gain)
                    except MicrophoneError as exc:
                        active = False
                        await send_json({"type": "error", "message": str(exc)})
                        continue
                    _, dev_used, compute_used = stt.engine.get_active_info()
                    await send_json(
                        {
                            "type": "state",
                            "state": "listening",
                            "model_id": model_id,
                            "source": source_mode,
                            "device_name": snap.device_name,
                            "device_used": dev_used,
                            "compute_type": compute_used,
                        }
                    )
                    level_task = asyncio.create_task(pump_levels())
                    stt_task = asyncio.create_task(pump_stt_audio())
                else:
                    _, dev_used, compute_used = stt.engine.get_active_info()
                    await send_json(
                        {
                            "type": "state",
                            "state": "listening",
                            "model_id": model_id,
                            "source": source_mode,
                            "device_used": dev_used,
                            "compute_type": compute_used,
                        }
                    )

            elif ctype == "pause" and active:
                paused = True
                if source_mode == "server_mic":
                    stt.capture.pause()
                await send_json({"type": "state", "state": "paused"})

            elif ctype == "resume" and active:
                paused = False
                if source_mode == "server_mic":
                    stt.capture.resume()
                await send_json({"type": "state", "state": "listening"})

            elif ctype == "cancel":
                active = False
                paused = False
                for t in (level_task, stt_task):
                    if t is not None:
                        t.cancel()
                level_task = None
                stt_task = None
                if source_mode == "server_mic":
                    stt.capture.stop(clear_buffer=True)
                orchestrator = None
                await send_json({"type": "state", "state": "idle", "cancelled": True})

            elif ctype == "stop":
                active = False
                paused = False
                for t in (level_task, stt_task):
                    if t is not None:
                        t.cancel()
                level_task = None
                stt_task = None
                await send_json({"type": "state", "state": "processing"})
                tail = np.empty(0, dtype=np.float32)
                if source_mode == "server_mic":
                    _snap, tail = stt.capture.stop(clear_buffer=False)

                if orchestrator is not None:
                    events: list = []
                    if tail.size > 0:
                        events.extend(await asyncio.to_thread(orchestrator.process_chunk, tail, emit_partials=False))
                    events.extend(await asyncio.to_thread(orchestrator.finalize))
                    for ev in events:
                        await send_json(ev.__dict__)
                    await send_json(
                        {
                            "type": "complete",
                            "full_text": orchestrator.committed_text,
                            "segments": [s.__dict__ for s in orchestrator.committed_segments],
                            "metrics": orchestrator.metrics.__dict__,
                        }
                    )
                    orchestrator = None
                await send_json({"type": "state", "state": "completed"})
    except WebSocketDisconnect:
        pass
    finally:
        for t in (level_task, stt_task):
            if t is not None:
                t.cancel()
        if source_mode == "server_mic":
            stt.capture.stop(clear_buffer=True)


# --- Phase 7: Optional Text Enhancement ---


class FormatTextRequest(BaseModel):
    text: str = Field(..., max_length=100000)
    add_punctuation: bool = True
    remove_fillers: bool = False
    grammar_cleanup: bool = False
    format_paragraphs: bool = False
    format_lists: bool = False
    custom_vocabulary: list[str] = Field(default_factory=list)


class FormatTextResponse(BaseModel):
    raw_text: str
    enhanced_text: str
    applied_steps: list[str]


@router.post("/format", response_model=FormatTextResponse)
def format_transcript_text(payload: FormatTextRequest) -> FormatTextResponse:
    res = enhance_transcript(
        payload.text,
        FormatOptions(
            add_punctuation=payload.add_punctuation,
            remove_fillers=payload.remove_fillers,
            grammar_cleanup=payload.grammar_cleanup,
            format_paragraphs=payload.format_paragraphs,
            format_lists=payload.format_lists,
            custom_vocabulary=payload.custom_vocabulary,
        ),
    )
    return FormatTextResponse(
        raw_text=res.raw_text,
        enhanced_text=res.enhanced_text,
        applied_steps=res.applied_steps,
    )


# --- Phase 8: Transcription History CRUD & Export ---


class TranscriptionCreateRequest(BaseModel):
    title: str = Field(default="Untitled Dictation", min_length=1, max_length=200)
    transcript_raw: str = Field(..., max_length=100000)
    transcript_enhanced: str | None = Field(default=None, max_length=100000)
    language: str = "auto"
    model_name: str = "small"
    duration: float = Field(default=0.0, ge=0.0)


class TranscriptionUpdateRequest(BaseModel):
    title: str | None = Field(default=None, min_length=1, max_length=200)
    transcript_raw: str | None = Field(default=None, max_length=100000)
    transcript_enhanced: str | None = Field(default=None, max_length=100000)
    language: str | None = None


class TranscriptionRecordSchema(BaseModel):
    id: str
    title: str
    transcript_raw: str
    transcript_enhanced: str | None = None
    language: str
    model_name: str
    duration: float
    created_at: datetime
    updated_at: datetime


def _serialize_transcription(row: Transcription) -> TranscriptionRecordSchema:
    return TranscriptionRecordSchema(
        id=row.id,
        title=row.title,
        transcript_raw=row.transcript_raw,
        transcript_enhanced=row.transcript_enhanced,
        language=row.language,
        model_name=row.model_name,
        duration=row.duration,
        created_at=row.created_at,
        updated_at=row.updated_at,
    )


@router.get("/transcriptions", response_model=list[TranscriptionRecordSchema])
def list_transcriptions(limit: int = 100, db: Session = Depends(get_db)) -> list[TranscriptionRecordSchema]:
    bounded = max(1, min(limit, 300))
    rows = db.query(Transcription).order_by(Transcription.updated_at.desc()).limit(bounded).all()
    return [_serialize_transcription(r) for r in rows]


@router.post("/transcriptions", response_model=TranscriptionRecordSchema, status_code=status.HTTP_201_CREATED)
def create_transcription(payload: TranscriptionCreateRequest, db: Session = Depends(get_db)) -> TranscriptionRecordSchema:
    row = Transcription(
        title=payload.title.strip(),
        transcript_raw=payload.transcript_raw,
        transcript_enhanced=payload.transcript_enhanced,
        language=payload.language,
        model_name=payload.model_name,
        duration=payload.duration,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return _serialize_transcription(row)


@router.get("/transcriptions/{transcription_id}", response_model=TranscriptionRecordSchema)
def get_transcription(transcription_id: str, db: Session = Depends(get_db)) -> TranscriptionRecordSchema:
    row = db.query(Transcription).filter(Transcription.id == transcription_id).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transcription not found.")
    return _serialize_transcription(row)


@router.patch("/transcriptions/{transcription_id}", response_model=TranscriptionRecordSchema)
def update_transcription(
    transcription_id: str,
    payload: TranscriptionUpdateRequest,
    db: Session = Depends(get_db),
) -> TranscriptionRecordSchema:
    row = db.query(Transcription).filter(Transcription.id == transcription_id).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transcription not found.")
    if payload.title is not None:
        row.title = payload.title.strip()
    if payload.transcript_raw is not None:
        row.transcript_raw = payload.transcript_raw
    if payload.transcript_enhanced is not None:
        row.transcript_enhanced = payload.transcript_enhanced
    if payload.language is not None:
        row.language = payload.language
    db.commit()
    db.refresh(row)
    return _serialize_transcription(row)


@router.delete("/transcriptions/{transcription_id}")
def delete_transcription(transcription_id: str, db: Session = Depends(get_db)) -> dict[str, str]:
    row = db.query(Transcription).filter(Transcription.id == transcription_id).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transcription not found.")
    db.delete(row)
    db.commit()
    return {"deleted": transcription_id}


@router.delete("/transcriptions")
def clear_all_transcriptions(db: Session = Depends(get_db)) -> dict[str, int]:
    count = db.query(Transcription).delete()
    db.commit()
    return {"deleted_count": int(count)}


@router.get("/transcriptions/{transcription_id}/export")
def export_transcription_txt(
    transcription_id: str,
    mode: Literal["raw", "enhanced"] = "raw",
    db: Session = Depends(get_db),
) -> PlainTextResponse:
    row = db.query(Transcription).filter(Transcription.id == transcription_id).first()
    if row is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Transcription not found.")
    content = (row.transcript_enhanced or row.transcript_raw) if mode == "enhanced" else row.transcript_raw
    filename = f"{sanitize_filename(row.title, 'transcription')}.txt"
    return PlainTextResponse(
        content=content,
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# --- Phase 8: Voice Typing Settings ---


class STTSettingsSchema(BaseModel):
    input_device_index: int | None = None
    sample_rate: int = Field(default=16000, ge=8000, le=48000)
    mic_sensitivity: float = Field(default=1.0, ge=0.1, le=3.0)
    model_name: str = "small"
    language: Literal["auto", "hi", "en", "hinglish"] = "hinglish"
    auto_detect: bool = True
    vad_threshold: float = Field(default=0.5, ge=0.1, le=0.95)
    chunk_ms: int = Field(default=100, ge=20, le=500)
    partial_interval_ms: int = Field(default=1100, ge=400, le=5000)
    silence_ms: int = Field(default=750, ge=300, le=4000)
    shortcut: str = Field(default="ctrl+space", min_length=3, max_length=64)
    shortcut_mode: Literal["toggle", "push_to_talk"] = "toggle"
    auto_insert_text: bool = True
    copy_to_clipboard: bool = True
    recording_sounds: bool = False
    overlay_visible: bool = True
    overlay_always_on_top: bool = True
    enhance_enabled: bool = False
    add_punctuation: bool = True
    remove_fillers: bool = False
    grammar_cleanup: bool = False
    format_paragraphs: bool = False
    format_lists: bool = False
    custom_vocabulary: str = "Next.js, Python, FastAPI, SQLite, FFmpeg, VS Code"
    retain_audio: bool = False
    save_history: bool = True


def _get_or_create_stt_settings(db: Session) -> STTSettings:
    row = db.query(STTSettings).filter(STTSettings.id == 1).first()
    if row is None:
        row = STTSettings(id=1)
        db.add(row)
        db.commit()
        db.refresh(row)
    return row


def _serialize_stt_settings(row: STTSettings) -> STTSettingsSchema:
    return STTSettingsSchema(
        input_device_index=row.input_device_index,
        sample_rate=row.sample_rate,
        mic_sensitivity=row.mic_sensitivity,
        model_name=row.model_name,
        language=row.language,  # type: ignore[arg-type]
        auto_detect=row.auto_detect,
        vad_threshold=row.vad_threshold,
        chunk_ms=row.chunk_ms,
        partial_interval_ms=row.partial_interval_ms,
        silence_ms=row.silence_ms,
        shortcut=row.shortcut,
        shortcut_mode=row.shortcut_mode,  # type: ignore[arg-type]
        auto_insert_text=row.auto_insert_text,
        copy_to_clipboard=row.copy_to_clipboard,
        recording_sounds=row.recording_sounds,
        overlay_visible=row.overlay_visible,
        overlay_always_on_top=row.overlay_always_on_top,
        enhance_enabled=row.enhance_enabled,
        add_punctuation=row.add_punctuation,
        remove_fillers=row.remove_fillers,
        grammar_cleanup=row.grammar_cleanup,
        format_paragraphs=row.format_paragraphs,
        format_lists=row.format_lists,
        custom_vocabulary=row.custom_vocabulary,
        retain_audio=row.retain_audio,
        save_history=row.save_history,
    )


@router.get("/settings", response_model=STTSettingsSchema)
def get_stt_settings(db: Session = Depends(get_db)) -> STTSettingsSchema:
    return _serialize_stt_settings(_get_or_create_stt_settings(db))


@router.put("/settings", response_model=STTSettingsSchema)
def update_stt_settings(payload: STTSettingsSchema, db: Session = Depends(get_db)) -> STTSettingsSchema:
    row = _get_or_create_stt_settings(db)
    for field_name, val in payload.model_dump().items():
        setattr(row, field_name, val)
    db.commit()
    db.refresh(row)
    return _serialize_stt_settings(row)
