import { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, Save, ShieldCheck, Sparkles, Trash2 } from "lucide-react";
import {
  deleteProviderApiKey,
  formatIpcError,
  getEnhancementStatus,
  isTauriRuntime,
  runTextEnhancement,
  saveProviderApiKey,
  saveSttTranscription,
} from "@/services/tauri";
import { useAppStore } from "@/stores/appStore";
import type {
  EnhancementMode,
  EnhancementOverview,
  EnhancementProvider,
  EnhancementResult,
} from "@/types/desktop";

export function EnhancementPanel() {
  const native = isTauriRuntime();
  const { refreshAll } = useAppStore();

  const [overview, setOverview] = useState<EnhancementOverview | null>(null);
  const [provider, setProvider] = useState<EnhancementProvider>("local");
  const [mode, setMode] = useState<EnhancementMode>("developer");
  const [modelOverride, setModelOverride] = useState("");
  const [removeFillers, setRemoveFillers] = useState(true);
  const [removeRepetitions, setRemoveRepetitions] = useState(true);
  const [autoPunctuation, setAutoPunctuation] = useState(true);
  const [customVocab, setCustomVocab] = useState("AI Voice Studio, TypeScript, Next.js, Rust, Tauri, Docker");
  const [rawText, setRawText] = useState(
    "um mujhe ek the the typescript aur nextjs application banana hai with docker and rust"
  );
  const [result, setResult] = useState<EnhancementResult | null>(null);
  const [keyProvider, setKeyProvider] = useState<"openrouter" | "groq">("openrouter");
  const [keyInput, setKeyInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadStatus = useCallback(async () => {
    if (!native) return;
    try {
      const status = await getEnhancementStatus();
      setOverview(status);
    } catch (err) {
      setError(formatIpcError(err, "Failed loading provider status"));
    }
  }, [native]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  const handleEnhance = async () => {
    if (!rawText.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const out = await runTextEnhancement({
        raw_text: rawText,
        provider,
        mode,
        model_override: modelOverride.trim() || null,
        remove_fillers: removeFillers,
        remove_repetitions: removeRepetitions,
        auto_punctuation: autoPunctuation,
        custom_vocabulary: customVocab
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
      });
      setResult(out);
      setNotice(
        `Enhanced via ${out.provider} (${out.model_used}) in ${out.elapsed_ms.toFixed(1)} ms. Raw text preserved separately.`
      );
    } catch (err) {
      setError(formatIpcError(err, "Enhancement failed"));
    } finally {
      setBusy(false);
    }
  };

  const handleSaveKey = async () => {
    if (!keyInput.trim()) return;
    setError(null);
    setNotice(null);
    try {
      const next = await saveProviderApiKey(keyProvider, keyInput);
      setKeyInput("");
      setOverview(next);
      setNotice(`Saved ${keyProvider} API key to Windows Credential Manager.`);
    } catch (err) {
      setError(formatIpcError(err, "Failed storing API key"));
    }
  };

  const handleDeleteKey = async (prov: "openrouter" | "groq") => {
    setError(null);
    try {
      const next = await deleteProviderApiKey(prov);
      setOverview(next);
      setNotice(`Removed ${prov} API key from Windows Credential Manager.`);
    } catch (err) {
      setError(formatIpcError(err, "Failed deleting API key"));
    }
  };

  const handleSaveBothToDb = async () => {
    if (!rawText.trim() || !result) return;
    try {
      await saveSttTranscription({
        title: `Enhanced (${mode})`,
        transcript_raw: rawText,
        transcript_enhanced: result.enhanced_text,
        language: "auto",
        model_name: result.model_used,
        duration: 0,
      });
      setNotice("Saved both raw and enhanced transcripts separately to SQLite.");
      void refreshAll();
    } catch (err) {
      setError(formatIpcError(err, "Failed saving to SQLite"));
    }
  };

  return (
    <div className="space-y-6">
      <div className="surface-card space-y-4 p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold">Optional AI Text Enhancement</h2>
            <p className="mt-0.5 text-xs" style={{ color: "var(--ink-secondary)" }}>
              OFF by default. Raw transcriptions are never overwritten without your approval.
            </p>
          </div>
          <span
            className="badge-flat"
            style={{
              backgroundColor: "var(--accent-soft)",
              borderColor: "var(--accent)",
              color: "var(--accent)",
            }}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Default: OFF · Raw Preserved
          </span>
        </div>

        {error && <div className="alert-error">{error}</div>}
        {notice && <div className="alert-info">{notice}</div>}

        <div className="grid gap-3 text-xs sm:grid-cols-3">
          <label className="min-w-0 space-y-1">
            <span style={{ color: "var(--ink-secondary)" }}>Provider</span>
            <select
              value={provider}
              onChange={(e) => setProvider(e.target.value as EnhancementProvider)}
              className="w-full min-w-0 px-2.5 py-2 text-xs"
            >
              <option value="local">Local Offline Formatter (No API)</option>
              <option value="openrouter">OpenRouter API (OS Keyring)</option>
              <option value="groq">Groq API (OS Keyring)</option>
            </select>
          </label>

          <label className="min-w-0 space-y-1">
            <span style={{ color: "var(--ink-secondary)" }}>Writing Mode</span>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as EnhancementMode)}
              className="w-full min-w-0 px-2.5 py-2 text-xs"
            >
              <option value="raw">Raw (Exact Passthrough)</option>
              <option value="grammar_punctuation">Grammar & Punctuation</option>
              <option value="professional">Professional</option>
              <option value="casual">Casual Conversational</option>
              <option value="developer">Developer / Code Vocab</option>
            </select>
          </label>

          <label className="min-w-0 space-y-1">
            <span style={{ color: "var(--ink-secondary)" }}>
              {provider === "local" ? "Custom Vocabulary" : "Model Override (optional)"}
            </span>
            {provider === "local" ? (
              <input
                type="text"
                value={customVocab}
                onChange={(e) => setCustomVocab(e.target.value)}
                className="w-full px-3 py-2 text-xs"
              />
            ) : (
              <input
                type="text"
                value={modelOverride}
                onChange={(e) => setModelOverride(e.target.value)}
                placeholder={
                  provider === "groq"
                    ? "llama-3.1-8b-instant"
                    : "meta-llama/llama-3.1-8b-instruct:free"
                }
                className="w-full px-3 py-2 font-mono text-xs"
              />
            )}
          </label>
        </div>

        <div className="flex flex-wrap gap-4 text-xs" style={{ color: "var(--ink-secondary)" }}>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={removeFillers}
              onChange={(e) => setRemoveFillers(e.target.checked)}
            />
            Remove filler words
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={removeRepetitions}
              onChange={(e) => setRemoveRepetitions(e.target.checked)}
            />
            Remove immediate repetitions
          </label>
          <label className="inline-flex cursor-pointer items-center gap-2">
            <input
              type="checkbox"
              checked={autoPunctuation}
              onChange={(e) => setAutoPunctuation(e.target.checked)}
            />
            Auto punctuation & capitalization
          </label>
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <label className="space-y-1.5 text-xs">
            <span className="font-semibold">Raw Transcription (Never Overwritten)</span>
            <textarea
              rows={6}
              value={rawText}
              onChange={(e) => setRawText(e.target.value)}
              className="w-full p-3 text-sm leading-relaxed"
            />
          </label>

          <div className="space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-semibold">Enhanced Output</span>
              {result && (
                <span className="truncate font-mono text-[11px]" style={{ color: "var(--accent)" }}>
                  {result.applied_steps.join(", ")}
                </span>
              )}
            </div>
            <textarea
              rows={6}
              readOnly
              value={result?.enhanced_text ?? ""}
              placeholder="Click Enhance Text to preview cleaned output separately..."
              className="w-full p-3 text-sm leading-relaxed"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!native || busy || !rawText.trim()}
            onClick={() => void handleEnhance()}
            className="btn-cta"
          >
            <Sparkles className="h-3.5 w-3.5" />
            {busy ? "Enhancing..." : "Enhance Text"}
          </button>
          <button
            type="button"
            disabled={!result}
            onClick={() => result && void navigator.clipboard.writeText(result.enhanced_text)}
            className="btn-outline"
          >
            <Copy className="h-3.5 w-3.5" /> Copy Enhanced
          </button>
          <button
            type="button"
            disabled={!native || !result}
            onClick={() => void handleSaveBothToDb()}
            className="btn-outline"
          >
            <Save className="h-3.5 w-3.5" /> Save Raw + Enhanced
          </button>
        </div>
      </div>

      {/* Secure OS Credential Manager Panel */}
      <div className="surface-card space-y-4 p-6">
        <div className="flex items-center gap-2">
          <KeyRound className="h-4 w-4" style={{ color: "var(--accent)" }} />
          <h2 className="text-base font-semibold">API Credentials (Windows Credential Manager)</h2>
        </div>
        <p className="text-xs" style={{ color: "var(--ink-secondary)" }}>
          Keys are stored natively in Windows Credential Manager via Rust <code className="font-mono">keyring</code>. They are never returned to the frontend or written to SQLite/localStorage.
        </p>

        <div className="grid gap-3 sm:grid-cols-2">
          {(["openrouter", "groq"] as const).map((pid) => {
            const info = overview?.providers.find((p) => p.id === pid);
            const configured = Boolean(info?.key_configured);
            return (
              <div key={pid} className="elevated-card flex items-center justify-between gap-3 p-3.5 text-xs">
                <div>
                  <div className="font-semibold uppercase">{pid}</div>
                  <div style={{ color: configured ? "var(--accent)" : "var(--ink-secondary)" }}>
                    {configured ? "Key configured in OS keyring" : "Not configured"}
                  </div>
                </div>
                {configured && (
                  <button
                    type="button"
                    disabled={!native}
                    onClick={() => void handleDeleteKey(pid)}
                    className="btn-danger"
                    style={{ minHeight: "2rem", padding: "0.25rem 0.65rem" }}
                  >
                    <Trash2 className="h-3 w-3" /> Remove
                  </button>
                )}
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap gap-2 text-xs">
          <select
            value={keyProvider}
            onChange={(e) => setKeyProvider(e.target.value as "openrouter" | "groq")}
            className="min-h-[2.5rem] px-2.5 py-2 text-xs"
          >
            <option value="openrouter">OpenRouter</option>
            <option value="groq">Groq</option>
          </select>
          <input
            type="password"
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="Paste API key (cleared immediately after saving)"
            className="min-h-[2.5rem] min-w-[200px] flex-1 px-3 py-2 text-xs"
          />
          <button
            type="button"
            disabled={!native || !keyInput.trim()}
            onClick={() => void handleSaveKey()}
            className="btn-cta"
          >
            Save to Keyring
          </button>
        </div>
      </div>
    </div>
  );
}
