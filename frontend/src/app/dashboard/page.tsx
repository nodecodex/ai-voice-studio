"use client";

import { useQuery } from "@tanstack/react-query";
import { AlertTriangle, ArrowRight, Film, Mic2, Users } from "lucide-react";
import Link from "next/link";
import { Badge, Button, Card } from "@/components/ui/primitives";
import { WaveformPlayer } from "@/components/waveform-player";
import { api } from "@/lib/api";
import { formatDuration, formatRelativeDate, languageLabel } from "@/lib/utils";

export default function DashboardPage() {
  const healthQ = useQuery({ queryKey: ["health"], queryFn: api.getHealth });
  const modelsQ = useQuery({ queryKey: ["models"], queryFn: api.getModels });
  const projectsQ = useQuery({ queryKey: ["projects"], queryFn: api.getProjects });
  const generationsQ = useQuery({
    queryKey: ["generations", 5],
    queryFn: () => api.getGenerations(5),
  });

  const hw = healthQ.data?.hardware;
  const models = modelsQ.data ?? [];
  const projects = projectsQ.data ?? [];
  const recentGens = generationsQ.data ?? [];
  const readyModels = models.filter((m) => m.ready);

  return (
    <div className="space-y-12">
      {/* 1. Editorial Hero Band with 3D Studio Microphone */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center border-b border-black/15 pb-10">
        <div className="lg:col-span-7 space-y-5">
          <div className="inline-flex items-center gap-2 border border-[#000000] bg-[#FFF8CC] px-2.5 py-1 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#000000]">
            Local-First · Zero Paid APIs
          </div>
          <h1 className="font-display text-4xl sm:text-5xl xl:text-[3.75rem] font-medium leading-[1.06] tracking-[-0.02em] text-[#000000]">
            We Make{" "}
            <span className="font-sans-accent font-semibold text-[#3B5BFF]">Natural</span>{" "}
            Hindi, Hinglish &amp; English Speech.
          </h1>
          <p className="max-w-xl text-base leading-[1.6] text-[#666666]">
            Paste scripts, chunk long narrations cleanly, preview real waveforms, and export
            mastered WAV or MP3 audio completely offline on your machine.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Link href="/tts">
              <Button variant="primary" size="lg">
                <Mic2 className="h-4 w-4" />
                New Narration
              </Button>
            </Link>
            <Link href="/dubbing">
              <Button variant="secondary" size="lg">
                <Film className="h-4 w-4" />
                Dubbing Studio
              </Button>
            </Link>
          </div>
        </div>

        <div className="lg:col-span-5 flex justify-center lg:justify-end">
          <img
            src="/images/hero-mic-3d.jpg"
            alt="3D electric blue and white studio condenser microphone floating above a sound wave disc"
            className="w-56 sm:w-64 lg:w-72 xl:w-80 h-auto object-contain mix-blend-multiply select-none"
          />
        </div>
      </section>

      {/* 2. Stack Trust Bar echoing DESIGN.md */}
      <section aria-label="Local technology stack" className="text-center space-y-4">
        <p className="text-[11px] font-medium uppercase tracking-[0.1em] text-[#666666]">
          Powered locally by
        </p>
        <div className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3 text-sm font-semibold tracking-tight text-[#000000]/70">
          <span>Kokoro v1.0 ONNX</span>
          <span>FFmpeg 9.1</span>
          <span>SQLite WAL</span>
          <span>FastAPI</span>
          <span>Chatterbox V3 Ready</span>
        </div>
      </section>

      {healthQ.isError ? (
        <Card className="p-4 border-[#B91C1C] bg-[#FEF2F2]">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-[#B91C1C] shrink-0 mt-0.5" />
            <div className="text-sm">
              <p className="font-semibold text-[#991B1B]">Backend API is unreachable</p>
              <p className="mt-1 text-xs text-[#991B1B]">
                Start the Python backend on <code className="font-mono-num">http://127.0.0.1:8000</code> and refresh.
              </p>
            </div>
          </div>
        </Card>
      ) : null}

      {/* 3. About-style Asymmetric Grid: 2/3 Metric Cards + 1/3 3D Equalizer */}
      <section className="space-y-4">
        <h2 className="font-display text-2xl sm:text-3xl font-medium tracking-[-0.015em] text-[#000000]">
          System <span className="font-sans-accent font-semibold text-[#3B5BFF]">Overview</span>
        </h2>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-8 editorial-grid-bg p-3 sm:p-4 rounded-[0.5rem] border border-black/10">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <Card className="p-6">
                <div className="font-mono-num text-4xl font-normal leading-[1.1] tracking-[-0.02em] text-[#3B5BFF]">
                  {readyModels.length}
                  <span className="text-xl text-[#666666]"> / {models.length || "—"}</span>
                </div>
                <div className="mt-2 text-sm font-medium text-[#000000]">Ready TTS Engines</div>
                <p className="mt-1 text-xs text-[#666666] truncate">
                  {readyModels.length > 0 ? readyModels.map((m) => m.name).join(", ") : "Install weights in Settings"}
                </p>
              </Card>

              <Card className="p-6">
                <div className="font-mono-num text-4xl font-normal leading-[1.1] tracking-[-0.02em] text-[#3B5BFF]">
                  {hw ? `${hw.ram_available_gb.toFixed(1)} GB` : "—"}
                </div>
                <div className="mt-2 text-sm font-medium text-[#000000]">Available RAM</div>
                <p className="mt-1 text-xs text-[#666666]">
                  {hw ? `of ${hw.ram_total_gb.toFixed(1)} GB total · ${hw.cpu_count_logical ?? "?"} threads` : "Inspecting..."}
                </p>
              </Card>

              <Card className="p-6">
                <div className="font-mono-num text-4xl font-normal leading-[1.1] tracking-[-0.02em] text-[#3B5BFF]">
                  {hw ? `${hw.models_disk_free_gb.toFixed(1)} GB` : "—"}
                </div>
                <div className="mt-2 text-sm font-medium text-[#000000]">Models Disk Free</div>
                <p className="mt-1 text-xs text-[#666666]">
                  {hw?.gpu?.detected
                    ? `${hw.gpu.name} (${hw.gpu.vram_total_mb ?? "?"} MB)`
                    : "CPU inference mode"}
                </p>
              </Card>

              <Card className="p-6">
                <div className="font-mono-num text-4xl font-normal leading-[1.1] tracking-[-0.02em] text-[#3B5BFF]">
                  {projects.length}
                </div>
                <div className="mt-2 text-sm font-medium text-[#000000]">Saved Projects</div>
                <p className="mt-1 text-xs text-[#666666]">
                  {recentGens.length > 0 ? `${recentGens.length} recent generation(s)` : "No generations yet"}
                </p>
              </Card>
            </div>
          </div>

          <div className="lg:col-span-4 flex justify-center">
            <img
              src="/images/studio-wave-3d.jpg"
              alt="3D acoustic equalizer bar sculpture in electric blue, royal blue, and matte white representing local synthesis metrics"
              className="w-56 sm:w-64 lg:w-full max-w-[300px] h-auto object-contain mix-blend-multiply select-none"
            />
          </div>
        </div>
      </section>

      {/* 4. Flat Yellow Notice Strip */}
      {healthQ.data?.warnings?.length ? (
        <div className="rounded-[0.5rem] border border-[#000000] bg-[#FFF8CC] p-5">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-4 w-4 text-[#000000] shrink-0 mt-0.5" />
            <div className="space-y-1 text-xs text-[#000000]">
              <p className="font-semibold uppercase tracking-[0.04em]">
                Hardware &amp; Compatibility Notices
              </p>
              {healthQ.data.warnings.map((w, i) => (
                <p key={i} className="leading-relaxed text-[#222222]">
                  • {w}
                </p>
              ))}
            </div>
          </div>
        </div>
      ) : null}

      {/* 5. Engines + Recent Audio */}
      <section className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-black/10 pb-3">
            <h2 className="font-display text-xl font-medium text-[#000000]">Local TTS Engines</h2>
            <Link href="/settings" className="text-xs font-semibold uppercase tracking-[0.04em] text-[#3B5BFF] hover:underline">
              Configure
            </Link>
          </div>
          <div className="space-y-3">
            {models.map((m) => (
              <div
                key={m.id}
                className="rounded-[0.5rem] border border-black/12 bg-[#F7F8FC] p-4 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold text-[#000000]">{m.name}</div>
                    <div className="text-xs text-[#666666] mt-0.5">
                      {m.license} · {m.runtime} · ~{m.approximate_download_mb} MB download
                    </div>
                  </div>
                  <Badge tone={m.ready ? "success" : "warning"}>
                    {m.ready ? "Ready" : "Not Installed"}
                  </Badge>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <Badge tone={m.capabilities.supports_voice_cloning ? "blue" : "neutral"}>
                    {m.capabilities.supports_voice_cloning ? "Voice Cloning" : "No Cloning"}
                  </Badge>
                  <Badge tone={m.capabilities.supports_emotion_exaggeration ? "blue" : "neutral"}>
                    {m.capabilities.supports_emotion_exaggeration ? "Emotion Sliders" : "Speed/Pause Styles"}
                  </Badge>
                  <Badge tone="neutral">
                    {m.capabilities.supported_languages.map(languageLabel).join(", ")}
                  </Badge>
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-6 space-y-4">
          <div className="flex items-center justify-between border-b border-black/10 pb-3">
            <h2 className="font-display text-xl font-medium text-[#000000]">Recent Audio</h2>
            <Link
              href="/history"
              className="text-xs font-semibold uppercase tracking-[0.04em] text-[#3B5BFF] hover:underline inline-flex items-center gap-1"
            >
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
          {recentGens.length === 0 ? (
            <div className="rounded-[0.5rem] border border-dashed border-black/25 bg-[#F7F8FC] p-8 text-center">
              <p className="font-display text-base font-medium text-[#000000]">No audio generated yet</p>
              <p className="mt-1 text-xs text-[#666666]">
                Open Text to Speech to paste a Hindi, Hinglish, or English script.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-2">
                <Link href="/tts">
                  <Button variant="primary" size="sm">Open Studio</Button>
                </Link>
                <Link href="/voices">
                  <Button variant="secondary" size="sm">
                    <Users className="h-3.5 w-3.5" /> Voices
                  </Button>
                </Link>
              </div>
            </div>
          ) : (
            <div className="space-y-3">
              {recentGens.map((gen) => (
                <div
                  key={gen.id}
                  className="rounded-[0.5rem] border border-black/12 bg-[#FFFFFF] p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#000000] truncate max-w-[220px]">
                      {gen.input_text}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <Badge
                        tone={
                          gen.status === "completed"
                            ? "success"
                            : gen.status === "failed" || gen.status === "partial_failed"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {gen.status}
                      </Badge>
                      <span className="font-mono-num text-[#666666]">
                        {formatDuration(gen.duration)}
                      </span>
                    </div>
                  </div>
                  <div className="text-[11px] text-[#666666]">
                    {gen.voice_id} · {languageLabel(gen.language)} · {formatRelativeDate(gen.created_at)}
                  </div>
                  {gen.download_url ? (
                    <WaveformPlayer
                      src={gen.download_url}
                      compact
                      downloadName={`narration_${gen.id.slice(0, 8)}.${gen.output_format}`}
                    />
                  ) : null}
                </div>
              ))}
            </div>
          )}
        </Card>
      </section>
    </div>
  );
}
