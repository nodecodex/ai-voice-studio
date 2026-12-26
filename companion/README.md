# Windows Global Dictation Companion

Lightweight native Windows companion enabling Wispr Flow-style global voice typing across Chrome, Notepad, VS Code, WhatsApp Web, and other desktop apps.

## Run
1. Start the backend (`start.bat` or uvicorn on `127.0.0.1:8000`).
2. Run `start-dictation.bat` from the project root.
3. Place your cursor in any Windows text field and press **`Ctrl + Space`** (customizable in **Voice to Text → Settings**).

## Components
- `hotkey_listener.py`: Win32 `RegisterHotKey` (Toggle) & `GetAsyncKeyState` (Push-to-Talk) — zero admin rights required, detects shortcut conflicts cleanly.
- `overlay.py`: Draggable, always-on-top `tkinter` overlay with `WS_EX_NOACTIVATE` so keyboard focus stays in your active app.
- `win32_text_inserter.py`: Direct Win32 `SendInput` (`KEYEVENTF_UNICODE`) supporting Hindi Devanagari + English punctuation + surrogate pairs, with safe clipboard backup/paste/restore fallback and duplicate insertion suppression.
- `dictation_client.py`: Connects to `ws://127.0.0.1:8000/api/stt/ws` (localhost-only, zero external cloud calls).
