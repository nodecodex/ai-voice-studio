"""Phase 2 automated test suite — backend foundation, security, FFmpeg pipeline, and persistence."""

from __future__ import annotations

import io
import math
import struct
import wave
from pathlib import Path

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.core.security import safe_resolve_under
from app.main import create_app
from app.models.database import get_session_factory
from app.models.db_models import Generation, GenerationChunk
from app.services.audio_service import AudioService
from app.services.chunker import chunk_script
from app.services.text_preprocessor import preprocess_script


def _make_sine_wav_bytes(duration_sec: float = 2.5, sample_rate: int = 16000, freq: float = 440.0) -> bytes:
    """Create a valid PCM WAV test fixture strictly for pytest audio-pipeline tests."""
    num_samples = int(duration_sec * sample_rate)
    buf = io.BytesIO()
    with wave.open(buf, "wb") as wf:
        wf.setnchannels(1)
        wf.setsampwidth(2)
        wf.setframerate(sample_rate)
        frames = bytearray()
        for i in range(num_samples):
            val = int(16000 * math.sin(2.0 * math.pi * freq * (i / sample_rate)))
            frames.extend(struct.pack("<h", val))
        wf.writeframes(bytes(frames))
    return buf.getvalue()


@pytest.fixture()
def test_settings(tmp_path: Path) -> Settings:
    storage_dir = tmp_path / "storage"
    models_dir = tmp_path / "models"
    db_file = storage_dir / "test_voice_studio.db"
    return Settings(
        storage_dir=str(storage_dir),
        models_dir=str(models_dir),
        database_url=f"sqlite:///{db_file.as_posix()}",
        log_level="WARNING",
    )


@pytest.fixture()
def client(test_settings: Settings):
    app = create_app(override_settings=test_settings)
    with TestClient(app) as tc:
        yield tc


def test_health_and_models_endpoints(client: TestClient) -> None:
    res = client.get("/api/health")
    assert res.status_code == 200
    body = res.json()
    assert body["database_ok"] is True
    assert body["ffmpeg_ok"] is True
    assert body["ready_models"] == []
    assert body["hardware"]["ram_total_gb"] > 0

    models_res = client.get("/api/models")
    assert models_res.status_code == 200
    models = {m["id"]: m for m in models_res.json()}
    assert "kokoro-v1.0-onnx" in models
    assert "chatterbox-multilingual-v3-hi" in models
    assert models["kokoro-v1.0-onnx"]["capabilities"]["supports_voice_cloning"] is False
    assert models["kokoro-v1.0-onnx"]["capabilities"]["supports_emotion_exaggeration"] is False
    assert models["chatterbox-multilingual-v3-hi"]["capabilities"]["supports_voice_cloning"] is True
    assert models["chatterbox-multilingual-v3-hi"]["approximate_download_mb"] > 3000
    assert models["kokoro-v1.0-onnx"]["ready"] is False
    assert models["chatterbox-multilingual-v3-hi"]["ready"] is False


def test_tts_generate_returns_503_without_mock_audio(client: TestClient) -> None:
    res = client.post(
        "/api/tts/generate",
        json={
            "text": "नमस्ते दोस्तों, यह एक टेस्ट है।",
            "language": "hi",
            "model_id": "kokoro-v1.0-onnx",
            "voice_id": "hf_alpha",
        },
    )
    assert res.status_code == 503
    detail = res.json()["detail"]
    assert "No mock audio" in detail["message"]
    assert len(detail["missing_items"]) >= 1


def test_hinglish_preprocessing_preserves_original_and_technical_terms() -> None:
    text = "Namaste doston! Aaj hum Rahul ke saath Python 3.11 aur AI API ke baare mein baat karenge."
    plain = preprocess_script(text, language="hinglish", transliterate_roman_hindi=False)
    assert plain.normalized_text == text
    assert plain.transliteration_applied is False
    assert plain.word_count >= 14
    assert plain.estimated_duration_sec > 0

    trans = preprocess_script(text, language="hinglish", transliterate_roman_hindi=True)
    assert trans.transliteration_applied is True
    assert "नमस्ते" in trans.normalized_text
    assert "दोस्तों" in trans.normalized_text
    # Proper nouns, numbers, acronyms, and English technical words stay untouched
    assert "Rahul" in trans.normalized_text
    assert "Python" in trans.normalized_text
    assert "3.11" in trans.normalized_text
    assert "AI" in trans.normalized_text
    assert "API" in trans.normalized_text
    assert trans.original_text == text


