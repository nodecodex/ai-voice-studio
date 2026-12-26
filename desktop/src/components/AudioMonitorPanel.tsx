import { useCallback, useEffect, useState } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { Mic, MicOff, Pause, Play, RefreshCw, Square } from "lucide-react";
import {
  formatIpcError,
  getNativeAudioTelemetry,
  isTauriRuntime,
  listNativeAudioDevices,
  pauseNativeAudioCapture,
  resumeNativeAudioCapture,
  startNativeAudioCapture,
  stopNativeAudioCapture,
} from "@/services/tauri";
import type { AudioTelemetry, NativeAudioDevice } from "@/types/desktop";

const EMPTY_TELEMETRY: AudioTelemetry = {
  capturing: false,
  paused: false,
  device_name: null,
  input_sample_rate_hz: 0,
  output_sample_rate_hz: 16000,
  input_channels: 0,
  rms_level: 0,
  peak_level: 0,
  duration_sec: 0,
  vad_state: "silence",
  is_speaking: false,
  speech_probability: 0,
  utterances_detected: 0,
  buffered_samples: 0,
  buffered_sec: 0,
  dropped_samples: 0,
  vad_engine: "adaptive-energy-vad",
  error: null,
};

export function AudioMonitorPanel() {
  const native = isTauriRuntime();
  const [devices, setDevices] = useState<NativeAudioDevice[]>([]);
  const [selectedIndex, setSelectedIndex] = useState<number | "">("");
  const [vadThreshold, setVadThreshold] = useState(0.018);
  const [minSilenceMs, setMinSilenceMs] = useState(750);
  const [gain, setGain] = useState(1.0);
  const [telemetry, setTelemetry] = useState<AudioTelemetry>(EMPTY_TELEMETRY);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadDevices = useCallback(async () => {
    if (!native) return;
    try {
      const list = await listNativeAudioDevices();
      setDevices(list);
      setSelectedIndex((prev) => {
        if (prev !== "" && list.some((d) => d.index === prev)) return prev;
        const def = list.find((d) => d.is_default) ?? list[0];
        return def ? def.index : "";
      });
    } catch (err) {
      setError(formatIpcError(err, "Failed to list microphones"));
    }
  }, [native]);

  useEffect(() => {
    if (!native) return;
    void loadDevices();
    void getNativeAudioTelemetry().then((t) => {
      if (t) setTelemetry(t);
    });

    let unlistenLevel: UnlistenFn | undefined;
    let unlistenError: UnlistenFn | undefined;
    void listen<AudioTelemetry>("audio://level", (evt) => {
      setTelemetry(evt.payload);
    }).then((fn) => {
      unlistenLevel = fn;
    });
    void listen<string>("audio://error", (evt) => {
      setError(evt.payload);
    }).then((fn) => {
      unlistenError = fn;
    });

    return () => {
      unlistenLevel?.();
      unlistenError?.();
    };
  }, [native, loadDevices]);

  const handleStart = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await startNativeAudioCapture({
        device_index: selectedIndex === "" ? null : selectedIndex,
        vad_threshold: vadThreshold,
        min_silence_ms: minSilenceMs,
        buffer_seconds: 30,
        gain,
      });
      setTelemetry(next);
    } catch (err) {
      setError(formatIpcError(err, "Could not start microphone"));
    } finally {
      setBusy(false);
    }
  };

  const handlePauseToggle = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = telemetry.paused
        ? await resumeNativeAudioCapture()
        : await pauseNativeAudioCapture();
      setTelemetry(next);
    } catch (err) {
      setError(formatIpcError(err, "Failed to update capture state"));
    } finally {
      setBusy(false);
    }
  };

  const handleStop = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = await stopNativeAudioCapture();
      setTelemetry(next);
    } catch (err) {
      setError(formatIpcError(err, "Failed to stop microphone"));
    } finally {
      setBusy(false);
    }
  };

  const rmsPct = Math.min(100, Math.round(telemetry.rms_level * 450));
  const peakPct = Math.min(100, Math.round(telemetry.peak_level * 100));
  const vadLabel = telemetry.paused
    ? "PAUSED"
    : telemetry.vad_state === "speaking"
      ? "SPEAKING"
      : telemetry.vad_state === "hangover"
        ? "HANGOVER"
        : "SILENCE";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold">Native Rust Audio Engine (cpal WASAPI)</h3>
          <p className="mt-0.5 text-xs" style={{ color: "var(--ink-secondary)" }}>
            16 kHz mono PCM ring buffer · adaptive energy VAD (320 ms pre-roll, {minSilenceMs} ms hangover) · zero disk writes.
          </p>
        </div>
        <span
          className="badge-flat font-mono"
          style={
            telemetry.vad_state === "speaking"
              ? {
                  backgroundColor: "var(--accent-soft)",
                  borderColor: "var(--accent)",
                  color: "var(--accent)",
                }
              : telemetry.vad_state === "hangover"
                ? {
                    backgroundColor: "#FFE600",
                    borderColor: "#000000",
                    color: "#000000",
                  }
                : undefined
          }
        >
          {vadLabel}
        </span>
      </div>

      {!native && (
        <div className="elevated-card px-3.5 py-2.5 text-xs" style={{ color: "var(--ink-secondary)" }}>
          Running outside Tauri desktop shell. Launch the desktop app to test native Windows microphone capture.
        </div>
      )}

      {(error || telemetry.error) && (
        <div className="alert-error">{error ?? telemetry.error}</div>
      )}

      <div className="grid gap-4 md:grid-cols-[1fr_auto] md:items-end">
        <label className="block min-w-0 space-y-1.5 text-xs">
          <span style={{ color: "var(--ink-secondary)" }}>Microphone Input Device</span>
          <div className="flex gap-2">
            <select
              value={selectedIndex}
              disabled={!native || telemetry.capturing}
              onChange={(e) =>
                setSelectedIndex(e.target.value === "" ? "" : Number(e.target.value))
              }
              className="w-full min-w-0 px-3 py-2 text-xs"
            >
              {devices.length === 0 ? (
                <option value="">No native devices enumerated</option>
              ) : (
                devices.map((d) => (
                  <option key={d.index} value={d.index}>
                    {d.name} ({d.sample_rate_hz} Hz, {d.max_channels} ch)
                    {d.is_default ? " [Default]" : ""}
                  </option>
                ))
              )}
            </select>
            <button
              type="button"
              onClick={() => void loadDevices()}
              disabled={!native || telemetry.capturing}
              className="btn-outline"
              style={{ padding: "0 0.75rem" }}
              aria-label="Refresh microphones"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </button>
          </div>
        </label>

        <div className="flex flex-wrap gap-2">
          {!telemetry.capturing ? (
            <button
              type="button"
              disabled={!native || busy}
              onClick={() => void handleStart()}
              className="btn-cta"
            >
              <Mic className="h-3.5 w-3.5" />
              Start Mic Test
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handlePauseToggle()}
                className="btn-outline"
              >
                {telemetry.paused ? (
                  <>
                    <Play className="h-3.5 w-3.5" /> Resume
                  </>
                ) : (
                  <>
                    <Pause className="h-3.5 w-3.5" /> Pause
                  </>
                )}
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleStop()}
                className="btn-danger"
              >
                <Square className="h-3.5 w-3.5" /> Stop
              </button>
            </>
          )}
        </div>
      </div>

      {/* Live level bar */}
      <div className="space-y-1.5">
        <div
          className="flex items-center justify-between text-[11px]"
          style={{ color: "var(--ink-secondary)" }}
        >
          <span className="inline-flex items-center gap-1.5">
            {telemetry.capturing ? (
              <Mic className="h-3 w-3" style={{ color: "var(--accent)" }} />
            ) : (
              <MicOff className="h-3 w-3" />
            )}
            Input Level (RMS / Peak)
          </span>
          <span className="font-mono">
            {(telemetry.rms_level * 100).toFixed(1)}% / {(telemetry.peak_level * 100).toFixed(1)}%
          </span>
        </div>
        <div
          className="relative h-2.5 w-full overflow-hidden border"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div
            className="h-full transition-[width] duration-75"
            style={{
              width: `${rmsPct}%`,
              backgroundColor: telemetry.is_speaking ? "var(--accent)" : "#000000",
            }}
          />
          <div
            className="absolute inset-y-0 w-0.5"
            style={{ left: `${peakPct}%`, backgroundColor: "#FFE600" }}
            aria-hidden="true"
          />
        </div>
      </div>

      {/* Configurable VAD / gain sliders */}
      <div className="grid gap-4 text-xs sm:grid-cols-3">
        <label className="space-y-1">
          <div className="flex justify-between" style={{ color: "var(--ink-secondary)" }}>
            <span>VAD Threshold</span>
            <span className="font-mono">{vadThreshold.toFixed(3)}</span>
          </div>
          <input
            type="range"
            min={0.006}
            max={0.08}
            step={0.002}
            disabled={telemetry.capturing}
            value={vadThreshold}
            onChange={(e) => setVadThreshold(Number(e.target.value))}
            className="w-full"
          />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between" style={{ color: "var(--ink-secondary)" }}>
            <span>Silence Hangover</span>
            <span className="font-mono">{minSilenceMs} ms</span>
          </div>
          <input
            type="range"
            min={300}
            max={1800}
            step={50}
            disabled={telemetry.capturing}
            value={minSilenceMs}
            onChange={(e) => setMinSilenceMs(Number(e.target.value))}
            className="w-full"
          />
        </label>

        <label className="space-y-1">
          <div className="flex justify-between" style={{ color: "var(--ink-secondary)" }}>
            <span>Input Gain</span>
            <span className="font-mono">{gain.toFixed(1)}×</span>
          </div>
          <input
            type="range"
            min={0.5}
            max={2.5}
            step={0.1}
            disabled={telemetry.capturing}
            value={gain}
            onChange={(e) => setGain(Number(e.target.value))}
            className="w-full"
          />
        </label>
      </div>

      {/* Live ring-buffer telemetry */}
      <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4">
        <div className="elevated-card p-3">
          <div style={{ color: "var(--ink-secondary)" }}>Duration</div>
          <div className="mt-1 font-mono font-semibold">{telemetry.duration_sec.toFixed(1)}s</div>
        </div>
        <div className="elevated-card p-3">
          <div style={{ color: "var(--ink-secondary)" }}>16 kHz Buffer</div>
          <div className="mt-1 font-mono font-semibold">{telemetry.buffered_sec.toFixed(1)}s</div>
        </div>
        <div className="elevated-card p-3">
          <div style={{ color: "var(--ink-secondary)" }}>Utterances</div>
          <div className="mt-1 font-mono font-semibold">{telemetry.utterances_detected}</div>
        </div>
        <div className="elevated-card p-3">
          <div style={{ color: "var(--ink-secondary)" }}>Dropped</div>
          <div className="mt-1 font-mono font-semibold">{telemetry.dropped_samples}</div>
        </div>
      </div>
    </div>
  );
}
