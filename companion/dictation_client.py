"""Native Windows global voice typing companion client.

Connects global hotkey + non-focus-stealing floating overlay to the local AI Voice Studio
WebSocket STT server (ws://127.0.0.1:8000/api/stt/ws), formats optional output, saves
history, and inserts Unicode Hindi/English/Hinglish text at the active Windows cursor.
"""

from __future__ import annotations

import asyncio
import ctypes
import json
import queue
import sys
import threading
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from companion.hotkey_listener import GlobalHotkeyListener
from companion.overlay import FloatingOverlay
from companion.win32_text_inserter import Win32TextInserter

API_BASE = "http://127.0.0.1:8000"
WS_URL = "ws://127.0.0.1:8000/api/stt/ws"


def _http_json(method: str, path: str, body: dict | None = None) -> dict | None:
    url = f"{API_BASE}{path}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if data else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            return json.loads(resp.read().decode("utf-8"))
    except Exception:
        return None


def _get_foreground_hwnd() -> int | None:
    if sys.platform != "win32":
        return None
    try:
        return int(ctypes.windll.user32.GetForegroundWindow()) or None
    except Exception:
        return None


class DictationCompanion:
    def __init__(self) -> None:
        self.ui_queue: queue.Queue[tuple] = queue.Queue()
        self.inserter = Win32TextInserter()
        self.target_hwnd: int | None = None
        self.settings = self._load_settings()
        self._recording = False
        self._ws_loop: asyncio.AbstractEventLoop | None = None
        self._ws_send_queue: asyncio.Queue | None = None

        self.overlay = FloatingOverlay(
            on_stop=self.trigger_stop,
            on_cancel=self.trigger_cancel,
            always_on_top=bool(self.settings.get("overlay_always_on_top", True)),
        )
        self.listener = GlobalHotkeyListener(
            shortcut=str(self.settings.get("shortcut") or "ctrl+space"),
            mode=str(self.settings.get("shortcut_mode") or "toggle"),
            on_start=self.trigger_start,
            on_stop=self.trigger_stop,
            on_error=lambda msg: self.ui_queue.put(("error", msg)),
        )

    def _load_settings(self) -> dict:
        data = _http_json("GET", "/api/stt/settings")
        if isinstance(data, dict):
            return data
        return {
            "model_name": "small",
            "language": "hinglish",
            "shortcut": "ctrl+space",
            "shortcut_mode": "toggle",
            "vad_threshold": 0.5,
            "silence_ms": 750,
            "partial_interval_ms": 1100,
            "auto_insert_text": True,
            "copy_to_clipboard": True,
            "enhance_enabled": False,
            "save_history": True,
            "overlay_visible": True,
            "overlay_always_on_top": True,
            "custom_vocabulary": "Next.js, Python, FastAPI, SQLite, FFmpeg, VS Code",
        }

    def trigger_start(self) -> None:
        if self._recording:
            return
        self.settings = self._load_settings()
        self.target_hwnd = _get_foreground_hwnd()
        self._recording = True
        self.ui_queue.put(("show", "LISTENING", "Listening...", 0.0, 0.0))
        threading.Thread(target=self._run_ws_session, daemon=True, name="avs_dict_ws").start()

    def trigger_stop(self) -> None:
        if not self._recording:
            return
        self._recording = False
        self.ui_queue.put(("update", "PROCESSING", "Finalizing transcript...", 0.0, 0.0))
        if self._ws_loop and self._ws_send_queue:
            self._ws_loop.call_soon_threadsafe(self._ws_send_queue.put_nowait, {"type": "stop"})

    def trigger_cancel(self) -> None:
        self._recording = False
        if self._ws_loop and self._ws_send_queue:
            self._ws_loop.call_soon_threadsafe(self._ws_send_queue.put_nowait, {"type": "cancel"})
        self.ui_queue.put(("hide",))

    def _run_ws_session(self) -> None:
        asyncio.run(self._ws_session_async())

    async def _ws_session_async(self) -> None:
        import websockets

        self._ws_loop = asyncio.get_running_loop()
        self._ws_send_queue = asyncio.Queue()
        vocab = [w.strip() for w in str(self.settings.get("custom_vocabulary") or "").split(",") if w.strip()]

        try:
            async with websockets.connect(WS_URL, max_size=4 * 1024 * 1024) as ws:
                await ws.send(
                    json.dumps(
                        {
                            "type": "start",
                            "model_id": self.settings.get("model_name") or "small",
                            "language": self.settings.get("language") or "hinglish",
                            "source": "server_mic",
                            "device_index": self.settings.get("input_device_index"),
                            "vad_threshold": self.settings.get("vad_threshold") or 0.5,
                            "silence_ms": self.settings.get("silence_ms") or 750,
                            "partial_interval_ms": self.settings.get("partial_interval_ms") or 1100,
                            "custom_vocabulary": vocab,
                        }
                    )
                )

                async def sender() -> None:
                    while True:
                        assert self._ws_send_queue is not None
                        cmd = await self._ws_send_queue.get()
                        await ws.send(json.dumps(cmd))
                        if cmd.get("type") in {"stop", "cancel"}:
                            return

                send_task = asyncio.create_task(sender())
                duration = 0.0
                rms = 0.0
                async for raw in ws:
                    msg = json.loads(raw)
                    mtype = msg.get("type")
                    if mtype == "level":
                        duration = float(msg.get("duration_sec") or 0.0)
                        rms = float(msg.get("rms") or 0.0)
                        if self._recording:
                            self.ui_queue.put(("level", duration, rms))
                    elif mtype == "partial":
                        self.ui_queue.put(("update", "LISTENING", msg.get("full_text") or msg.get("text") or "", duration, rms))
                    elif mtype == "final":
                        self.ui_queue.put(("update", "LISTENING", msg.get("full_text") or msg.get("text") or "", duration, rms))
                    elif mtype == "error":
                        self._recording = False
                        self.ui_queue.put(("error", msg.get("message") or "Dictation error"))
                        break
                    elif mtype == "complete":
                        raw_text = (msg.get("full_text") or "").strip()
                        final_text = raw_text
                        enhanced_text = None
                        if raw_text and self.settings.get("enhance_enabled"):
                            fmt = _http_json(
                                "POST",
                                "/api/stt/format",
                                {
                                    "text": raw_text,
                                    "add_punctuation": bool(self.settings.get("add_punctuation", True)),
                                    "remove_fillers": bool(self.settings.get("remove_fillers", False)),
                                    "grammar_cleanup": bool(self.settings.get("grammar_cleanup", False)),
                                    "format_paragraphs": bool(self.settings.get("format_paragraphs", False)),
                                    "format_lists": bool(self.settings.get("format_lists", False)),
                                    "custom_vocabulary": vocab,
                                },
                            )
                            if fmt and fmt.get("enhanced_text"):
                                enhanced_text = fmt["enhanced_text"]
                                final_text = enhanced_text

                        if raw_text and self.settings.get("save_history", True):
                            _http_json(
                                "POST",
                                "/api/stt/transcriptions",
                                {
                                    "title": raw_text[:48] or "Global Dictation",
                                    "transcript_raw": raw_text,
                                    "transcript_enhanced": enhanced_text,
                                    "language": self.settings.get("language") or "hinglish",
                                    "model_name": self.settings.get("model_name") or "small",
                                    "duration": float((msg.get("metrics") or {}).get("total_audio_sec") or duration),
                                },
                            )

                        if final_text:
                            res = self.inserter.insert(
                                final_text,
                                auto_insert=bool(self.settings.get("auto_insert_text", True)),
                                allow_clipboard_fallback=bool(self.settings.get("copy_to_clipboard", True)),
                                target_hwnd=self.target_hwnd,
                            )
                            status_tag = "COMPLETED" if res.ok else "ERROR"
                            self.ui_queue.put(("done", status_tag, f"{res.message} — {final_text[:80]}"))
                        else:
                            self.ui_queue.put(("done", "COMPLETED", "No speech detected."))
                        break
                send_task.cancel()
        except Exception as exc:
            self._recording = False
            self.ui_queue.put(("error", f"Backend unavailable ({API_BASE}): {exc}"))
        finally:
            self._ws_loop = None
            self._ws_send_queue = None

    def _poll_ui(self) -> None:
        last_dur = 0.0
        last_rms = 0.0
        while not self.ui_queue.empty():
            ev = self.ui_queue.get_nowait()
            kind = ev[0]
            if kind == "show":
                if self.settings.get("overlay_visible", True):
                    self.overlay.show()
                self.overlay.update_status(ev[1], ev[2], ev[3], ev[4])
            elif kind == "update":
                self.overlay.update_status(ev[1], ev[2], ev[3], ev[4])
            elif kind == "level":
                last_dur, last_rms = ev[1], ev[2]
                self.overlay.update_status("LISTENING", "", last_dur, last_rms)
            elif kind == "error":
                self.overlay.show()
                self.overlay.update_status("ERROR", str(ev[1]), 0.0, 0.0)
                self.overlay.root.after(3200, self.overlay.hide)
            elif kind == "done":
                self.overlay.update_status(ev[1], str(ev[2]), 0.0, 0.0)
                self.overlay.root.after(1400, self.overlay.hide)
            elif kind == "hide":
                self.overlay.hide()
        self.overlay.root.after(60, self._poll_ui)

    def run(self) -> None:
        shortcut = str(self.settings.get("shortcut") or "ctrl+space")
        mode = str(self.settings.get("shortcut_mode") or "toggle")
        print(f"AI Voice Studio Global Dictation ready. Shortcut: {shortcut} ({mode}). Close window/Ctrl+C to exit.")
        self.listener.start()
        self.overlay.root.after(60, self._poll_ui)
        try:
            self.overlay.root.mainloop()
        finally:
            self.listener.stop()


if __name__ == "__main__":
    DictationCompanion().run()
