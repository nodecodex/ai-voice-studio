"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  Copy,
  Download,
  FileAudio,
  Mic,
  Pause,
  Play,
  Save,
  Sparkles,
  Square,
  Trash2,
  X,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import { Badge, Button, Card, EmptyState, PageHeader, StudioSlider } from "@/components/ui/primitives";
import { api } from "@/lib/api";
import { extractErrorMessage, formatDuration, formatRelativeDate } from "@/lib/utils";
import type { STTLanguage, STTSettings, TranscriptionRecord } from "@/types/api";

type TabId = "dictate" | "history" | "settings";
type DictationState = "idle" | "listening" | "paused" | "processing" | "completed" | "error";

const WS_URL =
  process.env.NEXT_PUBLIC_WS_STT_URL || "ws://127.0.0.1:8000/api/stt/ws";

const DEFAULT_SETTINGS: STTSettings = {
  input_device_index: null,
  sample_rate: 16000,
  mic_sensitivity: 1.0,
  model_name: "small",
  language: "hinglish",
  auto_detect: true,
  vad_threshold: 0.5,
  chunk_ms: 100,
  partial_interval_ms: 1100,
  silence_ms: 750,
  shortcut: "ctrl+space",
  shortcut_mode: "toggle",
  auto_insert_text: true,
  copy_to_clipboard: true,
  recording_sounds: false,
  overlay_visible: true,
  overlay_always_on_top: true,
  enhance_enabled: false,
  add_punctuation: true,
  remove_fillers: false,
  grammar_cleanup: false,
  format_paragraphs: false,
  format_lists: false,
  custom_vocabulary: "Next.js, Python, FastAPI, SQLite, FFmpeg, VS Code",
  retain_audio: false,
  save_history: true,
};

