"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, CheckCircle2, Save } from "lucide-react";
import { useEffect, useState } from "react";
import { Badge, Button, Card, PageHeader, StudioSlider } from "@/components/ui/primitives";
import { api } from "@/lib/api";
import { extractErrorMessage } from "@/lib/utils";
import type { LanguageCode } from "@/types/api";

export default function SettingsPage() {
  const qc = useQueryClient();
  const settingsQ = useQuery({ queryKey: ["settings"], queryFn: api.getSettings });
  const modelsQ = useQuery({ queryKey: ["models"], queryFn: api.getModels });
  const voicesQ = useQuery({ queryKey: ["voices"], queryFn: () => api.getVoices() });
  const healthQ = useQuery({ queryKey: ["health"], queryFn: api.getHealth });

  const [language, setLanguage] = useState<LanguageCode>("hi");
  const [defaultModel, setDefaultModel] = useState("kokoro-v1.0-onnx");
  const [defaultVoice, setDefaultVoice] = useState("hf_alpha");
  const [defaultSpeed, setDefaultSpeed] = useState(1.0);
  const [msg, setMsg] = useState<{ tone: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    if (!settingsQ.data) return;
    setLanguage(settingsQ.data.preferred_language);
    setDefaultModel(settingsQ.data.default_model);
    if (settingsQ.data.default_voice_id) setDefaultVoice(settingsQ.data.default_voice_id);
    setDefaultSpeed(settingsQ.data.default_speed);
  }, [settingsQ.data]);

  const saveMut = useMutation({
    mutationFn: () =>
      api.updateSettings({
        preferred_language: language,
        default_model: defaultModel,
        default_voice_id: defaultVoice,
        default_speed: defaultSpeed,
      }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ["settings"] });
      setMsg({ tone: "success", text: "Settings saved locally to SQLite." });
    },
    onError: (err) => setMsg({ tone: "error", text: extractErrorMessage(err) }),
  });

  const hw = healthQ.data?.hardware;

  return (
    <div>
      <PageHeader
        title="Settings &"
        accentWord="Compatibility"
        description="Configure studio defaults and review local TTS engine requirements."
      />

      {msg ? (
        <div
          role="status"
          className={`mb-6 rounded-[0.5rem] border px-4 py-3 text-xs flex items-center gap-2 ${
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <Card className="p-6 space-y-4">
          <h2 className="font-display text-xl font-medium text-[#000000] border-b border-black/10 pb-3">
            Default Studio Preferences
          </h2>

          <div className="space-y-1.5">
            <label htmlFor="pref-lang" className="text-xs font-semibold uppercase tracking-[0.03em] text-[#000000]">
              Preferred Language
            </label>
            <select
              id="pref-lang"
              value={language}
              onChange={(e) => setLanguage(e.target.value as LanguageCode)}
              className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000]"
            >
              <option value="hi">Hindi</option>
              <option value="hinglish">Hinglish</option>
              <option value="en">English</option>
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-model" className="text-xs font-semibold uppercase tracking-[0.03em] text-[#000000]">
              Default AI Model
            </label>
            <select
              id="pref-model"
              value={defaultModel}
              onChange={(e) => setDefaultModel(e.target.value)}
              className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000]"
            >
              {(modelsQ.data ?? []).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="pref-voice" className="text-xs font-semibold uppercase tracking-[0.03em] text-[#000000]">
              Default Voice
            </label>
            <select
              id="pref-voice"
              value={defaultVoice}
              onChange={(e) => setDefaultVoice(e.target.value)}
              className="w-full h-10 rounded-none border border-black/25 bg-[#FFFFFF] px-3 text-sm text-[#000000]"
            >
              {(voicesQ.data ?? []).map((v) => (
                <option key={`${v.model_id}-${v.id}`} value={v.id}>
                  {v.name} ({v.model_id})
                </option>
              ))}
            </select>
          </div>

          <StudioSlider
            id="pref-speed"
            label="Default Speed"
            value={defaultSpeed}
            min={0.5}
            max={2.0}
            step={0.05}
            formatValue={(v) => `${v.toFixed(2)}×`}
            onChange={setDefaultSpeed}
          />

          <Button
            variant="primary"
            size="md"
            disabled={saveMut.isPending}
            onClick={() => saveMut.mutate()}
          >
            <Save className="h-4 w-4" />
            {saveMut.isPending ? "Saving..." : "Save Defaults"}
          </Button>
        </Card>

        <Card className="p-6 space-y-4">
          <h2 className="font-display text-xl font-medium text-[#000000] border-b border-black/10 pb-3">
            Environment Diagnostics
          </h2>
          {hw ? (
            <dl className="grid grid-cols-2 gap-y-3 gap-x-4 text-xs">
              <dt className="text-[#666666] uppercase tracking-[0.03em]">OS</dt>
              <dd className="text-[#000000] font-mono-num font-medium">{hw.os_name} {hw.os_version}</dd>
              <dt className="text-[#666666] uppercase tracking-[0.03em]">Python</dt>
              <dd className="text-[#000000] font-mono-num font-medium">{hw.python_version}</dd>
              <dt className="text-[#666666] uppercase tracking-[0.03em]">RAM (Free / Total)</dt>
              <dd className="text-[#000000] font-mono-num font-medium">
                {hw.ram_available_gb} GB / {hw.ram_total_gb} GB
              </dd>
              <dt className="text-[#666666] uppercase tracking-[0.03em]">Models Disk Free</dt>
              <dd className="text-[#000000] font-mono-num font-medium">{hw.models_disk_free_gb} GB</dd>
              <dt className="text-[#666666] uppercase tracking-[0.03em]">GPU</dt>
              <dd className="text-[#000000] font-medium">
                {hw.gpu.detected ? `${hw.gpu.name} (${hw.gpu.vram_total_mb} MB)` : "None detected"}
              </dd>
              <dt className="text-[#666666] uppercase tracking-[0.03em]">Recommended Device</dt>
              <dd className="text-[#3B5BFF] font-mono-num font-bold uppercase">{hw.recommended_device}</dd>
              <dt className="text-[#666666] uppercase tracking-[0.03em]">FFmpeg / ffprobe</dt>
              <dd className="text-[#000000] font-medium">
                {hw.ffmpeg_available && hw.ffprobe_available ? "Available" : "Missing"}
              </dd>
            </dl>
          ) : (
            <p className="text-xs text-[#666666]">Loading diagnostics...</p>
          )}
        </Card>
      </div>

      <Card className="p-6 space-y-5">
        <h2 className="font-display text-xl font-medium text-[#000000] border-b border-black/10 pb-3">
          Model Compatibility Matrix
        </h2>
        <div className="space-y-4">
          {(modelsQ.data ?? []).map((m) => (
            <div key={m.id} className="rounded-[0.5rem] border border-black/12 bg-[#F7F8FC] p-5 space-y-2.5">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-[#000000]">{m.name}</h3>
                  <p className="text-[11px] text-[#666666] mt-0.5">
                    {m.license} · Download ~{m.approximate_download_mb} MB · Disk ~{m.approximate_disk_mb} MB · Min RAM {m.min_ram_gb} GB · Min VRAM {m.min_vram_gb} GB
                  </p>
                </div>
                <Badge tone={m.ready ? "success" : "warning"}>
                  {m.ready ? "Installed & Ready" : "Not Installed"}
                </Badge>
              </div>
              <p className="text-xs text-[#444444] leading-relaxed">{m.capabilities.notes}</p>
              {m.warnings.map((w, i) => (
                <p key={i} className="text-xs text-[#000000] bg-[#FFF8CC] border border-black/25 px-3 py-1.5">
                  • {w}
                </p>
              ))}
              {m.missing_items.length > 0 ? (
                <div className="text-[11px] text-[#444444] space-y-0.5 pt-1">
                  <div className="font-semibold text-[#000000]">Missing items:</div>
                  {m.missing_items.map((item, i) => (
                    <div key={i} className="font-mono-num">– {item}</div>
                  ))}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
