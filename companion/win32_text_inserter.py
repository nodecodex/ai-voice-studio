"""Safe Windows Unicode text insertion engine using Win32 SendInput + clipboard-paste fallback.

Supports Hindi Devanagari, English punctuation, and UTF-16 surrogate pairs without
clobbering clipboard history. Includes duplicate-insertion debounce protection.
"""

from __future__ import annotations

import ctypes
import sys
import time
from ctypes import wintypes
from dataclasses import dataclass

INPUT_KEYBOARD = 1
KEYEVENTF_KEYUP = 0x0002
KEYEVENTF_UNICODE = 0x0004
VK_CONTROL = 0x11
VK_V = 0x56
CF_UNICODETEXT = 13
GMEM_MOVEABLE = 0x0002


class KEYBDINPUT(ctypes.Structure):
    _fields_ = [
        ("wVk", wintypes.WORD),
        ("wScan", wintypes.WORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong)),
    ]


class MOUSEINPUT(ctypes.Structure):
    _fields_ = [
        ("dx", wintypes.LONG),
        ("dy", wintypes.LONG),
        ("mouseData", wintypes.DWORD),
        ("dwFlags", wintypes.DWORD),
        ("time", wintypes.DWORD),
        ("dwExtraInfo", ctypes.POINTER(ctypes.c_ulong)),
    ]


class HARDWAREINPUT(ctypes.Structure):
    _fields_ = [
        ("uMsg", wintypes.DWORD),
        ("wParamL", wintypes.WORD),
        ("wParamH", wintypes.WORD),
    ]


class _INPUT_UNION(ctypes.Union):
    _fields_ = [("ki", KEYBDINPUT), ("mi", MOUSEINPUT), ("hi", HARDWAREINPUT)]


class INPUT(ctypes.Structure):
    _fields_ = [("type", wintypes.DWORD), ("union", _INPUT_UNION)]


def build_unicode_inputs(text: str) -> list[INPUT]:
    """Encode arbitrary Unicode (incl. Hindi Devanagari & surrogate pairs) to SendInput events."""
    events: list[INPUT] = []
    if not text:
        return events
    raw_u16 = text.encode("utf-16-le")
    for idx in range(0, len(raw_u16), 2):
        code_unit = int.from_bytes(raw_u16[idx : idx + 2], "little")
        # Normalize CRLF/LF cleanly to Enter keystroke if present
        if code_unit == 0x000D:
            continue
        if code_unit == 0x000A:
            events.append(
                INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(wVk=0x0D, wScan=0, dwFlags=0, time=0, dwExtraInfo=None)))
            )
            events.append(
                INPUT(
                    type=INPUT_KEYBOARD,
                    union=_INPUT_UNION(ki=KEYBDINPUT(wVk=0x0D, wScan=0, dwFlags=KEYEVENTF_KEYUP, time=0, dwExtraInfo=None)),
                )
            )
            continue
        events.append(
            INPUT(
                type=INPUT_KEYBOARD,
                union=_INPUT_UNION(ki=KEYBDINPUT(wVk=0, wScan=code_unit, dwFlags=KEYEVENTF_UNICODE, time=0, dwExtraInfo=None)),
            )
        )
        events.append(
            INPUT(
                type=INPUT_KEYBOARD,
                union=_INPUT_UNION(
                    ki=KEYBDINPUT(wVk=0, wScan=code_unit, dwFlags=KEYEVENTF_UNICODE | KEYEVENTF_KEYUP, time=0, dwExtraInfo=None)
                ),
            )
        )
    return events


def _read_clipboard_unicode() -> str | None:
    if sys.platform != "win32":
        return None
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    user32.GetClipboardData.restype = wintypes.HANDLE

    if not user32.OpenClipboard(None):
        return None
    try:
        handle = user32.GetClipboardData(CF_UNICODETEXT)
        if not handle:
            return None
        ptr = kernel32.GlobalLock(handle)
        if not ptr:
            return None
        try:
            return ctypes.wstring_at(ptr)
        finally:
            kernel32.GlobalUnlock(handle)
    finally:
        user32.CloseClipboard()


def _write_clipboard_unicode(text: str) -> bool:
    if sys.platform != "win32":
        return False
    user32 = ctypes.windll.user32
    kernel32 = ctypes.windll.kernel32
    kernel32.GlobalAlloc.argtypes = [wintypes.UINT, ctypes.c_size_t]
    kernel32.GlobalAlloc.restype = wintypes.HGLOBAL
    kernel32.GlobalLock.argtypes = [wintypes.HGLOBAL]
    kernel32.GlobalLock.restype = ctypes.c_void_p
    kernel32.GlobalUnlock.argtypes = [wintypes.HGLOBAL]
    user32.SetClipboardData.argtypes = [wintypes.UINT, wintypes.HANDLE]
    user32.SetClipboardData.restype = wintypes.HANDLE

    encoded = (text + "\x00").encode("utf-16-le")
    for _ in range(5):
        if user32.OpenClipboard(None):
            break
        time.sleep(0.02)
    else:
        return False

    try:
        user32.EmptyClipboard()
        hmem = kernel32.GlobalAlloc(GMEM_MOVEABLE, len(encoded))
        if not hmem:
            return False
        ptr = kernel32.GlobalLock(hmem)
        if not ptr:
            return False
        ctypes.memmove(ptr, encoded, len(encoded))
        kernel32.GlobalUnlock(hmem)
        user32.SetClipboardData(CF_UNICODETEXT, hmem)
        return True
    finally:
        user32.CloseClipboard()


