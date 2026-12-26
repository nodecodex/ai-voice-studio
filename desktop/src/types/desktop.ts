export type NavSection =
  | "dashboard"
  | "stt"
  | "tts"
  | "enhance"
  | "history"
  | "settings";

export type ThemePreference = "system" | "dark" | "light";

export interface AppInfo {
  name: string;
  version: string;
  os: string;
  arch: string;
  runtime: string;
  backend_url: string;
  phase_completed: number;
}

export interface BackendStatus {
  online: boolean;
  managed_by_desktop: boolean;
  url: string;
  project_root: string | null;
  python_path: string | null;
  ready_models: string[];
  database_ok: boolean;
  ffmpeg_ok: boolean;
  active_jobs: number;
  version: string | null;
  error: string | null;
}

export interface PhaseItem {
  phase: number;
  name: string;
  status: "complete" | "in_progress" | "planned" | string;
  summary: string;
}

export type SttLanguage = "auto" | "hi" | "en" | "hinglish";

export interface SttEngineDescriptor {
  id: string;
  display_name: string;
  backend_kind: string;
  available: boolean;
  notes: string;
}

export interface SttModelInfo {
  id: string;
  engine: string;
  display_name: string;
  weights_downloaded: boolean;
  ready: boolean;
  approximate_download_mb: number;
  estimated_ram_mb_cpu: number;
  hindi_quality: string;
  hinglish_quality: string;
  speed_rating: string;
  notes: string;
  missing_items: string[];
}

export interface SttSessionConfig {
  engine_id: string;
  model_id: string;
  language: SttLanguage;
  custom_vocabulary: string[];
  device_index: number | null;
  vad_threshold: number;
  min_silence_ms: number;
  partial_interval_ms: number;
  gain: number;
}

export interface SttSessionState {
  active: boolean;
  paused: boolean;
  state: "idle" | "listening" | "transcribing" | "error" | string;
  session_id: string | null;
  engine_id: string;
  model_id: string;
  language: SttLanguage;
  committed_text: string;
  partial_text: string;
  utterances_committed: number;
  last_inference_ms: number | null;
  last_duration_sec: number | null;
  last_detected_language: string | null;
  error: string | null;
}

export interface SttPartialEvent {
  session_id: string;
  seq: number;
  text: string;
  language: string | null;
  inference_ms: number;
  model_id: string;
}

export interface SttFinalEvent {
  session_id: string;
  seq: number;
  text: string;
  full_transcript: string;
  language: string | null;
  duration_sec: number;
  inference_ms: number;
  model_id: string;
}

export interface BenchmarkSampleResult {
  file: string;
  language_hint: string;
  text: string;
  detected_language: string | null;
  duration_sec: number;
  inference_ms: number;
  rtf: number;
  engine_id: string;
  model_id: string;
}

export interface SttEngineOverview {
  default_engine: string;
  engines: SttEngineDescriptor[];
}

export interface TtsVoiceItem {
  id: string;
  name: string;
  language: string;
  model_id: string;
  gender: string;
  preview_available: boolean;
}

export interface TtsJobStatus {
  id: string;
  status: string;
  progress: number;
  duration: number | null;
  download_url: string | null;
  output_format: string;
  error_message: string | null;
}

export interface ElevenLabsAudioResult {
  audio_base64: string;
  mime_type: string;
  byte_len: number;
  provider: string;
}

export interface TtsProviderOverview {
  active_provider: string;
  mode: string;
  elevenlabs_configured: boolean;
  note: string;
}

export interface AudioEngineStatus {
  native_capture_ready: boolean;
  sample_rate_hz: number;
  active_driver: string;
  vad_engine?: string;
  note: string;
}

export interface NativeAudioDevice {
  index: number;
  name: string;
  max_channels: number;
  sample_rate_hz: number;
  is_default: boolean;
}

export interface CaptureConfig {
  device_index: number | null;
  vad_threshold: number;
  min_silence_ms: number;
  buffer_seconds: number;
  gain: number;
}

export type VadState = "silence" | "speaking" | "hangover";

