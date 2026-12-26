"""Phase 3 automated tests — real Kokoro v1.0 ONNX synthesis end-to-end via FastAPI.

Skips cleanly if Kokoro weights are not installed (e.g. fresh CI clone).
"""

from __future__ import annotations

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
KOKORO_WEIGHTS_PRESENT = (
    (REAL_MODELS_DIR / "kokoro" / "kokoro-v1.0.onnx").is_file()
    and (REAL_MODELS_DIR / "kokoro" / "voices-v1.0.bin").is_file()
)

pytestmark = pytest.mark.skipif(
    not KOKORO_WEIGHTS_PRESENT,
    reason="Kokoro v1.0 ONNX weights not downloaded. Run scripts/download_kokoro.py first.",
)


@pytest.fixture()
def real_client(tmp_path: Path):
    storage_dir = tmp_path / "storage"
    db_file = storage_dir / "phase3_test.db"
    cfg = Settings(
        storage_dir=str(storage_dir),
        models_dir=str(REAL_MODELS_DIR),
        database_url=f"sqlite:///{db_file.as_posix()}",
        log_level="WARNING",
    )
    app = create_app(override_settings=cfg)
    with TestClient(app) as tc:
        yield tc


def _poll_until_done(client: TestClient, job_id: str, timeout_sec: float = 90.0) -> dict:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        res = client.get(f"/api/jobs/{job_id}")
        assert res.status_code == 200
        body = res.json()
        if body["status"] in {"completed", "failed", "partial_failed"}:
            return body
        time.sleep(0.4)
    raise AssertionError(f"Job {job_id} did not finish within {timeout_sec}s.")


def test_kokoro_reported_ready(real_client: TestClient) -> None:
    health = real_client.get("/api/health").json()
    assert "kokoro-v1.0-onnx" in health["ready_models"]

    models = {m["id"]: m for m in real_client.get("/api/models").json()}
    k = models["kokoro-v1.0-onnx"]
    assert k["ready"] is True
    assert k["package_installed"] is True
    assert k["weights_downloaded"] is True


def test_real_hindi_wav_generation_e2e(real_client: TestClient, tmp_path: Path) -> None:
    gen_res = real_client.post(
        "/api/tts/generate",
        json={
            "text": "नमस्ते दोस्तों! यह एआई वॉइस स्टूडियो का असली हिंदी ऑडियो परीक्षण है।",
            "language": "hi",
            "model_id": "kokoro-v1.0-onnx",
            "voice_id": "hf_alpha",
            "output_format": "wav",
            "style": "natural",
            "speed": 1.0,
        },
    )
    assert gen_res.status_code == 202
    job_id = gen_res.json()["id"]
    final = _poll_until_done(real_client, job_id)
    assert final["status"] == "completed", final.get("error_message")
    assert final["progress"] == 1.0
    assert final["duration"] > 2.0

    dl = real_client.get(final["download_url"])
    assert dl.status_code == 200
    assert len(dl.content) > 20_000
    out_wav = tmp_path / "hindi_e2e.wav"
    out_wav.write_bytes(dl.content)

    data, sr = sf.read(str(out_wav))
    rms = float(np.sqrt(np.mean(np.square(data))))
    peak = float(np.max(np.abs(data)))
    assert sr == 24000
    assert rms > 0.02  # non-silent speech energy
    assert peak <= 1.0


def test_real_multichunk_hinglish_mp3_generation_e2e(real_client: TestClient, tmp_path: Path) -> None:
    script = (
        "नमस्ते दोस्तों! आज हम Python और AI Voice Studio के बारे में विस्तार से बात करेंगे।\n\n"
        "This runs completely offline on your local computer. हर पैराग्राफ को सही क्रम में जोड़कर एक साफ ऑडियो बनाया जाता है।"
    )
    gen_res = real_client.post(
        "/api/tts/generate",
        json={
            "text": script,
            "language": "hinglish",
            "model_id": "kokoro-v1.0-onnx",
            "voice_id": "hm_omega",
            "output_format": "mp3",
            "chunk_max_chars": 100,
            "silence_ms": 250,
            "style": "storytelling",
            "speed": 1.0,
        },
    )
    assert gen_res.status_code == 202
    job_id = gen_res.json()["id"]
    final = _poll_until_done(real_client, job_id)
    assert final["status"] == "completed", final.get("error_message")
    assert len(final["chunks"]) >= 2
    assert all(ch["status"] == "completed" and ch["download_url"] for ch in final["chunks"])

    dl = real_client.get(final["download_url"])
    assert dl.status_code == 200
    assert dl.headers["content-type"].startswith("audio/mpeg")
    out_mp3 = tmp_path / "hinglish_e2e.mp3"
    out_mp3.write_bytes(dl.content)

    probe = AudioService().probe_media(out_mp3)
    assert probe.has_audio_stream is True
    assert probe.duration_sec > 5.0
