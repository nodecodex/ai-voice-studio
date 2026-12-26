import { invoke } from "@tauri-apps/api/core";
import type {
  ActiveWindowInfo,
  AppInfo,
  AudioDeviceSummary,
  AudioEngineStatus,
  AudioTelemetry,
  BackendStatus,
  BenchmarkSampleResult,
  CaptureConfig,
  DesktopPreferences,
  DesktopShellConfig,
  ElevenLabsAudioResult,
  EnhancementOverview,
  EnhancementRequest,
  EnhancementResult,
  GlobalDictationConfig,
  GlobalDictationSnapshot,
  HotkeyStatus,
  InsertionResult,
  NativeAudioDevice,
  PhaseItem,
  RecentGeneration,
  RecentTranscription,
  SttEngineOverview,
  SttModelInfo,
  SttSessionConfig,
  SttSessionState,
  TextInsertionStatus,
  TtsJobStatus,
  TtsProviderOverview,
  TtsVoiceItem,
} from "@/types/desktop";

const LOCAL_BACKEND_URL = "http://127.0.0.1:8000";

export function isTauriRuntime(): boolean {
  return typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
}

export function formatIpcError(err: unknown, fallback: string): string {
  if (typeof err === "string" && err.trim()) return err;
  if (err instanceof Error && err.message.trim()) return err.message;
  return fallback;
}

