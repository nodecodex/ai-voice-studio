import { useEffect, useState } from "react";
import { Monitor, Moon, Save, ShieldCheck, Sun, Trash2 } from "lucide-react";
import {
  clearHistoryTranscriptions,
  formatIpcError,
  getDesktopPreferences,
  isTauriRuntime,
  saveDesktopPreferences,
} from "@/services/tauri";
import { useAppStore } from "@/stores/appStore";
import type { DesktopPreferences, ThemePreference } from "@/types/desktop";

const DEFAULT_PREFS: DesktopPreferences = {
  default_theme: "light",
  default_stt_engine: "faster-whisper",
  default_stt_model: "small",
  default_tts_provider: "kokoro-v1.0-onnx",
  default_language: "auto",
  hotkey_shortcut: "Ctrl+Space",
  hotkey_mode: "toggle",
  auto_insert_text: true,
  allow_clipboard_fallback: true,
  overlay_always_on_top: true,
  ai_enhancement_default: false,
  store_raw_audio: false,
  save_transcript_history: true,
  start_with_windows: false,
};

export function SettingsPage() {
  const native = isTauriRuntime();
  const { theme, setTheme, backend, shellConfig, refreshAll } = useAppStore();
  const [osPref, setOsPref] = useState<"dark" | "light">("light");
  const [prefs, setPrefs] = useState<DesktopPreferences>(DEFAULT_PREFS);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const update = () => setOsPref(mq.matches ? "dark" : "light");
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (!native) return;
    void getDesktopPreferences().then((p) => {
      if (p) setPrefs(p);
    });
  }, [native]);

  const handleSave = async () => {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await saveDesktopPreferences({
        ...prefs,
        default_theme: theme,
      });
      setPrefs(saved);
      setNotice("Settings saved locally and synced to shared SQLite database.");
      void refreshAll();
    } catch (err) {
      setError(formatIpcError(err, "Failed saving settings"));
    } finally {
      setSaving(false);
    }
  };

  const handleClearHistory = async () => {
    setError(null);
    try {
      const count = await clearHistoryTranscriptions();
      setNotice(`Cleared ${count} transcription record(s) from SQLite history.`);
      void refreshAll();
    } catch (err) {
      setError(formatIpcError(err, "Failed clearing transcription history"));
    }
  };

  const options: { id: ThemePreference; label: string; desc: string; icon: typeof Sun }[] = [
    { id: "light", label: "Light (DESIGN.md)", desc: "Crisp editorial white & electric blue", icon: Sun },
    { id: "dark", label: "Dark", desc: "Optional dark desktop workspace", icon: Moon },
    { id: "system", label: "System", desc: `Follow Windows (currently ${osPref})`, icon: Monitor },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-[-0.02em] sm:text-4xl">
            Desktop{" "}
            <span
              className="font-semibold"
              style={{ color: "var(--accent)", fontFamily: "Inter, system-ui, sans-serif" }}
            >
              Settings
            </span>
          </h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--ink-secondary)" }}>
            Appearance, persisted model/provider defaults, privacy controls, and optional Windows startup.
          </p>
        </div>
        <button
          type="button"
          disabled={!native || saving}
          onClick={() => void handleSave()}
          className="btn-cta"
        >
          <Save className="h-3.5 w-3.5" />
          {saving ? "Saving..." : "Save Settings"}
        </button>
      </div>

      {error && <div className="alert-error">{error}</div>}
      {notice && <div className="alert-info">{notice}</div>}

      <section className="surface-card p-6">
        <h2 className="text-base font-semibold">Appearance</h2>
        <p className="mt-1 text-xs" style={{ color: "var(--ink-secondary)" }}>
          Light editorial palette follows DESIGN.md by default. Dark and System modes remain available anytime.
        </p>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          {options.map(({ id, label, desc, icon: Icon }) => {
            const active = theme === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setTheme(id)}
                className="flex cursor-pointer flex-col items-start gap-2 rounded-lg p-4 text-left transition-colors"
                style={{
                  backgroundColor: active ? "var(--accent-soft)" : "var(--bg-elevated)",
                  border: active
                    ? "1px solid var(--accent)"
                    : "1px solid var(--border-subtle)",
                }}
              >
                <Icon
                  className="h-4 w-4"
                  style={{ color: active ? "var(--accent)" : "var(--ink-secondary)" }}
                />
                <span className="text-sm font-semibold">{label}</span>
                <span className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
                  {desc}
                </span>
              </button>
            );
          })}
        </div>
      </section>

      <section className="surface-card space-y-4 p-6">
        <h2 className="text-base font-semibold">Models, Providers & Hotkey Defaults</h2>
        <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-3">
          <label className="space-y-1">
            <span style={{ color: "var(--ink-secondary)" }}>Default STT Engine</span>
            <select
              value={prefs.default_stt_engine}
              onChange={(e) => setPrefs({ ...prefs, default_stt_engine: e.target.value })}
              className="w-full px-2.5 py-2 text-xs"
            >
              <option value="faster-whisper">faster-whisper (sidecar)</option>
              <option value="whisper-cpp">whisper.cpp (native binary)</option>
            </select>
          </label>
          <label className="space-y-1">
            <span style={{ color: "var(--ink-secondary)" }}>Default STT Model</span>
            <select
              value={prefs.default_stt_model}
              onChange={(e) => setPrefs({ ...prefs, default_stt_model: e.target.value })}
              className="w-full px-2.5 py-2 text-xs"
            >
              <option value="tiny">tiny</option>
              <option value="base">base</option>
              <option value="small">small (installed)</option>
              <option value="medium">medium</option>
            </select>
          </label>
          <label className="space-y-1">
            <span style={{ color: "var(--ink-secondary)" }}>Default TTS Provider</span>
            <select
              value={prefs.default_tts_provider}
              onChange={(e) => setPrefs({ ...prefs, default_tts_provider: e.target.value })}
              className="w-full px-2.5 py-2 text-xs"
            >
              <option value="kokoro-v1.0-onnx">Kokoro v1.0 ONNX (Local)</option>
              <option value="elevenlabs">ElevenLabs-Compatible API</option>
            </select>
          </label>
          <label className="space-y-1">
            <span style={{ color: "var(--ink-secondary)" }}>Default Language</span>
            <select
              value={prefs.default_language}
              onChange={(e) => setPrefs({ ...prefs, default_language: e.target.value })}
              className="w-full px-2.5 py-2 text-xs"
            >
              <option value="auto">Auto Detect</option>
              <option value="hi">Hindi</option>
              <option value="en">English</option>
              <option value="hinglish">Hinglish / Mixed</option>
            </select>
          </label>
          <label className="space-y-1">
            <span style={{ color: "var(--ink-secondary)" }}>Global Shortcut</span>
            <input
              type="text"
              value={prefs.hotkey_shortcut}
              onChange={(e) => setPrefs({ ...prefs, hotkey_shortcut: e.target.value })}
              className="w-full px-3 py-2 font-mono text-xs"
            />
          </label>
          <label className="space-y-1">
            <span style={{ color: "var(--ink-secondary)" }}>Hotkey Mode</span>
            <select
              value={prefs.hotkey_mode}
              onChange={(e) => setPrefs({ ...prefs, hotkey_mode: e.target.value })}
              className="w-full px-2.5 py-2 text-xs"
            >
              <option value="toggle">Toggle</option>
              <option value="push_to_talk">Push-to-Talk</option>
            </select>
          </label>
        </div>
      </section>

      <section className="surface-card space-y-4 p-6">
        <div className="flex items-center gap-2">
          <ShieldCheck className="h-4 w-4" style={{ color: "var(--accent)" }} />
          <h2 className="text-base font-semibold">Privacy, Storage & Startup</h2>
        </div>

        <div className="space-y-2.5 text-xs" style={{ color: "var(--ink-secondary)" }}>
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              checked={prefs.store_raw_audio}
              onChange={(e) => setPrefs({ ...prefs, store_raw_audio: e.target.checked })}
            />
            Store raw microphone recordings locally (OFF by default for privacy)
          </label>
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              checked={prefs.save_transcript_history}
              onChange={(e) => setPrefs({ ...prefs, save_transcript_history: e.target.checked })}
            />
            Save transcription history to local SQLite
          </label>
          <label className="flex cursor-pointer items-center gap-2.5">
            <input
              type="checkbox"
              checked={prefs.start_with_windows}
              onChange={(e) => setPrefs({ ...prefs, start_with_windows: e.target.checked })}
            />
            Start AI Voice Studio automatically with Windows (HKCU Run key, no admin required)
          </label>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-xs"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <div className="min-w-0 break-all font-mono" style={{ color: "var(--ink-secondary)" }}>
            SQLite: {shellConfig?.database_path_hint ?? "backend/storage/ai_voice_studio.db"} · Root:{" "}
            {backend?.project_root ?? "browser preview"}
          </div>
          <button
            type="button"
            disabled={!native}
            onClick={() => void handleClearHistory()}
            className="btn-danger"
          >
            <Trash2 className="h-3.5 w-3.5" /> Delete All Transcriptions
          </button>
        </div>
      </section>
    </div>
  );
}
