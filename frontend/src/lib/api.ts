import type {
  AudioInputDevice,
  HealthResponse,
  JobResponse,
  LanguageCode,
  MediaAsset,
  ModelInfo,
  OutputFormat,
  ProjectDetail,
  ProjectSummary,
  SpeakingStyle,
  STTModelStatus,
  STTSettings,
  TranscriptionRecord,
  TTSPreviewResponse,
  UserSettings,
  VoiceItem,
} from "@/types/api";

const API_BASE = process.env.NEXT_PUBLIC_API_BASE || "";

class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    ...init,
    cache: "no-store",
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const payload = await res.json();
      if (typeof payload?.detail === "string") {
        message = payload.detail;
      } else if (payload?.detail?.message) {
        message = payload.detail.message;
      }
    } catch {
      // keep default status text
    }
    throw new ApiError(res.status, message);
  }
  return (await res.json()) as T;
}

export const api = {
  getHealth: () => request<HealthResponse>("/api/health"),
  getModels: () => request<ModelInfo[]>("/api/models"),
  getVoices: (params?: { language?: string; model_id?: string }) => {
    const sp = new URLSearchParams();
    if (params?.language) sp.set("language", params.language);
    if (params?.model_id) sp.set("model_id", params.model_id);
    const qs = sp.toString();
    return request<VoiceItem[]>(`/api/voices${qs ? `?${qs}` : ""}`);
  },
  uploadVoice: (form: FormData) =>
    request<VoiceItem>("/api/voices/upload", {
      method: "POST",
      body: form,
    }),
  deleteVoice: (voiceId: string) =>
    request<{ deleted: string }>(`/api/voices/${encodeURIComponent(voiceId)}`, {
      method: "DELETE",
    }),
  voiceSampleUrl: (voiceId: string) => `${API_BASE}/api/voices/${encodeURIComponent(voiceId)}/sample`,
  voiceReferenceUrl: (voiceId: string) => `${API_BASE}/api/voices/${encodeURIComponent(voiceId)}/reference`,

  previewScript: (body: {
    text: string;
    language: LanguageCode;
    transliterate_roman_hindi: boolean;
    chunk_max_chars: number;
    speed: number;
  }) =>
    request<TTSPreviewResponse>("/api/tts/preview", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  generateSpeech: (body: {
    text: string;
    language: LanguageCode;
    model_id: string;
    voice_id: string;
    project_id?: string | null;
    style: SpeakingStyle;
    speed: number;
    expressiveness?: number | null;
    exaggeration?: number | null;
    similarity?: number | null;
    output_format: OutputFormat;
    transliterate_roman_hindi: boolean;
    chunk_max_chars: number;
    silence_ms: number;
  }) =>
    request<JobResponse>("/api/tts/generate", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  getJob: (jobId: string) => request<JobResponse>(`/api/jobs/${encodeURIComponent(jobId)}`),
  retryJob: (jobId: string, body?: { chunk_ids?: string[]; style_override?: SpeakingStyle }) =>
    request<JobResponse>(`/api/jobs/${encodeURIComponent(jobId)}/retry`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body ?? {}),
    }),
  updateChunk: (
    jobId: string,
    chunkId: string,
    body: { input_text?: string; style?: SpeakingStyle; regenerate?: boolean }
  ) =>
    request<JobResponse>(
      `/api/jobs/${encodeURIComponent(jobId)}/chunks/${encodeURIComponent(chunkId)}`,
      {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      }
    ),
  deleteChunk: (jobId: string, chunkId: string) =>
    request<JobResponse>(
      `/api/jobs/${encodeURIComponent(jobId)}/chunks/${encodeURIComponent(chunkId)}`,
      { method: "DELETE" }
    ),
  reorderChunks: (jobId: string, chunkIds: string[]) =>
    request<JobResponse>(`/api/jobs/${encodeURIComponent(jobId)}/chunks/reorder`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chunk_ids: chunkIds }),
    }),
  mergeJobChunks: (
    jobId: string,
    body: { output_format: OutputFormat; silence_ms: number; normalize_loudness: boolean }
  ) =>
    request<JobResponse>(`/api/jobs/${encodeURIComponent(jobId)}/merge`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  getGenerations: (limit = 50) => request<JobResponse[]>(`/api/generations?limit=${limit}`),
  deleteGeneration: (jobId: string) =>
    request<{ deleted: string }>(`/api/generations/${encodeURIComponent(jobId)}`, {
      method: "DELETE",
    }),

  getProjects: () => request<ProjectSummary[]>("/api/projects"),
  getProject: (id: string) => request<ProjectDetail>(`/api/projects/${encodeURIComponent(id)}`),
  createProject: (body: { title: string; original_script: string; language: LanguageCode; status?: string }) =>
    request<ProjectSummary>("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  updateProject: (
    id: string,
    body: { title?: string; original_script?: string; language?: LanguageCode; status?: string }
  ) =>
    request<ProjectSummary>(`/api/projects/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  deleteProject: (id: string) =>
    request<{ deleted: string }>(`/api/projects/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),

  mergeAudio: (body: {
    audio_ids: string[];
    output_format: OutputFormat;
    silence_ms: number;
    normalize_loudness: boolean;
    title?: string;
    project_id?: string | null;
  }) =>
    request<MediaAsset>("/api/audio/merge", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  extractDubbingAudio: (form: FormData) =>
    request<MediaAsset>("/api/dubbing/extract-audio", {
      method: "POST",
      body: form,
    }),

  getSettings: () => request<UserSettings>("/api/settings"),
  updateSettings: (body: {
    preferred_language?: LanguageCode;
    default_voice_id?: string | null;
    default_model?: string;
    default_speed?: number;
  }) =>
    request<UserSettings>("/api/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),

  // Isolated Speech-to-Text (STT) API
  getSTTModels: () => request<STTModelStatus[]>("/api/stt/models"),
  getSTTDevices: () => request<AudioInputDevice[]>("/api/stt/devices"),
  getSTTSettings: () => request<STTSettings>("/api/stt/settings"),
  updateSTTSettings: (body: STTSettings) =>
    request<STTSettings>("/api/stt/settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  formatTranscript: (body: {
    text: string;
    add_punctuation: boolean;
    remove_fillers: boolean;
    grammar_cleanup: boolean;
    format_paragraphs: boolean;
    format_lists: boolean;
    custom_vocabulary: string[];
  }) =>
    request<{ raw_text: string; enhanced_text: string; applied_steps: string[] }>("/api/stt/format", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  getTranscriptions: (limit = 100) =>
    request<TranscriptionRecord[]>(`/api/stt/transcriptions?limit=${limit}`),
  createTranscription: (body: {
    title: string;
    transcript_raw: string;
    transcript_enhanced?: string | null;
    language: string;
    model_name: string;
    duration: number;
  }) =>
    request<TranscriptionRecord>("/api/stt/transcriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  updateTranscription: (
    id: string,
    body: { title?: string; transcript_raw?: string; transcript_enhanced?: string | null }
  ) =>
    request<TranscriptionRecord>(`/api/stt/transcriptions/${encodeURIComponent(id)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    }),
  deleteTranscription: (id: string) =>
    request<{ deleted: string }>(`/api/stt/transcriptions/${encodeURIComponent(id)}`, {
      method: "DELETE",
    }),
  clearTranscriptions: () =>
    request<{ deleted_count: number }>("/api/stt/transcriptions", {
      method: "DELETE",
    }),
  transcribeFile: (form: FormData) =>
    request<{
      text: string;
      language: string | null;
      duration_sec: number;
      inference_ms: number;
      model_id: string;
    }>("/api/stt/transcribe", {
      method: "POST",
      body: form,
    }),
  exportTranscriptionUrl: (id: string, mode: "raw" | "enhanced" = "raw") =>
    `${API_BASE}/api/stt/transcriptions/${encodeURIComponent(id)}/export?mode=${mode}`,
};
