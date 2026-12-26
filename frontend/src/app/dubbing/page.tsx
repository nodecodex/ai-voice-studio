"use client";

import { useMutation, useQuery } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Film, Loader2, Play, Upload } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, PageHeader } from "@/components/ui/primitives";
import { WaveformPlayer } from "@/components/waveform-player";
import { api } from "@/lib/api";
import { extractErrorMessage, formatDuration, languageLabel } from "@/lib/utils";
import type { JobResponse, LanguageCode, MediaAsset, OutputFormat } from "@/types/api";

export default function DubbingPage() {
  const modelsQ = useQuery({ queryKey: ["models"], queryFn: api.getModels });
  const voicesQ = useQuery({ queryKey: ["voices"], queryFn: () => api.getVoices() });

  const [mediaFile, setMediaFile] = useState<File | null>(null);
  const [extracted, setExtracted] = useState<MediaAsset | null>(null);
  const [script, setScript] = useState("");
  const [language, setLanguage] = useState<LanguageCode>("hi");
  const [modelId, setModelId] = useState("kokoro-v1.0-onnx");
  const [voiceId, setVoiceId] = useState("hf_alpha");
  const [outputFormat, setOutputFormat] = useState<OutputFormat>("mp3");
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const modelVoices = (voicesQ.data ?? []).filter((v) => v.model_id === modelId);

  const extractMut = useMutation({
    mutationFn: async () => {
      if (!mediaFile) throw new Error("Choose a video or audio file first.");
      const form = new FormData();
      form.append("file", mediaFile);
      return api.extractDubbingAudio(form);
    },
    onSuccess: (asset) => {
      setExtracted(asset);
      setMsg({
        tone: "success",
        text: `Extracted clean mono WAV track (${formatDuration(asset.duration)}) via FFmpeg.`,
      });
    },
    onError: (err) => setMsg({ tone: "error", text: extractErrorMessage(err) }),
  });

  const generateMut = useMutation({
    mutationFn: () =>
      api.generateSpeech({
        text: script,
        language,
        model_id: modelId,
        voice_id: voiceId,
        style: "natural",
        speed: 1.0,
        output_format: outputFormat,
        transliterate_roman_hindi: false,
        chunk_max_chars: 280,
        silence_ms: 250,
      }),
    onSuccess: (job) => {
      setActiveJobId(job.id);
      setMsg(null);
    },
    onError: (err) => setMsg({ tone: "error", text: extractErrorMessage(err) }),
  });

  const jobQ = useQuery<JobResponse>({
    queryKey: ["job", activeJobId],
    queryFn: () => api.getJob(activeJobId!),
    enabled: Boolean(activeJobId),
    refetchInterval: (q) => {
      const st = q.state.data?.status;
      if (!st || st === "queued" || st === "processing") return 800;
      return false;
    },
  });

  const job = jobQ.data;

  return (
    <div>
      <PageHeader
        title="Dubbing"
        accentWord="Workspace"
        description="Extract audio from source media, enter your translated script, and synthesize a replacement narration track."
      />

      <div className="mb-6 rounded-[0.5rem] border border-[#000000] bg-[#FFF8CC] px-4 py-3 text-xs text-[#000000]">
        <strong className="uppercase tracking-[0.04em]">v1 Scope:</strong> Extracts source audio with FFmpeg and
        exports a clean merged replacement narration track (WAV/MP3). Frame-accurate lip-sync, automatic
        transcription, and speaker diarization are planned for future iterations.
      </div>

      {msg ? (
        <div
          role="status"
          className={`mb-5 rounded-[0.5rem] border px-4 py-3 text-xs flex items-center gap-2 ${
            msg.tone === "success"
              ? "border-[#3B5BFF] bg-[#EEF1FF] text-[#2A3FCC]"
              : "border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]"
          }`}
        >
          {msg.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span className="font-medium">{msg.text}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 space-y-4">
          <div className="flex items-center gap-2 border-b border-black/10 pb-3">
            <Film className="h-4 w-4 text-[#3B5BFF]" />
            <h2 className="font-display text-lg font-medium text-[#000000]">
              1. Source Video or Audio
            </h2>
          </div>

          <input
            type="file"
            aria-label="Source video or audio file"
            accept=".mp4,.mkv,.mov,.avi,.webm,.wav,.mp3,.m4a,.flac,.ogg,video/*,audio/*"
            onChange={(e) => setMediaFile(e.target.files?.[0] ?? null)}
            className="w-full h-10 rounded-none border border-black/25 bg-[#F7F8FC] px-2.5 text-xs text-[#444444] flex items-center file:mr-3 file:my-1.5 file:h-7 file:rounded-none file:border file:border-[#000000] file:bg-[#FFFFFF] file:px-3 file:text-xs file:font-semibold file:text-[#000000] file:cursor-pointer hover:file:bg-[#FFE600]"
          />

          <Button
            variant="secondary"
            disabled={!mediaFile || extractMut.isPending}
            onClick={() => extractMut.mutate()}
          >
            {extractMut.isPending ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Upload className="h-4 w-4" />
            )}
            Extract Audio Track
          </Button>

          {extracted ? (
            <div className="space-y-2 pt-3 border-t border-black/10">
              <div className="flex items-center justify-between text-xs">
                <span className="truncate font-semibold text-[#000000]">{extracted.filename}</span>
                <Badge tone="success">{formatDuration(extracted.duration)}</Badge>
              </div>
              <WaveformPlayer src={extracted.download_url} downloadName={extracted.filename} compact />
            </div>
          ) : null}
        </Card>

        <Card className="p-6 space-y-4">
          <div className="border-b border-black/10 pb-3">
            <h2 className="font-display text-lg font-medium text-[#000000]">
              2. Replacement Script &amp; Export
            </h2>
          </div>

          <textarea
            aria-label="Translated replacement script"
            value={script}
            onChange={(e) => setScript(e.target.value)}
            placeholder="Paste your translated Hindi, Hinglish, or English dubbing script..."
            className="w-full min-h-[160px] resize-y rounded-[0.5rem] border border-black/20 bg-[#F7F8FC] p-3.5 text-sm text-[#000000] placeholder:text-[#666666] focus:border-[#3B5BFF] focus:bg-[#FFFFFF] focus:outline-none"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <select
              aria-label="Dubbing language"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-xs font-medium text-[#000000]"
            >
              <option value="hi">Hindi</option>
              <option value="hinglish">Hinglish</option>
              <option value="en">English</option>
            </select>
            <select
              aria-label="Export format"
              value={outputFormat}
              onChange={(e) => setOutputFormat(e.target.value as OutputFormat)}
              className="h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-xs font-medium text-[#000000]"
            >
              <option value="mp3">Export MP3</option>
              <option value="wav">Export WAV</option>
            </select>
            <select
              aria-label="Dubbing model"
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-xs font-medium text-[#000000]"
            >
              {(modelsQ.data ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} {m.ready ? "" : "(not installed)"}
                </option>
              ))}
            </select>
            <select
              aria-label="Dubbing voice"
              value={voiceId}
              onChange={(e) => setVoiceId(e.target.value)}
              className="h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-xs font-medium text-[#000000]"
            >
              {modelVoices.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.name} ({languageLabel(v.language)})
                </option>
              ))}
            </select>
          </div>

          <Button
            variant="primary"
            size="lg"
            className="w-full sm:w-auto"
            disabled={
              !script.trim() ||
              generateMut.isPending ||
              job?.status === "queued" ||
              job?.status === "processing"
            }
            onClick={() => generateMut.mutate()}
          >
            {generateMut.isPending || job?.status === "queued" || job?.status === "processing" ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Play className="h-4 w-4" />
            )}
            Generate Replacement Track
          </Button>

          {job ? (
            <div className="space-y-2 pt-3 border-t border-black/10">
              <div className="flex items-center justify-between text-xs">
                <span className="text-[#666666]">Status</span>
                <Badge
                  tone={
                    job.status === "completed"
                      ? "success"
                      : job.status === "failed"
                      ? "danger"
                      : "warning"
                  }
                >
                  {job.status} ({Math.round(job.progress * 100)}%)
                </Badge>
              </div>
              {job.error_message ? <p className="text-xs text-[#991B1B]">{job.error_message}</p> : null}
              {job.download_url ? (
                <WaveformPlayer
                  src={job.download_url}
                  title={`Dubbing narration (${formatDuration(job.duration)})`}
                  downloadName={`dubbing_${job.id.slice(0, 8)}.${job.output_format}`}
                />
              ) : null}
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
