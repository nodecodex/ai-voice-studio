"""Phase 6-9 automated tests — voice previews, MP4 dubbing extraction, history cleanup, and security checks."""

from __future__ import annotations

import shutil
import subprocess
import time
from pathlib import Path

import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.main import create_app
from app.services.audio_service import AudioService

REAL_MODELS_DIR = get_settings().resolved_models_dir
KOKORO_READY = (
    (REAL_MODELS_DIR / "kokoro" / "kokoro-v1.0.onnx").is_file()
    and (REAL_MODELS_DIR / "kokoro" / "voices-v1.0.bin").is_file()
)


@pytest.fixture()
def studio_client(tmp_path: Path):
    storage_dir = tmp_path / "storage"
    db_file = storage_dir / "phase6_9.db"
    cfg = Settings(
        storage_dir=str(storage_dir),
        models_dir=str(REAL_MODELS_DIR),
        database_url=f"sqlite:///{db_file.as_posix()}",
        log_level="WARNING",
    )
    app = create_app(override_settings=cfg)
    with TestClient(app) as tc:
        yield tc, storage_dir


@pytest.mark.skipif(not KOKORO_READY, reason="Kokoro weights not installed.")
def test_builtin_voice_preview_sample_and_cache(studio_client, tmp_path: Path) -> None:
    client, storage_dir = studio_client

    # Unknown / traversal voice IDs rejected cleanly
    assert client.get("/api/voices/nonexistent_voice/sample").status_code == 404

    # Real Hindi built-in voice sample generated & cached
    res = client.get("/api/voices/hf_alpha/sample")
    assert res.status_code == 200
    assert res.headers["content-type"].startswith("audio/wav")
    cached_wav = storage_dir / "voices" / "previews" / "hf_alpha.wav"
    assert cached_wav.is_file() and cached_wav.stat().st_size > 10_000

    data, sr = sf.read(str(cached_wav))
    assert sr == 24000
    assert float(np.sqrt(np.mean(np.square(data)))) > 0.02

    # Second call hits cache instantaneously
    t0 = time.perf_counter()
    res2 = client.get("/api/voices/hf_alpha/sample")
    assert res2.status_code == 200
    assert (time.perf_counter() - t0) < 0.5
    assert res2.content == res.content


def test_dubbing_extract_audio_from_real_mp4_video(studio_client, tmp_path: Path) -> None:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        pytest.skip("FFmpeg not installed.")

    # Generate a tiny real 1.5s MP4 with video + 440Hz audio stream strictly for pytest
    mp4_path = tmp_path / "source_clip.mp4"
    proc = subprocess.run(
        [
            ffmpeg,
            "-y",
            "-hide_banner",
            "-loglevel",
            "error",
            "-f",
            "lavfi",
            "-i",
            "color=c=black:s=160x120:d=1.5",
            "-f",
            "lavfi",
            "-i",
            "sine=frequency=440:duration=1.5",
            "-c:v",
            "mpeg4",
            "-c:a",
            "aac",
            "-shortest",
            str(mp4_path),
        ],
        capture_output=True,
        text=True,
        timeout=30,
        check=False,
        shell=False,
    )
    assert proc.returncode == 0, proc.stderr

    client, _storage_dir = studio_client
    res = client.post(
        "/api/dubbing/extract-audio",
        files={"file": ("source_clip.mp4", mp4_path.read_bytes(), "video/mp4")},
    )
    assert res.status_code == 201
    asset = res.json()
    assert asset["asset_type"] == "dubbing_extracted"
    assert asset["duration"] >= 1.3
    assert "storage" not in str(asset)  # no leaked internal paths

    dl = client.get(asset["download_url"])
    assert dl.status_code == 200
    out_wav = tmp_path / "extracted.wav"
    out_wav.write_bytes(dl.content)
    probe = AudioService().probe_media(out_wav)
    assert probe.has_audio_stream is True
    assert probe.has_video_stream is False
    assert probe.duration_sec >= 1.3


@pytest.mark.skipif(not KOKORO_READY, reason="Kokoro weights not installed.")
def test_generation_history_persistence_and_delete_cleanup(tmp_path: Path) -> None:
    storage_dir = tmp_path / "storage"
    db_file = storage_dir / "history_test.db"
    cfg = Settings(
        storage_dir=str(storage_dir),
        models_dir=str(REAL_MODELS_DIR),
        database_url=f"sqlite:///{db_file.as_posix()}",
        log_level="WARNING",
    )

    with TestClient(create_app(override_settings=cfg)) as c1:
        g = c1.post(
            "/api/tts/generate",
            json={
                "text": "History persistence test sentence.",
                "language": "en",
                "model_id": "kokoro-v1.0-onnx",
                "voice_id": "af_heart",
                "output_format": "wav",
            },
        )
        assert g.status_code == 202
        job_id = g.json()["id"]
        deadline = time.time() + 60
        while time.time() < deadline:
            st = c1.get(f"/api/jobs/{job_id}").json()
            if st["status"] == "completed":
                break
            time.sleep(0.3)
        assert st["status"] == "completed"
        assert (storage_dir / "outputs" / job_id / "final.wav").is_file()

    # Simulate backend restart and verify history + chunks persist, then delete cleans disk
    with TestClient(create_app(override_settings=cfg)) as c2:
        hist = c2.get("/api/generations").json()
        assert any(item["id"] == job_id and len(item["chunks"]) == 1 for item in hist)
        assert c2.delete(f"/api/generations/{job_id}").status_code == 200
        assert not (storage_dir / "outputs" / job_id).exists()
        assert c2.get(f"/api/jobs/{job_id}").status_code == 404


def test_security_boundaries_and_no_shell_true(studio_client) -> None:
    client, _storage = studio_client

    # Disallowed audio IDs / traversal attempts return 404/400 (never leak files)
    assert client.get("/api/audio/nonexistent-id/download").status_code == 404
    assert client.get("/api/audio/..%2F..%2Fetc%2Fpasswd/download").status_code in {400, 404}

    # No internal absolute paths leaked in /api/health or /api/models
    health_text = str(client.get("/api/health").json())
    models_text = str(client.get("/api/models").json())
    assert "D:\\" not in health_text and "d:\\" not in health_text
    assert "D:\\" not in models_text and "d:\\" not in models_text

    # Static source audit: no shell=True calls anywhere in backend/app
    app_root = Path(__file__).resolve().parents[1] / "app"
    for py_file in app_root.rglob("*.py"):
        src = py_file.read_text(encoding="utf-8")
        assert "shell=True" not in src, f"Found shell=True in {py_file}"
