"""Windows global hotkey & push-to-talk listener using Win32 RegisterHotKey / GetAsyncKeyState."""

from __future__ import annotations

import ctypes
import sys
import threading
import time
from collections.abc import Callable
from ctypes import wintypes

WM_HOTKEY = 0x0312
WM_QUIT = 0x0012
MOD_ALT = 0x0001
MOD_CONTROL = 0x0002
MOD_SHIFT = 0x0004
MOD_WIN = 0x0008
MOD_NOREPEAT = 0x4000

_MOD_MAP = {
    "ctrl": MOD_CONTROL,
    "control": MOD_CONTROL,
    "alt": MOD_ALT,
    "shift": MOD_SHIFT,
    "win": MOD_WIN,
    "meta": MOD_WIN,
}

_MOD_VKS = {
    "ctrl": 0x11,
    "control": 0x11,
    "alt": 0x12,
    "shift": 0x10,
    "win": 0x5B,
    "meta": 0x5B,
}

_KEY_MAP: dict[str, int] = {
    "space": 0x20,
    "enter": 0x0D,
    "tab": 0x09,
    "esc": 0x1B,
    "escape": 0x1B,
    **{f"f{i}": 0x6F + i for i in range(1, 13)},
    **{chr(c): c for c in range(ord("A"), ord("Z") + 1)},
    **{str(d): 0x30 + d for d in range(10)},
}


def parse_shortcut(shortcut: str) -> tuple[int, int, list[int]]:
    """Parse 'ctrl+space' into (win32_modifiers, vk_code, all_vks_for_ptt).

    Raises ValueError on invalid or unsupported shortcut strings.
    """
    tokens = [t.strip().lower() for t in shortcut.split("+") if t.strip()]
    if len(tokens) < 2:
        raise ValueError(f"Shortcut '{shortcut}' must include at least one modifier and one key (e.g. ctrl+space).")

    mods = 0
    all_vks: list[int] = []
    main_key: str | None = None
    for tok in tokens:
        if tok in _MOD_MAP:
            mods |= _MOD_MAP[tok]
            all_vks.append(_MOD_VKS[tok])
        elif main_key is None:
            main_key = tok
        else:
            raise ValueError(f"Shortcut '{shortcut}' cannot contain multiple non-modifier keys.")

    if mods == 0 or main_key is None:
        raise ValueError(f"Invalid shortcut '{shortcut}'.")

    lookup = main_key.upper() if len(main_key) == 1 and main_key.isalpha() else main_key
    vk = _KEY_MAP.get(lookup)
    if vk is None:
        raise ValueError(f"Unsupported key '{main_key}' in shortcut '{shortcut}'.")
    all_vks.append(vk)
    return mods, vk, all_vks


class GlobalHotkeyListener:
    """Listens globally for Toggle or Push-to-Talk hotkey without requiring admin rights."""

    def __init__(
        self,
        shortcut: str,
        mode: str,
        on_start: Callable[[], None],
        on_stop: Callable[[], None],
        on_error: Callable[[str], None],
    ) -> None:
        self.shortcut = shortcut
        self.mode = mode  # toggle | push_to_talk
        self.on_start = on_start
        self.on_stop = on_stop
        self.on_error = on_error
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._thread_id: int | None = None
        self._active = False

    def start(self) -> None:
        if sys.platform != "win32":
            self.on_error("Global hotkeys require Windows 11.")
            return
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._run, daemon=True, name="avs_hotkey")
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread_id:
            try:
                ctypes.windll.user32.PostThreadMessageW(self._thread_id, WM_QUIT, 0, 0)
            except Exception:
                pass

    def _run(self) -> None:
        try:
            mods, vk, all_vks = parse_shortcut(self.shortcut)
        except ValueError as exc:
            self.on_error(str(exc))
            return

        if self.mode == "push_to_talk":
            self._run_push_to_talk(all_vks)
        else:
            self._run_toggle(mods, vk)

    def _run_toggle(self, mods: int, vk: int) -> None:
        user32 = ctypes.windll.user32
        self._thread_id = ctypes.windll.kernel32.GetCurrentThreadId()
        hotkey_id = 1
        if not user32.RegisterHotKey(None, hotkey_id, mods | MOD_NOREPEAT, vk):
            self.on_error(
                f"Shortcut '{self.shortcut}' is already used by another app. Change it in Voice Typing Settings."
            )
            return
        try:
            msg = wintypes.MSG()
            while not self._stop_event.is_set():
                ret = user32.GetMessageW(ctypes.byref(msg), None, 0, 0)
                if ret <= 0:
                    break
                if msg.message == WM_HOTKEY and msg.wParam == hotkey_id:
                    self._active = not self._active
                    if self._active:
                        self.on_start()
                    else:
                        self.on_stop()
        finally:
            user32.UnregisterHotKey(None, hotkey_id)

    def _run_push_to_talk(self, all_vks: list[int]) -> None:
        user32 = ctypes.windll.user32
        was_down = False
        while not self._stop_event.is_set():
            is_down = all((user32.GetAsyncKeyState(vk) & 0x8000) != 0 for vk in all_vks)
            if is_down and not was_down:
                was_down = True
                self.on_start()
            elif not is_down and was_down:
                was_down = False
                self.on_stop()
            time.sleep(0.025)
