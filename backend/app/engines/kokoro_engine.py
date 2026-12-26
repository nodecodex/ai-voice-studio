"""Kokoro v1.0 ONNX lightweight CPU-friendly TTS engine adapter (Apache 2.0 / MIT)."""

from __future__ import annotations

import importlib.util
import logging
import re
import threading
from pathlib import Path
from typing import Any

import numpy as np
import soundfile as sf

from app.core.config import Settings
from app.core.hardware import HardwareReport
from app.engines.base import (
    SPEAKING_STYLE_PROFILES,
    BuiltinVoiceSpec,
    EngineStatus,
    EngineUnavailableError,
    ModelCapabilities,
    SynthesisRequest,
    SynthesisResult,
    TTSEngineAdapter,
)

logger = logging.getLogger(__name__)

# Curated Kokoro v1.0 voices for Hindi and English (all verified in hexgrad/Kokoro-82M v1.0).
KOKORO_VOICES: list[BuiltinVoiceSpec] = [
    BuiltinVoiceSpec("hf_alpha", "Ananya (Hindi Female)", "hi", "female", "Clear standard Hindi female narration voice (Kokoro v1.0)."),
    BuiltinVoiceSpec("hf_beta", "Kavya (Hindi Female)", "hi", "female", "Warm Hindi female storytelling voice (Kokoro v1.0)."),
    BuiltinVoiceSpec("hm_omega", "Aarav (Hindi Male)", "hi", "male", "Balanced Hindi male narration voice (Kokoro v1.0)."),
    BuiltinVoiceSpec("hm_psi", "Rohan (Hindi Male)", "hi", "male", "Deep Hindi male documentary voice (Kokoro v1.0)."),
    BuiltinVoiceSpec("af_heart", "Heart (US English Female)", "en", "female", "Natural American English female flagship voice."),
    BuiltinVoiceSpec("af_bella", "Bella (US English Female)", "en", "female", "Expressive American English female voice."),
    BuiltinVoiceSpec("af_sarah", "Sarah (US English Female)", "en", "female", "Professional American English female narration voice."),
    BuiltinVoiceSpec("am_adam", "Adam (US English Male)", "en", "male", "Warm American English male narration voice."),
    BuiltinVoiceSpec("am_michael", "Michael (US English Male)", "en", "male", "Clear American English male voice."),
    BuiltinVoiceSpec("bf_emma", "Emma (UK English Female)", "en", "female", "Crisp British English female voice."),
    BuiltinVoiceSpec("bm_george", "George (UK English Male)", "en", "male", "Classic British English male narrator voice."),
]

KOKORO_MODEL_CANDIDATES = (
    "kokoro-v1.0.onnx",
    "kokoro-v1.0.fp16.onnx",
    "kokoro-v1.0.int8.onnx",
)


