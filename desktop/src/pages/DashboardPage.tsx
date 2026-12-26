import {
  CheckCircle2,
  Circle,
  Cpu,
  Mic,
  Play,
  RefreshCw,
  Square,
  Volume2,
  Zap,
} from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import { isTauriRuntime } from "@/services/tauri";

export function DashboardPage() {
  const {
    appInfo,
    backend,
    phases,
    sttOverview,
    ttsOverview,
    audioStatus,
    hotkeyStatus,
    devices,
    recentGenerations,
    recentTranscriptions,
    loading,
    sidecarBusy,
    error,
    refreshAll,
    startSidecar,
    stopSidecar,
    setSection,
  } = useAppStore();

  const defaultMic =
    devices.find((d) => d.is_default)?.name ?? devices[0]?.name ?? "No device queried";

  const fwEngine = sttOverview?.engines.find((e) => e.id === "faster-whisper");

  return (
    <div className="space-y-6">
      {/* Editorial mixed-type hero band matching DESIGN.md */}
      <section className="surface-card p-6 sm:p-8">
        <div className="grid items-center gap-6 lg:grid-cols-12">
          <div className="min-w-0 space-y-4 lg:col-span-8">
            <div
              className="badge-flat max-w-full flex-wrap"
              style={{ whiteSpace: "normal", flexShrink: 1 }}
            >
              <span>{appInfo?.runtime ?? "Tauri 2 + Rust + React/Vite"}</span>
              <span>·</span>
              <span>
                Phase {appInfo?.phase_completed ?? 10}
                {isTauriRuntime() ? " Native" : " Preview"}
              </span>
            </div>

            <h1 className="font-display text-3xl font-medium leading-[1.08] tracking-[-0.02em] sm:text-5xl">
              Your local{" "}
              <span
                className="font-semibold"
                style={{ color: "var(--accent)", fontFamily: "Inter, system-ui, sans-serif" }}
              >
                voice
              </span>
              <br />
              command deck.
            </h1>

            <p className="max-w-xl text-sm leading-relaxed" style={{ color: "var(--ink-secondary)" }}>
              Private Hindi, Hinglish, and English Speech-to-Text plus Kokoro v1.0 ONNX voice synthesis — 100% free, offline-first, zero cloud audio uploads.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setSection("stt")}
                className="btn-cta"
              >
                <Mic className="h-3.5 w-3.5" />
                Quick Dictation
              </button>
              <button
                type="button"
                onClick={() => setSection("tts")}
                className="btn-outline"
              >
                <Volume2 className="h-3.5 w-3.5" />
                Text to Speech
              </button>
              <button
                type="button"
                onClick={() => void refreshAll()}
                disabled={loading}
                className="btn-outline"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            </div>
          </div>

          <div className="min-w-0 lg:col-span-4">
            <div className="mx-auto max-w-[260px] rounded-lg bg-[#FFFFFF] p-1">
              <img
                src="/images/hero-mic-3d.jpg"
                alt="3D studio microphone illustration for local AI Voice Studio"
                className="aspect-square w-full object-contain mix-blend-multiply"
              />
            </div>
          </div>
        </div>
      </section>

      {error && <div className="alert-error">{error}</div>}

      {/* Metric cards per DESIGN.md anatomy */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="surface-card p-6">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.05em]" style={{ color: "var(--ink-secondary)" }}>
              STT Engine
            </span>
            <Mic className="h-4 w-4" style={{ color: "var(--accent)" }} />
          </div>
          <div
            className="mt-3 text-2xl font-medium leading-tight tracking-[-0.02em]"
            style={{ color: fwEngine?.available || backend?.online ? "var(--accent)" : "var(--ink-primary)" }}
          >
            {fwEngine?.available ? "Ready" : backend?.online ? "Online" : "Offline"}
          </div>
          <div className="mt-1.5 text-xs" style={{ color: "var(--ink-secondary)" }}>
            {sttOverview?.default_engine ?? "faster-whisper"} · local sidecar
          </div>
        </div>

        <div className="surface-card p-6">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.05em]" style={{ color: "var(--ink-secondary)" }}>
              Active Model
            </span>
            <Cpu className="h-4 w-4" style={{ color: "var(--accent)" }} />
          </div>
          <div
            className="mt-3 truncate text-2xl font-medium leading-tight tracking-[-0.02em]"
            style={{ color: "var(--accent)" }}
            title={backend?.ready_models[0] ?? "Not loaded"}
          >
            {backend?.ready_models[0] ? "Kokoro" : "None"}
          </div>
          <div className="mt-1.5 truncate text-xs" style={{ color: "var(--ink-secondary)" }}>
            DB: {backend?.database_ok ? "OK" : "—"} · FFmpeg: {backend?.ffmpeg_ok ? "OK" : "—"}
          </div>
        </div>

        <div className="surface-card p-6">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.05em]" style={{ color: "var(--ink-secondary)" }}>
              Microphone
            </span>
            <Zap className="h-4 w-4" style={{ color: "var(--accent)" }} />
          </div>
          <div
            className="mt-3 truncate text-xl font-medium leading-tight tracking-[-0.02em]"
            style={{ color: "var(--ink-primary)" }}
            title={defaultMic}
          >
            {devices.length > 0 ? `${devices.length} Input${devices.length === 1 ? "" : "s"}` : audioStatus?.active_driver ?? "WASAPI"}
          </div>
          <div className="mt-1.5 truncate text-xs" style={{ color: "var(--ink-secondary)" }} title={defaultMic}>
            {defaultMic}
          </div>
        </div>

        <div className="surface-card p-6">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-semibold uppercase tracking-[0.05em]" style={{ color: "var(--ink-secondary)" }}>
              Global Hotkey
            </span>
            <Volume2 className="h-4 w-4" style={{ color: "var(--accent)" }} />
          </div>
          <div
            className="mt-3 truncate font-mono text-xl font-semibold leading-tight tracking-[-0.02em]"
            style={{ color: hotkeyStatus?.native_registered ? "var(--accent)" : "var(--ink-primary)" }}
          >
            {hotkeyStatus?.active_shortcut ?? hotkeyStatus?.default_shortcut ?? "Ctrl+Space"}
          </div>
          <div className="mt-1.5 truncate text-xs" style={{ color: "var(--ink-secondary)" }}>
            {hotkeyStatus?.native_registered ? "Active system-wide" : "Inactive"} · {ttsOverview?.active_provider ?? "kokoro-v1.0-onnx"}
          </div>
        </div>
      </div>

      {/* Sidecar lifecycle controls */}
      <div className="surface-card flex flex-wrap items-center justify-between gap-4 p-6">
        <div className="min-w-0">
          <h2 className="text-base font-semibold">Managed Python Sidecar</h2>
          <p className="mt-1 truncate font-mono text-xs" style={{ color: "var(--ink-secondary)" }}>
            {backend?.url ?? "http://127.0.0.1:8000"} ·{" "}
            {backend?.online
              ? backend.managed_by_desktop
                ? "Spawned by Tauri desktop"
                : "Attached to existing local server"
              : backend?.error ?? "Not running"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={sidecarBusy || !isTauriRuntime() || Boolean(backend?.online)}
            onClick={() => void startSidecar()}
            className="btn-cta"
          >
            <Play className="h-3.5 w-3.5" />
            Start Sidecar
          </button>
          <button
            type="button"
            disabled={sidecarBusy || !isTauriRuntime() || !backend?.managed_by_desktop}
            onClick={() => void stopSidecar()}
            className="btn-outline"
          >
            <Square className="h-3.5 w-3.5" />
            Stop Managed
          </button>
        </div>
      </div>

      {/* Recent activity + migration progress with studio-wave 3D graphic */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="surface-card p-6 lg:col-span-6">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-base font-semibold">Recent Activity</h2>
            <button
              type="button"
              onClick={() => setSection("history")}
              className="cursor-pointer text-xs font-semibold uppercase tracking-[0.04em] hover:underline"
              style={{ color: "var(--accent)" }}
            >
              View History
            </button>
          </div>
          <div className="mt-4 space-y-2.5 text-sm">
            {recentGenerations.length === 0 && recentTranscriptions.length === 0 ? (
              <p className="text-xs" style={{ color: "var(--ink-secondary)" }}>
                {backend?.online
                  ? "No generations or transcriptions recorded yet."
                  : "Connect the local sidecar to load SQLite activity."}
              </p>
            ) : (
              <>
                {recentGenerations.slice(0, 3).map((g) => (
                  <div
                    key={g.id}
                    className="elevated-card flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold">
                        TTS · {g.input_text}
                      </div>
                      <div
                        className="mt-0.5 text-[11px]"
                        style={{ color: "var(--ink-secondary)" }}
                      >
                        {g.voice_id} · {g.language} · {g.status}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px]" style={{ color: "var(--accent)" }}>
                      {g.duration ? `${g.duration.toFixed(1)}s` : "—"}
                    </span>
                  </div>
                ))}
                {recentTranscriptions.slice(0, 3).map((t) => (
                  <div
                    key={t.id}
                    className="elevated-card flex items-center justify-between gap-3 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <div className="truncate text-xs font-semibold">
                        STT · {t.title}
                      </div>
                      <div
                        className="mt-0.5 truncate text-[11px]"
                        style={{ color: "var(--ink-secondary)" }}
                      >
                        {t.transcript_raw}
                      </div>
                    </div>
                    <span className="shrink-0 font-mono text-[11px]" style={{ color: "var(--accent)" }}>
                      {t.duration.toFixed(1)}s
                    </span>
                  </div>
                ))}
              </>
            )}
          </div>
        </div>

        <div className="surface-card grid gap-5 p-6 sm:grid-cols-12 lg:col-span-6">
          <div className="space-y-3 sm:col-span-7">
            <h2 className="text-base font-semibold">Desktop Architecture</h2>
            <div className="space-y-2">
              {phases.slice(0, 6).map((p) => (
                <div key={p.phase} className="flex items-start gap-2.5">
                  {p.status === "complete" ? (
                    <CheckCircle2
                      className="mt-0.5 h-4 w-4 shrink-0"
                      style={{ color: "var(--accent)" }}
                    />
                  ) : (
                    <Circle
                      className="mt-0.5 h-4 w-4 shrink-0"
                      style={{ color: "var(--ink-secondary)" }}
                    />
                  )}
                  <div className="min-w-0">
                    <div className="text-xs font-semibold">
                      Phase {p.phase}: {p.name}
                    </div>
                    <div
                      className="text-[11px] leading-snug"
                      style={{ color: "var(--ink-secondary)" }}
                    >
                      {p.summary}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-center sm:col-span-5">
            <div className="w-full rounded-lg bg-[#FFFFFF] p-1">
              <img
                src="/images/studio-wave-3d.jpg"
                alt="3D sound wave equalizer illustration"
                className="aspect-square w-full object-contain mix-blend-multiply"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
