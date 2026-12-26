import { useState } from "react";
import { Copy, Trash2 } from "lucide-react";
import { AudioMonitorPanel } from "@/components/AudioMonitorPanel";
import { DictationWorkspace } from "@/components/DictationWorkspace";
import { EnhancementPanel } from "@/components/EnhancementPanel";
import { GlobalDictationPanel } from "@/components/GlobalDictationPanel";
import { TtsStudioPanel } from "@/components/TtsStudioPanel";
import {
  clearHistoryTranscriptions,
  deleteHistoryGeneration,
  deleteHistoryTranscription,
  formatIpcError,
  isTauriRuntime,
} from "@/services/tauri";
import { useAppStore } from "@/stores/appStore";
import type { NavSection } from "@/types/desktop";

export function SectionPage({ section }: { section: Exclude<NavSection, "dashboard" | "settings"> }) {
  const native = isTauriRuntime();
  const [search, setSearch] = useState("");
  const [historyError, setHistoryError] = useState<string | null>(null);
  const {
    sttOverview,
    audioStatus,
    hotkeyStatus,
    textInsertionStatus,
    recentGenerations,
    recentTranscriptions,
    backend,
    refreshAll,
  } = useAppStore();

  if (section === "stt") {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-[-0.02em] sm:text-4xl">
            Speech to{" "}
            <span
              className="font-semibold"
              style={{ color: "var(--accent)", fontFamily: "Inter, system-ui, sans-serif" }}
            >
              Text
            </span>
          </h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--ink-secondary)" }}>
            Native Rust audio capture, local STT engine, Win32 global hotkeys, floating overlay, and Unicode insertion.
          </p>
        </div>

        <GlobalDictationPanel />

        <DictationWorkspace />

        <div className="grid gap-4 md:grid-cols-2">
          {sttOverview?.engines.map((eng) => (
            <div key={eng.id} className="surface-card p-5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-sm font-semibold">{eng.display_name}</h2>
                <span
                  className="badge-flat"
                  style={
                    eng.available
                      ? {
                          backgroundColor: "var(--accent-soft)",
                          color: "var(--accent)",
                          borderColor: "var(--accent)",
                        }
                      : undefined
                  }
                >
                  {eng.available ? "Available" : "Not Installed"}
                </span>
              </div>
              <p className="mt-2 text-xs leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
                {eng.notes}
              </p>
            </div>
          ))}
        </div>

        <details className="surface-card p-5">
          <summary className="cursor-pointer text-xs font-semibold uppercase tracking-[0.04em]">
            Advanced Audio Engine Diagnostics & VAD Tuning
          </summary>
          <div className="mt-4">
            <AudioMonitorPanel />
          </div>
        </details>

        <div className="surface-card space-y-2 p-5 text-xs" style={{ color: "var(--ink-secondary)" }}>
          <div>
            <strong style={{ color: "var(--ink-primary)" }}>Audio Capture:</strong>{" "}
            {audioStatus?.note ?? "Native cpal 16 kHz capture active."}
          </div>
          <div>
            <strong style={{ color: "var(--ink-primary)" }}>Global Hotkey:</strong>{" "}
            {hotkeyStatus?.note ?? "Toggle + Push-to-Talk active."}
          </div>
          <div>
            <strong style={{ color: "var(--ink-primary)" }}>Text Insertion:</strong>{" "}
            {textInsertionStatus?.note ?? "Win32 SendInput Unicode + clipboard restore active."}
          </div>
        </div>
      </div>
    );
  }

  if (section === "tts") {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-[-0.02em] sm:text-4xl">
            Text to{" "}
            <span
              className="font-semibold"
              style={{ color: "var(--accent)", fontFamily: "Inter, system-ui, sans-serif" }}
            >
              Speech
            </span>
          </h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--ink-secondary)" }}>
            Generate natural Hindi, Hinglish, and English speech locally with Kokoro v1.0 ONNX or via optional ElevenLabs-compatible API.
          </p>
        </div>

        <TtsStudioPanel />

        <div className="surface-card p-4 text-xs" style={{ color: "var(--ink-secondary)" }}>
          Full chunk-level editing, voice reference uploads, and video dubbing extraction remain available via the preserved web studio at{" "}
          <code className="font-mono">http://127.0.0.1:3000</code>.
        </div>
      </div>
    );
  }

  if (section === "enhance") {
    return (
      <div className="space-y-6">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-[-0.02em] sm:text-4xl">
            AI Text{" "}
            <span
              className="font-semibold"
              style={{ color: "var(--accent)", fontFamily: "Inter, system-ui, sans-serif" }}
            >
              Enhancement
            </span>
          </h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--ink-secondary)" }}>
            Local offline formatting or optional OpenRouter/Groq cleanup via Windows Credential Manager.
          </p>
        </div>
        <EnhancementPanel />
      </div>
    );
  }

  const needle = search.trim().toLowerCase();
  const filteredGens = recentGenerations.filter(
    (g) =>
      !needle ||
      g.input_text.toLowerCase().includes(needle) ||
      g.voice_id.toLowerCase().includes(needle)
  );
  const filteredTrans = recentTranscriptions.filter(
    (t) =>
      !needle ||
      t.title.toLowerCase().includes(needle) ||
      t.transcript_raw.toLowerCase().includes(needle)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="font-display text-3xl font-medium tracking-[-0.02em] sm:text-4xl">
            Local{" "}
            <span
              className="font-semibold"
              style={{ color: "var(--accent)", fontFamily: "Inter, system-ui, sans-serif" }}
            >
              History
            </span>
          </h1>
          <p className="mt-1.5 text-sm" style={{ color: "var(--ink-secondary)" }}>
            Shared local SQLite history (<code className="font-mono">ai_voice_studio.db</code>) with search, copy, and delete controls.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter history..."
            className="min-h-[2.5rem] px-3 py-1.5 text-xs"
          />
          <button
            type="button"
            disabled={!native || recentTranscriptions.length === 0}
            onClick={() => {
              setHistoryError(null);
              void clearHistoryTranscriptions()
                .then(() => refreshAll())
                .catch((err) => setHistoryError(formatIpcError(err, "Failed clearing history")));
            }}
            className="btn-danger"
          >
            <Trash2 className="h-3.5 w-3.5" /> Clear STT History
          </button>
        </div>
      </div>

      {historyError && <div className="alert-error">{historyError}</div>}

      {!backend?.online ? (
        <div className="surface-card p-6 text-sm" style={{ color: "var(--ink-secondary)" }}>
          Local sidecar is offline. Start it from the Dashboard to manage SQLite history.
        </div>
      ) : (
        <div className="grid gap-6 lg:grid-cols-2">
          <div className="surface-card space-y-3 p-6">
            <h2 className="text-sm font-semibold uppercase tracking-[0.04em]">
              TTS Generations ({filteredGens.length})
            </h2>
            {filteredGens.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--ink-secondary)" }}>
                No matching generations.
              </p>
            ) : (
              filteredGens.map((g) => (
                <div key={g.id} className="elevated-card flex items-start justify-between gap-2 p-3 text-xs">
                  <div className="min-w-0">
                    <div className="line-clamp-2 font-medium">{g.input_text}</div>
                    <div className="mt-1 font-mono text-[11px]" style={{ color: "var(--ink-secondary)" }}>
                      {g.voice_id} · {g.language} · {g.duration ? `${g.duration.toFixed(1)}s` : g.status}
                    </div>
                  </div>
                  {native && (
                    <button
                      type="button"
                      title="Delete generation"
                      onClick={() =>
                        void deleteHistoryGeneration(g.id)
                          .then(() => refreshAll())
                          .catch((err) => setHistoryError(formatIpcError(err, "Failed deleting generation")))
                      }
                      className="cursor-pointer p-1 hover:opacity-75"
                      style={{ color: "var(--ink-secondary)" }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="surface-card space-y-3 p-6">
            <h2 className="text-sm font-semibold uppercase tracking-[0.04em]">
              STT Transcriptions ({filteredTrans.length})
            </h2>
            {filteredTrans.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--ink-secondary)" }}>
                No matching transcriptions.
              </p>
            ) : (
              filteredTrans.map((t) => (
                <div key={t.id} className="elevated-card flex items-start justify-between gap-2 p-3 text-xs">
                  <div className="min-w-0">
                    <div className="font-semibold">{t.title}</div>
                    <div className="mt-1 line-clamp-2" style={{ color: "var(--ink-secondary)" }}>
                      {t.transcript_raw}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      title="Copy transcript"
                      onClick={() => void navigator.clipboard.writeText(t.transcript_raw)}
                      className="cursor-pointer p-1 hover:opacity-75"
                      style={{ color: "var(--accent)" }}
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </button>
                    {native && (
                      <button
                        type="button"
                        title="Delete transcription"
                        onClick={() =>
                          void deleteHistoryTranscription(t.id)
                            .then(() => refreshAll())
                            .catch((err) => setHistoryError(formatIpcError(err, "Failed deleting transcription")))
                        }
                        className="cursor-pointer p-1 hover:opacity-75"
                        style={{ color: "var(--ink-secondary)" }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