def test_long_script_chunker_respects_hindi_danda_and_abbreviations() -> None:
    script = (
        "नमस्ते दोस्तों! आज हम एक लंबी कहानी सुनेंगे। Dr. Sharma ने कहा कि पानी का तापमान 3.14 डिग्री बढ़ा है।\n\n"
        "This is the second paragraph. It has multiple sentences, and even a very long clause "
        "that keeps going with technical details about local audio processing, neural synthesis, "
        "and lossless FFmpeg merging without truncating a single word anywhere in the pipeline."
    )
    chunks = chunk_script(script, max_chars=140, language="hinglish")
    assert len(chunks) >= 3
    assert all(ch.char_count <= 140 for ch in chunks)
    # Every key phrase survives without truncation
    joined = " ".join(ch.text for ch in chunks)
    for token in ("Dr. Sharma", "3.14", "कहानी", "second paragraph", "truncating"):
        assert token in joined
    # Sequence numbers are strictly consecutive starting at 1
    assert [c.sequence_number for c in chunks] == list(range(1, len(chunks) + 1))


def test_tts_preview_endpoint(client: TestClient) -> None:
    res = client.post(
        "/api/tts/preview",
        json={
            "text": "नमस्ते! Welcome to AI Voice Studio.",
            "language": "hinglish",
            "transliterate_roman_hindi": False,
            "chunk_max_chars": 200,
        },
    )
    assert res.status_code == 200
    data = res.json()
    assert data["char_count"] > 0
    assert len(data["chunks"]) == 1
    assert len(data["segments"]) >= 2


def test_voice_upload_validation_and_lifecycle(client: TestClient) -> None:
    wav_bytes = _make_sine_wav_bytes(duration_sec=2.6)

    # Reject missing consent
    no_consent = client.post(
        "/api/voices/upload",
        data={"name": "Test Voice", "language": "hi", "model_id": "chatterbox-multilingual-v3-hi", "consent_confirmed": "false"},
        files={"file": ("sample.wav", wav_bytes, "audio/wav")},
    )
    assert no_consent.status_code == 400

    # Reject model that doesn't support cloning
    bad_model = client.post(
        "/api/voices/upload",
        data={"name": "Test Voice", "language": "hi", "model_id": "kokoro-v1.0-onnx", "consent_confirmed": "true"},
        files={"file": ("sample.wav", wav_bytes, "audio/wav")},
    )
    assert bad_model.status_code == 400

    # Reject fake WAV content (magic bytes mismatch)
    fake_wav = client.post(
        "/api/voices/upload",
        data={"name": "Bad Voice", "language": "hi", "model_id": "chatterbox-multilingual-v3-hi", "consent_confirmed": "true"},
        files={"file": ("fake.wav", b"NOT A REAL AUDIO FILE DATA", "audio/wav")},
    )
    assert fake_wav.status_code == 415

    # Reject disallowed extension
    bad_ext = client.post(
        "/api/voices/upload",
        data={"name": "Bad Ext", "language": "hi", "model_id": "chatterbox-multilingual-v3-hi", "consent_confirmed": "true"},
        files={"file": ("script.exe", b"MZ\x90\x00test", "application/octet-stream")},
    )
    assert bad_ext.status_code == 415

    # Reject too-short audio (<2.0s)
    short_wav = _make_sine_wav_bytes(duration_sec=0.8)
    too_short = client.post(
        "/api/voices/upload",
        data={"name": "Short Voice", "language": "hi", "model_id": "chatterbox-multilingual-v3-hi", "consent_confirmed": "true"},
        files={"file": ("short.wav", short_wav, "audio/wav")},
    )
    assert too_short.status_code == 400

    # Valid upload succeeds and can be listed, streamed, and deleted
    ok = client.post(
        "/api/voices/upload",
        data={
            "name": "Authorized Test Voice",
            "language": "hi",
            "model_id": "chatterbox-multilingual-v3-hi",
            "gender": "male",
            "consent_confirmed": "true",
        },
        files={"file": ("authorized.wav", wav_bytes, "audio/wav")},
    )
    assert ok.status_code == 201
    voice = ok.json()
    assert voice["is_custom"] is True
    assert voice["duration_sec"] >= 2.5
    assert "storage" not in str(voice)  # no leaked internal paths

    ref_res = client.get(f"/api/voices/{voice['id']}/reference")
    assert ref_res.status_code == 200
    assert len(ref_res.content) > 1000

    del_res = client.delete(f"/api/voices/{voice['id']}")
    assert del_res.status_code == 200
    assert client.get(f"/api/voices/{voice['id']}/reference").status_code == 404


