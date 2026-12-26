"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Combine, History, RefreshCw, Trash2 } from "lucide-react";
import { useState } from "react";
import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { WaveformPlayer } from "@/components/waveform-player";
import { api } from "@/lib/api";
import { extractErrorMessage, formatDuration, formatRelativeDate, languageLabel } from "@/lib/utils";
import type { MediaAsset, OutputFormat } from "@/types/api";

export default function HistoryPage() {
  const qc = useQueryClient();
  const gensQ = useQuery({
    queryKey: ["generations", 100],
    queryFn: () => api.getGenerations(100),
  });

  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [mergeFormat, setMergeFormat] = useState<OutputFormat>("mp3");
  const [mergedAsset, setMergedAsset] = useState<MediaAsset | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    );
  };

  const mergeMut = useMutation({
    mutationFn: () =>
      api.mergeAudio({
        audio_ids: selectedIds,
        output_format: mergeFormat,
        silence_ms: 250,
        normalize_loudness: true,
        title: `merged_${selectedIds.length}_tracks`,
      }),
    onSuccess: (asset) => {
      setMergedAsset(asset);
      setErrorMsg(null);
    },
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const retryMut = useMutation({
    mutationFn: (id: string) => api.retryJob(id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["generations"] }),
    onError: (err) => setErrorMsg(extractErrorMessage(err)),
  });

  const deleteMut = useMutation({
    mutationFn: api.deleteGeneration,
    onSuccess: (_res, id) => {
      setSelectedIds((prev) => prev.filter((x) => x !== id));
      qc.invalidateQueries({ queryKey: ["generations"] });
    },
  });

  const items = gensQ.data ?? [];

  return (
    <div>
      <PageHeader
        title="Audio"
        accentWord="History"
        description="Replay generated tracks, retry failed jobs, or merge multiple completed tracks with FFmpeg."
        actions={
          selectedIds.length >= 2 ? (
            <div className="flex items-center gap-2">
              <select
                aria-label="Merged output format"
                value={mergeFormat}
                onChange={(e) => setMergeFormat(e.target.value as OutputFormat)}
                className="h-9 rounded-none border border-black/25 bg-[#FFFFFF] px-2.5 text-xs font-medium text-[#000000]"
              >
                <option value="mp3">MP3</option>
                <option value="wav">WAV</option>
              </select>
              <Button
                variant="primary"
                size="sm"
                disabled={mergeMut.isPending}
                onClick={() => mergeMut.mutate()}
              >
                <Combine className="h-3.5 w-3.5" />
                Merge {selectedIds.length} Tracks
              </Button>
            </div>
          ) : null
        }
      />

      {errorMsg ? (
        <div className="mb-4 rounded-[0.5rem] border border-[#B91C1C] bg-[#FEF2F2] px-4 py-2.5 text-xs text-[#991B1B]">
          {errorMsg}
        </div>
      ) : null}

      {mergedAsset ? (
        <Card className="p-5 mb-6 border-[#3B5BFF] bg-[#EEF1FF] space-y-2.5">
          <div className="flex items-center justify-between text-xs">
            <span className="font-semibold text-[#2A3FCC]">
              Merged Audio Ready: {mergedAsset.filename}
            </span>
            <Badge tone="success">{formatDuration(mergedAsset.duration)}</Badge>
          </div>
          <WaveformPlayer src={mergedAsset.download_url} downloadName={mergedAsset.filename} />
        </Card>
      ) : null}

      {items.length === 0 ? (
        <EmptyState
          icon={<History className="h-8 w-8" />}
          title="No generation history yet"
          description="Generated WAV and MP3 narrations will appear here automatically."
        />
      ) : (
        <div className="space-y-3">
          {items.map((gen) => {
            const canMerge = gen.status === "completed" && Boolean(gen.download_url);
            const checked = selectedIds.includes(gen.id);
            return (
              <Card key={gen.id} className="p-5 space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3 min-w-0">
                    {canMerge ? (
                      <input
                        type="checkbox"
                        aria-label={`Select generation ${gen.id.slice(0, 8)} for merge`}
                        checked={checked}
                        onChange={() => toggleSelect(gen.id)}
                        className="mt-1 h-4 w-4 shrink-0"
                      />
                    ) : null}
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-[#000000] line-clamp-2">
                        {gen.input_text}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-[#666666]">
                        <span className="font-mono-num">{gen.model_id}</span>
                        <span>·</span>
                        <span>{gen.voice_id}</span>
                        <span>·</span>
                        <span>{languageLabel(gen.language)}</span>
                        <span>·</span>
                        <span>{gen.chunks.length} chunk(s)</span>
                        <span>·</span>
                        <span>{formatRelativeDate(gen.created_at)}</span>
                      </div>
                    </div>
                  </div>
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
                    {(gen.status === "failed" || gen.status === "partial_failed") ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="Retry job"
                        onClick={() => retryMut.mutate(gen.id)}
                      >
                        <RefreshCw className="h-3.5 w-3.5" />
                      </Button>
                    ) : null}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Delete generation"
                      onClick={() => deleteMut.mutate(gen.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5 text-[#B91C1C]" />
                    </Button>
                  </div>
                </div>

                {gen.error_message ? (
                  <p className="text-xs text-[#991B1B]">{gen.error_message}</p>
                ) : null}

                {gen.download_url ? (
                  <WaveformPlayer
                    src={gen.download_url}
                    compact
                    downloadName={`narration_${gen.id.slice(0, 8)}.${gen.output_format}`}
                  />
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
