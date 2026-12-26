"""STT Phases 4-9 tests — formatter, Transcription/Settings persistence, companion Unicode & hotkey parsers, security."""

from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.core.config import Settings
from app.main import create_app

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))


def test_formatter_rules_and_meaning_preservation() -> None:
    from app.stt.formatter import FormatOptions, enhance_transcript

    raw = "so basically um i i dont know how to build real time speech to text using next.js and python"
    res = enhance_transcript(
        raw,
        FormatOptions(
            add_punctuation=True,
            remove_fillers=True,
            grammar_cleanup=True,
            custom_vocabulary=["Next.js", "Python"],
        ),
    )
    assert res.raw_text == raw  # raw untouched
    assert "um" not in res.enhanced_text.lower()
    assert "so basically" not in res.enhanced_text.lower()
    assert "I don't" in res.enhanced_text
    assert "real-time" in res.enhanced_text
    assert "speech-to-text" in res.enhanced_text
    assert "Next.js" in res.enhanced_text
    assert "Python" in res.enhanced_text
    assert res.enhanced_text.endswith(".")

    # Devanagari sentence gets Hindi danda (।)
    hi = enhance_transcript("नमस्ते दोस्तों यह हिंदी टेस्ट है", FormatOptions(add_punctuation=True))
    assert hi.enhanced_text.endswith("।")

    # Spoken list conversion
    lst = enhance_transcript(
        "I need first install Python second build API third test UI",
        FormatOptions(format_lists=True, add_punctuation=False),
    )
    assert "- Install Python" in lst.enhanced_text
    assert "- Build API" in lst.enhanced_text


def test_transcription_history_export_and_settings_persist_across_restart(tmp_path: Path) -> None:
    storage_dir = tmp_path / "storage"
    cfg = Settings(
        storage_dir=str(storage_dir),
        models_dir=str(tmp_path / "models"),
        database_url=f"sqlite:///{(storage_dir / 'stt_persist.db').as_posix()}",
        log_level="WARNING",
    )

    with TestClient(create_app(override_settings=cfg)) as c1:
        # Default settings must keep enhance_enabled=False & retain_audio=False
        s0 = c1.get("/api/stt/settings").json()
        assert s0["enhance_enabled"] is False
        assert s0["retain_audio"] is False
        assert s0["shortcut"] == "ctrl+space"

        s_upd = {**s0, "shortcut": "ctrl+shift+space", "shortcut_mode": "push_to_talk", "language": "hinglish"}
        assert c1.put("/api/stt/settings", json=s_upd).status_code == 200

        # Create transcription
        t = c1.post(
            "/api/stt/transcriptions",
            json={
                "title": "Hinglish Note",
                "transcript_raw": "yaar mujhe ek app banana hai using next.js and python",
                "transcript_enhanced": "Yaar mujhe ek app banana hai using Next.js and Python.",
                "language": "hinglish",
                "model_name": "small",
                "duration": 4.2,
            },
        )
        assert t.status_code == 201
        tid = t.json()["id"]

        # Format endpoint works independently
        f = c1.post(
            "/api/stt/format",
            json={
                "text": "um hello real time test",
                "add_punctuation": True,
                "remove_fillers": True,
                "grammar_cleanup": True,
            },
        )
        assert f.status_code == 200
        assert "Hello real-time test." == f.json()["enhanced_text"]

    # Restart simulation
    with TestClient(create_app(override_settings=cfg)) as c2:
        s_after = c2.get("/api/stt/settings").json()
        assert s_after["shortcut"] == "ctrl+shift+space"
        assert s_after["shortcut_mode"] == "push_to_talk"

        items = c2.get("/api/stt/transcriptions").json()
        assert any(i["id"] == tid for i in items)

        exp = c2.get(f"/api/stt/transcriptions/{tid}/export?mode=enhanced")
        assert exp.status_code == 200
        assert "Next.js and Python." in exp.text
        assert "attachment;" in exp.headers.get("content-disposition", "")

        assert c2.patch(f"/api/stt/transcriptions/{tid}", json={"title": "Renamed Note"}).status_code == 200
        assert c2.get(f"/api/stt/transcriptions/{tid}").json()["title"] == "Renamed Note"
        assert c2.delete(f"/api/stt/transcriptions/{tid}").status_code == 200
        assert c2.get(f"/api/stt/transcriptions/{tid}").status_code == 404


def test_companion_hotkey_parser_and_unicode_inserter_inputs() -> None:
    from companion.hotkey_listener import MOD_CONTROL, MOD_SHIFT, parse_shortcut
    from companion.win32_text_inserter import KEYEVENTF_UNICODE, build_unicode_inputs

    mods, vk, vks = parse_shortcut("ctrl+space")
    assert mods == MOD_CONTROL
    assert vk == 0x20
    assert len(vks) == 2

    mods2, vk2, _ = parse_shortcut("ctrl+shift+D")
    assert mods2 == (MOD_CONTROL | MOD_SHIFT)
    assert vk2 == ord("D")

    with pytest.raises(ValueError):
        parse_shortcut("space")  # missing modifier

    # Hindi Devanagari + English + punctuation encodes cleanly to KEYEVENTF_UNICODE down/up pairs
    sample = "नमस्ते Next.js!"
    events = build_unicode_inputs(sample)
    assert len(events) == len(sample) * 2
    assert all((e.union.ki.dwFlags & KEYEVENTF_UNICODE) != 0 for e in events)

    # Emoji surrogate pair produces 2 UTF-16 code units -> 4 SendInput events
    assert len(build_unicode_inputs("😀")) == 4


def test_stt_and_companion_security_no_shell_true() -> None:
    for folder in (ROOT / "backend" / "app" / "stt", ROOT / "companion"):
        for py in folder.rglob("*.py"):
            src = py.read_text(encoding="utf-8")
            assert "shell=True" not in src, f"Found shell=True in {py}"
