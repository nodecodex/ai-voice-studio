"""Runtime hardware, disk, GPU, CUDA, and FFmpeg compatibility inspection."""

from __future__ import annotations

import platform
import shutil
import subprocess
import sys
from dataclasses import asdict, dataclass, field
from pathlib import Path

import psutil

from app.core.config import Settings


@dataclass
class GPUInfo:
    detected: bool = False
    name: str | None = None
    vram_total_mb: int | None = None
    vram_free_mb: int | None = None
    driver_version: str | None = None
    cuda_available: bool = False


@dataclass
class HardwareReport:
    os_name: str
    os_version: str
    python_version: str
    cpu_count_physical: int | None
    cpu_count_logical: int | None
    ram_total_gb: float
    ram_available_gb: float
    storage_free_gb: float
    models_disk_free_gb: float
    ffmpeg_available: bool
    ffmpeg_version: str | None
    ffprobe_available: bool
    gpu: GPUInfo
    recommended_device: str
    warnings: list[str] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


def _disk_free_gb(path: Path) -> float:
    probe = path
    while not probe.exists() and probe.parent != probe:
        probe = probe.parent
    usage = shutil.disk_usage(probe)
    return round(usage.free / (1024**3), 2)


def _detect_ffmpeg() -> tuple[bool, str | None, bool]:
    ffmpeg_bin = shutil.which("ffmpeg")
    ffprobe_bin = shutil.which("ffprobe")
    version: str | None = None
    if ffmpeg_bin:
        try:
            proc = subprocess.run(
                [ffmpeg_bin, "-version"],
                capture_output=True,
                text=True,
                timeout=5,
                check=False,
                shell=False,
            )
            if proc.returncode == 0 and proc.stdout:
                version = proc.stdout.splitlines()[0].strip()
        except Exception:
            version = None
    return (ffmpeg_bin is not None, version, ffprobe_bin is not None)


def _detect_nvidia_gpu() -> GPUInfo:
    nvidia_smi = shutil.which("nvidia-smi")
    if not nvidia_smi:
        return GPUInfo()
    try:
        proc = subprocess.run(
            [
                nvidia_smi,
                "--query-gpu=name,memory.total,memory.free,driver_version",
                "--format=csv,noheader,nounits",
            ],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
            shell=False,
        )
        if proc.returncode != 0 or not proc.stdout.strip():
            return GPUInfo()
        line = proc.stdout.strip().splitlines()[0]
        parts = [p.strip() for p in line.split(",")]
        if len(parts) < 4:
            return GPUInfo()
        cuda_ok = False
        try:
            import torch  # type: ignore

            cuda_ok = bool(torch.cuda.is_available())
        except Exception:
            cuda_ok = False
        return GPUInfo(
            detected=True,
            name=parts[0],
            vram_total_mb=int(float(parts[1])),
            vram_free_mb=int(float(parts[2])),
            driver_version=parts[3],
            cuda_available=cuda_ok,
        )
    except Exception:
        return GPUInfo()


def inspect_hardware(settings: Settings) -> HardwareReport:
    mem = psutil.virtual_memory()
    ram_total_gb = round(mem.total / (1024**3), 2)
    ram_avail_gb = round(mem.available / (1024**3), 2)
    storage_free_gb = _disk_free_gb(settings.resolved_storage_dir)
    models_free_gb = _disk_free_gb(settings.resolved_models_dir)
    ffmpeg_ok, ffmpeg_ver, ffprobe_ok = _detect_ffmpeg()
    gpu = _detect_nvidia_gpu()

    warnings: list[str] = []
    if ram_avail_gb < 2.0:
        warnings.append(
            f"Very low available RAM ({ram_avail_gb} GB free of {ram_total_gb} GB). "
            "Close heavy applications before running local TTS inference."
        )
    elif ram_avail_gb < 4.0:
        warnings.append(
            f"Moderate RAM headroom ({ram_avail_gb} GB free). Prefer lightweight ONNX models (Kokoro) over PyTorch models."
        )

    if models_free_gb < 5.0:
        warnings.append(
            f"Low disk space on models volume ({models_free_gb} GB free). "
            "Point MODELS_DIR to a larger drive before downloading multi-GB models."
        )
    elif models_free_gb < 15.0:
        warnings.append(
            f"Limited disk space on models volume ({models_free_gb} GB free). "
            "Kokoro ONNX (~337 MB) fits easily; Chatterbox V3 + PyTorch (~8-12 GB total) will be very tight."
        )

    if not ffmpeg_ok or not ffprobe_ok:
        warnings.append("FFmpeg/ffprobe not found on PATH. Audio conversion, merging, and dubbing extraction require FFmpeg.")

    if gpu.detected and gpu.vram_total_mb is not None and gpu.vram_total_mb <= 4200:
        warnings.append(
            f"{gpu.name} has {gpu.vram_total_mb} MB VRAM (~4 GB). "
            "Chatterbox Multilingual V3 FP32 (~6-8 GB VRAM) will OOM; use Kokoro ONNX on CPU or test Chatterbox FP16 carefully."
        )

    if settings.torch_device == "cpu":
        recommended = "cpu"
    elif gpu.detected and gpu.cuda_available and (gpu.vram_total_mb or 0) >= 6000:
        recommended = "cuda"
    else:
        recommended = "cpu"

    return HardwareReport(
        os_name=platform.system(),
        os_version=platform.version(),
        python_version=sys.version.split()[0],
        cpu_count_physical=psutil.cpu_count(logical=False),
        cpu_count_logical=psutil.cpu_count(logical=True),
        ram_total_gb=ram_total_gb,
        ram_available_gb=ram_avail_gb,
        storage_free_gb=storage_free_gb,
        models_disk_free_gb=models_free_gb,
        ffmpeg_available=ffmpeg_ok,
        ffmpeg_version=ffmpeg_ver,
        ffprobe_available=ffprobe_ok,
        gpu=gpu,
        recommended_device=recommended,
        warnings=warnings,
    )
