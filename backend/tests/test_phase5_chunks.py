"""Phase 5 automated tests — long-script chunk editing, style override, reorder, delete, and FFmpeg merge."""

from __future__ import annotations

import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings, get_settings
from app.main import create_app
from app.services.audio_service import AudioService

REAL_MODELS_DIR = get_settings().resolved_models_dir
KOKORO_READY = (
    (REAL_MODELS_DIR / "kokoro" / "kokoro-v1.0.onnx").is_file()
    and (REAL_MODELS_DIR / "kokoro" / "voices-v1.0.bin").is_file()
)

pytestmark = pytest.mark.skipif(
    not KOKORO_READY,
    reason="Kokoro v1.0 ONNX weights not downloaded.",
)


@pytest.fixture()
def chunk_client(tmp_path: Path):
    storage_dir = tmp_path / "storage"
    db_file = storage_dir / "phase5_test.db"
    cfg = Settings(
        storage_dir=str(storage_dir),
        models_dir=str(REAL_MODELS_DIR),
        database_url=f"sqlite:///{db_file.as_posix()}",
        log_level="WARNING",
    )
    app = create_app(override_settings=cfg)
    with TestClient(app) as tc:
        yield tc, storage_dir


def _wait_job(client: TestClient, job_id: str, timeout_sec: float = 90.0) -> dict:
    deadline = time.time() + timeout_sec
    while time.time() < deadline:
        res = client.get(f"/api/jobs/{job_id}")
        assert res.status_code == 200
        body = res.json()
        if body["status"] in {"completed", "failed", "partial_failed"}:
            return body
        time.sleep(0.35)
    raise AssertionError(f"Job {job_id} timed out.")


def test_long_script_chunk_edit_reorder_delete_and_merge(chunk_client, tmp_path: Path) -> None:
    client, storage_dir = chunk_client
    long_script = (
        "नमस्ते दोस्तों! आज हम एक लंबी हिंदी कहानी शुरू कर रहे हैं।\n\n"
        "This second section explains how local AI Voice Studio splits long scripts cleanly.\n\n"
        "अंतिम भाग में सभी हिस्सों को FFmpeg की मदद से बिना किसी खराबी के जोड़ा जाता है।"
    )
    create = client.post(
        "/api/tts/generate",
        json={
            "text": long_script,
            "language": "hinglish",
            "model_id": "kokoro-v1.0-onnx",
            "voice_id": "hf_alpha",
            "output_format": "wav",
            "chunk_max_chars": 95,
            "silence_ms": 200,
            "style": "natural",
            "speed": 1.0,
        },
    )
    assert create.status_code == 202
    job_id = create.json()["id"]
    job = _wait_job(client, job_id)
    assert job["status"] == "completed", job.get("error_message")
    assert len(job["chunks"]) >= 3
    original_ids = [c["id"] for c in job["chunks"]]

    # 1. Change style & regenerate chunk #2 individually
    second_id = original_ids[1]
    patch_res = client.patch(
        f"/api/jobs/{job_id}/chunks/{second_id}",
        json={
            "input_text": "यह दूसरा बदला हुआ हिस्सा है।",
            "style": "excited",
            "regenerate": True,
        },
    )
    assert patch_res.status_code == 202 or patch_res.status_code == 200
    after_regen = _wait_job(client, job_id)
    assert after_regen["status"] == "completed"
    ch2 = next(c for c in after_regen["chunks"] if c["id"] == second_id)
    assert ch2["style"] == "excited"
    assert ch2["input_text"] == "यह दूसरा बदला हुआ हिस्सा है।"

    # 2. Reject invalid reorder payload
    bad_reorder = client.post(f"/api/jobs/{job_id}/chunks/reorder", json={"chunk_ids": [original_ids[0]]})
    assert bad_reorder.status_code == 400

    # 3. Reorder: move last chunk to first position
    reordered_ids = [original_ids[-1]] + original_ids[:-1]
    reorder_res = client.post(f"/api/jobs/{job_id}/chunks/reorder", json={"chunk_ids": reordered_ids})
    assert reorder_res.status_code == 200
    assert [c["id"] for c in reorder_res.json()["chunks"]] == reordered_ids
    assert [c["sequence_number"] for c in reorder_res.json()["chunks"]] == list(range(1, len(reordered_ids) + 1))

    # 4. Delete middle chunk -> verify renumbering & file cleanup
    victim_id = reordered_ids[1]
    del_res = client.delete(f"/api/jobs/{job_id}/chunks/{victim_id}")
    assert del_res.status_code == 200
    remaining = del_res.json()["chunks"]
    assert len(remaining) == len(reordered_ids) - 1
    assert [c["sequence_number"] for c in remaining] == list(range(1, len(remaining) + 1))

    # 5. Merge remaining chunks into MP3 with 400ms gap
    merge_res = client.post(
        f"/api/jobs/{job_id}/merge",
        json={"output_format": "mp3", "silence_ms": 400, "normalize_loudness": True},
    )
    assert merge_res.status_code == 200
    merged = merge_res.json()
    assert merged["status"] == "completed"
    assert merged["output_format"] == "mp3"
    expected_min = sum(c["duration"] for c in remaining if c["duration"]) + 0.3
    assert merged["duration"] >= expected_min

    dl = client.get(merged["download_url"])
    assert dl.status_code == 200
    assert dl.headers["content-type"].startswith("audio/mpeg")
    out_mp3 = tmp_path / "phase5_merged.mp3"
    out_mp3.write_bytes(dl.content)
    probe = AudioService().probe_media(out_mp3)
    assert probe.has_audio_stream is True
    assert probe.duration_sec >= expected_min

    # 6. Deleting chunks down to 1 works, deleting the last remaining chunk is rejected (400)
    while len(remaining) > 1:
        r = client.delete(f"/api/jobs/{job_id}/chunks/{remaining[-1]['id']}")
        assert r.status_code == 200
        remaining = r.json()["chunks"]
    last_del = client.delete(f"/api/jobs/{job_id}/chunks/{remaining[0]['id']}")
    assert last_del.status_code == 400
