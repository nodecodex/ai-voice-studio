"""faster-whisper local STT adapter with safe CPU/CUDA fallback and Hinglish vocabulary biasing."""

from __future__ import annotations

import importlib.util
import logging
import os
import threading
import time
from pathlib import Path
from typing import Any

import numpy as np

from app.core.config import Settings
from app.stt.base import (
    STT_MODEL_CATALOG,
    STTEngineAdapter,
    STTModelStatus,
    STTModelUnavailableError,
    TranscriptSegment,
    TranscriptionResult,
)
from app.stt.hinglish import devanagari_to_hinglish

logger = logging.getLogger(__name__)


class FasterWhisperAdapter(STTEngineAdapter):
    """Thread-safe singleton loader for CTranslate2 faster-whisper models.

    Never auto-downloads models; checks MODELS_DIR/whisper/<model_id> for real weights.
    """

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._lock = threading.RLock()
        self._model: Any = None
        self._loaded_model_id: str | None = None
        self._device_used: str | None = None
        self._compute_type: str | None = None

    def _model_dir(self, model_id: str) -> Path:
        return self._settings.resolved_models_dir / "whisper" / model_id

    @staticmethod
    def _is_package_installed() -> bool:
        return (
            importlib.util.find_spec("faster_whisper") is not None
            and importlib.util.find_spec("ctranslate2") is not None
        )

    def _weights_present(self, model_id: str) -> bool:
        d = self._model_dir(model_id)
        if not d.is_dir():
            return False
        model_bin = d / "model.bin"
        config_json = d / "config.json"
        return model_bin.is_file() and model_bin.stat().st_size > 10_000_000 and config_json.is_file()

    def list_statuses(
        self,
        ram_available_gb: float | None = None,
        vram_total_mb: int | None = None,
    ) -> list[STTModelStatus]:
        pkg_ok = self._is_package_installed()
        items: list[STTModelStatus] = []
        for spec in STT_MODEL_CATALOG.values():
            weights_ok = self._weights_present(spec.id)
            missing: list[str] = []
            if not pkg_ok:
                missing.append("Python packages: backend/requirements-stt.txt (faster-whisper, sounddevice)")
            if not weights_ok:
                missing.append(
                    f"Model weights: whisper/{spec.id}/ (~{spec.approximate_download_mb} MB) "
                    f"— run: python scripts/download_whisper.py --model {spec.id}"
                )

            warnings: list[str] = []
            if ram_available_gb is not None and (spec.estimated_ram_mb_cpu / 1024.0) > ram_available_gb:
                warnings.append(
                    f"Needs ~{spec.estimated_ram_mb_cpu / 1024.0:.1f} GB RAM; currently only {ram_available_gb:.2f} GB free."
                )
            if vram_total_mb is not None and spec.min_vram_gb * 1024 > vram_total_mb:
                warnings.append(
                    f"Exceeds GPU VRAM ({vram_total_mb} MB); will run on CPU int8 fallback (slower)."
                )

            loaded = self._loaded_model_id == spec.id and self._model is not None
            items.append(
                STTModelStatus(
                    id=spec.id,
                    display_name=spec.display_name,
                    repository=spec.repository,
                    package_installed=pkg_ok,
                    weights_downloaded=weights_ok,
                    is_loaded=loaded,
                    ready=pkg_ok and weights_ok,
                    device_active=self._device_used if loaded else None,
                    approximate_download_mb=spec.approximate_download_mb,
                    estimated_ram_mb_cpu=spec.estimated_ram_mb_cpu,
                    min_vram_gb=spec.min_vram_gb,
                    hindi_quality=spec.hindi_quality,
                    hinglish_quality=spec.hinglish_quality,
                    speed_rating=spec.speed_rating,
                    recommended_for_low_ram=spec.recommended_for_low_ram,
                    notes=spec.notes,
                    missing_items=missing,
                    warnings=warnings,
                )
            )
        return items

    def _choose_device_candidates(self) -> list[tuple[str, str]]:
        pref = self._settings.stt_device
        if pref == "cpu":
            return [("cpu", self._settings.stt_compute_type or "int8")]
        if pref == "cuda":
            return [("cuda", "int8_float16"), ("cpu", "int8")]
        # auto: try CUDA only if CTranslate2 reports a CUDA device AND cuBLAS DLL loads cleanly;
        # always fall back cleanly to CPU int8 so missing CUDA Toolkit DLLs never break offline STT.
        try:
            import ctranslate2  # type: ignore

            if ctranslate2.get_cuda_device_count() > 0:
                import ctypes
                import sys

                cublas_ok = True
                if sys.platform == "win32":
                    try:
                        ctypes.WinDLL("cublas64_12.dll")
                    except OSError:
                        cublas_ok = False
                if cublas_ok:
                    return [("cuda", "int8_float16"), ("cpu", "int8")]
        except Exception:
            pass
        return [("cpu", "int8")]

    def load_model(self, model_id: str) -> None:
        if model_id not in STT_MODEL_CATALOG:
            raise STTModelUnavailableError(
                f"Unknown STT model '{model_id}'. Choose one of: {', '.join(STT_MODEL_CATALOG.keys())}."
            )
        with self._lock:
            if self._model is not None and self._loaded_model_id == model_id:
                return
            if not self._is_package_installed():
                raise STTModelUnavailableError(
                    "faster-whisper is not installed yet.",
                    missing_items=["backend/requirements-stt.txt"],
                )
            if not self._weights_present(model_id):
                spec = STT_MODEL_CATALOG[model_id]
                raise STTModelUnavailableError(
                    f"Whisper model '{model_id}' (~{spec.approximate_download_mb} MB) is not downloaded yet. "
                    "No mock transcription was returned.",
                    missing_items=[f"python scripts/download_whisper.py --model {model_id}"],
                )

            # Free previously loaded model before loading a new one (protects low-RAM machines)
            self._model = None
            self._loaded_model_id = None

            from faster_whisper import WhisperModel  # type: ignore

            model_path = str(self._model_dir(model_id))
            cpu_threads = min(8, max(4, (os.cpu_count() or 4) // 2))
            last_err: Exception | None = None
            for device, compute_type in self._choose_device_candidates():
                try:
                    t0 = time.perf_counter()
                    logger.info(
                        "Loading faster-whisper model",
                        extra={"model_id": model_id, "device": device, "compute_type": compute_type, "cpu_threads": cpu_threads},
                    )
                    kwargs: dict[str, Any] = {
                        "device": device,
                        "compute_type": compute_type,
                        "local_files_only": True,
                    }
                    if device == "cpu":
                        kwargs["cpu_threads"] = cpu_threads
                    self._model = WhisperModel(model_path, **kwargs)
                    self._loaded_model_id = model_id
                    self._device_used = device
                    self._compute_type = compute_type
                    logger.info(
                        "faster-whisper model loaded",
                        extra={"model_id": model_id, "elapsed_ms": round((time.perf_counter() - t0) * 1000, 1)},
                    )
                    return
                except Exception as exc:
                    last_err = exc
                    logger.warning(
                        "Failed to initialize faster-whisper backend; trying fallback",
                        extra={"device": device, "compute_type": compute_type, "error": str(exc)},
                    )

            raise STTModelUnavailableError(f"Failed to load Whisper model '{model_id}': {last_err}")

    @staticmethod
    def _build_initial_prompt(language: str, custom_vocabulary: list[str] | None) -> str | None:
        # Never embed prose templates like "English words like ..." because Whisper small
        # can leak prompt prose directly into transcripts. Pass only clean vocab tokens.
        if not custom_vocabulary:
            return None
        clean_vocab = [w.strip() for w in custom_vocabulary if w.strip()][:25]
        if not clean_vocab:
            return None
        if language == "hi":
            return " ".join(clean_vocab)
        return ", ".join(clean_vocab)

    def _detect_hi_or_en(self, audio_input: Any, *, mode: str) -> tuple[str, float]:
        """Classify spoken audio strictly between 'en' and 'hi' (folding 'ur' into 'hi').

        Prevents Whisper auto-detect from drifting into Urdu (ur), Spanish (es), Arabic, etc.
        """
        assert self._model is not None
        probe_audio = audio_input
        if isinstance(audio_input, (Path, str)):
            try:
                from faster_whisper.audio import decode_audio  # type: ignore

                probe_audio = decode_audio(str(audio_input), sampling_rate=16000)
            except Exception as exc:
                logger.warning("Failed decoding audio for language detection", extra={"error": str(exc)})
                return ("hi", 0.5)
        try:
            _lang, _prob, all_probs = self._model.detect_language(probe_audio)
            scores = {code: float(p) for code, p in all_probs}
        except Exception as exc:
            logger.warning("Language detection failed; defaulting to hi", extra={"error": str(exc)})
            return ("hi", 0.5)

        en_score = scores.get("en", 0.0)
        hi_score = scores.get("hi", 0.0) + scores.get("ur", 0.0)

        if mode == "hinglish":
            # Keep clearly pure English utterances in English while decoding Hindi/mixed with 'hi'
            # so Urdu/Spanish drift and English auto-translation of Hindi cannot occur.
            if en_score >= 0.85 and hi_score < 0.12:
                return ("en", en_score)
            return ("hi", hi_score)

        # mode == "auto": English -> English; Hindi/Hinglish/Urdu-confused -> Hindi->Hinglish
        if en_score >= 0.55 and en_score >= hi_score:
            return ("en", en_score)
        return ("hi", hi_score)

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
        self.load_model(model_id)
        assert self._model is not None

        audio_input: Any = str(audio) if isinstance(audio, Path) else np.asarray(audio, dtype=np.float32)

        t0 = time.perf_counter()
        with self._lock:
            romanize_to_hinglish = False
            detected_prob: float | None = None
            if language == "en":
                lang_arg = "en"
            elif language == "hi":
                lang_arg = "hi"
            elif language == "hinglish":
                lang_arg, detected_prob = self._detect_hi_or_en(audio_input, mode="hinglish")
                romanize_to_hinglish = lang_arg == "hi"
            else:
                # auto: classify strictly between English and Hindi/Hinglish (never Urdu/Spanish)
                lang_arg, detected_prob = self._detect_hi_or_en(audio_input, mode="auto")
                romanize_to_hinglish = lang_arg == "hi"

            initial_prompt = self._build_initial_prompt(lang_arg, custom_vocabulary)

            def _run_once() -> tuple[list[TranscriptSegment], list[str], Any]:
                assert self._model is not None
                beam = 1 if is_partial else (3 if self._device_used == "cpu" else 4)
                # Keep repetition guard on Hindi/Hinglish to prevent 'एएएए...' loops on English words.
                rep_penalty = 1.1 if (lang_arg == "hi" or not is_partial) else 1.0
                no_rep_ngram = 3 if (lang_arg == "hi" or not is_partial) else 0
                segments_iter, info_obj = self._model.transcribe(
                    audio_input,
                    language=lang_arg,
                    task="transcribe",
                    beam_size=beam,
                    best_of=1 if is_partial else beam,
                    temperature=0.0,
                    repetition_penalty=rep_penalty,
                    no_repeat_ngram_size=no_rep_ngram,
                    without_timestamps=True,
                    vad_filter=vad_filter,
                    initial_prompt=initial_prompt,
                    condition_on_previous_text=False,
                )
                segs: list[TranscriptSegment] = []
                parts: list[str] = []
                for seg in segments_iter:
                    seg_text = (seg.text or "").strip()
                    if not seg_text:
                        continue
                    if romanize_to_hinglish:
                        seg_text = devanagari_to_hinglish(seg_text)
                    segs.append(
                        TranscriptSegment(
                            start_sec=round(float(seg.start), 3),
                            end_sec=round(float(seg.end), 3),
                            text=seg_text,
                            avg_logprob=round(float(seg.avg_logprob), 3) if seg.avg_logprob is not None else None,
                            no_speech_prob=round(float(seg.no_speech_prob), 3) if seg.no_speech_prob is not None else None,
                        )
                    )
                    parts.append(seg_text)
                return segs, parts, info_obj

            try:
                parsed_segments, text_parts, info = _run_once()
            except RuntimeError as exc:
                err_lower = str(exc).lower()
                if self._device_used == "cuda" and any(
                    tok in err_lower for tok in ("cublas", "cudnn", "cuda", "dll")
                ):
                    logger.warning(
                        "CUDA STT runtime error; falling back to CPU int8",
                        extra={"model_id": model_id, "error": str(exc)},
                    )
                    from faster_whisper import WhisperModel  # type: ignore

                    self._model = WhisperModel(
                        str(self._model_dir(model_id)),
                        device="cpu",
                        compute_type="int8",
                        local_files_only=True,
                    )
                    self._device_used = "cpu"
                    self._compute_type = "int8"
                    t0 = time.perf_counter()
                    parsed_segments, text_parts, info = _run_once()
                else:
                    raise

        inference_ms = round((time.perf_counter() - t0) * 1000, 1)
        reported_lang = "hinglish" if romanize_to_hinglish else lang_arg
        reported_prob = (
            round(detected_prob, 3)
            if detected_prob is not None
            else (
                round(float(info.language_probability), 3)
                if getattr(info, "language_probability", None) is not None
                else None
            )
        )
        return TranscriptionResult(
            text=" ".join(text_parts).strip(),
            language=reported_lang,
            language_probability=reported_prob,
            duration_sec=round(float(getattr(info, "duration", 0.0) or 0.0), 3),
            inference_ms=inference_ms,
            model_id=model_id,
            device_used=self._device_used or "cpu",
            compute_type=self._compute_type or "int8",
            segments=parsed_segments,
        )

    def get_active_info(self) -> tuple[str | None, str | None, str | None]:
        return (self._loaded_model_id, self._device_used, self._compute_type)

    def unload(self) -> None:
        with self._lock:
            self._model = None
            self._loaded_model_id = None
            self._device_used = None
            self._compute_type = None