export default function STTPage() {
  const qc = useQueryClient();
  const wsRef = useRef<WebSocket | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const modelsQ = useQuery({ queryKey: ["stt-models"], queryFn: api.getSTTModels });
  const devicesQ = useQuery({ queryKey: ["stt-devices"], queryFn: api.getSTTDevices });
  const settingsQ = useQuery({ queryKey: ["stt-settings"], queryFn: api.getSTTSettings });
  const historyQ = useQuery({ queryKey: ["transcriptions"], queryFn: () => api.getTranscriptions(100) });

  const [tab, setTab] = useState<TabId>("dictate");
  const [settings, setSettings] = useState<STTSettings>(DEFAULT_SETTINGS);
  const [settingsLoaded, setSettingsLoaded] = useState(false);

  // Live dictation state
  const [title, setTitle] = useState("Untitled Dictation");
  const [state, setState] = useState<DictationState>("idle");
  const [committedText, setCommittedText] = useState("");
  const [partialText, setPartialText] = useState("");
  const [enhancedText, setEnhancedText] = useState<string | null>(null);
  const [viewMode, setViewMode] = useState<"raw" | "enhanced">("raw");
  const [rms, setRms] = useState(0);
  const [isSpeaking, setIsSpeaking] = useState(false);
  const [activeDeviceName, setActiveDeviceName] = useState<string | null>(null);
  const [activeCompute, setActiveCompute] = useState<string | null>(null);
  const [durationSec, setDurationSec] = useState(0);
  const [lastLatencyMs, setLastLatencyMs] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "error"; text: string } | null>(null);
  const [editingHistoryId, setEditingHistoryId] = useState<string | null>(null);
  const deviceNameRef = useRef<string | null>(null);
  const completedCleanlyRef = useRef(false);

  useEffect(() => {
    if (settingsLoaded || !settingsQ.data) return;
    setSettings(settingsQ.data);
    setSettingsLoaded(true);
  }, [settingsQ.data, settingsLoaded]);

  useEffect(() => {
    return () => {
      if (wsRef.current) {
        try {
          wsRef.current.close();
        } catch {
          // ignore cleanup error
        }
      }
    };
  }, []);

  const vocabList = useMemo(
    () => settings.custom_vocabulary.split(",").map((w) => w.trim()).filter(Boolean),
    [settings.custom_vocabulary]
  );

  const selectedModel = useMemo(
    () => (modelsQ.data ?? []).find((m) => m.id === settings.model_name),
    [modelsQ.data, settings.model_name]
  );

  const activeText = viewMode === "enhanced" && enhancedText !== null ? enhancedText : committedText;

  const startRecording = () => {
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
    setNotice(null);
    setPartialText("");
    setEnhancedText(null);
    setViewMode("raw");
    setDurationSec(0);
    setRms(0);
    setIsSpeaking(false);
    setActiveDeviceName(null);
    deviceNameRef.current = null;
    completedCleanlyRef.current = false;
    setState("processing");

    try {
      const ws = new WebSocket(WS_URL);
      wsRef.current = ws;

      ws.onopen = () => {
        ws.send(
          JSON.stringify({
            type: "start",
            model_id: settings.model_name,
            language: settings.language,
            source: "server_mic",
            device_index: settings.input_device_index,
            mic_sensitivity: settings.mic_sensitivity,
            vad_threshold: settings.vad_threshold,
            silence_ms: settings.silence_ms,
            partial_interval_ms: settings.partial_interval_ms,
            custom_vocabulary: vocabList,
          })
        );
      };

      ws.onmessage = (event) => {
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        const mtype = String(msg.type || "");
        if (mtype === "state") {
          const next = String(msg.state || "idle") as DictationState;
          setState(next);
          if (typeof msg.device_name === "string" && msg.device_name) {
            deviceNameRef.current = msg.device_name;
            setActiveDeviceName(msg.device_name);
          }
          if (typeof msg.device_used === "string" && msg.device_used) {
            const ct = typeof msg.compute_type === "string" ? ` ${msg.compute_type}` : "";
            setActiveCompute(`${msg.device_used.toUpperCase()}${ct}`);
          }
          if (msg.cancelled) {
            completedCleanlyRef.current = true;
            setPartialText("");
            setIsSpeaking(false);
            setNotice({ tone: "success", text: "Recording cancelled." });
          }
          if (next === "idle" || next === "completed") {
            setIsSpeaking(false);
          }
        } else if (mtype === "level") {
          setRms(Number(msg.rms || 0));
          setDurationSec(Number(msg.duration_sec || 0));
          setIsSpeaking(Boolean(msg.is_speaking));
        } else if (mtype === "partial") {
          setPartialText(String(msg.text || ""));
          if (typeof msg.inference_ms === "number") setLastLatencyMs(msg.inference_ms);
        } else if (mtype === "final") {
          setPartialText("");
          setCommittedText(String(msg.full_text || msg.text || ""));
          if (typeof msg.inference_ms === "number") setLastLatencyMs(msg.inference_ms);
        } else if (mtype === "complete") {
          completedCleanlyRef.current = true;
          const finalRaw = String(msg.full_text || "").trim();
          setPartialText("");
          setIsSpeaking(false);
          if (finalRaw) {
            setCommittedText(finalRaw);
            setNotice({
              tone: "success",
              text: `Dictation complete via ${deviceNameRef.current || "microphone"}.`,
            });
          } else {
            setNotice({
              tone: "error",
              text: `No speech detected on ${deviceNameRef.current || "the selected microphone"}. Verify the mic is unmuted in Windows Sound Settings, pick another Microphone Input, or lower VAD Sensitivity in Settings.`,
            });
          }
          const metrics = msg.metrics as Record<string, unknown> | undefined;
          if (metrics && typeof metrics.last_final_latency_ms === "number") {
            setLastLatencyMs(metrics.last_final_latency_ms);
          }
          if (finalRaw && settings.enhance_enabled) {
            api
              .formatTranscript({
                text: finalRaw,
                add_punctuation: settings.add_punctuation,
                remove_fillers: settings.remove_fillers,
                grammar_cleanup: settings.grammar_cleanup,
                format_paragraphs: settings.format_paragraphs,
                format_lists: settings.format_lists,
                custom_vocabulary: vocabList,
              })
              .then((res) => {
                setEnhancedText(res.enhanced_text);
                setViewMode("enhanced");
              })
              .catch(() => {});
          }
          setState("completed");
          setRms(0);
          ws.close();
          wsRef.current = null;
        } else if (mtype === "error") {
          completedCleanlyRef.current = true;
          setState("error");
          setIsSpeaking(false);
          setNotice({ tone: "error", text: String(msg.message || "Transcription error.") });
          setRms(0);
        }
      };

      ws.onerror = () => {
        completedCleanlyRef.current = true;
        setState("error");
        setIsSpeaking(false);
        setNotice({
          tone: "error",
          text: "Could not connect to STT WebSocket on ws://127.0.0.1:8000/api/stt/ws. Check that the backend is running.",
        });
      };

      ws.onclose = () => {
        wsRef.current = null;
        setIsSpeaking(false);
        if (!completedCleanlyRef.current) {
          setState("error");
          setRms(0);
          setNotice({
            tone: "error",
            text: "STT WebSocket disconnected before completion. Please try recording again.",
          });
        }
      };
    } catch (err) {
      setState("error");
      setNotice({ tone: "error", text: extractErrorMessage(err) });
    }
  };

  const sendWS = (type: "pause" | "resume" | "stop" | "cancel") => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ type }));
    }
  };

  const formatMut = useMutation({
    mutationFn: () =>
      api.formatTranscript({
        text: committedText,
        add_punctuation: settings.add_punctuation,
        remove_fillers: settings.remove_fillers,
        grammar_cleanup: settings.grammar_cleanup,
        format_paragraphs: settings.format_paragraphs,
        format_lists: settings.format_lists,
        custom_vocabulary: vocabList,
      }),
    onSuccess: (res) => {
      setEnhancedText(res.enhanced_text);
      setViewMode("enhanced");
      setNotice({
        tone: "success",
        text: res.applied_steps.length
          ? `Enhanced text (${res.applied_steps.join(", ")}). Raw transcript preserved.`
          : "No cleanup changes needed.",
      });
    },
    onError: (err) => setNotice({ tone: "error", text: extractErrorMessage(err) }),
  });

  const saveTranscriptionMut = useMutation({
    mutationFn: async () => {
      if (editingHistoryId) {
        return api.updateTranscription(editingHistoryId, {
          title: title.trim() || "Untitled Dictation",
          transcript_raw: committedText,
          transcript_enhanced: enhancedText,
        });
      }
      return api.createTranscription({
        title: title.trim() || committedText.slice(0, 48) || "Untitled Dictation",
        transcript_raw: committedText,
        transcript_enhanced: enhancedText,
        language: settings.language,
        model_name: settings.model_name,
        duration: durationSec,
      });
    },
    onSuccess: (rec) => {
      setEditingHistoryId(rec.id);
      qc.invalidateQueries({ queryKey: ["transcriptions"] });
      setNotice({ tone: "success", text: `Saved "${rec.title}" to Transcription History.` });
    },
    onError: (err) => setNotice({ tone: "error", text: extractErrorMessage(err) }),
  });

  const uploadTranscribeMut = useMutation({
    mutationFn: async (file: File) => {
      const form = new FormData();
      form.append("file", file);
      form.append("model_id", settings.model_name);
      form.append("language", settings.language);
      form.append("custom_vocabulary", settings.custom_vocabulary);
      form.append("vad_filter", "true");
      return api.transcribeFile(form);
    },
    onSuccess: (res) => {
      setCommittedText(res.text);
      setEnhancedText(null);
      setViewMode("raw");
      setDurationSec(res.duration_sec);
      setLastLatencyMs(res.inference_ms);
      setState("completed");
      setNotice({
        tone: "success",
        text: `Transcribed ${formatDuration(res.duration_sec)} audio in ${(res.inference_ms / 1000).toFixed(2)}s.`,
      });
    },
    onError: (err) => setNotice({ tone: "error", text: extractErrorMessage(err) }),
  });

  const saveSettingsMut = useMutation({
    mutationFn: () => api.updateSTTSettings(settings),
    onSuccess: (saved) => {
      setSettings(saved);
      qc.invalidateQueries({ queryKey: ["stt-settings"] });
      setNotice({ tone: "success", text: "Voice Typing settings saved locally to SQLite." });
    },
    onError: (err) => setNotice({ tone: "error", text: extractErrorMessage(err) }),
  });

  const deleteHistoryMut = useMutation({
    mutationFn: api.deleteTranscription,
    onSuccess: () => qc.invalidateQueries({ queryKey: ["transcriptions"] }),
  });

  const clearHistoryMut = useMutation({
    mutationFn: api.clearTranscriptions,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["transcriptions"] });
      setNotice({ tone: "success", text: "Transcription history cleared." });
    },
  });

  const copyText = async (txt: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setNotice({ tone: "success", text: "Copied text to clipboard." });
    } catch {
      setNotice({ tone: "error", text: "Clipboard copy blocked by browser." });
    }
  };

  const exportLocalTxt = (txt: string, fname: string) => {
    const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${fname.replace(/[^a-zA-Z0-9_-]+/g, "_") || "transcription"}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const openFromHistory = (rec: TranscriptionRecord) => {
    setEditingHistoryId(rec.id);
    setTitle(rec.title);
    setCommittedText(rec.transcript_raw);
    setEnhancedText(rec.transcript_enhanced);
    setViewMode("raw");
    setDurationSec(rec.duration);
    setTab("dictate");
  };

  const isActive = state === "listening" || state === "paused";
  const levelPct = Math.round(Math.min(100, rms * 140));

  return (
    <div>
      <PageHeader
        title="Voice to"
        accentWord="Text"
        description="Real-time local dictation in Hindi, English, and Hinglish powered by faster-whisper and Silero VAD."
        actions={
          <div className="flex flex-wrap gap-1.5" role="tablist" aria-label="Voice to Text views">
            {(
              [
                ["dictate", "Dictate"],
                ["history", `History (${historyQ.data?.length ?? 0})`],
                ["settings", "Settings"],
              ] as [TabId, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                role="tab"
                type="button"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={`h-9 px-3.5 rounded-none text-xs font-semibold uppercase tracking-[0.04em] border transition-colors cursor-pointer whitespace-nowrap ${
                  tab === id
                    ? "bg-[#3B5BFF] text-[#FFFFFF] border-[#000000]"
                    : "bg-[#FFFFFF] text-[#000000] border-black/25 hover:border-[#000000]"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        }
      />

      {notice ? (
        <div
          role="status"
          className={`mb-5 rounded-[0.5rem] border px-4 py-3 text-xs flex items-center gap-2 ${
            notice.tone === "success"
              ? "border-[#3B5BFF] bg-[#EEF1FF] text-[#2A3FCC]"
              : "border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]"
          }`}
        >
          {notice.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span className="font-medium">{notice.text}</span>
        </div>
      ) : null}

      {/* TAB 1: IN-APP DICTATION */}
      {tab === "dictate" ? (
        <div className="space-y-6">
          <div className="rounded-[0.5rem] border border-[#000000] bg-[#FFF8CC] px-4 py-3 text-xs text-[#000000] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
            <span>
              <strong className="uppercase tracking-[0.04em]">System-Wide Dictation (Mode B):</strong>{" "}
              Run <code className="font-mono-num font-semibold">start-dictation.bat</code> to press{" "}
              <kbd className="border border-black bg-white px-1.5 py-0.5 font-mono-num font-semibold">
                {settings.shortcut.toUpperCase()}
              </kbd>{" "}
              in Chrome, Notepad, VS Code, or WhatsApp Web.
            </span>
            <Badge tone="neutral" className="self-start sm:self-auto">{settings.shortcut_mode}</Badge>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-[minmax(0,1fr)_320px] gap-6">
            {/* Left: Recorder & Live Transcript */}
            <div className="space-y-5 min-w-0">
              <Card className="p-5 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge
                      tone={
                        state === "listening"
                          ? "warning"
                          : state === "completed"
                          ? "success"
                          : state === "error"
                          ? "danger"
                          : state === "processing"
                          ? "blue"
                          : "neutral"
                      }
                    >
                      {state}
                    </Badge>
                    <span className="font-mono-num text-sm font-semibold text-[#3B5BFF]">
                      {formatDuration(durationSec)}
                    </span>
                    {lastLatencyMs !== null ? (
                      <span className="font-mono-num text-[11px] text-[#666666]">
                        Last infer: {(lastLatencyMs / 1000).toFixed(2)}s
                        {activeCompute ? ` · ${activeCompute}` : ""}
                      </span>
                    ) : activeCompute ? (
                      <span className="font-mono-num text-[11px] text-[#666666]">
                        {activeCompute}
                      </span>
                    ) : null}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {!isActive ? (
                      <Button variant="primary" size="md" onClick={startRecording} disabled={state === "processing"}>
                        <Mic className="h-4 w-4" /> Start Recording
                      </Button>
                    ) : (
                      <>
                        {state === "listening" ? (
                          <Button variant="secondary" size="sm" onClick={() => sendWS("pause")}>
                            <Pause className="h-3.5 w-3.5" /> Pause
                          </Button>
                        ) : (
                          <Button variant="secondary" size="sm" onClick={() => sendWS("resume")}>
                            <Play className="h-3.5 w-3.5" /> Resume
                          </Button>
                        )}
                        <Button variant="primary" size="sm" onClick={() => sendWS("stop")}>
                          <Square className="h-3.5 w-3.5" /> Stop
                        </Button>
                        <Button variant="ghost" size="sm" onClick={() => sendWS("cancel")}>
                          <X className="h-3.5 w-3.5" /> Cancel
                        </Button>
                      </>
                    )}

                    <input
                      ref={fileRef}
                      type="file"
                      accept=".wav,.mp3,.flac,.ogg,.m4a,.webm,audio/*"
                      className="hidden"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) uploadTranscribeMut.mutate(f);
                        e.target.value = "";
                      }}
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={uploadTranscribeMut.isPending}
                      onClick={() => fileRef.current?.click()}
                    >
                      <FileAudio className="h-3.5 w-3.5" />
                      {uploadTranscribeMut.isPending ? "Transcribing..." : "Transcribe File"}
                    </Button>
                  </div>
                </div>

                {/* Audio Input Level Meter */}
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px] uppercase tracking-[0.04em] text-[#666666]">
                    <span>
                      Audio Input Level
                      {activeDeviceName && isActive ? ` · ${activeDeviceName}` : ""}
                      {isActive ? (isSpeaking ? " · Speaking" : " · Silence") : ""}
                    </span>
                    <span className="font-mono-num">{levelPct}%</span>
                  </div>
                  <div className="h-2.5 w-full border border-[#000000] bg-[#FFFFFF] overflow-hidden">
                    <div
                      className="h-full bg-[#3B5BFF] transition-[width] duration-75"
                      style={{ width: `${levelPct}%` }}
                    />
                  </div>
                </div>

                {/* Title + Raw / Enhanced toggle */}
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
                  <input
                    type="text"
                    aria-label="Transcription title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Transcription title"
                    className="w-full sm:flex-1 sm:min-w-0 h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
                  />
                  {enhancedText !== null ? (
                    <div className="flex shrink-0 border border-black/25">
                      {(["raw", "enhanced"] as const).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => setViewMode(m)}
                          className={`h-9 px-3 text-xs font-semibold uppercase cursor-pointer ${
                            viewMode === m ? "bg-[#3B5BFF] text-white" : "bg-white text-black"
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                {/* Live Transcript Editor */}
                <textarea
                  aria-label="Live transcript editor"
                  value={activeText}
                  onChange={(e) =>
                    viewMode === "enhanced"
                      ? setEnhancedText(e.target.value)
                      : setCommittedText(e.target.value)
                  }
                  placeholder="Click Start Recording and speak in Hindi, English, or Hinglish..."
                  className="w-full min-h-[240px] resize-y rounded-[0.5rem] border border-black/20 bg-[#F7F8FC] p-4 text-[15px] leading-relaxed text-[#000000] placeholder:text-[#666666] focus:border-[#3B5BFF] focus:bg-[#FFFFFF] focus:outline-none"
                />

                {partialText ? (
                  <div className="rounded-[0.5rem] border border-[#3B5BFF] bg-[#EEF1FF] px-3.5 py-2 text-xs text-[#2A3FCC]">
                    <span className="font-semibold uppercase tracking-[0.04em] mr-2">Partial:</span>
                    <span className="italic">{partialText}</span>
                  </div>
                ) : null}

                {/* Action row */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!committedText.trim() || formatMut.isPending}
                    onClick={() => formatMut.mutate()}
                  >
                    <Sparkles className="h-3.5 w-3.5" /> Clean Up Text
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!activeText.trim()}
                    onClick={() => copyText(activeText)}
                  >
                    <Copy className="h-3.5 w-3.5" /> Copy
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={!activeText.trim()}
                    onClick={() => exportLocalTxt(activeText, title)}
                  >
                    <Download className="h-3.5 w-3.5" /> Export TXT
                  </Button>
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={!committedText.trim() || saveTranscriptionMut.isPending}
                    onClick={() => saveTranscriptionMut.mutate()}
                  >
                    <Save className="h-3.5 w-3.5" /> Save
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setCommittedText("");
                      setPartialText("");
                      setEnhancedText(null);
                      setEditingHistoryId(null);
                    }}
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Clear
                  </Button>
                  {activeText.trim() ? (
                    <Link
                      href={`/tts?text=${encodeURIComponent(activeText.slice(0, 2000))}`}
                      className="ml-auto"
                    >
                      <Button variant="secondary" size="sm">
                        Send to TTS <ArrowUpRight className="h-3.5 w-3.5" />
                      </Button>
                    </Link>
                  ) : null}
                </div>
              </Card>
            </div>

            {/* Right: Live Session Controls */}
            <aside className="space-y-4">
              <Card className="p-5 space-y-4 xl:sticky xl:top-6">
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between">
                    <label htmlFor="stt-model" className="text-xs font-semibold uppercase tracking-[0.03em]">
                      STT Model
                    </label>
                    {selectedModel ? (
                      <Badge tone={selectedModel.ready ? "success" : "warning"}>
                        {selectedModel.ready ? "Ready" : `${selectedModel.approximate_download_mb} MB`}
                      </Badge>
                    ) : null}
                  </div>
                  <select
                    id="stt-model"
                    value={settings.model_name}
                    onChange={(e) => setSettings({ ...settings, model_name: e.target.value })}
                    className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm"
                  >
                    {(modelsQ.data ?? []).map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id} (~{m.approximate_download_mb} MB) {m.ready ? "" : "— not downloaded"}
                      </option>
                    ))}
                  </select>
                  {selectedModel ? (
                    <p className="text-[11px] text-[#666666] leading-snug">
                      {selectedModel.notes}
                      {selectedModel.id === "small"
                        ? " Note: on CPU int8 without CUDA 12 DLLs, live previews run ~1–2s; for stronger Hinglish accuracy, download medium (~1.46 GB)."
                        : ""}
                    </p>
                  ) : null}
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="stt-lang" className="text-xs font-semibold uppercase tracking-[0.03em]">
                    Language Mode
                  </label>
                  <select
                    id="stt-lang"
                    value={settings.language}
                    onChange={(e) => setSettings({ ...settings, language: e.target.value as STTLanguage })}
                    className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm"
                  >
                    <option value="auto">Auto Detect (English / Hinglish)</option>
                    <option value="hinglish">Hinglish (Roman Hindi + EN)</option>
                    <option value="hi">Hindi (Devanagari)</option>
                    <option value="en">English only</option>
                  </select>
                  <p className="text-[11px] text-[#666666] leading-snug">
                    Urdu/other scripts blocked. Auto outputs English or Roman Hinglish; pick Hindi for Devanagari.
                  </p>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="stt-mic" className="text-xs font-semibold uppercase tracking-[0.03em]">
                    Microphone Input
                  </label>
                  <select
                    id="stt-mic"
                    value={settings.input_device_index ?? ""}
                    onChange={(e) =>
                      setSettings({
                        ...settings,
                        input_device_index: e.target.value === "" ? null : Number(e.target.value),
                      })
                    }
                    className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-xs"
                  >
                    <option value="">System Default Microphone</option>
                    {(devicesQ.data ?? []).map((d) => (
                      <option key={d.index} value={d.index}>
                        [{d.index}] {d.name}{d.is_default ? " [Default]" : ""}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label htmlFor="stt-vocab" className="text-xs font-semibold uppercase tracking-[0.03em]">
                    Custom Vocabulary
                  </label>
                  <textarea
                    id="stt-vocab"
                    rows={2}
                    value={settings.custom_vocabulary}
                    onChange={(e) => setSettings({ ...settings, custom_vocabulary: e.target.value })}
                    placeholder="Next.js, Python, FastAPI..."
                    className="w-full rounded-[0.5rem] border border-black/20 bg-[#F7F8FC] p-2.5 text-xs focus:border-[#3B5BFF] focus:outline-none"
                  />
                  <p className="text-[11px] text-[#666666]">
                    Preserves technical terms and names during Hinglish transcription.
                  </p>
                </div>

                <p className="text-[11px] text-[#666666] border-t border-black/10 pt-3">
                  100% local processing · Microphone stays off while idle · Raw audio is never saved to disk.
                </p>
              </Card>
            </aside>
          </div>
        </div>
      ) : null}

      {/* TAB 2: TRANSCRIPTION HISTORY */}
      {tab === "history" ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-xs font-mono-num text-[#3B5BFF] font-semibold">
              {historyQ.data?.length ?? 0} saved transcription(s)
            </span>
            {(historyQ.data?.length ?? 0) > 0 ? (
              <Button variant="danger" size="sm" onClick={() => clearHistoryMut.mutate()}>
                <Trash2 className="h-3.5 w-3.5" /> Delete All History
              </Button>
            ) : null}
          </div>

          {(historyQ.data?.length ?? 0) === 0 ? (
            <EmptyState
              icon={<Mic className="h-8 w-8" />}
              title="No transcriptions saved yet"
              description="Dictate in-app or via Ctrl+Space global voice typing to build your local history."
            />
          ) : (
            <div className="space-y-3">
              {(historyQ.data ?? []).map((rec) => (
                <Card key={rec.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <h2 className="font-display text-lg font-medium text-[#000000] truncate">{rec.title}</h2>
                      <p className="text-[11px] text-[#666666] font-mono-num">
                        {rec.model_name} · {rec.language} · {formatDuration(rec.duration)} ·{" "}
                        {formatRelativeDate(rec.updated_at)}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Button variant="secondary" size="sm" onClick={() => openFromHistory(rec)}>
                        Open / Edit
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Copy transcript"
                        onClick={() => copyText(rec.transcript_enhanced || rec.transcript_raw)}
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                      <a
                        href={api.exportTranscriptionUrl(rec.id, rec.transcript_enhanced ? "enhanced" : "raw")}
                        aria-label="Export TXT"
                        className="inline-flex h-9 w-9 items-center justify-center border border-black/20 hover:bg-[#3B5BFF] hover:text-white"
                      >
                        <Download className="h-3.5 w-3.5" />
                      </a>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${rec.title}`}
                        onClick={() => deleteHistoryMut.mutate(rec.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#B91C1C]" />
                      </Button>
                    </div>
                  </div>
                  <p className="text-xs text-[#222222] leading-relaxed whitespace-pre-wrap">
                    {rec.transcript_enhanced || rec.transcript_raw}
                  </p>
                </Card>
              ))}
            </div>
          )}
        </div>
      ) : null}

      {/* TAB 3: VOICE TYPING SETTINGS */}
      {tab === "settings" ? (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <Card className="p-6 space-y-4">
            <h2 className="font-display text-xl font-medium border-b border-black/10 pb-3">
              Audio &amp; Recognition
            </h2>
            <StudioSlider
              id="vad-slider"
              label="VAD Sensitivity"
              value={settings.vad_threshold}
              min={0.1}
              max={0.95}
              step={0.05}
              onChange={(v) => setSettings({ ...settings, vad_threshold: v })}
            />
            <StudioSlider
              id="silence-slider"
              label="End-of-Speech Silence"
              value={settings.silence_ms}
              min={300}
              max={2500}
              step={50}
              formatValue={(v) => `${v} ms`}
              onChange={(v) => setSettings({ ...settings, silence_ms: v })}
            />
            <StudioSlider
              id="partial-slider"
              label="Partial Update Interval"
              value={settings.partial_interval_ms}
              min={500}
              max={3000}
              step={100}
              formatValue={(v) => `${v} ms`}
              onChange={(v) => setSettings({ ...settings, partial_interval_ms: v })}
            />
            <StudioSlider
              id="sens-slider"
              label="Mic Sensitivity"
              value={settings.mic_sensitivity}
              min={0.5}
              max={2.0}
              step={0.1}
              formatValue={(v) => `${v.toFixed(1)}×`}
              onChange={(v) => setSettings({ ...settings, mic_sensitivity: v })}
            />
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="font-display text-xl font-medium border-b border-black/10 pb-3">
              Global Dictation &amp; Overlay
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label htmlFor="shortcut-input" className="text-xs font-semibold uppercase tracking-[0.03em]">
                  Global Shortcut
                </label>
                <input
                  id="shortcut-input"
                  type="text"
                  value={settings.shortcut}
                  onChange={(e) => setSettings({ ...settings, shortcut: e.target.value })}
                  className="w-full h-10 rounded-none border border-black/25 px-3 text-sm font-mono-num"
                />
              </div>
              <div className="space-y-1">
                <label htmlFor="mode-select" className="text-xs font-semibold uppercase tracking-[0.03em]">
                  Shortcut Mode
                </label>
                <select
                  id="mode-select"
                  value={settings.shortcut_mode}
                  onChange={(e) =>
                    setSettings({
                      ...settings,
                      shortcut_mode: e.target.value as "toggle" | "push_to_talk",
                    })
                  }
                  className="w-full h-10 rounded-none border border-black/25 px-3 text-sm"
                >
                  <option value="toggle">Toggle (Press to start/stop)</option>
                  <option value="push_to_talk">Push-to-Talk (Hold keys)</option>
                </select>
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              {(
                [
                  ["auto_insert_text", "Auto-insert text at active Windows cursor"],
                  ["copy_to_clipboard", "Allow clipboard-paste fallback (restores clipboard)"],
                  ["overlay_visible", "Show floating recording overlay"],
                  ["overlay_always_on_top", "Keep overlay always on top"],
                  ["recording_sounds", "Enable recording start/stop sounds"],
                ] as [keyof STTSettings, string][]
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settings[key])}
                    onChange={(e) => setSettings({ ...settings, [key]: e.target.checked })}
                    className="h-4 w-4"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="font-display text-xl font-medium border-b border-black/10 pb-3">
              Formatting (OFF by default)
            </h2>
            <div className="space-y-2.5 text-xs">
              {(
                [
                  ["enhance_enabled", "Auto-apply text enhancement after stop"],
                  ["add_punctuation", "Add punctuation & sentence capitalization"],
                  ["remove_fillers", "Remove filler words (um, uh, so basically, matlab)"],
                  ["grammar_cleanup", "Conservative grammar cleanup (I, don't, real-time)"],
                  ["format_paragraphs", "Split long dictation into paragraphs"],
                  ["format_lists", "Convert spoken lists into bullet points"],
                ] as [keyof STTSettings, string][]
              ).map(([key, label]) => (
                <label key={key} className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(settings[key])}
                    onChange={(e) => setSettings({ ...settings, [key]: e.target.checked })}
                    className="h-4 w-4"
                  />
                  <span>{label}</span>
                </label>
              ))}
            </div>
          </Card>

          <Card className="p-6 space-y-4">
            <h2 className="font-display text-xl font-medium border-b border-black/10 pb-3">
              Privacy &amp; Persistence
            </h2>
            <p className="text-xs text-[#666666] leading-relaxed">
              Audio is processed locally on `127.0.0.1` only. Zero microphone audio is sent to external
              services. Temporary buffers are cleared immediately after transcription unless disabled below.
            </p>
            <div className="space-y-2.5 text-xs">
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.save_history}
                  onChange={(e) => setSettings({ ...settings, save_history: e.target.checked })}
                  className="h-4 w-4"
                />
                <span>Save transcription history in SQLite</span>
              </label>
              <label className="flex items-center gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.retain_audio}
                  onChange={(e) => setSettings({ ...settings, retain_audio: e.target.checked })}
                  className="h-4 w-4"
                />
                <span>Retain audio recordings (default: OFF for privacy)</span>
              </label>
            </div>
            <div className="pt-2 flex flex-wrap gap-2">
              <Button variant="primary" size="md" onClick={() => saveSettingsMut.mutate()}>
                <Save className="h-4 w-4" />
                {saveSettingsMut.isPending ? "Saving..." : "Save Voice Typing Settings"}
              </Button>
            </div>
          </Card>
        </div>
      ) : null}
    </div>
  );
}
