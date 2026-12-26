"""Explicit user-invoked downloader for faster-whisper CTranslate2 models.

Downloads directly over HTTPS with atomic .part files and progress logging (avoids hf-xet stalls).
Never runs automatically on server startup.
Usage:
    python scripts/download_whisper.py --model small
    python scripts/download_whisper.py --model base
"""

from __future__ import annotations

import argparse
import os
import sys
import urllib.request
from pathlib import Path

MODELS: dict[str, tuple[str, int]] = {
    "tiny": ("Systran/faster-whisper-tiny", 75),
    "base": ("Systran/faster-whisper-base", 141),
    "small": ("Systran/faster-whisper-small", 464),
    "medium": ("Systran/faster-whisper-medium", 1460),
    "large-v3": ("Systran/faster-whisper-large-v3", 2948),
}

MODEL_FILES = ("config.json", "tokenizer.json", "vocabulary.txt", "model.bin")


def _resolve_models_dir() -> Path:
    env_dir = os.environ.get("MODELS_DIR")
    if env_dir:
        p = Path(env_dir)
        return p if p.is_absolute() else (Path(__file__).resolve().parents[1] / p)
    return Path(__file__).resolve().parents[1] / "models" / "downloaded-models"


def _download_file(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file() and dest.stat().st_size > 0:
        if dest.name != "model.bin" or dest.stat().st_size > 10_000_000:
            mb = dest.stat().st_size / (1024 * 1024)
            print(f"[SKIP] {dest.name} already exists ({mb:.1f} MB)", flush=True)
            return

    part = dest.with_suffix(dest.suffix + ".part")
    print(f"[DOWNLOAD] {dest.name} from {url}", flush=True)
    req = urllib.request.Request(url, headers={"User-Agent": "AI-Voice-Studio/0.1"})
    last_pct = -1
    with urllib.request.urlopen(req, timeout=120) as resp, part.open("wb") as fh:
        total = int(resp.headers.get("Content-Length") or 0)
        downloaded = 0
        while True:
            chunk = resp.read(1024 * 1024)
            if not chunk:
                break
            fh.write(chunk)
            downloaded += len(chunk)
            if total > 1024 * 1024:
                pct = int((downloaded * 100) / total)
                if pct >= last_pct + 10 or pct == 100:
                    last_pct = pct
                    print(
                        f"  {dest.name}: {pct}% ({downloaded / (1024 * 1024):.1f} / {total / (1024 * 1024):.1f} MB)",
                        flush=True,
                    )
    if total > 0 and part.stat().st_size != total:
        part.unlink(missing_ok=True)
        raise RuntimeError(f"Incomplete download for {dest.name}: got {part.stat().st_size}, expected {total}")
    part.replace(dest)
    print(f"[OK] Saved {dest.name} ({dest.stat().st_size / (1024 * 1024):.2f} MB)", flush=True)


def main() -> int:
    parser = argparse.ArgumentParser(description="Download a faster-whisper local STT model.")
    parser.add_argument("--model", choices=sorted(MODELS.keys()), required=True)
    parser.add_argument("--models-dir", type=Path, default=None)
    args = parser.parse_args()

    repo_id, size_mb = MODELS[args.model]
    dest = (args.models_dir or _resolve_models_dir()) / "whisper" / args.model
    dest.mkdir(parents=True, exist_ok=True)

    print(f"Target: {dest} (~{size_mb} MB)", flush=True)
    base_url = f"https://huggingface.co/{repo_id}/resolve/main"
    try:
        for fname in MODEL_FILES:
            _download_file(f"{base_url}/{fname}", dest / fname)
    except Exception as exc:
        print(f"[ERROR] {exc}", file=sys.stderr)
        return 1

    print(f"[DONE] faster-whisper-{args.model} ready in {dest}", flush=True)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
