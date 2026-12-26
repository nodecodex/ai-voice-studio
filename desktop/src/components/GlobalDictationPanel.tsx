import { useCallback, useEffect, useState } from "react";
import { AppWindow, Eye, EyeOff, Keyboard, Send } from "lucide-react";
import {
  detectCurrentWindow,
  disableGlobalHotkey,
  enableGlobalHotkey,
  formatIpcError,
  getGlobalDictationSnapshot,
  hideOverlayPreview,
  isTauriRuntime,
  showOverlayPreview,
  testInsertText,
} from "@/services/tauri";
import type { ActiveWindowInfo, GlobalDictationSnapshot, SttLanguage } from "@/types/desktop";

export function GlobalDictationPanel() {
  const native = isTauriRuntime();
  const [snapshot, setSnapshot] = useState<GlobalDictationSnapshot | null>(null);
  const [shortcut, setShortcut] = useState("Ctrl+Space");
  const [mode, setMode] = useState<"toggle" | "push_to_talk">("toggle");
  const [autoInsert, setAutoInsert] = useState(true);
  const [clipboardFallback, setClipboardFallback] = useState(true);
  const [alwaysOnTop, setAlwaysOnTop] = useState(true);
  const [language, setLanguage] = useState<SttLanguage>("auto");
  const [activeWin, setActiveWin] = useState<ActiveWindowInfo | null>(null);
  const [testText, setTestText] = useState("नमस्ते from AI Voice Studio! Testing Unicode.");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadSnapshot = useCallback(async () => {
    if (!native) return;
    const snap = await getGlobalDictationSnapshot();
    if (snap) {
      setSnapshot(snap);
      setShortcut(snap.config.shortcut);
      setMode(snap.config.mode);
      setAutoInsert(snap.config.auto_insert_text);
      setClipboardFallback(snap.config.allow_clipboard_fallback);
      setAlwaysOnTop(snap.config.overlay_always_on_top);
      setLanguage(snap.config.language);
    }
  }, [native]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  const handleToggleHotkey = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (snapshot?.hotkey.native_registered) {
        const next = await disableGlobalHotkey();
        setSnapshot(next);
        setNotice("Global hotkey unregistered.");
      } else {
        const next = await enableGlobalHotkey({
          shortcut,
          mode,
          auto_insert_text: autoInsert,
          allow_clipboard_fallback: clipboardFallback,
          overlay_always_on_top: alwaysOnTop,
          engine_id: "faster-whisper",
          model_id: "small",
          language,
          device_index: null,
        });
        setSnapshot(next);
        setNotice(`Registered global shortcut: ${shortcut} (${mode}).`);
      }
    } catch (err) {
      setError(formatIpcError(err, "Failed updating global hotkey"));
    } finally {
      setBusy(false);
    }
  };

  const handleDetectWindow = async () => {
    const win = await detectCurrentWindow();
    setActiveWin(win);
  };

  const handleTestInsert = async () => {
    setBusy(true);
    setError(null);
    setNotice("Switch to Notepad / VS Code / Chrome now — inserting in 2 seconds...");
    try {
      const res = await testInsertText(testText, clipboardFallback, 2000);
      if (res.inserted) {
        setNotice(`Inserted ${res.char_count} char(s) via ${res.method}.`);
      } else {
        setError(res.error ?? `Skipped (${res.method}).`);
      }
    } catch (err) {
      setError(formatIpcError(err, "Insertion test failed"));
    } finally {
      setBusy(false);
    }
  };

  const registered = Boolean(snapshot?.hotkey.native_registered);

  return (
    <div className="surface-card space-y-4 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">
            System-Wide Dictation & Floating Overlay (Win32)
          </h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--ink-secondary)" }}>
            Native Rust global hotkey, <code className="font-mono">WS_EX_NOACTIVATE</code> overlay, Unicode <code className="font-mono">SendInput</code> + clipboard restore, and system tray.
          </p>
        </div>
        <span
          className="badge-flat font-mono"
          style={
            registered
              ? {
                  backgroundColor: "var(--accent-soft)",
                  color: "var(--accent)",
                  borderColor: "var(--accent)",
                }
              : undefined
          }
        >
          {registered ? `ACTIVE · ${snapshot?.hotkey.active_shortcut}` : "INACTIVE"}
        </span>
      </div>

      {error && <div className="alert-error">{error}</div>}
      {notice && <div className="alert-info">{notice}</div>}

      <div className="grid gap-3 text-xs sm:grid-cols-3">
        <label className="min-w-0 space-y-1">
          <span style={{ color: "var(--ink-secondary)" }}>Global Shortcut</span>
          <input
            type="text"
            value={shortcut}
            disabled={registered}
            onChange={(e) => setShortcut(e.target.value)}
            placeholder="Ctrl+Space"
            className="w-full px-3 py-2 font-mono text-xs"
          />
        </label>

        <label className="min-w-0 space-y-1">
          <span style={{ color: "var(--ink-secondary)" }}>Shortcut Mode</span>
          <select
            value={mode}
            disabled={registered}
            onChange={(e) => setMode(e.target.value as "toggle" | "push_to_talk")}
            className="w-full px-2.5 py-2 text-xs"
          >
            <option value="toggle">Toggle (press to start/stop)</option>
            <option value="push_to_talk">Push-to-Talk (hold while speaking)</option>
          </select>
        </label>

        <label className="min-w-0 space-y-1">
          <span style={{ color: "var(--ink-secondary)" }}>Global Dictation Language</span>
          <select
            value={language}
            disabled={registered}
            onChange={(e) => setLanguage(e.target.value as SttLanguage)}
            className="w-full px-2.5 py-2 text-xs"
          >
            <option value="auto">Auto Detect</option>
            <option value="hi">Hindi (हिन्दी)</option>
            <option value="en">English</option>
            <option value="hinglish">Hinglish / Mixed</option>
          </select>
        </label>
      </div>

      <div className="flex flex-wrap gap-4 text-xs" style={{ color: "var(--ink-secondary)" }}>
        <label className="inline-flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={autoInsert}
            disabled={registered}
            onChange={(e) => setAutoInsert(e.target.checked)}
          />
          Auto-insert at cursor
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={clipboardFallback}
            disabled={registered}
            onChange={(e) => setClipboardFallback(e.target.checked)}
          />
          Clipboard backup/paste/restore fallback
        </label>
        <label className="inline-flex cursor-pointer items-center gap-2">
          <input
            type="checkbox"
            checked={alwaysOnTop}
            disabled={registered}
            onChange={(e) => setAlwaysOnTop(e.target.checked)}
          />
          Overlay always on top
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={!native || busy}
          onClick={() => void handleToggleHotkey()}
          className={registered ? "btn-danger" : "btn-cta"}
        >
          <Keyboard className="h-3.5 w-3.5" />
          {registered ? "Disable Global Hotkey" : `Enable ${shortcut}`}
        </button>

        <button
          type="button"
          disabled={!native}
          onClick={() => void showOverlayPreview("listening")}
          className="btn-outline"
        >
          <Eye className="h-3.5 w-3.5" /> Preview Overlay
        </button>
        <button
          type="button"
          disabled={!native}
          onClick={() => void hideOverlayPreview()}
          className="btn-outline"
        >
          <EyeOff className="h-3.5 w-3.5" /> Hide Overlay
        </button>
        <button
          type="button"
          disabled={!native}
          onClick={() => void handleDetectWindow()}
          className="btn-outline"
        >
          <AppWindow className="h-3.5 w-3.5" /> Probe Active Window
        </button>
      </div>

      {activeWin && (
        <div className="elevated-card p-3 font-mono text-xs">
          Active Window: {activeWin.process_name || "unknown"} — {activeWin.title || "(untitled)"} (PID {activeWin.pid})
        </div>
      )}

      <div
        className="space-y-2 border-t pt-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div className="text-xs font-semibold uppercase tracking-[0.04em]">
          Unicode Insertion Smoke Test (2s delay)
        </div>
        <div className="flex flex-wrap gap-2">
          <input
            type="text"
            value={testText}
            onChange={(e) => setTestText(e.target.value)}
            className="min-h-[2.5rem] min-w-[200px] flex-1 px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={!native || busy}
            onClick={() => void handleTestInsert()}
            className="btn-outline"
          >
            <Send className="h-3.5 w-3.5" /> Insert After 2s
          </button>
        </div>
      </div>
    </div>
  );
}
