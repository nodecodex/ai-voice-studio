"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  CheckCircle2,
  ShieldCheck,
  Trash2,
  Upload,
  Users,
  Volume2,
} from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { WaveformPlayer } from "@/components/waveform-player";
import { api } from "@/lib/api";
import { extractErrorMessage, formatDuration, languageLabel } from "@/lib/utils";

export default function VoicesPage() {
  const qc = useQueryClient();
  const voicesQ = useQuery({ queryKey: ["voices"], queryFn: () => api.getVoices() });
  const modelsQ = useQuery({ queryKey: ["models"], queryFn: api.getModels });

  const [langFilter, setLangFilter] = useState("all");
  const [genderFilter, setGenderFilter] = useState("all");
  const [activePreviewId, setActivePreviewId] = useState<string | null>(null);

  const [name, setName] = useState("");
  const [language, setLanguage] = useState("hi");
  const [gender, setGender] = useState("unspecified");
  const [description, setDescription] = useState("");
  const [modelId, setModelId] = useState("chatterbox-multilingual-v3-hi");
  const [consent, setConsent] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  const cloningModels = useMemo(
    () => (modelsQ.data ?? []).filter((m) => m.capabilities.supports_voice_cloning),
    [modelsQ.data]
  );

  const filteredVoices = useMemo(() => {
    return (voicesQ.data ?? []).filter((v) => {
      if (langFilter !== "all" && v.language !== langFilter) return false;
      if (genderFilter !== "all" && v.gender !== genderFilter) return false;
      return true;
    });
  }, [voicesQ.data, langFilter, genderFilter]);

  const uploadMut = useMutation({
    mutationFn: async () => {
      if (!file) throw new Error("Choose a WAV, MP3, FLAC, OGG, or M4A recording.");
      if (!name.trim()) throw new Error("Enter a voice name.");
      if (!consent) throw new Error("Please confirm you have permission to use this voice.");
      const form = new FormData();
      form.append("name", name.trim());
      form.append("language", language);
      form.append("model_id", modelId);
      form.append("gender", gender);
      form.append("description", description.trim());
      form.append("consent_confirmed", "true");
      form.append("file", file);
      return api.uploadVoice(form);
    },
    onSuccess: (voice) => {
      qc.invalidateQueries({ queryKey: ["voices"] });
      setName("");
      setDescription("");
      setConsent(false);
      setFile(null);
      setStatusMsg({
        tone: "success",
        text: `Saved "${voice.name}" (${formatDuration(voice.duration_sec)}) to your local Voice Library.`,
      });
    },
    onError: (err) => setStatusMsg({ tone: "error", text: extractErrorMessage(err) }),
  });

  const deleteMut = useMutation({
    mutationFn: api.deleteVoice,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["voices"] });
      setStatusMsg({ tone: "success", text: "Custom voice deleted." });
    },
    onError: (err) => setStatusMsg({ tone: "error", text: extractErrorMessage(err) }),
  });

  return (
    <div>
      <PageHeader
        title="Voice"
        accentWord="Library"
        description="Browse built-in narration voices and add authorized voice references for cloning-capable models."
      />

      {statusMsg ? (
        <div
          role="status"
          className={`mb-6 rounded-[0.5rem] border px-4 py-3 text-xs flex items-center gap-2 ${
            statusMsg.tone === "success"
              ? "border-[#3B5BFF] bg-[#EEF1FF] text-[#2A3FCC]"
              : "border-[#B91C1C] bg-[#FEF2F2] text-[#991B1B]"
          }`}
        >
          {statusMsg.tone === "success" ? (
            <CheckCircle2 className="h-4 w-4 shrink-0" />
          ) : (
            <AlertTriangle className="h-4 w-4 shrink-0" />
          )}
          <span className="font-medium">{statusMsg.text}</span>
        </div>
      ) : null}

      <Card className="p-6 mb-8 space-y-4 bg-[#F7F8FC]">
        <div className="flex items-start gap-3">
          <ShieldCheck className="h-5 w-5 text-[#3B5BFF] shrink-0 mt-0.5" />
          <div>
            <h2 className="font-display text-lg font-medium text-[#000000]">
              Add Authorized Voice Reference
            </h2>
            <p className="text-xs text-[#666666] mt-0.5 leading-relaxed">
              Only cloning-capable models can use uploaded references. Kokoro v1.0 ONNX supports built-in voices only.
              Never upload a real person&apos;s voice without explicit permission.
            </p>
          </div>
        </div>

        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            uploadMut.mutate();
          }}
        >
          <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
            <input
              type="text"
              placeholder="Voice name (e.g. Studio Narrator)"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
              className="md:col-span-6 h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
            />
            <select
              aria-label="Reference language"
              value={language}
              onChange={(e) => setLanguage(e.target.value)}
              className="md:col-span-3 h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
            >
              <option value="hi">Hindi</option>
              <option value="hinglish">Hinglish</option>
              <option value="en">English</option>
            </select>
            <select
              aria-label="Voice gender"
              value={gender}
              onChange={(e) => setGender(e.target.value)}
              className="md:col-span-3 h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
            >
              <option value="unspecified">Unspecified</option>
              <option value="female">Female</option>
              <option value="male">Male</option>
            </select>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <select
              aria-label="Compatible model"
              value={modelId}
              onChange={(e) => setModelId(e.target.value)}
              className="h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
            >
              {cloningModels.length > 0 ? (
                cloningModels.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name} {m.ready ? "" : "(not installed yet)"}
                  </option>
                ))
              ) : (
                <option value="chatterbox-multilingual-v3-hi">Chatterbox Multilingual V3 (Hindi)</option>
              )}
            </select>
            <input
              type="text"
              placeholder="Optional description"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
            />
          </div>

          <input
            type="file"
            aria-label="Voice reference audio file"
            accept=".wav,.mp3,.flac,.ogg,.m4a,.webm,audio/*"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-2.5 text-xs text-[#444444] flex items-center file:mr-3 file:my-1.5 file:h-7 file:rounded-none file:border file:border-[#000000] file:bg-[#F5F6F8] file:px-3 file:text-xs file:font-semibold file:text-[#000000] file:cursor-pointer hover:file:bg-[#FFE600]"
          />

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <label className="inline-flex items-start gap-2 text-xs text-[#000000] cursor-pointer">
              <input
                type="checkbox"
                checked={consent}
                onChange={(e) => setConsent(e.target.checked)}
                className="mt-0.5 h-4 w-4 shrink-0"
              />
              <span>
                I confirm this is my own voice or I have explicit authorization from the speaker to store and use it locally.
              </span>
            </label>

            <Button type="submit" variant="primary" size="md" disabled={uploadMut.isPending} className="shrink-0 self-start sm:self-auto">
              <Upload className="h-4 w-4" />
              {uploadMut.isPending ? "Saving..." : "Save Reference"}
            </Button>
          </div>
        </form>
      </Card>

      <div className="flex flex-wrap items-center gap-2.5 mb-5">
        <select
          aria-label="Filter by language"
          value={langFilter}
          onChange={(e) => setLangFilter(e.target.value)}
          className="h-9 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-xs font-medium text-[#000000]"
        >
          <option value="all">All Languages</option>
          <option value="hi">Hindi</option>
          <option value="en">English</option>
          <option value="hinglish">Hinglish</option>
        </select>
        <select
          aria-label="Filter by gender"
          value={genderFilter}
          onChange={(e) => setGenderFilter(e.target.value)}
          className="h-9 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-xs font-medium text-[#000000]"
        >
          <option value="all">All Genders</option>
          <option value="female">Female</option>
          <option value="male">Male</option>
        </select>
        <span className="text-xs font-semibold text-[#3B5BFF] ml-auto font-mono-num">
          {filteredVoices.length} voice(s)
        </span>
      </div>

      {filteredVoices.length === 0 ? (
        <EmptyState
          icon={<Users className="h-8 w-8" />}
          title="No voices match your filters"
          description="Try switching language or gender filters to view available voices."
        />
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {filteredVoices.map((voice) => {
            const previewUrl = voice.is_custom
              ? api.voiceReferenceUrl(voice.id)
              : api.voiceSampleUrl(voice.id);
            const showPlayer = activePreviewId === voice.id;
            return (
              <Card key={`${voice.model_id}-${voice.id}`} className="p-5 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h3 className="text-base font-semibold text-[#000000]">{voice.name}</h3>
                    <p className="text-xs text-[#666666] mt-0.5 font-mono-num">{voice.model_id}</p>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Badge tone={voice.is_custom ? "blue" : "neutral"}>
                      {voice.is_custom ? "Custom" : "Built-in"}
                    </Badge>
                    {voice.is_custom ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Delete ${voice.name}`}
                        onClick={() => deleteMut.mutate(voice.id)}
                      >
                        <Trash2 className="h-3.5 w-3.5 text-[#B91C1C]" />
                      </Button>
                    ) : null}
                  </div>
                </div>

                <p className="text-xs text-[#666666] leading-relaxed">
                  {voice.description || "Local voice profile."}
                </p>

                <div className="flex flex-wrap gap-1.5">
                  <Badge tone="neutral">{languageLabel(voice.language)}</Badge>
                  <Badge tone="neutral">{voice.gender}</Badge>
                  <Badge tone={voice.supports_cloning ? "blue" : "neutral"}>
                    {voice.supports_cloning ? "Cloning Capable" : "No Cloning"}
                  </Badge>
                  {voice.duration_sec ? (
                    <Badge tone="neutral">{formatDuration(voice.duration_sec)}</Badge>
                  ) : null}
                </div>

                {showPlayer ? <WaveformPlayer src={previewUrl} compact /> : null}

                <div className="mt-auto pt-3 border-t border-black/10 flex flex-wrap items-center justify-between gap-2">
                  {!showPlayer ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!voice.preview_available}
                      onClick={() => setActivePreviewId(voice.id)}
                    >
                      <Volume2 className="h-3.5 w-3.5" />
                      {voice.preview_available ? "Preview Voice" : "Model Not Installed"}
                    </Button>
                  ) : (
                    <Button variant="ghost" size="sm" onClick={() => setActivePreviewId(null)}>
                      Hide Preview
                    </Button>
                  )}

                  <Link
                    href={`/tts?modelId=${encodeURIComponent(voice.model_id)}&voiceId=${encodeURIComponent(voice.id)}`}
                  >
                    <Button variant={voice.preview_available ? "primary" : "secondary"} size="sm">
                      Use in Studio
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    </Button>
                  </Link>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