def test_path_traversal_protection(tmp_path: Path) -> None:
    base = tmp_path / "safe"
    base.mkdir()
    for bad in ("../secret.wav", "../../etc/passwd", "C:\\Windows\\win.ini", "/etc/passwd", "a\x00b.wav"):
        with pytest.raises(HTTPException):
            safe_resolve_under(base, bad)


def test_dubbing_extract_merge_and_download(client: TestClient, tmp_path: Path) -> None:
    wav_a = _make_sine_wav_bytes(duration_sec=1.0, sample_rate=16000, freq=330.0)
    wav_b = _make_sine_wav_bytes(duration_sec=1.2, sample_rate=22050, freq=550.0)

    ext_a = client.post("/api/dubbing/extract-audio", files={"file": ("clip_a.wav", wav_a, "audio/wav")})
    ext_b = client.post("/api/dubbing/extract-audio", files={"file": ("clip_b.wav", wav_b, "audio/wav")})
    assert ext_a.status_code == 201
    assert ext_b.status_code == 201
    id_a = ext_a.json()["id"]
    id_b = ext_b.json()["id"]

    # Merge two different sample-rate tracks into MP3 with 300ms silence gap
    merge_res = client.post(
        "/api/audio/merge",
        json={
            "audio_ids": [id_a, id_b],
            "output_format": "mp3",
            "silence_ms": 300,
            "normalize_loudness": True,
            "title": "Merged Test Track",
        },
    )
    assert merge_res.status_code == 201
    merged = merge_res.json()
    assert merged["duration"] >= 2.35  # 1.0 + 1.2 + 0.3s gap

    dl_res = client.get(merged["download_url"])
    assert dl_res.status_code == 200
    assert dl_res.headers["content-type"].startswith("audio/mpeg")
    out_mp3 = tmp_path / "downloaded_merge.mp3"
    out_mp3.write_bytes(dl_res.content)

    probe = AudioService().probe_media(out_mp3)
    assert probe.has_audio_stream is True
    assert probe.duration_sec >= 2.35


def test_project_and_settings_persist_across_restart(test_settings: Settings) -> None:
    app1 = create_app(override_settings=test_settings)
    with TestClient(app1) as c1:
        p = c1.post(
            "/api/projects",
            json={"title": "Hindi Story EP1", "original_script": "एक बार की बात है।", "language": "hi"},
        )
        assert p.status_code == 201
        project_id = p.json()["id"]

        s = c1.put(
            "/api/settings",
            json={"preferred_language": "hinglish", "default_voice_id": "hm_omega", "default_speed": 1.15},
        )
        assert s.status_code == 200

        # Insert an interrupted job to verify startup recovery
        session = get_session_factory()()
        try:
            gen = Generation(
                project_id=project_id,
                voice_id="hf_alpha",
                model_id="kokoro-v1.0-onnx",
                input_text="Test",
                status="processing",
            )
            session.add(gen)
            session.flush()
            session.add(GenerationChunk(generation_id=gen.id, sequence_number=1, input_text="Test", status="processing"))
            session.commit()
            interrupted_id = gen.id
        finally:
            session.close()

    # Simulate backend restart
    app2 = create_app(override_settings=test_settings)
    with TestClient(app2) as c2:
        fetched = c2.get(f"/api/projects/{project_id}")
        assert fetched.status_code == 200
        assert fetched.json()["title"] == "Hindi Story EP1"
        assert fetched.json()["generation_count"] == 1

        settings_after = c2.get("/api/settings")
        assert settings_after.status_code == 200
        assert settings_after.json()["preferred_language"] == "hinglish"
        assert settings_after.json()["default_speed"] == 1.15

        recovered = c2.get(f"/api/jobs/{interrupted_id}")
        assert recovered.status_code == 200
        assert recovered.json()["status"] == "failed"
        assert "restart" in recovered.json()["error_message"].lower()

        # Delete cleans up cleanly
        assert c2.delete(f"/api/projects/{project_id}").status_code == 200
        assert c2.get(f"/api/projects/{project_id}").status_code == 404
