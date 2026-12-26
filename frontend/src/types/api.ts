export type LanguageCode = "hi" | "en" | "hinglish";
export type OutputFormat = "wav" | "mp3";

export const SPEAKING_STYLES = [
  { id: "natural", label: "Natural" },
  { id: "conversational", label: "Conversational" },
  { id: "professional", label: "Professional" },
  { id: "cinematic", label: "Cinematic" },
  { id: "storytelling", label: "Storytelling" },
  { id: "documentary", label: "Documentary" },
  { id: "excited", label: "Excited" },
  { id: "sad", label: "Sad" },
  { id: "serious", label: "Serious" },
  { id: "motivational", label: "Motivational" },
  { id: "calm", label: "Calm" },
  { id: "dramatic", label: "Dramatic" },
] as const;

export type SpeakingStyle = (typeof SPEAKING_STYLES)[number]["id"];

export interface GPUInfo {
  detected: boolean;
  name: string | null;
  vram_total_mb: number | null;
  vram_free_mb: number | null;
  driver_version: string | null;
  cuda_available: boolean;
}

export interface HardwareReport {
  os_name: string;
  os_version: string;
  python_version: string;
  cpu_count_physical: number | null;
  cpu_count_logical: number | null;
  ram_total_gb: number;
  ram_available_gb: number;
  storage_free_gb: number;
  models_disk_free_gb: number;
  ffmpeg_available: boolean;
  ffmpeg_version: string | null;
  ffprobe_available: boolean;
  gpu: GPUInfo;
  recommended_device: string;
  warnings: string[];
}

export interface HealthResponse {
  status: "ok" | "degraded";
  app_name: string;
  version: string;
  database_ok: boolean;
  ffmpeg_ok: boolean;
  ready_models: string[];
  active_jobs: number;
  hardware: HardwareReport;
  warnings: string[];
}

export interface ModelCapabilities {
  supports_voice_cloning: boolean;
  supports_emotion_exaggeration: boolean;
  supports_voice_similarity: boolean;
  supports_speed_control: boolean;
  supports_native_styles: boolean;
  supported_languages: string[];
  supported_output_formats: string[];
  notes: string;
}

export interface ModelInfo {
  id: string;
  name: string;
  version: string;
  license: string;
  repository: string;
  runtime: string;
  package_installed: boolean;
  weights_downloaded: boolean;
  is_loaded: boolean;
  ready: boolean;
  approximate_download_mb: number;
  approximate_disk_mb: number;
  min_ram_gb: number;
  min_vram_gb: number;
  recommended_for_host: boolean;
  missing_items: string[];
  warnings: string[];
  capabilities: ModelCapabilities;
}

export interface VoiceItem {
  id: string;
  name: string;
  language: string;
  model_id: string;
  is_custom: boolean;
  gender: string;
  description: string;
  voice_type: string;
  consent_confirmed: boolean;
  duration_sec: number | null;
  supports_cloning: boolean;
  preview_available: boolean;
  created_at: string | null;
}

export interface TextSegment {
  text: string;
  script: "devanagari" | "latin" | "mixed" | "numeric" | "punctuation";
  detected_language: "hi" | "en" | "hinglish" | "neutral";
}

export interface ChunkPreview {
  sequence_number: number;
  text: string;
  char_count: number;
  word_count: number;
  detected_language: string;
  estimated_duration_sec: number;
}

export interface TTSPreviewResponse {
  original_text: string;
  normalized_text: string;
  language: LanguageCode;
  char_count: number;
  word_count: number;
  estimated_duration_sec: number;
  transliteration_applied: boolean;
  transliteration_note: string | null;
  segments: TextSegment[];
  chunks: ChunkPreview[];
  warnings: string[];
}

export interface GenerationChunk {
  id: string;
  generation_id: string;
  sequence_number: number;
  input_text: string;
  style: string;
  status: string;
  duration: number | null;
  error_message: string | null;
  retry_count: number;
  download_url: string | null;
  created_at: string;
  updated_at: string;
}

export interface JobResponse {
  id: string;
  project_id: string | null;
  voice_id: string;
  model_id: string;
  language: string;
  style: string;
  speed: number;
  expressiveness: number | null;
  exaggeration: number | null;
  similarity: number | null;
  output_format: string;
  input_text: string;
  normalized_text: string;
  status: string;
  progress: number;
  duration: number | null;
  error_message: string | null;
  download_url: string | null;
  chunks: GenerationChunk[];
  warnings: string[];
  created_at: string;
  updated_at: string;
}

export interface ProjectSummary {
  id: string;
  title: string;
  original_script: string;
  language: string;
  status: string;
  generation_count: number;
  created_at: string;
  updated_at: string;
}

export interface ProjectDetail extends ProjectSummary {
  generations: JobResponse[];
}

export interface MediaAsset {
  id: string;
  asset_type: string;
  filename: string;
  mime_type: string;
  duration: number | null;
  download_url: string;
  project_id: string | null;
  created_at: string;
}

export interface UserSettings {
  id: number;
  preferred_language: LanguageCode;
  default_voice_id: string | null;
  default_model: string;
  default_speed: number;
  created_at: string;
  updated_at: string;
}

export type STTLanguage = "auto" | "hi" | "en" | "hinglish";

export interface STTModelStatus {
  id: string;
  display_name: string;
  repository: string;
  package_installed: boolean;
  weights_downloaded: boolean;
  is_loaded: boolean;
  ready: boolean;
  device_active: string | null;
  approximate_download_mb: number;
  estimated_ram_mb_cpu: number;
  min_vram_gb: number;
  hindi_quality: string;
  hinglish_quality: string;
  speed_rating: string;
  recommended_for_low_ram: boolean;
  notes: string;
  missing_items: string[];
  warnings: string[];
}

export interface AudioInputDevice {
  index: number;
  name: string;
  max_input_channels: number;
  default_samplerate: number;
  is_default: boolean;
}

export interface TranscriptionRecord {
  id: string;
  title: string;
  transcript_raw: string;
  transcript_enhanced: string | null;
  language: string;
  model_name: string;
  duration: number;
  created_at: string;
  updated_at: string;
}

export interface STTSettings {
  input_device_index: number | null;
  sample_rate: number;
  mic_sensitivity: number;
  model_name: string;
  language: STTLanguage;
  auto_detect: boolean;
  vad_threshold: number;
  chunk_ms: number;
  partial_interval_ms: number;
  silence_ms: number;
  shortcut: string;
  shortcut_mode: "toggle" | "push_to_talk";
  auto_insert_text: boolean;
  copy_to_clipboard: boolean;
  recording_sounds: boolean;
  overlay_visible: boolean;
  overlay_always_on_top: boolean;
  enhance_enabled: boolean;
  add_punctuation: boolean;
  remove_fillers: boolean;
  grammar_cleanup: boolean;
  format_paragraphs: boolean;
  format_lists: boolean;
  custom_vocabulary: string;
  retain_audio: boolean;
  save_history: boolean;
}