async function fetchJson<T>(url: string): Promise<T> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} from ${url}`);
  }
  return (await res.json()) as T;
}

export async function getAppInfo(): Promise<AppInfo> {
  if (isTauriRuntime()) {
    return invoke<AppInfo>("get_app_info");
  }
  return {
    name: "AI Voice Studio",
    version: "0.2.0",
    os: "browser-preview",
    arch: "web",
    runtime: "Vite dev preview (outside Tauri shell)",
    backend_url: LOCAL_BACKEND_URL,
    phase_completed: 2,
  };
}

export async function getBackendStatus(): Promise<BackendStatus> {
  if (isTauriRuntime()) {
    return invoke<BackendStatus>("get_backend_status");
  }
  try {
    const json = await fetchJson<{
      version?: string;
      database_ok?: boolean;
      ffmpeg_ok?: boolean;
      ready_models?: string[];
      active_jobs?: number;
    }>("/api/health");
    return {
      online: true,
      managed_by_desktop: false,
      url: LOCAL_BACKEND_URL,
      project_root: null,
      python_path: null,
      ready_models: json.ready_models ?? [],
      database_ok: Boolean(json.database_ok),
      ffmpeg_ok: Boolean(json.ffmpeg_ok),
      active_jobs: json.active_jobs ?? 0,
      version: json.version ?? null,
      error: null,
    };
  } catch (err) {
    return {
      online: false,
      managed_by_desktop: false,
      url: LOCAL_BACKEND_URL,
      project_root: null,
      python_path: null,
      ready_models: [],
      database_ok: false,
      ffmpeg_ok: false,
      active_jobs: 0,
      version: null,
      error: err instanceof Error ? err.message : "Backend unreachable",
    };
  }
}

export async function startBackendSidecar(): Promise<BackendStatus> {
  if (!isTauriRuntime()) {
    return getBackendStatus();
  }
  return invoke<BackendStatus>("start_backend_sidecar");
}

export async function stopBackendSidecar(): Promise<BackendStatus> {
  if (!isTauriRuntime()) {
    return getBackendStatus();
  }
  return invoke<BackendStatus>("stop_backend_sidecar");
}

export async function getPhaseStatus(): Promise<PhaseItem[]> {
  if (isTauriRuntime()) {
    return invoke<PhaseItem[]>("get_phase_status");
  }
  return [
    {
      phase: 1,
      name: "Repository Audit",
      status: "complete",
      summary: "Inspected TTS, STT, SQLite schema, WebView2, MSVC, disk and RAM constraints.",
    },
    {
      phase: 2,
      name: "Rust Desktop Foundation",
      status: "complete",
      summary: "Tauri 2 shell, React/Vite/TS/Tailwind/Zustand UI, managed Python sidecar lifecycle.",
    },
  ];
}

export async function getSttEngineOverview(): Promise<SttEngineOverview | null> {
  if (!isTauriRuntime()) return null;
  return invoke<SttEngineOverview>("get_stt_engine_overview");
}

export async function listSttModels(): Promise<SttModelInfo[]> {
  if (!isTauriRuntime()) return [];
  return invoke<SttModelInfo[]>("list_stt_models");
}

export async function startSttSession(config: SttSessionConfig): Promise<SttSessionState> {
  return invoke<SttSessionState>("start_stt_session", { config });
}

export async function pauseSttSession(): Promise<SttSessionState> {
  return invoke<SttSessionState>("pause_stt_session");
}

export async function resumeSttSession(): Promise<SttSessionState> {
  return invoke<SttSessionState>("resume_stt_session");
}

export async function stopSttSession(): Promise<SttSessionState> {
  return invoke<SttSessionState>("stop_stt_session");
}

export async function getSttSessionState(): Promise<SttSessionState | null> {
  if (!isTauriRuntime()) return null;
  return invoke<SttSessionState>("get_stt_session_state");
}

export async function clearSttTranscript(): Promise<SttSessionState> {
  return invoke<SttSessionState>("clear_stt_transcript");
}

export async function saveSttTranscription(payload: {
  title: string;
  transcript_raw: string;
  transcript_enhanced?: string | null;
  language: string;
  model_name: string;
  duration: number;
}): Promise<unknown> {
  return invoke("save_stt_transcription", { payload });
}

export async function benchmarkSttSamples(
  engineId = "faster-whisper",
  modelId = "small"
): Promise<BenchmarkSampleResult[]> {
  return invoke<BenchmarkSampleResult[]>("benchmark_stt_samples", {
    engineId,
    modelId,
  });
}

export async function getTtsProviderOverview(): Promise<TtsProviderOverview | null> {
  if (!isTauriRuntime()) return null;
  return invoke<TtsProviderOverview>("get_tts_provider_overview");
}

export async function listTtsVoices(language?: string): Promise<TtsVoiceItem[]> {
  if (isTauriRuntime()) {
    return invoke<TtsVoiceItem[]>("list_tts_voices", { language: language ?? null });
  }
  const qs = language && language !== "all" ? `?language=${encodeURIComponent(language)}` : "";
  return fetchJson<TtsVoiceItem[]>(`/api/voices${qs}`);
}

export async function generateTtsLocal(payload: {
  text: string;
  language: string;
  model_id?: string;
  voice_id: string;
  style: string;
  speed: number;
  output_format: "wav" | "mp3";
  silence_ms?: number;
}): Promise<TtsJobStatus> {
  return invoke<TtsJobStatus>("generate_tts_local", { payload });
}

export async function getTtsJob(jobId: string): Promise<TtsJobStatus> {
  return invoke<TtsJobStatus>("get_tts_job", { jobId });
}

export async function generateTtsElevenlabs(payload: {
  text: string;
  voice_id: string;
  base_url?: string;
  model_id?: string;
  stability?: number;
  similarity_boost?: number;
}): Promise<ElevenLabsAudioResult> {
  return invoke<ElevenLabsAudioResult>("generate_tts_elevenlabs", { payload });
}

export async function getAudioEngineStatus(): Promise<AudioEngineStatus | null> {
  if (!isTauriRuntime()) return null;
  return invoke<AudioEngineStatus>("get_audio_engine_status");
}

export async function listNativeAudioDevices(): Promise<NativeAudioDevice[]> {
  if (!isTauriRuntime()) return [];
  return invoke<NativeAudioDevice[]>("list_audio_devices");
}

export async function startNativeAudioCapture(config: CaptureConfig): Promise<AudioTelemetry> {
  return invoke<AudioTelemetry>("start_audio_capture", { config });
}

export async function pauseNativeAudioCapture(): Promise<AudioTelemetry> {
  return invoke<AudioTelemetry>("pause_audio_capture");
}

export async function resumeNativeAudioCapture(): Promise<AudioTelemetry> {
  return invoke<AudioTelemetry>("resume_audio_capture");
}

export async function stopNativeAudioCapture(): Promise<AudioTelemetry> {
  return invoke<AudioTelemetry>("stop_audio_capture");
}

export async function getNativeAudioTelemetry(): Promise<AudioTelemetry | null> {
  if (!isTauriRuntime()) return null;
  return invoke<AudioTelemetry>("get_audio_telemetry");
}

export async function getHotkeyStatus(): Promise<HotkeyStatus | null> {
  if (!isTauriRuntime()) return null;
  return invoke<HotkeyStatus>("get_hotkey_status");
}

export async function getGlobalDictationSnapshot(): Promise<GlobalDictationSnapshot | null> {
  if (!isTauriRuntime()) return null;
  return invoke<GlobalDictationSnapshot>("get_global_dictation_snapshot");
}

export async function enableGlobalHotkey(
  config: GlobalDictationConfig
): Promise<GlobalDictationSnapshot> {
  return invoke<GlobalDictationSnapshot>("enable_global_hotkey", { config });
}

export async function disableGlobalHotkey(): Promise<GlobalDictationSnapshot> {
  return invoke<GlobalDictationSnapshot>("disable_global_hotkey");
}

export async function toggleGlobalDictation(): Promise<GlobalDictationSnapshot> {
  return invoke<GlobalDictationSnapshot>("toggle_global_dictation");
}

export async function stopGlobalDictation(insertOutput = true): Promise<GlobalDictationSnapshot> {
  return invoke<GlobalDictationSnapshot>("stop_global_dictation", { insertOutput });
}

export async function detectCurrentWindow(): Promise<ActiveWindowInfo | null> {
  if (!isTauriRuntime()) return null;
  return invoke<ActiveWindowInfo | null>("detect_current_window");
}

export async function showOverlayPreview(state = "listening", text?: string): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("show_overlay_preview", { state, text });
}

export async function hideOverlayPreview(): Promise<void> {
  if (!isTauriRuntime()) return;
  await invoke("hide_overlay_preview");
}

export async function testInsertText(
  text: string,
  allowClipboardFallback = true,
  delayMs = 2000
): Promise<InsertionResult> {
  return invoke<InsertionResult>("test_insert_text", {
    text,
    allowClipboardFallback,
    delayMs,
  });
}

export async function getEnhancementStatus(): Promise<EnhancementOverview | null> {
  if (!isTauriRuntime()) return null;
  return invoke<EnhancementOverview>("get_enhancement_status");
}

export async function saveProviderApiKey(
  provider: string,
  apiKey: string
): Promise<EnhancementOverview> {
  return invoke<EnhancementOverview>("save_provider_api_key", { provider, apiKey });
}

export async function deleteProviderApiKey(provider: string): Promise<EnhancementOverview> {
  return invoke<EnhancementOverview>("delete_provider_api_key", { provider });
}

export async function runTextEnhancement(
  request: EnhancementRequest
): Promise<EnhancementResult> {
  return invoke<EnhancementResult>("run_text_enhancement", { request });
}

export async function getTextInsertionStatus(): Promise<TextInsertionStatus | null> {
  if (!isTauriRuntime()) return null;
  return invoke<TextInsertionStatus>("get_text_insertion_status");
}

export async function getDesktopShellConfig(): Promise<DesktopShellConfig | null> {
  if (!isTauriRuntime()) return null;
  return invoke<DesktopShellConfig>("get_desktop_shell_config");
}

export async function getDesktopPreferences(): Promise<DesktopPreferences | null> {
  if (!isTauriRuntime()) return null;
  return invoke<DesktopPreferences>("get_desktop_preferences");
}

export async function saveDesktopPreferences(
  prefs: DesktopPreferences
): Promise<DesktopPreferences> {
  return invoke<DesktopPreferences>("save_desktop_preferences", { prefs });
}

export async function deleteHistoryTranscription(id: string): Promise<string> {
  return invoke<string>("delete_history_transcription", { id });
}

export async function clearHistoryTranscriptions(): Promise<number> {
  return invoke<number>("clear_history_transcriptions");
}

export async function deleteHistoryGeneration(id: string): Promise<string> {
  return invoke<string>("delete_history_generation", { id });
}

function apiBase(): string {
  return isTauriRuntime() ? LOCAL_BACKEND_URL : "";
}

export async function getRecentGenerations(limit = 10): Promise<RecentGeneration[]> {
  return fetchJson<RecentGeneration[]>(`${apiBase()}/api/generations?limit=${limit}`);
}

export async function getRecentTranscriptions(limit = 10): Promise<RecentTranscription[]> {
  return fetchJson<RecentTranscription[]>(`${apiBase()}/api/stt/transcriptions?limit=${limit}`);
}

export async function getAudioDevices(): Promise<AudioDeviceSummary[]> {
  return fetchJson<AudioDeviceSummary[]>(`${apiBase()}/api/stt/devices`);
}
