"""Explicit user-invoked downloader for Kokoro v1.0 ONNX model weights.

Never runs automatically at server startup. Downloads atomically via .part files.
Usage:
    python scripts/download_kokoro.py --variant fp32
    python scripts/download_kokoro.py --variant fp16
    python scripts/download_kokoro.py --variant int8
"""

from __future__ import annotations

import argparse
import os
import sys
import urllib.request
from pathlib import Path

BASE_URL = "https://github.com/thewh1teagle/kokoro-onnx/releases/download/model-files-v1.0"

VARIANTS: dict[str, tuple[str, int]] = {
    "fp32": ("kokoro-v1.0.onnx", 310),
    "fp16": ("kokoro-v1.0.fp16.onnx", 169),
    "int8": ("kokoro-v1.0.int8.onnx", 88),
}

VOICES_FILE = ("voices-v1.0.bin", 27)


def _resolve_models_dir() -> Path:
    env_dir = os.environ.get("MODELS_DIR")
    if env_dir:
        p = Path(env_dir)
        return p if p.is_absolute() else (Path(__file__).resolve().parents[1] / p)
    return Path(__file__).resolve().parents[1] / "models" / "downloaded-models"


def _download_file(url: str, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if dest.is_file() and dest.stat().st_size > 1_000_000:
        mb = dest.stat().st_size / (1024 * 1024)
        print(f"[SKIP] {dest.name} already exists ({mb:.1f} MB)")
        return

    part = dest.with_suffix(dest.suffix + ".part")
    print(f"[DOWNLOAD] {dest.name} from {url}")

    req = urllib.request.Request(url, headers={"User-Agent": "AI-Voice-Studio/0.1"})
    last_pct = -1
    with urllib.request.urlopen(req, timeout=60) as resp, part.open("wb") as fh:
        total = int(resp.headers.get("Content-Length") or 0)
        downloaded = 0
        chunk_size = 1024 * 1024
        while True:
            chunk = resp.read(chunk_size)
            if not chunk:
                break
            fh.write(chunk)
            downloaded += len(chunk)
            if total > 0:
                pct = int((downloaded * 100) / total)
                if pct >= last_pct + 10 or pct == 100:
                    last_pct = pct
                    print(
                        f"  {dest.name}: {pct}% ({downloaded / (1024 * 1024):.1f} / {total / (1024 * 1024):.1f} MB)",
                        flush=True,
                    )

    if total > 0 and part.stat().st_size != total:
        part.unlink(missing_ok=True)
        raise RuntimeError(f"Incomplete download for {dest.name}: got {part.stat().st_size} bytes, expected {total}")

    part.replace(dest)
    print(f"[OK] Saved {dest.name} ({dest.stat().st_size / (1024 * 1024):.1f} MB)")


def main() -> int:
    parser = argparse.ArgumentParser(description="Download Kokoro v1.0 ONNX weights (Apache 2.0 / MIT).")
    parser.add_argument("--variant", choices=sorted(VARIANTS.keys()), default="fp32")
    parser.add_argument("--models-dir", type=Path, default=None)
    args = parser.parse_args()

    model_name, model_mb = VARIANTS[args.variant]
    voices_name, voices_mb = VOICES_FILE
    target_dir = (args.models_dir or _resolve_models_dir()) / "kokoro"

    print(f"Target directory: {target_dir}")
    print(f"Planned download: {model_name} (~{model_mb} MB) + {voices_name} (~{voices_mb} MB) ≈ ~{model_mb + voices_mb} MB")

    try:
        _download_file(f"{BASE_URL}/{model_name}", target_dir / model_name)
        _download_file(f"{BASE_URL}/{voices_name}", target_dir / voices_name)
    except Exception as exc:
        print(f"[ERROR] {exc}", file=sys.stderr)
        return 1

    print("[DONE] Kokoro v1.0 ONNX weights are ready.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