def _send_ctrl_v() -> int:
    seq = [
        INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(wVk=VK_CONTROL, wScan=0, dwFlags=0, time=0, dwExtraInfo=None))),
        INPUT(type=INPUT_KEYBOARD, union=_INPUT_UNION(ki=KEYBDINPUT(wVk=VK_V, wScan=0, dwFlags=0, time=0, dwExtraInfo=None))),
        INPUT(
            type=INPUT_KEYBOARD,
            union=_INPUT_UNION(ki=KEYBDINPUT(wVk=VK_V, wScan=0, dwFlags=KEYEVENTF_KEYUP, time=0, dwExtraInfo=None)),
        ),
        INPUT(
            type=INPUT_KEYBOARD,
            union=_INPUT_UNION(ki=KEYBDINPUT(wVk=VK_CONTROL, wScan=0, dwFlags=KEYEVENTF_KEYUP, time=0, dwExtraInfo=None)),
        ),
    ]
    arr = (INPUT * len(seq))(*seq)
    return int(ctypes.windll.user32.SendInput(len(seq), ctypes.byref(arr), ctypes.sizeof(INPUT)))


@dataclass
class InsertResult:
    ok: bool
    method: str  # sendinput | clipboard_paste | clipboard_only | skipped_duplicate | failed
    message: str


class Win32TextInserter:
    """Inserts Unicode text safely into the active Windows cursor target."""

    def __init__(self) -> None:
        self._last_text = ""
        self._last_ts = 0.0

    def insert(
        self,
        text: str,
        *,
        auto_insert: bool = True,
        allow_clipboard_fallback: bool = True,
        target_hwnd: int | None = None,
    ) -> InsertResult:
        clean = text.strip()
        if not clean:
            return InsertResult(ok=False, method="failed", message="No text to insert.")

        now = time.monotonic()
        if clean == self._last_text and (now - self._last_ts) < 1.0:
            return InsertResult(ok=True, method="skipped_duplicate", message="Duplicate insertion suppressed.")

        if sys.platform != "win32":
            return InsertResult(ok=False, method="failed", message="Win32 insertion is Windows-only.")

        if not auto_insert:
            copied = _write_clipboard_unicode(clean)
            if copied:
                self._last_text, self._last_ts = clean, now
                return InsertResult(ok=True, method="clipboard_only", message="Copied to clipboard.")
            return InsertResult(ok=False, method="failed", message="Clipboard write failed.")

        if target_hwnd:
            try:
                ctypes.windll.user32.SetForegroundWindow(target_hwnd)
                time.sleep(0.05)
            except Exception:
                pass

        # Strategy 1: Direct Win32 SendInput KEYEVENTF_UNICODE (never touches clipboard!)
        # For very long strings (>300 chars), prefer clipboard-paste fallback if allowed for speed & reliability.
        if len(clean) <= 300:
            events = build_unicode_inputs(clean)
            sent_total = 0
            chunk_size = 64
            for i in range(0, len(events), chunk_size):
                batch = events[i : i + chunk_size]
                arr = (INPUT * len(batch))(*batch)
                sent_total += int(ctypes.windll.user32.SendInput(len(batch), ctypes.byref(arr), ctypes.sizeof(INPUT)))
                time.sleep(0.01)
            if sent_total == len(events):
                self._last_text, self._last_ts = clean, now
                return InsertResult(ok=True, method="sendinput", message="Inserted via Unicode SendInput.")

        # Strategy 2: Safe clipboard backup -> paste -> restore
        if allow_clipboard_fallback:
            prior = _read_clipboard_unicode()
            if _write_clipboard_unicode(clean):
                sent = _send_ctrl_v()
                time.sleep(0.18)  # give target app time to read clipboard
                if prior is not None:
                    _write_clipboard_unicode(prior)
                if sent == 4:
                    self._last_text, self._last_ts = clean, now
                    return InsertResult(ok=True, method="clipboard_paste", message="Inserted via clipboard paste (restored).")
                return InsertResult(
                    ok=False,
                    method="clipboard_only",
                    message="Text copied to clipboard; paste manually with Ctrl+V.",
                )

        return InsertResult(ok=False, method="failed", message="Failed to insert text; use manual Copy.")
