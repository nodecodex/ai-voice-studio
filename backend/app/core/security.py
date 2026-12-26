"""Security utilities: path containment, upload validation, and safe subprocess execution."""

from __future__ import annotations

import re
import subprocess
from pathlib import Path

from fastapi import HTTPException, status

ALLOWED_AUDIO_EXTENSIONS = {".wav", ".mp3", ".flac", ".ogg", ".m4a", ".webm"}
ALLOWED_AUDIO_MIMES = {
    "audio/wav",
    "audio/x-wav",
    "audio/wave",
    "audio/mpeg",
    "audio/mp3",
    "audio/flac",
    "audio/x-flac",
    "audio/ogg",
    "application/ogg",
    "audio/mp4",
    "audio/x-m4a",
    "audio/m4a",
    "audio/aac",
    "audio/webm",
    "video/webm",
    "application/octet-stream",  # verified further by magic bytes + ffprobe
}

ALLOWED_VIDEO_EXTENSIONS = {".mp4", ".mkv", ".mov", ".avi", ".webm"}
ALLOWED_MEDIA_EXTENSIONS = ALLOWED_AUDIO_EXTENSIONS | ALLOWED_VIDEO_EXTENSIONS
ALLOWED_MEDIA_MIMES = ALLOWED_AUDIO_MIMES | {
    "video/mp4",
    "video/x-matroska",
    "video/quicktime",
    "video/x-msvideo",
}

_SAFE_NAME_RE = re.compile(r"[^A-Za-z0-9._-]+")
_WINDOWS_DRIVE_RE = re.compile(r"^[A-Za-z]:")


def sanitize_filename(raw_name: str, fallback: str = "file") -> str:
    """Strip directory parts and unsafe characters from an uploaded filename."""
    base = raw_name.replace("\\", "/").split("/")[-1].strip()
    if not base or base in {".", ".."}:
        return fallback
    cleaned = _SAFE_NAME_RE.sub("_", base).strip("._")
    return cleaned[:100] if cleaned else fallback


def safe_resolve_under(base_dir: Path, relative_path: str) -> Path:
    """Resolve a relative storage key strictly inside base_dir, preventing traversal."""
    if not relative_path or "\x00" in relative_path:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid file path reference.")
    normalized = relative_path.replace("\\", "/")
    if normalized.startswith("/") or _WINDOWS_DRIVE_RE.match(normalized):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Absolute file paths are not allowed.")
    parts = Path(normalized).parts
    if any(part == ".." for part in parts):
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Path traversal is not allowed.")

    base_resolved = base_dir.resolve()
    target = (base_resolved / normalized).resolve()
    try:
        target.relative_to(base_resolved)
    except ValueError as exc:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Access outside storage root is forbidden.") from exc
    return target


def to_relative_key(base_dir: Path, target_path: Path) -> str:
    """Convert an internal file path to a POSIX relative key under base_dir."""
    rel = target_path.resolve().relative_to(base_dir.resolve())
    return rel.as_posix()


def _matches_audio_magic(header: bytes) -> bool:
    if len(header) < 4:
        return False
    if header.startswith(b"RIFF") and header[8:12] == b"WAVE":
        return True
    if header.startswith(b"ID3"):
        return True
    if header[0] == 0xFF and (header[1] & 0xE0) == 0xE0:
        return True
    if header.startswith(b"fLaC") or header.startswith(b"OggS"):
        return True
    if len(header) >= 12 and header[4:8] == b"ftyp":
        return True
    if header.startswith(b"\x1a\x45\xdf\xa3"):  # EBML / WebM / MKV
        return True
    return False


def _matches_video_magic(header: bytes) -> bool:
    if len(header) < 4:
        return False
    if len(header) >= 12 and header[4:8] == b"ftyp":  # MP4 / MOV / M4A
        return True
    if header.startswith(b"\x1a\x45\xdf\xa3"):  # MKV / WebM
        return True
    if header.startswith(b"RIFF") and len(header) >= 12 and header[8:12] == b"AVI ":
        return True
    return False


def validate_upload_bytes(
    *,
    filename: str | None,
    content_type: str | None,
    data: bytes,
    max_bytes: int,
    allow_video: bool = False,
) -> str:
    """Validate uploaded filename extension, MIME type, byte size, and magic header.

    Returns the normalized lowercase extension (e.g. '.wav').
    """
    if not filename:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file must have a filename.")
    if not data:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Uploaded file is empty.")
    if len(data) > max_bytes:
        limit_mb = round(max_bytes / (1024 * 1024), 1)
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"File exceeds maximum allowed size of {limit_mb} MB.",
        )

    ext = Path(filename).suffix.lower()
    allowed_exts = ALLOWED_MEDIA_EXTENSIONS if allow_video else ALLOWED_AUDIO_EXTENSIONS
    if ext not in allowed_exts:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported file extension '{ext or '(none)'}'. Allowed: {', '.join(sorted(allowed_exts))}.",
        )

    mime = (content_type or "").split(";")[0].strip().lower()
    allowed_mimes = ALLOWED_MEDIA_MIMES if allow_video else ALLOWED_AUDIO_MIMES
    if mime and mime not in allowed_mimes:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail=f"Unsupported MIME type '{mime}'.",
        )

    header = data[:16]
    magic_ok = _matches_audio_magic(header) or (allow_video and _matches_video_magic(header))
    if not magic_ok:
        raise HTTPException(
            status_code=status.HTTP_415_UNSUPPORTED_MEDIA_TYPE,
            detail="File contents do not match a supported audio/video format.",
        )
    return ext


def run_safe_subprocess(args: list[str], timeout_sec: int = 300) -> subprocess.CompletedProcess[str]:
    """Execute an external binary with shell=False and explicit timeout."""
    if not args or not isinstance(args, list) or not all(isinstance(a, str) for a in args):
        raise ValueError("Subprocess command must be a non-empty list of strings.")
    return subprocess.run(
        args,
        capture_output=True,
        text=True,
        timeout=timeout_sec,
        check=False,
        shell=False,
    )
