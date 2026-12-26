"""Chatterbox Multilingual V3 / Hindi adapter (MIT, isolated venv ready)."""

from __future__ import annotations

import logging
import subprocess
from pathlib import Path

from app.core.config import Settings
from app.core.hardware import HardwareReport
from app.engines.base import (
    BuiltinVoiceSpec,
    EngineStatus,
    EngineUnavailableError,
    ModelCapabilities,
    SynthesisRequest,
    SynthesisResult,
    TTSEngineAdapter,
)

logger = logging.getLogger(__name__)

# Required files verified live from ResembleAI/Chatterbox-Multilingual-hi & ResembleAI/chatterbox
CHATTERBOX_HI_REQUIRED_FILES: list[tuple[str, str]] = [
    ("t3_hi.safetensors", "~2,045 MB"),
    ("s3gen_v3.safetensors", "~1,007 MB"),
    ("ve.safetensors", "~5.4 MB"),
    ("grapheme_mtl_merged_expanded_v1.json", "~0.07 MB"),
]

CHATTERBOX_VOICES: list[BuiltinVoiceSpec] = [
    BuiltinVoiceSpec(
        "chatterbox_default_hi",
        "Chatterbox Default (Hindi / Conditioning)",
        "hi",
        "unspecified",
        "Default Chatterbox Multilingual V3 Hindi voice. Upload an authorized reference WAV for custom voice cloning.",
        voice_type="reference_capable",
    ),
]


class ChatterboxEngineAdapter(TTSEngineAdapter):
    """Adapter for ResembleAI Chatterbox Multilingual V3 / Hindi.

    Because chatterbox-tts==0.1.7 pins numpy<2.0.0 on Python <3.13 (conflicting with
    kokoro-onnx numpy>=2.0.2), this engine is designed to run inside an optional isolated
    virtual environment (backend/.venv-chatterbox) configured via CHATTERBOX_PYTHON_BIN.
    """

    model_id = "chatterbox-multilingual-v3-hi"
    display_name = "Chatterbox Multilingual V3 (Hindi Pack)"
    version = "0.1.7 / V3"
    license_name = "MIT"
    repository = "https://huggingface.co/ResembleAI/Chatterbox-Multilingual-hi"
    capabilities = ModelCapabilities(
        supports_voice_cloning=True,
        supports_emotion_exaggeration=True,
        supports_voice_similarity=True,
        supports_speed_control=False,
        supports_native_styles=False,
        supported_languages=["hi"],
        supported_output_formats=["wav", "mp3"],
        notes=(
            "Expressive 0.5B neural TTS with zero-shot voice cloning, emotion exaggeration, and PerTh watermarking. "
            "Requires ~3.06 GB weights (+2.04 GB if adding 23-lang V3) and ~5-7 GB PyTorch runtime in an isolated venv. "
            "FP32 exceeds 4 GB VRAM; use FP16 carefully on GTX 1650 or CPU fallback with >=6 GB free RAM."
        ),
    )

    def __init__(self, settings: Settings) -> None:
        self._settings = settings

    @property
    def _model_dir(self) -> Path:
        return self._settings.resolved_models_dir / "chatterbox-hi"

    def _resolve_python_bin(self) -> Path | None:
        if self._settings.chatterbox_python_bin:
            p = Path(self._settings.chatterbox_python_bin)
            if not p.is_absolute():
                p = self._settings.project_root / p
            if p.is_file():
                return p
        default_win = self._settings.project_root / "backend" / ".venv-chatterbox" / "Scripts" / "python.exe"
        if default_win.is_file():
            return default_win
        return None

    def _check_chatterbox_package(self, py_bin: Path | None) -> bool:
        if py_bin is None:
            return False
        try:
            proc = subprocess.run(
                [str(py_bin), "-c", "import chatterbox, torch; print('ok')"],
                capture_output=True,
                text=True,
                timeout=10,
                check=False,
                shell=False,
            )
            return proc.returncode == 0 and "ok" in proc.stdout
        except Exception:
            return False

    def get_status(self, hardware: HardwareReport | None = None) -> EngineStatus:
        py_bin = self._resolve_python_bin()
        pkg_ok = self._check_chatterbox_package(py_bin)

        missing: list[str] = []
        if not pkg_ok:
            missing.append(
                "Isolated runtime: backend/.venv-chatterbox with backend/requirements-chatterbox.txt (~5-7 GB disk)"
            )

        weights_ok = True
        for filename, size_hint in CHATTERBOX_HI_REQUIRED_FILES:
            fpath = self._model_dir / filename
            if not fpath.is_file() or fpath.stat().st_size == 0:
                weights_ok = False
                missing.append(f"Weight file: chatterbox-hi/{filename} ({size_hint})")

        warnings: list[str] = []
        recommended = True
        if hardware:
            if hardware.models_disk_free_gb < 12.0:
                warnings.append(
                    f"Models disk has only {hardware.models_disk_free_gb} GB free. "
                    "Chatterbox + PyTorch requires ~8-12 GB total; consider pointing MODELS_DIR to a larger drive."
                )
                recommended = False
            if hardware.gpu.detected and (hardware.gpu.vram_total_mb or 0) <= 4200:
                warnings.append(
                    f"{hardware.gpu.name} ({hardware.gpu.vram_total_mb} MB VRAM) cannot run Chatterbox FP32; "
                    "FP16 is experimental on 4 GB VRAM and CPU fallback is very slow."
                )
                recommended = False
            if not hardware.gpu.detected:
                warnings.append("No NVIDIA GPU detected; Chatterbox CPU inference is very slow.")
                recommended = False
            if hardware.ram_available_gb < 6.0:
                warnings.append(
                    f"Only {hardware.ram_available_gb} GB RAM currently free; Chatterbox recommends >=6 GB free RAM."
                )
                recommended = False

        return EngineStatus(
            id=self.model_id,
            name=self.display_name,
            version=self.version,
            license=self.license_name,
            repository=self.repository,
            runtime="PyTorch (isolated venv)",
            package_installed=pkg_ok,
            weights_downloaded=weights_ok,
            is_loaded=False,
            ready=pkg_ok and weights_ok,
            approximate_download_mb=3130,
            approximate_disk_mb=9500,
            min_ram_gb=8.0,
            min_vram_gb=6.0,
            recommended_for_host=recommended,
            missing_items=missing,
            warnings=warnings,
            capabilities=self.capabilities,
        )

    def list_builtin_voices(self) -> list[BuiltinVoiceSpec]:
        return list(CHATTERBOX_VOICES)

    def load(self) -> None:
        status = self.get_status()
        if not status.ready:
            raise EngineUnavailableError(
                "Chatterbox Multilingual V3 (Hindi) is not installed or weights are not downloaded (~3.06 GB weights + ~5-7 GB PyTorch).",
                missing_items=status.missing_items,
            )

    def synthesize(self, request: SynthesisRequest) -> SynthesisResult:
        status = self.get_status()
        if not status.ready:
            raise EngineUnavailableError(
                "Chatterbox Multilingual V3 (Hindi) is not ready. Install the isolated runtime and download weights first.",
                missing_items=status.missing_items,
            )
        # Worker invocation script will be wired in Phase 3B if the user chooses to install Chatterbox.
        raise EngineUnavailableError(
            "Chatterbox worker script is pending Phase 3 installation approval. "
            "Approve Chatterbox setup to install backend/.venv-chatterbox and enable synthesis.",
            missing_items=status.missing_items,
        )

    def unload(self) -> None:
        return None
