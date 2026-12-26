"""Non-focus-stealing, draggable, always-on-top floating recording overlay (tkinter + Win32)."""

from __future__ import annotations

import ctypes
import sys
import tkinter as tk
from collections.abc import Callable

GWL_EXSTYLE = -20
WS_EX_NOACTIVATE = 0x08000000
WS_EX_TOPMOST = 0x00000008
WS_EX_TOOLWINDOW = 0x00000080
SWP_NOMOVE = 0x0002
SWP_NOSIZE = 0x0001
SWP_NOACTIVATE = 0x0010
HWND_TOPMOST = -1


def _apply_no_activate(root: tk.Tk, always_on_top: bool = True) -> None:
    if sys.platform != "win32":
        return
    try:
        hwnd = int(root.wm_frame(), 16)
        user32 = ctypes.windll.user32
        ex_style = user32.GetWindowLongW(hwnd, GWL_EXSTYLE)
        flags = ex_style | WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW
        if always_on_top:
            flags |= WS_EX_TOPMOST
        user32.SetWindowLongW(hwnd, GWL_EXSTYLE, flags)
        if always_on_top:
            user32.SetWindowPos(hwnd, HWND_TOPMOST, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE)
    except Exception:
        pass


class FloatingOverlay:
    """Minimal editorial overlay matching DESIGN.md (#FFFFFF / #000000 / #3B5BFF / #FFE600)."""

    def __init__(
        self,
        on_stop: Callable[[], None],
        on_cancel: Callable[[], None],
        always_on_top: bool = True,
    ) -> None:
        self.root = tk.Tk()
        self.root.title("AI Voice Studio Dictation")
        self.root.overrideredirect(True)
        self.root.configure(bg="#000000")
        self.root.attributes("-topmost", always_on_top)
        self._always_on_top = always_on_top
        self._on_stop = on_stop
        self._on_cancel = on_cancel
        self._drag_x = 0
        self._drag_y = 0

        # Position centered near bottom of primary screen
        sw = self.root.winfo_screenwidth()
        sh = self.root.winfo_screenheight()
        w, h = 420, 96
        self.root.geometry(f"{w}x{h}+{(sw - w) // 2}+{sh - h - 72}")

        inner = tk.Frame(self.root, bg="#FFFFFF", bd=0, padx=12, pady=10)
        inner.pack(fill="both", expand=True, padx=2, pady=2)

        top = tk.Frame(inner, bg="#FFFFFF")
        top.pack(fill="x")

        self.dot = tk.Canvas(top, width=12, height=12, bg="#FFFFFF", highlightthickness=0)
        self.dot.pack(side="left", padx=(0, 8))
        self._dot_id = self.dot.create_oval(1, 1, 11, 11, fill="#3B5BFF", outline="#000000")

        self.state_label = tk.Label(
            top,
            text="IDLE",
            bg="#FFFFFF",
            fg="#000000",
            font=("Segoe UI", 9, "bold"),
        )
        self.state_label.pack(side="left")

        self.timer_label = tk.Label(
            top,
            text="0.0s",
            bg="#FFFFFF",
            fg="#3B5BFF",
            font=("Consolas", 9, "bold"),
        )
        self.timer_label.pack(side="left", padx=8)

        self.cancel_btn = tk.Button(
            top,
            text="Cancel",
            command=self._on_cancel,
            bg="#FFFFFF",
            fg="#000000",
            relief="solid",
            bd=1,
            font=("Segoe UI", 8, "bold"),
            padx=8,
            pady=2,
            cursor="hand2",
        )
        self.cancel_btn.pack(side="right", padx=(4, 0))

        self.stop_btn = tk.Button(
            top,
            text="STOP",
            command=self._on_stop,
            bg="#FFE600",
            fg="#000000",
            relief="solid",
            bd=1,
            font=("Segoe UI", 8, "bold"),
            padx=10,
            pady=2,
            cursor="hand2",
        )
        self.stop_btn.pack(side="right")

        # Waveform level meter
        self.meter = tk.Canvas(inner, width=390, height=12, bg="#F5F6FA", highlightthickness=0)
        self.meter.pack(fill="x", pady=(6, 4))
        self._bars = [
            self.meter.create_rectangle(i * 12 + 2, 5, i * 12 + 9, 7, fill="#D4D9E6", width=0)
            for i in range(32)
        ]

        # Live partial transcript preview
        self.preview_label = tk.Label(
            inner,
            text="Press Ctrl+Space to start dictating...",
            bg="#FFFFFF",
            fg="#444444",
            font=("Segoe UI", 9),
            anchor="w",
            justify="left",
            wraplength=390,
        )
        self.preview_label.pack(fill="x")

        # Make draggable across screen
        for widget in (inner, top, self.state_label, self.timer_label, self.preview_label):
            widget.bind("<ButtonPress-1>", self._start_drag)
            widget.bind("<B1-Motion>", self._on_drag)

        self.root.update_idletasks()
        _apply_no_activate(self.root, always_on_top)
        self.root.withdraw()

    def _start_drag(self, event: tk.Event) -> None:
        self._drag_x = event.x
        self._drag_y = event.y

    def _on_drag(self, event: tk.Event) -> None:
        x = self.root.winfo_x() + (event.x - self._drag_x)
        y = self.root.winfo_y() + (event.y - self._drag_y)
        self.root.geometry(f"+{x}+{y}")

    def show(self) -> None:
        self.root.deiconify()
        _apply_no_activate(self.root, self._always_on_top)

    def hide(self) -> None:
        self.root.withdraw()

    def update_status(self, state: str, preview: str = "", duration_sec: float = 0.0, rms: float = 0.0) -> None:
        label = state.upper()
        self.state_label.config(text=label)
        self.timer_label.config(text=f"{duration_sec:.1f}s")
        color_map = {
            "IDLE": "#666666",
            "LISTENING": "#FFE600",
            "PROCESSING": "#3B5BFF",
            "COMPLETED": "#2A3FCC",
            "ERROR": "#B91C1C",
        }
        self.dot.itemconfig(self._dot_id, fill=color_map.get(label, "#3B5BFF"))
        if preview:
            self.preview_label.config(text=preview[-140:])

        # Simple responsive waveform bars
        active_bars = int(round(min(1.0, rms * 1.4) * len(self._bars)))
        for idx, bar in enumerate(self._bars):
            if idx < active_bars and label == "LISTENING":
                h = 2 + (idx % 4) * 1.2
                self.meter.coords(bar, idx * 12 + 2, 6 - h, idx * 12 + 9, 6 + h)
                self.meter.itemconfig(bar, fill="#3B5BFF")
            else:
                self.meter.coords(bar, idx * 12 + 2, 5, idx * 12 + 9, 7)
                self.meter.itemconfig(bar, fill="#D4D9E6")
