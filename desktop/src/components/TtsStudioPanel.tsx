import { useCallback, useEffect, useState } from "react";
import { Download, KeyRound, Play, Trash2, Volume2 } from "lucide-react";
import {
  deleteProviderApiKey,
  formatIpcError,
  generateTtsElevenlabs,
  generateTtsLocal,
  getTtsJob,
  getTtsProviderOverview,
  isTauriRuntime,
  listTtsVoices,
  saveProviderApiKey,
} from "@/services/tauri";
import { useAppStore } from "@/stores/appStore";
import type { TtsVoiceItem } from "@/types/desktop";

const LOCAL_BACKEND_URL = "http://127.0.0.1:8000";

export function TtsStudioPanel() {
  const native = isTauriRuntime();
  const { refreshAll } = useAppStore();

  const [provider, setProvider] = useState<"kokoro" | "elevenlabs">("kokoro");
  const [voices, setVoices] = useState<TtsVoiceItem[]>([]);
  const [voiceId, setVoiceId] = useState("hf_alpha");
  const [language, setLanguage] = useState<"hi" | "en" | "hinglish">("hi");
  const [style, setStyle] = useState("natural");
  const [speed, setSpeed] = useState(1.0);
  const [format, setFormat] = useState<"wav" | "mp3">("wav");
  const [text, setText] = useState(
    "नमस्ते दोस्तों! AI Voice Studio desktop application अब Rust और Tauri पर चल रहा है।"
  );
  const [elConfigured, setElConfigured] = useState(false);
  const [elKeyInput, setElKeyInput] = useState("");
  const [elBaseUrl, setElBaseUrl] = useState("https://api.elevenlabs.io");
  const [elVoiceId, setElVoiceId] = useState("21m00Tcm4TlvDq8ikWAM");
  const [elModelId, setElModelId] = useState("eleven_multilingual_v2");
  const [elStability, setElStability] = useState(0.5);
  const [elSimilarity, setElSimilarity] = useState(0.75);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(0);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioDuration, setAudioDuration] = useState<number | null>(null);
  const [downloadName, setDownloadName] = useState("ai-voice-output.wav");
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    const [vRes, ovRes] = await Promise.allSettled([
      listTtsVoices(),
      getTtsProviderOverview(),
    ]);
    if (vRes.status === "fulfilled") {
      const kokoro = vRes.value.filter((v) => v.model_id === "kokoro-v1.0-onnx");
      setVoices(kokoro);
      if (kokoro.length > 0 && !kokoro.some((v) => v.id === voiceId)) {
        setVoiceId(kokoro[0].id);
      }
    }
    if (ovRes.status === "fulfilled" && ovRes.value) {
      setElConfigured(ovRes.value.elevenlabs_configured);
    }
  }, [voiceId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handlePreviewVoice = () => {
    setError(null);
    const url = `${LOCAL_BACKEND_URL}/api/voices/${encodeURIComponent(voiceId)}/sample`;
    setAudioUrl(url);
    setAudioDuration(null);
    setDownloadName(`${voiceId}-preview.wav`);
    setNotice(`Loaded sample preview for ${voiceId}.`);
  };

  const handleGenerate = async () => {
    if (!text.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    setProgress(0.05);

    try {
      if (provider === "kokoro") {
        const job = await generateTtsLocal({
          text: text.trim(),
          language,
          model_id: "kokoro-v1.0-onnx",
          voice_id: voiceId,
          style,
          speed,
          output_format: format,
          silence_ms: 250,
        });
        let doneUrl: string | null = null;
        let doneDur: number | null = null;
        for (let i = 0; i < 60; i++) {
          const st = await getTtsJob(job.id);
          setProgress(st.progress ?? 0.25);
          if (st.status === "completed") {
            doneUrl = st.download_url ? `${LOCAL_BACKEND_URL}${st.download_url}` : null;
            doneDur = st.duration;
            break;
          }
          if (st.status === "failed") {
            throw new Error(st.error_message || "Generation failed.");
          }
          await new Promise((r) => setTimeout(r, 500));
        }
        if (!doneUrl) {
          throw new Error("Timed out waiting for TTS generation.");
        }
        setAudioUrl(doneUrl);
        setAudioDuration(doneDur);
        setDownloadName(`avs-${job.id.slice(0, 8)}.${format}`);
        setProgress(1);
        setNotice(
          `Generated locally with Kokoro v1.0 ONNX (${doneDur ? `${doneDur.toFixed(2)}s` : format.toUpperCase()}).`
        );
        void refreshAll();
      } else {
        const res = await generateTtsElevenlabs({
          text: text.trim(),
          voice_id: elVoiceId,
          base_url: elBaseUrl,
          model_id: elModelId,
          stability: elStability,
          similarity_boost: elSimilarity,
        });
        const bin = atob(res.audio_base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blobUrl = URL.createObjectURL(new Blob([bytes], { type: res.mime_type }));
        setAudioUrl(blobUrl);
        setAudioDuration(null);
        setDownloadName("elevenlabs-output.mp3");
        setProgress(1);
        setNotice(`Generated ${(res.byte_len / 1024).toFixed(1)} KB MP3 via ElevenLabs-compatible API.`);
      }
    } catch (err) {
      setError(formatIpcError(err, "Speech synthesis failed"));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveElKey = async () => {
    if (!elKeyInput.trim()) return;
    try {
      await saveProviderApiKey("elevenlabs", elKeyInput);
      setElKeyInput("");
      setElConfigured(true);
      setNotice("Saved ElevenLabs API key to Windows Credential Manager.");
    } catch (err) {
      setError(formatIpcError(err, "Failed storing ElevenLabs key"));
    }
  };

  const handleRemoveElKey = async () => {
    try {
      await deleteProviderApiKey("elevenlabs");
      setElConfigured(false);
      setNotice("Removed ElevenLabs API key from Windows Credential Manager.");
    } catch (err) {
      setError(formatIpcError(err, "Failed deleting ElevenLabs key"));
    }
  };

  return (
    <div className="space-y-6">
      <div className="surface-card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">TTS Synthesis Studio</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--ink-secondary)" }}>
              Existing local Kokoro v1.0 ONNX engine preserved intact; optional ElevenLabs-compatible API uses OS keyring.
            </p>
          </div>
          <div className="flex gap-1.5">
            {(["kokoro", "elevenlabs"] as const).map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setProvider(id)}
                className="cursor-pointer border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-[0.04em]"
                style={
                  provider === id
                    ? {
                        backgroundColor: "var(--accent)",
                        color: "#FFFFFF",
                        borderColor: "var(--accent)",
                      }
                    : {
                        backgroundColor: "var(--bg-surface)",
                        color: "var(--ink-secondary)",
                        borderColor: "var(--border-subtle)",
                      }
                }
              >
                {id === "kokoro" ? "Kokoro Local" : "ElevenLabs API"}
              </button>
            ))}
          </div>
        </div>

        {error && <div className="alert-error">{error}</div>}
        {notice && <div className="alert-info">{notice}</div>}

        <label className="block space-y-1.5 text-xs">
          <span style={{ color: "var(--ink-secondary)" }}>
            Script Text (Hindi, Hinglish, or English)
          </span>
          <textarea
            rows={5}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="w-full p-3 text-sm leading-relaxed"
          />
        </label>

        {provider === "kokoro" ? (
          <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <label className="min-w-0 space-y-1">
              <span style={{ color: "var(--ink-secondary)" }}>Voice</span>
              <select
                value={voiceId}
                onChange={(e) => setVoiceId(e.target.value)}
                className="w-full min-w-0 px-2.5 py-2 text-xs"
              >
                {voices.length === 0 ? (
                  <option value="hf_alpha">Ananya (hf_alpha)</option>
                ) : (
                  voices.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name} ({v.language})
                    </option>
                  ))
                )}
              </select>
            </label>

            <label className="min-w-0 space-y-1">
              <span style={{ color: "var(--ink-secondary)" }}>Language</span>
              <select
                value={language}
                onChange={(e) => setLanguage(e.target.value as "hi" | "en" | "hinglish")}
                className="w-full min-w-0 px-2.5 py-2 text-xs"
              >
                <option value="hi">Hindi</option>
                <option value="en">English</option>
                <option value="hinglish">Hinglish</option>
              </select>
            </label>

            <label className="min-w-0 space-y-1">
              <span style={{ color: "var(--ink-secondary)" }}>Style</span>
              <select
                value={style}
                onChange={(e) => setStyle(e.target.value)}
                className="w-full min-w-0 px-2.5 py-2 text-xs"
              >
                <option value="natural">Natural</option>
                <option value="conversational">Conversational</option>
                <option value="professional">Professional</option>
                <option value="storytelling">Storytelling</option>
                <option value="documentary">Documentary</option>
                <option value="calm">Calm</option>
              </select>
            </label>

            <label className="min-w-0 space-y-1">
              <span style={{ color: "var(--ink-secondary)" }}>
                Format / Speed ({speed.toFixed(2)}×)
              </span>
              <div className="flex items-center gap-2">
                <select
                  value={format}
                  onChange={(e) => setFormat(e.target.value as "wav" | "mp3")}
                  className="px-2 py-2 text-xs"
                >
                  <option value="wav">WAV</option>
                  <option value="mp3">MP3</option>
                </select>
                <input
                  type="range"
                  min={0.6}
                  max={1.6}
                  step={0.05}
                  value={speed}
                  onChange={(e) => setSpeed(Number(e.target.value))}
                  className="min-w-0 flex-1"
                />
              </div>
            </label>
          </div>
        ) : (
          <div className="grid gap-3 text-xs sm:grid-cols-2">
            <label className="min-w-0 space-y-1">
              <span style={{ color: "var(--ink-secondary)" }}>Base URL</span>
              <input
                type="text"
                value={elBaseUrl}
                onChange={(e) => setElBaseUrl(e.target.value)}
                className="w-full px-3 py-2 font-mono text-xs"
              />
            </label>
            <label className="min-w-0 space-y-1">
              <span style={{ color: "var(--ink-secondary)" }}>Voice ID</span>
              <input
                type="text"
                value={elVoiceId}
                onChange={(e) => setElVoiceId(e.target.value)}
                className="w-full px-3 py-2 font-mono text-xs"
              />
            </label>
            <label className="min-w-0 space-y-1">
              <span style={{ color: "var(--ink-secondary)" }}>Model ID</span>
              <input
                type="text"
                value={elModelId}
                onChange={(e) => setElModelId(e.target.value)}
                className="w-full px-3 py-2 font-mono text-xs"
              />
            </label>
            <div className="grid grid-cols-2 gap-2">
              <label className="space-y-1">
                <span style={{ color: "var(--ink-secondary)" }}>
                  Stability ({elStability.toFixed(2)})
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={elStability}
                  onChange={(e) => setElStability(Number(e.target.value))}
                  className="w-full"
                />
              </label>
              <label className="space-y-1">
                <span style={{ color: "var(--ink-secondary)" }}>
                  Similarity ({elSimilarity.toFixed(2)})
                </span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.05}
                  value={elSimilarity}
                  onChange={(e) => setElSimilarity(Number(e.target.value))}
                  className="w-full"
                />
              </label>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!native || busy || !text.trim()}
            onClick={() => void handleGenerate()}
            className="btn-cta"
          >
            <Volume2 className="h-3.5 w-3.5" />
            {busy ? `Generating (${Math.round(progress * 100)}%)...` : "Generate Speech"}
          </button>
          {provider === "kokoro" && (
            <button
              type="button"
              onClick={handlePreviewVoice}
              className="btn-outline"
            >
              <Play className="h-3.5 w-3.5" /> Preview Voice
            </button>
          )}
        </div>

        {audioUrl && (
          <div className="elevated-card flex flex-wrap items-center gap-3 p-3.5">
            <audio controls src={audioUrl} className="min-w-[200px] flex-1" />
            <a
              href={audioUrl}
              download={downloadName}
              className="btn-outline"
            >
              <Download className="h-3.5 w-3.5" /> Download
              {audioDuration ? ` (${audioDuration.toFixed(1)}s)` : ""}
            </a>
          </div>
        )}
      </div>

      {provider === "elevenlabs" && (
        <div className="surface-card space-y-3 p-6 text-xs">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <KeyRound className="h-4 w-4" style={{ color: "var(--accent)" }} />
              <h3 className="text-sm font-semibold">ElevenLabs API Key (OS Keyring)</h3>
            </div>
            <span
              className="badge-flat"
              style={
                elConfigured
                  ? {
                      backgroundColor: "var(--accent-soft)",
                      borderColor: "var(--accent)",
                      color: "var(--accent)",
                    }
                  : undefined
              }
            >
              {elConfigured ? "Configured" : "Not configured"}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <input
              type="password"
              value={elKeyInput}
              onChange={(e) => setElKeyInput(e.target.value)}
              placeholder="Paste ElevenLabs API key (cleared after saving)"
              className="min-h-[2.5rem] min-w-[200px] flex-1 px-3 py-2 text-xs"
            />
            <button
              type="button"
              disabled={!native || !elKeyInput.trim()}
              onClick={() => void handleSaveElKey()}
              className="btn-cta"
            >
              Save Key
            </button>
            {elConfigured && (
              <button
                type="button"
                disabled={!native}
                onClick={() => void handleRemoveElKey()}
                className="btn-danger"
              >
                <Trash2 className="h-3.5 w-3.5" /> Remove
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
