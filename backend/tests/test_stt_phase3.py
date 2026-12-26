"""STT Phase 3 tests — real Silero VAD v6 ONNX, dedup, Hindi/English/Hinglish Whisper-small & WebSocket."""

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
from app.stt.streaming import StreamingSessionConfig, StreamingSTTOrchestrator, merge_without_duplicate
from app.stt.vad import StreamingSileroVAD, VadConfig

REAL_SETTINGS = get_settings()
WHISPER_SMALL_READY = (REAL_SETTINGS.resolved_models_dir / "whisper" / "small" / "model.bin").is_file()
PHASE3_SAMPLES_DIR = REAL_SETTINGS.outputs_dir / "phase3_samples"


def _load_16k_mono(wav_path: Path, tmp_dir: Path) -> np.ndarray:
    dst = tmp_dir / f"{wav_path.stem}_16k.wav"
    AudioService(sample_rate=16000).normalize_to_wav(wav_path, dst, target_sample_rate=16000)
    data, sr = sf.read(str(dst), dtype="float32")
    assert sr == 16000
    return np.asarray(data, dtype=np.float32).reshape(-1)


def test_merge_without_duplicate_suppresses_overlaps() -> None:
    assert merge_without_duplicate("Hello world", "Hello world") == "Hello world"
    assert (
        merge_without_duplicate("Today we are building", "are building a local voice studio.")
        == "Today we are building a local voice studio."
    )
    assert (
        merge_without_duplicate("नमस्ते दोस्तों आज हम", "आज हम Python के बारे में बात करेंगे।")
        == "नमस्ते दोस्तों आज हम Python के बारे में बात करेंगे।"
    )
    assert merge_without_duplicate("", "First segment.") == "First segment."


def test_silero_vad_ignores_silence_and_detects_real_speech(tmp_path: Path) -> None:
    sample_en = PHASE3_SAMPLES_DIR / "sample_en_female.wav"
    if not sample_en.is_file():
        pytest.skip("Phase 3 speech sample not present.")

    vad = StreamingSileroVAD(VadConfig(threshold=0.5, min_silence_ms=600, pre_roll_ms=320))
    silence = np.zeros(16000, dtype=np.float32)  # 1s silence
    ev_sil = vad.push_audio(silence)
    assert not any(e.speech_started or e.completed_utterance is not None for e in ev_sil)

    speech = _load_16k_mono(sample_en, tmp_path)
    combined = np.concatenate([speech, np.zeros(16000, dtype=np.float32)])
    events = vad.push_audio(combined)
    started = [e for e in events if e.speech_started]
    ended = [e for e in events if e.completed_utterance is not None]
    assert len(started) >= 1
    assert len(ended) >= 1
    assert ended[0].completed_utterance is not None
    assert ended[0].completed_utterance.size > 16000 * 1.5  # full sentence captured, not cut off


@pytest.mark.skipif(not WHISPER_SMALL_READY, reason="faster-whisper-small weights not downloaded yet.")
def test_real_hindi_english_hinglish_transcription_and_ws_stream(tmp_path: Path) -> None:
    sample_en = PHASE3_SAMPLES_DIR / "sample_en_female.wav"
    sample_hi = PHASE3_SAMPLES_DIR / "sample_hi_female.wav"
    sample_hl = PHASE3_SAMPLES_DIR / "sample_hinglish_mixed.wav"
    if not (sample_en.is_file() and sample_hi.is_file() and sample_hl.is_file()):
        pytest.skip("Phase 3 real speech samples missing.")

    storage_dir = tmp_path / "storage"
    cfg = Settings(
        storage_dir=str(storage_dir),
        models_dir=str(REAL_SETTINGS.resolved_models_dir),
        database_url=f"sqlite:///{(storage_dir / 'stt_p3.db').as_posix()}",
        stt_default_model="small",
        stt_device="cpu",
        stt_compute_type="int8",
        log_level="WARNING",
    )

    with TestClient(create_app(override_settings=cfg)) as client:
        # 1. File transcription benchmark: English, Hindi, Hinglish
        for label, path, lang, expect_any in [
            ("EN", sample_en, "en", ["voice studio", "locally"]),
            ("HI", sample_hi, "hi", ["नमस्ते", "स्टूडियो", "स्वागत", "कहानी"]),
            ("HINGLISH", sample_hl, "hinglish", ["Python", "AI", "Voice", "offline"]),
        ]:
            t0 = time.perf_counter()
            res = client.post(
                "/api/stt/transcribe",
                data={
                    "model_id": "small",
                    "language": lang,
                    "custom_vocabulary": "Python, AI Voice Studio, offline",
                    "vad_filter": "true",
                },
                files={"file": (path.name, path.read_bytes(), "audio/wav")},
            )
            elapsed_ms = round((time.perf_counter() - t0) * 1000, 1)
            assert res.status_code == 200, res.text
            body = res.json()
            print(
                f"\n[STT BENCH {label}] lang={body['language']} ({body['language_probability']}) "
                f"dur={body['duration_sec']}s infer={body['inference_ms']}ms total={elapsed_ms}ms "
                f"device={body['device_used']}/{body['compute_type']} | TEXT: {body['text']}",
                flush=True,
            )
            assert len(body["text"]) > 10
            lower = body["text"].lower()
            assert any(tok.lower() in lower for tok in expect_any), f"{label} missed keywords in: {body['text']}"

        # 2. WebSocket streaming test (client_pcm): feed real English speech in 200ms frames + 1s trailing silence
        en_16k = _load_16k_mono(sample_en, tmp_path)
        payload = np.concatenate([en_16k, np.zeros(16000, dtype=np.float32)])
        chunk = 3200  # 200 ms @ 16 kHz

        received: list[dict] = []
        with client.websocket_connect("/api/stt/ws") as ws:
            ws.send_json(
                {
                    "type": "start",
                    "model_id": "small",
                    "language": "en",
                    "source": "client_pcm",
                    "silence_ms": 650,
                    "partial_interval_ms": 1500,
                }
            )
            st_msg = ws.receive_json()
            assert st_msg["type"] == "state" and st_msg["state"] == "listening"

            for offset in range(0, payload.size, chunk):
                ws.send_bytes(payload[offset : offset + chunk].astype(np.float32).tobytes())
            ws.send_json({"type": "stop"})

            for _ in range(120):
                msg = ws.receive_json()
                received.append(msg)
                if msg.get("type") == "state" and msg.get("state") == "completed":
                    break

        complete = next((m for m in received if m.get("type") == "complete"), None)
        assert complete is not None, f"No complete message received: {received}"
        print(f"\n[WS STREAM] full_text={complete['full_text']} | metrics={complete['metrics']}")
        assert "voice" in complete["full_text"].lower()
        finals = [m for m in received if m.get("type") == "final"]
        assert len(finals) >= 1
        assert [m["sequence_number"] for m in finals] == list(range(1, len(finals) + 1))

        # 3. Cancel check discards uncommitted audio cleanly
        with client.websocket_connect("/api/stt/ws") as ws:
            ws.send_json({"type": "start", "model_id": "small", "language": "en", "source": "client_pcm"})
            assert ws.receive_json()["state"] == "listening"
            ws.send_bytes(en_16k[:16000].tobytes())
            ws.send_json({"type": "cancel"})
            cancelled = False
            for _ in range(10):
                msg = ws.receive_json()
                if msg.get("type") == "state" and msg.get("cancelled") is True:
                    cancelled = True
                    break
            assert cancelled is True