class KokoroEngineAdapter(TTSEngineAdapter):
    model_id = "kokoro-v1.0-onnx"
    display_name = "Kokoro v1.0 ONNX (82M)"
    version = "1.0.0"
    license_name = "Apache-2.0 (weights) / MIT (kokoro-onnx)"
    repository = "https://github.com/thewh1teagle/kokoro-onnx"
    capabilities = ModelCapabilities(
        supports_voice_cloning=False,
        supports_emotion_exaggeration=False,
        supports_voice_similarity=False,
        supports_speed_control=True,
        supports_native_styles=False,
        supported_languages=["hi", "en", "hinglish"],
        supported_output_formats=["wav", "mp3"],
        notes=(
            "Fast CPU-first ONNX engine (~337 MB FP32 weights). Does NOT support voice cloning or "
            "native emotion exaggeration; style presets map conservatively to speed and inter-chunk pauses. "
            "Hinglish works best when Devanagari and English segments are split or transliterated."
        ),
    )

    def __init__(self, settings: Settings) -> None:
        self._settings = settings
        self._lock = threading.RLock()
        self._kokoro: Any = None
        self._loaded_model_path: Path | None = None

    @property
    def _model_dir(self) -> Path:
        return self._settings.resolved_models_dir / "kokoro"

    def _find_model_file(self) -> Path | None:
        for candidate in KOKORO_MODEL_CANDIDATES:
            path = self._model_dir / candidate
            if path.is_file() and path.stat().st_size > 1_000_000:
                return path
        return None

    def _voices_file(self) -> Path:
        return self._model_dir / "voices-v1.0.bin"

    def _is_package_installed(self) -> bool:
        return (
            importlib.util.find_spec("kokoro_onnx") is not None
            and importlib.util.find_spec("onnxruntime") is not None
            and importlib.util.find_spec("espeakng_loader") is not None
        )

    def get_status(self, hardware: HardwareReport | None = None) -> EngineStatus:
        pkg_ok = self._is_package_installed()
        model_file = self._find_model_file()
        voices_file = self._voices_file()
        voices_ok = voices_file.is_file() and voices_file.stat().st_size > 1_000_000
        weights_ok = model_file is not None and voices_ok

        missing: list[str] = []
        if not pkg_ok:
            missing.append("Python packages: backend/requirements-kokoro.txt (kokoro-onnx, espeakng-loader, onnxruntime)")
        if model_file is None:
            missing.append("Model weights: kokoro/kokoro-v1.0.onnx (~310 MB FP32, or fp16 169 MB / int8 88 MB)")
        if not voices_ok:
            missing.append("Voice embeddings: kokoro/voices-v1.0.bin (~27 MB)")

        warnings: list[str] = []
        if hardware and hardware.ram_available_gb < 1.0:
            warnings.append("Very low free RAM (<1 GB); close apps before loading Kokoro ONNX.")

        return EngineStatus(
            id=self.model_id,
            name=self.display_name,
            version=self.version,
            license=self.license_name,
            repository=self.repository,
            runtime="onnxruntime (CPU)",
            package_installed=pkg_ok,
            weights_downloaded=weights_ok,
            is_loaded=self._kokoro is not None,
            ready=pkg_ok and weights_ok,
            approximate_download_mb=337,
            approximate_disk_mb=580,
            min_ram_gb=1.5,
            min_vram_gb=0.0,
            recommended_for_host=True,
            missing_items=missing,
            warnings=warnings,
            capabilities=self.capabilities,
        )

    def list_builtin_voices(self) -> list[BuiltinVoiceSpec]:
        return list(KOKORO_VOICES)

    def load(self) -> None:
        with self._lock:
            if self._kokoro is not None:
                return
            status = self.get_status()
            if not status.ready:
                raise EngineUnavailableError(
                    "Kokoro v1.0 ONNX is not ready yet. Install packages and download weights (~337 MB total).",
                    missing_items=status.missing_items,
                )
            from kokoro_onnx import Kokoro  # type: ignore

            model_path = self._find_model_file()
            assert model_path is not None
            voices_path = self._voices_file()
            logger.info("Loading Kokoro ONNX model", extra={"model_id": self.model_id, "file": model_path.name})
            self._kokoro = Kokoro(str(model_path), str(voices_path))
            self._loaded_model_path = model_path

    def _resolve_lang_code(self, language: str, voice_id: str) -> str:
        if language == "hi":
            return "hi"
        if language == "en":
            return "en-gb" if voice_id.startswith("b") else "en-us"
        if voice_id.startswith("h"):
            return "hi"
        return "en-gb" if voice_id.startswith("b") else "en-us"

    @staticmethod
    def _split_script_runs(text: str, default_lang: str, english_lang: str) -> list[tuple[str, str]]:
        """Split mixed Devanagari/Latin text into single-script runs so espeak-ng never speaks '(en)'/'(hi)' tags."""
        dev_re = re.compile(r"[\u0900-\u097F]")
        lat_re = re.compile(r"[A-Za-z]")
        tokens = text.split()
        if not tokens:
            return []

        def token_lang(tok: str) -> str | None:
            has_dev = bool(dev_re.search(tok))
            has_lat = bool(lat_re.search(tok))
            if has_dev and not has_lat:
                return "hi"
            if has_lat and not has_dev:
                return english_lang
            return None

        runs: list[tuple[str, str]] = []
        current_tokens: list[str] = []
        current_lang: str | None = None
        for tok in tokens:
            t_lang = token_lang(tok)
            if t_lang is None:
                # Attach punctuation/numbers to current run (or buffer until next language token)
                current_tokens.append(tok)
                continue
            if current_lang is None:
                current_lang = t_lang
                current_tokens.append(tok)
            elif t_lang == current_lang:
                current_tokens.append(tok)
            else:
                runs.append((" ".join(current_tokens), current_lang))
                current_tokens = [tok]
                current_lang = t_lang
        if current_tokens:
            runs.append((" ".join(current_tokens), current_lang or default_lang))
        return runs

    def synthesize(self, request: SynthesisRequest) -> SynthesisResult:
        if request.reference_audio_path is not None:
            raise ValueError("Kokoro v1.0 ONNX does not support custom voice reference cloning.")

        self.load()
        assert self._kokoro is not None

        style_profile = SPEAKING_STYLE_PROFILES.get(request.style, SPEAKING_STYLE_PROFILES["natural"])
        effective_speed = max(0.5, min(2.0, request.speed * float(style_profile["speed_mult"])))
        default_lang = self._resolve_lang_code(request.language, request.voice_id)
        english_lang = "en-gb" if request.voice_id.startswith("b") else "en-us"

        warnings: list[str] = []
        if request.exaggeration is not None or request.similarity is not None:
            warnings.append("Kokoro ONNX ignores emotion exaggeration and similarity sliders (unsupported by model).")
        if request.style != "natural":
            warnings.append(
                f"Style '{request.style}' is approximated via speed ({effective_speed:.2f}x) and pause cadence on Kokoro."
            )

        runs = self._split_script_runs(request.text, default_lang=default_lang, english_lang=english_lang)
        # Only use multi-run synthesis when multiple scripts actually appear (avoids speaking espeak '(en)'/'(hi)' markers).
        has_mixed_scripts = len({lang for _txt, lang in runs}) > 1
        if not has_mixed_scripts:
            runs = [(request.text, runs[0][1] if runs else default_lang)]
        else:
            warnings.append(
                "Mixed Devanagari/Latin text was synthesized in script-matched segments to prevent spoken language-switch tags."
            )

        audio_parts: list[np.ndarray] = []
        sample_rate = 24000
        with self._lock:
            for idx, (seg_text, seg_lang) in enumerate(runs):
                if not seg_text.strip():
                    continue
                seg_samples, seg_sr = self._kokoro.create(
                    seg_text,
                    voice=request.voice_id,
                    speed=effective_speed,
                    lang=seg_lang,
                )
                sample_rate = int(seg_sr)
                seg_arr = np.asarray(seg_samples, dtype=np.float32)
                if idx > 0 and len(audio_parts) > 0:
                    # Short 40ms natural micro-pause between script switches
                    gap = np.zeros(int(sample_rate * 0.04), dtype=np.float32)
                    audio_parts.append(gap)
                audio_parts.append(seg_arr)

        if not audio_parts:
            raise RuntimeError("No audio samples were generated for the input text.")

        samples = np.concatenate(audio_parts) if len(audio_parts) > 1 else audio_parts[0]
        peak = float(np.max(np.abs(samples))) if len(samples) else 0.0
        if peak > 0.95:
            samples = samples * (0.92 / peak)
        request.output_wav_path.parent.mkdir(parents=True, exist_ok=True)
        sf.write(str(request.output_wav_path), samples, int(sample_rate), subtype="PCM_16")
        duration = float(len(samples)) / float(sample_rate) if sample_rate else 0.0
        return SynthesisResult(
            output_wav_path=request.output_wav_path,
            sample_rate=int(sample_rate),
            duration_sec=round(duration, 3),
            warnings=warnings,
        )

    def unload(self) -> None:
        with self._lock:
            self._kokoro = None
            self._loaded_model_path = None