export interface AudioTelemetry {
  capturing: boolean;
  paused: boolean;
  device_name: string | null;
  input_sample_rate_hz: number;
  output_sample_rate_hz: number;
  input_channels: number;
  rms_level: number;
  peak_level: number;
  duration_sec: number;
  vad_state: VadState;
  is_speaking: boolean;
  speech_probability: number;
  utterances_detected: number;
  buffered_samples: number;
  buffered_sec: number;
  dropped_samples: number;
  vad_engine: string;
  error: string | null;
}

export interface HotkeyStatus {
  native_registered: boolean;
  default_shortcut: string;
  active_shortcut?: string;
  mode: string;
  error?: string | null;
  note: string;
}

export interface ActiveWindowInfo {
  hwnd: number;
  pid: number;
  title: string;
  process_name: string;
  known_target: boolean;
}

export interface InsertionResult {
  inserted: boolean;
  method: string;
  char_count: number;
  error: string | null;
}

export interface GlobalDictationConfig {
  shortcut: string;
  mode: "toggle" | "push_to_talk";
  auto_insert_text: boolean;
  allow_clipboard_fallback: boolean;
  overlay_always_on_top: boolean;
  engine_id: string;
  model_id: string;
  language: SttLanguage;
  device_index: number | null;
}

export interface GlobalDictationSnapshot {
  dictating: boolean;
  hotkey: HotkeyStatus;
  config: GlobalDictationConfig;
  last_target: ActiveWindowInfo | null;
  last_insertion: InsertionResult | null;
  last_error: string | null;
}

export interface OverlayPayload {
  state: "idle" | "listening" | "processing" | "completed" | "error" | string;
  preview_text: string;
  target_app: string | null;
  message: string | null;
  always_on_top: boolean;
}

export type EnhancementProvider = "local" | "openrouter" | "groq";
export type EnhancementMode =
  | "raw"
  | "grammar_punctuation"
  | "professional"
  | "casual"
  | "developer";

export interface ProviderStatusInfo {
  id: string;
  label: string;
  requires_key: boolean;
  key_configured: boolean;
  default_model: string;
  privacy_note: string;
}

export interface EnhancementOverview {
  default_enabled: boolean;
  providers: ProviderStatusInfo[];
}

export interface EnhancementRequest {
  raw_text: string;
  provider: EnhancementProvider;
  mode: EnhancementMode;
  model_override: string | null;
  remove_fillers: boolean;
  remove_repetitions: boolean;
  auto_punctuation: boolean;
  custom_vocabulary: string[];
}

export interface EnhancementResult {
  raw_text: string;
  enhanced_text: string;
  provider: EnhancementProvider;
  mode: EnhancementMode;
  model_used: string;
  applied_steps: string[];
  elapsed_ms: number;
}

export interface TextInsertionStatus {
  native_sendinput_ready: boolean;
  unicode_safe: boolean;
  clipboard_restore_supported: boolean;
  note: string;
}

export interface DesktopShellConfig {
  default_theme: string;
  ai_enhancement_default: boolean;
  store_raw_audio_default: boolean;
  backend_url: string;
  database_path_hint: string;
  autostart_enabled?: boolean;
}

export interface DesktopPreferences {
  default_theme: string;
  default_stt_engine: string;
  default_stt_model: string;
  default_tts_provider: string;
  default_language: string;
  hotkey_shortcut: string;
  hotkey_mode: "toggle" | "push_to_talk" | string;
  auto_insert_text: boolean;
  allow_clipboard_fallback: boolean;
  overlay_always_on_top: boolean;
  ai_enhancement_default: boolean;
  store_raw_audio: boolean;
  save_transcript_history: boolean;
  start_with_windows: boolean;
}

export interface RecentGeneration {
  id: string;
  voice_id: string;
  model_id: string;
  language: string;
  input_text: string;
  status: string;
  duration: number | null;
  created_at: string;
}

export interface RecentTranscription {
  id: string;
  title: string;
  transcript_raw: string;
  language: string;
  model_name: string;
  duration: number;
  created_at: string;
}

export interface AudioDeviceSummary {
  index: number;
  name: string;
  is_default: boolean;
}
