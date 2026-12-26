"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  CheckCircle2,
  Eye,
  FileUp,
  Loader2,
  Play,
  RefreshCw,
  Save,
  Trash2,
} from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { ChunkEditor } from "@/components/chunk-editor";
import { Badge, Button, Card, PageHeader, StudioSlider } from "@/components/ui/primitives";
import { WaveformPlayer } from "@/components/waveform-player";
import { api } from "@/lib/api";
import { extractErrorMessage, formatDuration, languageLabel } from "@/lib/utils";
import {
  SPEAKING_STYLES,
  type JobResponse,
  type LanguageCode,
  type OutputFormat,
  type SpeakingStyle,
  type TTSPreviewResponse,
} from "@/types/api";

function estimateWords(text: string): number {
  const matches = text.match(/[\u0900-\u097FA-Za-z0-9']+/g);
  return matches ? matches.length : 0;
}

function TTSWorkspaceInner() {
  const searchParams = useSearchParams();
  const projectIdParam = searchParams.get("projectId");
  const modelIdParam = searchParams.get("modelId");
  const voiceIdParam = searchParams.get("voiceId");
  const textParam = searchParams.get("text");
  const qc = useQueryClient();
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const modelsQ = useQuery({ queryKey: ["models"], queryFn: api.getModels });
  const voicesQ = useQuery({ queryKey: ["voices"], queryFn: () => api.getVoices() });
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: api.getSettings });

  const [projectId, setProjectId] = useState<string | null>(projectIdParam);
  const [projectTitle, setProjectTitle] = useState("Untitled Narration");
  const [script, setScript] = useState(
    textParam ||
      "नमस्ते दोस्तों! AI Voice Studio में आपका स्वागत है। यह पूरी तरह आपके कंप्यूटर पर बिना किसी paid API के काम करता है।"
  );
  const [language, setLanguage] = useState<LanguageCode>("hinglish");
  const [modelId, setModelId] = useState(modelIdParam || "kokoro-v1.0-onnx");
  const [voiceId, setVoiceId] = useState(voiceIdParam || "hf_alpha");
  const [style, setStyle] = useState<SpeakingStyle>("natural");
  const [speed, setSpeed] = useState(1.0);
  const [expressiveness, setExpressiveness] = useState(0.5);
  const [exaggeration, setExaggeration] = useState(0.5);
  const [similarity, setSimilarity] = useState(0.7);
  const [outputFormat, setOutputFormat] = useState<OutputFormat>("wav");
  const [transliterate, setTransliterate] = useState(false);
  const [chunkMaxChars, setChunkMaxChars] = useState(280);
  const [silenceMs, setSilenceMs] = useState(250);

  const [preview, setPreview] = useState<TTSPreviewResponse | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [defaultsApplied, setDefaultsApplied] = useState(false);

  useEffect(() => {
    if (defaultsApplied || !settingsQ.data || projectIdParam) return;
    if (!modelIdParam && !voiceIdParam) {
      setLanguage(settingsQ.data.preferred_language);
      setModelId(settingsQ.data.default_model);
      if (settingsQ.data.default_voice_id) setVoiceId(settingsQ.data.default_voice_id);
    } else {
      if (modelIdParam) setModelId(modelIdParam);
      if (voiceIdParam) setVoiceId(voiceIdParam);
    }
    setSpeed(settingsQ.data.default_speed);
    setDefaultsApplied(true);
  }, [settingsQ.data, defaultsApplied, projectIdParam, modelIdParam, voiceIdParam]);

  useEffect(() => {
    if (!projectIdParam) return;
    api
      .getProject(projectIdParam)
      .then((proj) => {
        setProjectId(proj.id);
        setProjectTitle(proj.title);
        setScript(proj.original_script);
        if (proj.language === "hi" || proj.language === "en" || proj.language === "hinglish") {
          setLanguage(proj.language);
        }
        if (proj.generations?.[0]) {
          setActiveJobId(proj.generations[0].id);
        }
      })
      .catch((err) => setFeedback({ tone: "error", text: extractErrorMessage(err) }));
  }, [projectIdParam]);

  const selectedModel = useMemo(
    () => modelsQ.data?.find((m) => m.id === modelId),
    [modelsQ.data, modelId]
  );

  const modelVoices = useMemo(
    () => (voicesQ.data ?? []).filter((v) => v.model_id === modelId),
    [voicesQ.data, modelId]
  );

  useEffect(() => {
    if (modelVoices.length === 0) return;
    if (!modelVoices.some((v) => v.id === voiceId)) {
      setVoiceId(modelVoices[0].id);
    }
  }, [modelVoices, voiceId]);

  const wordCount = useMemo(() => estimateWords(script), [script]);
  const estDurationSec = useMemo(() => {
    const wpm = language === "hi" ? 135 : language === "en" ? 150 : 142;
    return wordCount > 0 ? (wordCount / (wpm * speed)) * 60 : 0;
  }, [wordCount, language, speed]);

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

  useEffect(() => {
    if (jobQ.data?.status === "completed") {
      qc.invalidateQueries({ queryKey: ["generations"] });
      qc.invalidateQueries({ queryKey: ["projects"] });
    }
  }, [jobQ.data?.status, qc]);

  const previewMut = useMutation({
    mutationFn: () =>
      api.previewScript({
        text: script,
        language,
        transliterate_roman_hindi: transliterate,
        chunk_max_chars: chunkMaxChars,
        speed,
      }),
    onSuccess: (data) => {
      setPreview(data);
      setFeedback(null);
    },
    onError: (err) => setFeedback({ tone: "error", text: extractErrorMessage(err) }),
  });

  const saveDraftMut = useMutation({
    mutationFn: async () => {
      if (projectId) {
        return api.updateProject(projectId, {
          title: projectTitle.trim() || "Untitled Narration",
          original_script: script,
          language,
        });
      }
      return api.createProject({
        title: projectTitle.trim() || "Untitled Narration",
        original_script: script,
        language,
        status: "draft",
      });
    },
    onSuccess: (proj) => {
      setProjectId(proj.id);
      qc.invalidateQueries({ queryKey: ["projects"] });
      setFeedback({ tone: "success", text: `Saved draft "${proj.title}" to My Projects.` });
    },
    onError: (err) => setFeedback({ tone: "error", text: extractErrorMessage(err) }),
  });

  const generateMut = useMutation({
    mutationFn: () =>
      api.generateSpeech({
        text: script,
        language,
        model_id: modelId,
        voice_id: voiceId,
        project_id: projectId,
        style,
        speed,
        expressiveness: selectedModel?.capabilities.supports_emotion_exaggeration ? expressiveness : null,
        exaggeration: selectedModel?.capabilities.supports_emotion_exaggeration ? exaggeration : null,
        similarity: selectedModel?.capabilities.supports_voice_similarity ? similarity : null,
        output_format: outputFormat,
        transliterate_roman_hindi: transliterate,
        chunk_max_chars: chunkMaxChars,
        silence_ms: silenceMs,
      }),
    onSuccess: (job) => {
      setActiveJobId(job.id);
      setFeedback(null);
      qc.invalidateQueries({ queryKey: ["job", job.id] });
    },
    onError: (err) => setFeedback({ tone: "error", text: extractErrorMessage(err) }),
  });

  const retryChunkMut = useMutation({
    mutationFn: ({ jobId, chunkIds }: { jobId: string; chunkIds?: string[] }) =>
      api.retryJob(jobId, chunkIds ? { chunk_ids: chunkIds } : undefined),
    onSuccess: (job) => {
      qc.setQueryData(["job", job.id], job);
      qc.invalidateQueries({ queryKey: ["job", job.id] });
    },
    onError: (err) => setFeedback({ tone: "error", text: extractErrorMessage(err) }),
  });

  const handleTxtUpload = async (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith(".txt")) {
      setFeedback({ tone: "error", text: "Please upload a plain .txt script file." });
      return;
    }
    const text = await file.text();
    setScript(text.slice(0, 50000));
    setProjectTitle(file.name.replace(/\.txt$/i, ""));
    setPreview(null);
    setFeedback({ tone: "success", text: `Loaded ${file.name} (${text.length.toLocaleString()} chars).` });
  };

  const job = jobQ.data;
  const isGenerating =
    generateMut.isPending || job?.status === "queued" || job?.status === "processing";

  return (
    <div>
      <PageHeader
        title="Text to"
        accentWord="Speech"
        suffix="Studio"
        description="Write or upload scripts in Hindi, Hinglish, or English with chunk-safe local synthesis."
        actions={
          <>
            <input
              ref={fileInputRef}
              type="file"
              accept=".txt,text/plain"
              className="hidden"
              onChange={(e) => {
                handleTxtUpload(e.target.files?.[0]);
                e.target.value = "";
              }}
            />
            <Button variant="secondary" size="sm" onClick={() => fileInputRef.current?.click()}>
              <FileUp className="h-3.5 w-3.5" /> Upload TXT
            </Button>
            <Button
              variant="secondary"
              size="sm"
              disabled={saveDraftMut.isPending}
              onClick={() => saveDraftMut.mutate()}
            >
              <Save className="h-3.5 w-3.5" /> Save Draft
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setScript("");
                setPreview(null);
              }}
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear
            </Button>
          </>
        }
      />

      {feedback ? (
        <div
          role="status"
          className={`mb-5 rounded-[0.5rem] border px-4 py-3 text-xs flex items-center gap-2 ${
            feedback.tone === "success"
              ? "border-[#3B5BFF] bg-[#EEF1FF] text-[#2A3FCC]"
              : "border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]"
          }`}
        >
          {feedback.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span className="font-medium">{feedback.text}</span>
        </div>
      ) : null}

      <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_340px] gap-6">
        <div className="space-y-6 min-w-0">
          <Card className="p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center gap-3 justify-between">
              <input
                type="text"
                aria-label="Project title"
                value={projectTitle}
                onChange={(e) => setProjectTitle(e.target.value)}
                placeholder="Project title"
                className="w-full sm:flex-1 sm:min-w-0 sm:max-w-sm h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm font-medium text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
              />
              <div className="flex flex-nowrap items-center gap-1.5 shrink-0" role="group" aria-label="Script language">
                {(["hi", "hinglish", "en"] as LanguageCode[]).map((code) => (
                  <button
                    key={code}
                    type="button"
                    onClick={() => {
                      setLanguage(code);
                      setPreview(null);
                    }}
                    className={`rounded-none h-9 px-3 text-xs font-semibold uppercase tracking-[0.03em] border whitespace-nowrap transition-colors cursor-pointer ${
                      language === code
                        ? "bg-[#3B5BFF] text-[#FFFFFF] border-[#000000]"
                        : "bg-[#FFFFFF] text-[#000000] border-black/25 hover:border-[#000000]"
                    }`}
                  >
                    {languageLabel(code)}
                  </button>
                ))}
              </div>
            </div>

            <textarea
              aria-label="Narration script"
              value={script}
              onChange={(e) => setScript(e.target.value)}
              placeholder="Paste or type your Hindi (देवनागरी), Hinglish, or English script here..."
              className="w-full min-h-[260px] resize-y rounded-[0.5rem] border border-black/20 bg-[#F7F8FC] p-4 text-[15px] leading-relaxed text-[#000000] placeholder:text-[#666666] focus:border-[#3B5BFF] focus:bg-[#FFFFFF] focus:outline-none"
            />

            <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1">
              <div className="flex items-center gap-3 text-xs font-semibold text-[#3B5BFF] font-mono-num shrink-0 whitespace-nowrap">
                <span>{script.length.toLocaleString()} chars</span>
                <span className="text-[#666666] font-normal">·</span>
                <span>{wordCount.toLocaleString()} words</span>
                <span className="text-[#666666] font-normal">·</span>
                <span>Est. {formatDuration(estDurationSec)}</span>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 text-xs text-[#000000] cursor-pointer whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={transliterate}
                    onChange={(e) => {
                      setTransliterate(e.target.checked);
                      setPreview(null);
                    }}
                    className="h-4 w-4"
                  />
                  <span>Roman Hindi transliteration</span>
                </label>

                <Button
                  variant="secondary"
                  size="sm"
                  className="whitespace-nowrap"
                  disabled={!script.trim() || previewMut.isPending}
                  onClick={() => previewMut.mutate()}
                >
                  {previewMut.isPending ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  Preview Text &amp; Chunks
                </Button>
              </div>
            </div>
          </Card>

          {preview ? (
            <Card className="p-5 space-y-4">
              <div className="flex items-center justify-between border-b border-black/10 pb-3">
                <h2 className="font-display text-lg font-medium text-[#000000]">
                  Preprocessing &amp; Chunk Preview{" "}
                  <span className="font-mono-num text-[#3B5BFF]">({preview.chunks.length})</span>
                </h2>
                <Button variant="ghost" size="sm" onClick={() => setPreview(null)}>
                  Hide
                </Button>
              </div>

              {preview.transliteration_note ? (
                <p className="text-xs font-medium text-[#2A3FCC]">{preview.transliteration_note}</p>
              ) : null}

              {preview.warnings.map((w, i) => (
                <p key={i} className="text-xs text-[#000000] bg-[#FFF8CC] border border-black/25 px-3 py-1.5">
                  • {w}
                </p>
              ))}

              <div className="rounded-[0.5rem] border border-black/12 bg-[#F7F8FC] p-4">
                <div className="text-[11px] uppercase tracking-[0.06em] font-semibold text-[#666666] mb-2">
                  Normalized Text (original preserved separately)
                </div>
                <p className="text-sm text-[#000000] whitespace-pre-wrap leading-relaxed">
                  {preview.normalized_text}
                </p>
                {preview.segments.length > 0 ? (
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {preview.segments.slice(0, 24).map((seg, i) => (
                      <Badge
                        key={i}
                        tone={
                          seg.detected_language === "hi"
                            ? "blue"
                            : seg.detected_language === "hinglish"
                            ? "warning"
                            : "neutral"
                        }
                      >
                        {seg.detected_language}: {seg.text.slice(0, 24)}
                        {seg.text.length > 24 ? "…" : ""}
                      </Badge>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                {preview.chunks.map((ch) => (
                  <div
                    key={ch.sequence_number}
                    className="rounded-[0.5rem] border border-black/12 bg-[#FFFFFF] px-3.5 py-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between text-[#666666] mb-1 font-mono-num">
                      <span className="font-bold text-[#3B5BFF]">Chunk #{ch.sequence_number}</span>
                      <span>
                        {ch.char_count} chars · {ch.word_count} words · ~{formatDuration(ch.estimated_duration_sec)}
                      </span>
                    </div>
                    <p className="text-[#000000] leading-relaxed">{ch.text}</p>
                  </div>
                ))}
              </div>
            </Card>
          ) : null}

          {job ? (
            <Card className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-black/10 pb-3">
                <div>
                  <h2 className="font-display text-xl font-medium text-[#000000]">Generation Output</h2>
                  <p className="text-[11px] text-[#666666] font-mono-num mt-0.5">
                    Job {job.id.slice(0, 8)} · {job.model_id} · {job.voice_id} · {job.output_format.toUpperCase()}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge
                    tone={
                      job.status === "completed"
                        ? "success"
                        : job.status === "failed" || job.status === "partial_failed"
                        ? "danger"
                        : "warning"
                    }
                  >
                    {job.status}
                  </Badge>
                  {(job.status === "failed" || job.status === "partial_failed") ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={retryChunkMut.isPending}
                      onClick={() => retryChunkMut.mutate({ jobId: job.id })}
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Retry Failed
                    </Button>
                  ) : null}
                </div>
              </div>

              {(job.status === "queued" || job.status === "processing") ? (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs text-[#000000]">
                    <span className="inline-flex items-center gap-1.5 font-medium">
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-[#3B5BFF]" />
                      Synthesizing audio locally...
                    </span>
                    <span className="font-mono-num font-semibold text-[#3B5BFF]">
                      {Math.round(job.progress * 100)}%
                    </span>
                  </div>
                  <progress max={100} value={Math.round(job.progress * 100)} className="w-full h-2.5" />
                </div>
              ) : null}

              {job.error_message ? (
                <p className="text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#B91C1C] px-3 py-2">
                  {job.error_message}
                </p>
              ) : null}

              {job.warnings?.length ? (
                <div className="space-y-1 text-xs text-[#000000] bg-[#FFF8CC] border border-black/25 px-3 py-2">
                  {job.warnings.map((w, i) => (
                    <p key={i}>• {w}</p>
                  ))}
                </div>
              ) : null}

              {job.download_url ? (
                <WaveformPlayer
                  src={`${job.download_url}?v=${encodeURIComponent(job.updated_at)}`}
                  title={`Final merged narration (${formatDuration(job.duration)})`}
                  downloadName={`${projectTitle.replace(/[^a-zA-Z0-9_-]+/g, "_") || "narration"}.${job.output_format}`}
                />
              ) : null}

              {job.chunks.length > 0 ? (
                <ChunkEditor
                  job={job}
                  defaultSilenceMs={silenceMs}
                  onError={(text) => setFeedback({ tone: "error", text })}
                  onNotice={(text) => setFeedback({ tone: "success", text })}
                />
              ) : null}
            </Card>
          ) : null}
        </div>

        <aside className="space-y-4">
          <Card className="p-5 space-y-4 xl:sticky xl:top-6">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <label htmlFor="model-select" className="text-xs font-semibold uppercase tracking-[0.03em] text-[#000000]">
                  AI Engine
                </label>
                {selectedModel ? (
                  <Badge tone={selectedModel.ready ? "success" : "warning"}>
                    {selectedModel.ready ? "Ready" : "Not Installed"}
                  </Badge>
                ) : null}
              </div>
              <select
                id="model-select"
                value={modelId}
                onChange={(e) => setModelId(e.target.value)}
                className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
              >
                {(modelsQ.data ?? []).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} {m.ready ? "" : "(not downloaded)"}
                  </option>
                ))}
              </select>
              {selectedModel && !selectedModel.ready ? (
                <p className="text-[11px] text-[#000000] bg-[#FFF8CC] border border-black/25 px-2.5 py-1.5 leading-snug">
                  Missing weights (~{selectedModel.approximate_download_mb} MB). Generation returns 503 until installed.
                </p>
              ) : null}
            </div>

            <div className="space-y-1.5">
              <label htmlFor="voice-select" className="text-xs font-semibold uppercase tracking-[0.03em] text-[#000000]">
                Voice
              </label>
              <select
                id="voice-select"
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
              >
                {modelVoices.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="style-select" className="text-xs font-semibold uppercase tracking-[0.03em] text-[#000000]">
                Speaking Style
              </label>
              <select
                id="style-select"
                value={style}
                onChange={(e) => setStyle(e.target.value as SpeakingStyle)}
                className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
              >
                {SPEAKING_STYLES.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              {selectedModel && !selectedModel.capabilities.supports_native_styles ? (
                <p className="text-[11px] text-[#666666] leading-snug">
                  Kokoro has no native emotion presets; styles conservatively adjust speed and pause cadence.
                </p>
              ) : null}
            </div>

            <div className="border-t border-black/12 pt-4 space-y-3">
              <StudioSlider
                id="speed-slider"
                label="Speaking Speed"
                value={speed}
                min={0.5}
                max={2.0}
                step={0.05}
                disabled={selectedModel ? !selectedModel.capabilities.supports_speed_control : false}
                formatValue={(v) => `${v.toFixed(2)}×`}
                onChange={setSpeed}
              />

              <StudioSlider
                id="exag-slider"
                label="Emotion Exaggeration"
                value={exaggeration}
                min={0}
                max={1.5}
                step={0.05}
                disabled={!selectedModel?.capabilities.supports_emotion_exaggeration}
                hint={
                  selectedModel?.capabilities.supports_emotion_exaggeration
                    ? undefined
                    : "Not supported by selected model"
                }
                onChange={setExaggeration}
              />

              <StudioSlider
                id="sim-slider"
                label="Voice Similarity"
                value={similarity}
                min={0}
                max={1}
                step={0.05}
                disabled={!selectedModel?.capabilities.supports_voice_similarity}
                hint={
                  selectedModel?.capabilities.supports_voice_similarity
                    ? undefined
                    : "Requires voice-cloning engine (e.g. Chatterbox)"
                }
                onChange={setSimilarity}
              />

              <StudioSlider
                id="expr-slider"
                label="Expressiveness"
                value={expressiveness}
                min={0}
                max={1}
                step={0.05}
                disabled={!selectedModel?.capabilities.supports_emotion_exaggeration}
                onChange={setExpressiveness}
              />
            </div>

            <div className="border-t border-black/12 pt-4 grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="format-select" className="text-xs font-semibold uppercase tracking-[0.03em] text-[#000000]">
                  Format
                </label>
                <select
                  id="format-select"
                  value={outputFormat}
                  onChange={(e) => setOutputFormat(e.target.value as OutputFormat)}
                  className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-2.5 text-sm text-[#000000]"
                >
                  <option value="wav">WAV (PCM)</option>
                  <option value="mp3">MP3 (192k)</option>
                </select>
              </div>
              <div className="space-y-1">
                <label htmlFor="silence-input" className="text-xs font-semibold uppercase tracking-[0.03em] text-[#000000]">
                  Gap (ms)
                </label>
                <input
                  id="silence-input"
                  type="number"
                  min={0}
                  max={2000}
                  step={50}
                  value={silenceMs}
                  onChange={(e) => setSilenceMs(Math.max(0, Math.min(2000, Number(e.target.value) || 0)))}
                  className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-2.5 text-sm font-mono-num text-[#000000]"
                />
              </div>
            </div>

            <StudioSlider
              id="chunk-slider"
              label="Max Chunk Size"
              value={chunkMaxChars}
              min={80}
              max={600}
              step={20}
              formatValue={(v) => `${v} chars`}
              hint="Long scripts split safely at Hindi/English sentence boundaries."
              onChange={setChunkMaxChars}
            />

            <Button
              variant="primary"
              size="lg"
              className="w-full"
              disabled={!script.trim() || isGenerating}
              onClick={() => generateMut.mutate()}
            >
              {isGenerating ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Generating...
                </>
              ) : (
                <>
                  <Play className="h-4 w-4" /> Generate Speech
                </>
              )}
            </Button>
          </Card>
        </aside>
      </div>
    </div>
  );
}

export default function TTSPage() {
  return (
    <Suspense fallback={<div className="text-sm text-[#666666] p-4">Loading studio...</div>}>
      <TTSWorkspaceInner />
    </Suspense>
  );
}
