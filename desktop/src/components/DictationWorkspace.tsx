import { useCallback, useEffect, useState } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import {
  Copy,
  Download,
  Gauge,
  Mic,
  Pause,
  Play,
  Save,
  Square,
  Trash2,
} from "lucide-react";
import {
  benchmarkSttSamples,
  clearSttTranscript,
  formatIpcError,
  getSttSessionState,
  isTauriRuntime,
  listNativeAudioDevices,
  listSttModels,
  pauseSttSession,
  resumeSttSession,
  saveSttTranscription,
  startSttSession,
  stopSttSession,
} from "@/services/tauri";
import { useAppStore } from "@/stores/appStore";
import type {
  AudioTelemetry,
  BenchmarkSampleResult,
  NativeAudioDevice,
  SttFinalEvent,
  SttLanguage,
  SttModelInfo,
  SttPartialEvent,
  SttSessionState,
} from "@/types/desktop";

const EMPTY_SESSION: SttSessionState = {
  active: false,
  paused: false,
  state: "idle",
  session_id: null,
  engine_id: "faster-whisper",
  model_id: "small",
  language: "auto",
  committed_text: "",
  partial_text: "",
  utterances_committed: 0,
  last_inference_ms: null,
  last_duration_sec: null,
  last_detected_language: null,
  error: null,
};

