"""STT Phase 1 & 2 automated tests — adapter catalog, mic capture lifecycle, validation, and Silero VAD asset."""

from __future__ import annotations

import io
import struct
import time
import wave
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app


def _make_wav_bytes(duration_sec: float = 0.5, sample_rate: int = 16000) -> bytes:
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        wf.writeframes(struct.pack("<h", 0) * int(duration_sec * sample_rate))
    return buf.getvalue()


@pytest.fixture()
def stt_client(tmp_path: Path):
    storage_dir = tmp_path / "storage"
    models_dir = tmp_path / "empty_models"
    db_file = storage_dir / "stt_phase2.db"
    cfg = Settings(
        storage_dir=str(storage_dir),
        models_dir=str(models_dir),
        database_url=f"sqlite:///{db_file.as_posix()}",
        log_level="WARNING",
    )
    app = create_app(override_settings=cfg)
    with TestClient(app) as tc:
        yield tc


def test_stt_models_catalog_and_honest_status(stt_client: TestClient) -> None:
    res = stt_client.get("/api/stt/models")
    assert res.status_code == 200
    models = {m["id"]: m for m in res.json()}
    assert set(models.keys()) == {"tiny", "base", "small", "medium", "large-v3"}
    assert models["small"]["approximate_download_mb"] == 464
    assert models["large-v3"]["approximate_download_mb"] == 2948
    assert models["small"]["package_installed"] is True
    assert models["small"]["weights_downloaded"] is False
    assert models["small"]["ready"] is False
    assert len(models["small"]["missing_items"]) >= 1

    st = stt_client.get("/api/stt/status")
    assert st.status_code == 200
    body = st.json()
    assert body["default_model_id"] == "small"
    assert body["ready_models"] == []
    assert body["capture"]["state"] == "idle"


def test_stt_devices_and_capture_state_machine(stt_client: TestClient) -> None:
    devs = stt_client.get("/api/stt/devices")
    assert devs.status_code == 200
    device_list = devs.json()
    assert isinstance(device_list, list)

    # Invalid device index cleanly returns 503 without crashing
    bad = stt_client.post("/api/stt/capture/start", json={"device_index": 9999})
    assert bad.status_code == 503

    if not device_list:
        pytest.skip("No physical microphone available in this environment.")

    # Exercise real 16 kHz microphone stream start -> pause -> resume -> stop
    start = stt_client.post("/api/stt/capture/start", json={"block_ms": 100})
    assert start.status_code == 200, start.text
    assert start.json()["state"] == "listening"
    assert start.json()["sample_rate"] == 16000
    time.sleep(0.25)

    paused = stt_client.post("/api/stt/capture/pause")
    assert paused.status_code == 200
    assert paused.json()["state"] == "paused"

    resumed = stt_client.post("/api/stt/capture/resume")
    assert resumed.status_code == 200
    assert resumed.json()["state"] == "listening"
    time.sleep(0.2)

    stopped = stt_client.post("/api/stt/capture/stop")
    assert stopped.status_code == 200
    assert stopped.json()["state"] == "idle"
    assert stopped.json()["duration_sec"] >= 0.1


def test_stt_transcribe_validation_and_honest_503(stt_client: TestClient) -> None:
    # Reject fake audio bytes
    bad = stt_client.post(
        "/api/stt/transcribe",
        data={"model_id": "small", "language": "hinglish"},
        files={"file": ("fake.wav", b"NOT AUDIO", "audio/wav")},
    )
    assert bad.status_code == 415

    # Honest 503 when model weights aren't downloaded (no mock transcription!)
    ok_wav = _make_wav_bytes(duration_sec=0.5)
    unavail = stt_client.post(
        "/api/stt/transcribe",
        data={"model_id": "small", "language": "hinglish"},
        files={"file": ("test.wav", ok_wav, "audio/wav")},
    )
    assert unavail.status_code == 503
    assert "No mock transcription" in unavail.json()["detail"]["message"]


def test_faster_whisper_bundles_silero_vad_onnx() -> None:
    import faster_whisper

    assets_dir = Path(faster_whisper.__file__).resolve().parent / "assets"
    vad_files = list(assets_dir.glob("silero_vad*.onnx"))
    assert len(vad_files) >= 1, f"Expected bundled Silero VAD ONNX in {assets_dir}"