export function DictationWorkspace() {
  const native = isTauriRuntime();
  const { sttOverview, refreshAll } = useAppStore();

  const [models, setModels] = useState<SttModelInfo[]>([]);
  const [devices, setDevices] = useState<NativeAudioDevice[]>([]);
  const [engineId, setEngineId] = useState("faster-whisper");
  const [modelId, setModelId] = useState("small");
  const [language, setLanguage] = useState<SttLanguage>("auto");
  const [deviceIndex, setDeviceIndex] = useState<number | "">("");
  const [customVocab, setCustomVocab] = useState("AI Voice Studio, React, TypeScript, Rust, Python");
  const [title, setTitle] = useState("Desktop Dictation");
  const [editorText, setEditorText] = useState("");
  const [partialText, setPartialText] = useState("");
  const [session, setSession] = useState<SttSessionState>(EMPTY_SESSION);
  const [level, setLevel] = useState(0);
  const [vadState, setVadState] = useState<"silence" | "speaking" | "hangover">("silence");
  const [busy, setBusy] = useState(false);
  const [benchBusy, setBenchBusy] = useState(false);
  const [benchResults, setBenchResults] = useState<BenchmarkSampleResult[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadMetadata = useCallback(async () => {
    if (!native) return;
    const [mRes, dRes, sRes] = await Promise.allSettled([
      listSttModels(),
      listNativeAudioDevices(),
      getSttSessionState(),
    ]);
    if (mRes.status === "fulfilled") setModels(mRes.value);
    if (dRes.status === "fulfilled") {
      setDevices(dRes.value);
      setDeviceIndex((prev) => {
        if (prev !== "" && dRes.value.some((d) => d.index === prev)) return prev;
        const def = dRes.value.find((d) => d.is_default) ?? dRes.value[0];
        return def ? def.index : "";
      });
    }
    if (sRes.status === "fulfilled" && sRes.value) {
      setSession(sRes.value);
      setEditorText(sRes.value.committed_text);
      setPartialText(sRes.value.partial_text);
    }
  }, [native]);

  useEffect(() => {
    if (!native) return;
    void loadMetadata();

    const unlisteners: Promise<UnlistenFn>[] = [
      listen<AudioTelemetry>("audio://level", (e) => {
        setLevel(e.payload.rms_level);
        setVadState(e.payload.vad_state);
      }),
      listen<SttPartialEvent>("stt://partial", (e) => {
        setPartialText(e.payload.text);
      }),
      listen<SttFinalEvent>("stt://final", (e) => {
        setPartialText("");
        setEditorText(e.payload.full_transcript);
      }),
      listen<SttSessionState>("stt://status", (e) => {
        setSession(e.payload);
        if (e.payload.error) setError(e.payload.error);
      }),
    ];

    return () => {
      for (const p of unlisteners) {
        void p.then((fn) => fn());
      }
    };
  }, [native, loadMetadata]);

  const handleStart = async () => {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const vocab = customVocab
        .split(",")
        .map((w) => w.trim())
        .filter(Boolean);
      const next = await startSttSession({
        engine_id: engineId,
        model_id: modelId,
        language,
        custom_vocabulary: vocab,
        device_index: deviceIndex === "" ? null : deviceIndex,
        vad_threshold: 0.018,
        min_silence_ms: 750,
        partial_interval_ms: 1200,
        gain: 1.0,
      });
      setSession(next);
    } catch (err) {
      setError(formatIpcError(err, "Failed to start dictation"));
    } finally {
      setBusy(false);
    }
  };

  const handlePauseToggle = async () => {
    setBusy(true);
    try {
      const next = session.paused ? await resumeSttSession() : await pauseSttSession();
      setSession(next);
    } catch (err) {
      setError(formatIpcError(err, "Failed to update dictation state"));
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    try {
      const next = await stopSttSession();
      setSession(next);
      setPartialText("");
      if (next.committed_text) setEditorText(next.committed_text);
    } catch (err) {
      setError(formatIpcError(err, "Failed to stop dictation"));
    } finally {
      setBusy(false);
    }
  };

  const handleClear = async () => {
    setEditorText("");
    setPartialText("");
    setNotice(null);
    if (native) {
      try {
        const next = await clearSttTranscript();
        setSession(next);
      } catch (err) {
        setError(formatIpcError(err, "Failed to clear transcript"));
      }
    }
  };

  const handleCopy = async () => {
    const content = [editorText.trim(), partialText.trim()].filter(Boolean).join(" ");
    if (!content) return;
    await navigator.clipboard.writeText(content);
    setNotice("Copied transcript to clipboard.");
  };

  const handleExportTxt = () => {
    const content = [editorText.trim(), partialText.trim()].filter(Boolean).join(" ");
    if (!content) return;
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.trim().replace(/\s+/g, "-").toLowerCase() || "dictation"}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSave = async () => {
    if (!editorText.trim()) return;
    setError(null);
    try {
      await saveSttTranscription({
        title: title.trim() || "Desktop Dictation",
        transcript_raw: editorText.trim(),
        transcript_enhanced: null,
        language,
        model_name: modelId,
        duration: session.last_duration_sec ?? 0,
      });
      setNotice("Saved transcript to shared SQLite history.");
      void refreshAll();
    } catch (err) {
      setError(formatIpcError(err, "Failed saving transcription"));
    }
  };

  const handleBenchmark = async () => {
    setBenchBusy(true);
    setError(null);
    setNotice(null);
    try {
      const results = await benchmarkSttSamples(engineId, modelId);
      setBenchResults(results);
      setNotice(`Benchmarked ${results.length} real local audio sample(s).`);
    } catch (err) {
      setError(formatIpcError(err, "Benchmark failed"));
    } finally {
      setBenchBusy(false);
    }
  };

  const engineModels = models.filter((m) => m.engine === engineId);
  const rmsPct = Math.min(100, Math.round(level * 450));

  return (
    <div className="surface-card space-y-5 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold">Live Dictation & Local STT Engine</h2>
          <p className="mt-0.5 text-xs" style={{ color: "var(--ink-secondary)" }}>
            Native Rust <code className="font-mono">cpal</code> + VAD → in-memory PCM16 WAV → <code className="font-mono">SttEngine</code> trait (zero temp files for faster-whisper).
          </p>
        </div>
        <div className="flex items-center gap-2 font-mono">
          <span
            className="badge-flat"
            style={
              session.state === "error"
                ? {
                    backgroundColor: "var(--err-bg)",
                    borderColor: "var(--err-border)",
                    color: "var(--err-ink)",
                  }
                : session.active
                  ? {
                      backgroundColor: "var(--accent-soft)",
                      borderColor: "var(--accent)",
                      color: "var(--accent)",
                    }
                  : undefined
            }
          >
            {session.paused ? "paused" : session.state}
          </span>
          <span
            className="badge-flat"
            style={
              vadState === "speaking"
                ? {
                    backgroundColor: "var(--accent-soft)",
                    borderColor: "var(--accent)",
                    color: "var(--accent)",
                  }
                : undefined
            }
          >
            {vadState}
          </span>
        </div>
      </div>

      {error && <div className="alert-error">{error}</div>}
      {notice && <div className="alert-info">{notice}</div>}

      {/* Engine / Model / Language / Mic selectors */}
      <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
        <label className="min-w-0 space-y-1">
          <span style={{ color: "var(--ink-secondary)" }}>STT Engine</span>
          <select
            value={engineId}
            disabled={session.active}
            onChange={(e) => setEngineId(e.target.value)}
            className="w-full min-w-0 px-2.5 py-2 text-xs"
          >
            {(sttOverview?.engines ?? [
              { id: "faster-whisper", display_name: "faster-whisper", available: true },
              { id: "whisper-cpp", display_name: "whisper.cpp", available: false },
            ]).map((eng) => {
              const label =
                eng.id === "faster-whisper"
                  ? "faster-whisper (local)"
                  : eng.id === "whisper-cpp"
                    ? "whisper.cpp (native)"
                    : eng.display_name;
              return (
                <option key={eng.id} value={eng.id} disabled={!eng.available}>
                  {label} {eng.available ? "· Ready" : "· Offline"}
                </option>
              );
            })}
          </select>
        </label>

        <label className="min-w-0 space-y-1">
          <span style={{ color: "var(--ink-secondary)" }}>Model (no auto-download)</span>
          <select
            value={modelId}
            disabled={session.active}
            onChange={(e) => setModelId(e.target.value)}
            className="w-full min-w-0 px-2.5 py-2 text-xs"
          >
            {engineModels.length === 0 ? (
              <option value="small">small (464 MB)</option>
            ) : (
              engineModels.map((m) => (
                <option key={`${m.engine}:${m.id}`} value={m.id}>
                  {m.id} ({m.approximate_download_mb} MB) {m.weights_downloaded ? "✓" : "· missing"}
                </option>
              ))
            )}
          </select>
        </label>

        <label className="min-w-0 space-y-1">
          <span style={{ color: "var(--ink-secondary)" }}>Language Mode</span>
          <select
            value={language}
            disabled={session.active}
            onChange={(e) => setLanguage(e.target.value as SttLanguage)}
            className="w-full min-w-0 px-2.5 py-2 text-xs"
          >
            <option value="auto">Auto Detect</option>
            <option value="hi">Hindi (हिन्दी)</option>
            <option value="en">English</option>
            <option value="hinglish">Hinglish / Mixed</option>
          </select>
        </label>

        <label className="min-w-0 space-y-1">
          <span style={{ color: "var(--ink-secondary)" }}>Microphone</span>
          <select
            value={deviceIndex}
            disabled={!native || session.active}
            onChange={(e) => setDeviceIndex(e.target.value === "" ? "" : Number(e.target.value))}
            className="w-full min-w-0 px-2.5 py-2 text-xs"
          >
            {devices.length === 0 ? (
              <option value="">Default Windows Mic</option>
            ) : (
              devices.map((d) => (
                <option key={d.index} value={d.index}>
                  {d.name} {d.is_default ? "[Default]" : ""}
                </option>
              ))
            )}
          </select>
        </label>
      </div>

      {/* Controls + Audio level */}
      <div className="flex flex-wrap items-center gap-2">
        {!session.active ? (
          <button
            type="button"
            disabled={!native || busy}
            onClick={() => void handleStart()}
            className="btn-cta"
          >
            <Mic className="h-3.5 w-3.5" /> Start Dictation
          </button>
        ) : (
          <>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handlePauseToggle()}
              className="btn-outline"
            >
              {session.paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              {session.paused ? "Resume" : "Pause"}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleStop()}
              className="btn-danger"
            >
              <Square className="h-3.5 w-3.5" /> Stop & Finalize
            </button>
          </>
        )}

        <button
          type="button"
          disabled={!native || benchBusy || session.active}
          onClick={() => void handleBenchmark()}
          className="btn-outline"
        >
          <Gauge className="h-3.5 w-3.5" />
          {benchBusy ? "Running Benchmark..." : "Benchmark EN / HI / Hinglish"}
        </button>

        <div
          className="ml-auto flex items-center gap-2 font-mono text-[11px]"
          style={{ color: "var(--ink-secondary)" }}
        >
          <span>Utterances: {session.utterances_committed}</span>
          {session.last_inference_ms != null && (
            <span>· {session.last_inference_ms.toFixed(0)} ms</span>
          )}
        </div>
      </div>

      {/* Flat bar meter (zero gradients) */}
      <div
        className="h-2 w-full overflow-hidden border"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div
          className="h-full transition-[width] duration-75"
          style={{
            width: `${rmsPct}%`,
            backgroundColor: vadState === "speaking" ? "var(--accent)" : "#000000",
          }}
        />
      </div>

      {/* Custom vocab + Title */}
      <div className="grid gap-3 text-xs sm:grid-cols-2">
        <label className="min-w-0 space-y-1">
          <span style={{ color: "var(--ink-secondary)" }}>Title</span>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="w-full px-3 py-2 text-xs"
          />
        </label>
        <label className="min-w-0 space-y-1">
          <span style={{ color: "var(--ink-secondary)" }}>Custom Vocabulary (comma-separated)</span>
          <input
            type="text"
            value={customVocab}
            onChange={(e) => setCustomVocab(e.target.value)}
            className="w-full px-3 py-2 text-xs"
          />
        </label>
      </div>

      {/* Live transcription editor */}
      <div className="space-y-2">
        <textarea
          rows={6}
          value={editorText}
          onChange={(e) => setEditorText(e.target.value)}
          placeholder="Committed FINAL transcript appears here as you speak (Hindi Devanagari, English, Hinglish)..."
          className="w-full p-3.5 text-sm leading-relaxed"
        />
        {partialText && (
          <div className="alert-info italic">
            <strong
              className="mr-2 text-[10px] font-semibold not-italic uppercase tracking-[0.05em]"
              style={{ color: "var(--accent)" }}
            >
              Partial
            </strong>
            {partialText}
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => void handleCopy()}
          className="btn-outline"
        >
          <Copy className="h-3.5 w-3.5" /> Copy
        </button>
        <button
          type="button"
          onClick={handleExportTxt}
          className="btn-outline"
        >
          <Download className="h-3.5 w-3.5" /> Export TXT
        </button>
        <button
          type="button"
          disabled={!native || !editorText.trim()}
          onClick={() => void handleSave()}
          className="btn-cta"
        >
          <Save className="h-3.5 w-3.5" /> Save to History
        </button>
        <button
          type="button"
          onClick={() => void handleClear()}
          className="btn-outline ml-auto"
        >
          <Trash2 className="h-3.5 w-3.5" /> Clear
        </button>
      </div>

      {benchResults.length > 0 && (
        <div
          className="space-y-2 border-t pt-4"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <h3
            className="text-xs font-semibold uppercase tracking-[0.05em]"
            style={{ color: "var(--ink-secondary)" }}
          >
            Measured Local Benchmark Results (via Rust SttEngine)
          </h3>
          <div className="grid gap-2 md:grid-cols-3">
            {benchResults.map((r) => (
              <div key={r.file} className="elevated-card space-y-1 p-3 text-xs">
                <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                  <span className="truncate font-semibold">{r.language_hint.toUpperCase()}</span>
                  <span style={{ color: "var(--accent)" }}>{r.rtf.toFixed(2)}× RTF</span>
                </div>
                <div className="text-[11px]" style={{ color: "var(--ink-secondary)" }}>
                  {r.duration_sec.toFixed(2)}s audio · {r.inference_ms.toFixed(0)} ms
                </div>
                <p className="pt-1 leading-snug">{r.text}</p>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
