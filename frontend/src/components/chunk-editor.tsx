"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import {
  ArrowDown,
  ArrowUp,
  Combine,
  Loader2,
  Pencil,
  RefreshCw,
  Trash2,
  X,
} from "lucide-react";
import { useState } from "react";
import { Badge, Button } from "@/components/ui/primitives";
import { WaveformPlayer } from "@/components/waveform-player";
import { api } from "@/lib/api";
import { extractErrorMessage, formatDuration } from "@/lib/utils";
import {
  SPEAKING_STYLES,
  type GenerationChunk,
  type JobResponse,
  type OutputFormat,
  type SpeakingStyle,
} from "@/types/api";

interface ChunkEditorProps {
  job: JobResponse;
  defaultSilenceMs: number;
  onError: (msg: string) => void;
  onNotice: (msg: string) => void;
}

export function ChunkEditor({ job, defaultSilenceMs, onError, onNotice }: ChunkEditorProps) {
  const qc = useQueryClient();
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [draftStyle, setDraftStyle] = useState<SpeakingStyle>("natural");
  const [mergeFormat, setMergeFormat] = useState<OutputFormat>(
    job.output_format === "mp3" ? "mp3" : "wav"
  );
  const [silenceMs, setSilenceMs] = useState(defaultSilenceMs);
  const [normalize, setNormalize] = useState(true);
  const [dirtyOrderOrDelete, setDirtyOrderOrDelete] = useState(false);

  const syncJob = (updated: JobResponse) => {
    qc.setQueryData(["job", job.id], updated);
    qc.invalidateQueries({ queryKey: ["generations"] });
  };

  const updateMut = useMutation({
    mutationFn: ({
      chunkId,
      input_text,
      style,
      regenerate,
    }: {
      chunkId: string;
      input_text?: string;
      style?: SpeakingStyle;
      regenerate: boolean;
    }) => api.updateChunk(job.id, chunkId, { input_text, style, regenerate }),
    onSuccess: (updated, vars) => {
      syncJob(updated);
      setEditingId(null);
      if (vars.regenerate) {
        onNotice("Chunk queued for regeneration and automatic re-merge.");
      } else {
        setDirtyOrderOrDelete(true);
        onNotice("Chunk updated. Regenerate it or click Merge All Chunks when ready.");
      }
    },
    onError: (err) => onError(extractErrorMessage(err)),
  });

  const deleteMut = useMutation({
    mutationFn: (chunkId: string) => api.deleteChunk(job.id, chunkId),
    onSuccess: (updated) => {
      syncJob(updated);
      setDirtyOrderOrDelete(true);
      onNotice("Chunk deleted. Click Merge All Chunks to update the final audio.");
    },
    onError: (err) => onError(extractErrorMessage(err)),
  });

  const reorderMut = useMutation({
    mutationFn: (chunkIds: string[]) => api.reorderChunks(job.id, chunkIds),
    onSuccess: (updated) => {
      syncJob(updated);
      setDirtyOrderOrDelete(true);
      onNotice("Chunk order saved. Click Merge All Chunks to rebuild final audio in the new order.");
    },
    onError: (err) => onError(extractErrorMessage(err)),
  });

  const mergeMut = useMutation({
    mutationFn: () =>
      api.mergeJobChunks(job.id, {
        output_format: mergeFormat,
        silence_ms: silenceMs,
        normalize_loudness: normalize,
      }),
    onSuccess: (updated) => {
      syncJob(updated);
      setDirtyOrderOrDelete(false);
      onNotice(
        `Merged ${updated.chunks.length} chunk(s) into ${updated.output_format.toUpperCase()} (${formatDuration(updated.duration)}).`
      );
    },
    onError: (err) => onError(extractErrorMessage(err)),
  });

  const retryMut = useMutation({
    mutationFn: (chunkId: string) => api.retryJob(job.id, { chunk_ids: [chunkId] }),
    onSuccess: (updated) => {
      syncJob(updated);
      onNotice("Regenerating selected chunk...");
    },
    onError: (err) => onError(extractErrorMessage(err)),
  });

  const moveChunk = (index: number, delta: -1 | 1) => {
    const next = [...job.chunks];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    reorderMut.mutate(next.map((c) => c.id));
  };

  const beginEdit = (ch: GenerationChunk) => {
    setEditingId(ch.id);
    setDraftText(ch.input_text);
    setDraftStyle((ch.style as SpeakingStyle) || "natural");
  };

  const busy =
    updateMut.isPending ||
    deleteMut.isPending ||
    reorderMut.isPending ||
    mergeMut.isPending ||
    retryMut.isPending ||
    job.status === "queued" ||
    job.status === "processing";

  const canMergeAll = job.chunks.length > 0 && job.chunks.every((c) => c.status === "completed");

  return (
    <div className="space-y-3">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 rounded-[0.5rem] border border-black/15 bg-[#F7F8FC] px-3.5 py-3">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-semibold text-[#000000] uppercase tracking-[0.03em]">
            Chunks ({job.chunks.length})
          </span>
          {dirtyOrderOrDelete ? <Badge tone="warning">Unmerged changes</Badge> : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select
            aria-label="Merge output format"
            value={mergeFormat}
            onChange={(e) => setMergeFormat(e.target.value as OutputFormat)}
            className="h-9 rounded-none border border-black/25 bg-[#FFFFFF] px-2.5 text-xs text-[#000000]"
          >
            <option value="wav">WAV</option>
            <option value="mp3">MP3</option>
          </select>
          <label className="inline-flex items-center gap-1.5 text-xs text-[#444444]">
            <span>Gap</span>
            <input
              type="number"
              min={0}
              max={3000}
              step={50}
              value={silenceMs}
              onChange={(e) => setSilenceMs(Math.max(0, Math.min(3000, Number(e.target.value) || 0)))}
              className="w-16 h-9 rounded-none border border-black/25 bg-[#FFFFFF] px-1.5 text-xs font-mono-num text-[#000000]"
            />
            <span>ms</span>
          </label>
          <label className="inline-flex items-center gap-1.5 text-xs text-[#000000] cursor-pointer">
            <input
              type="checkbox"
              checked={normalize}
              onChange={(e) => setNormalize(e.target.checked)}
              className="h-4 w-4"
            />
            <span>Normalize</span>
          </label>
          <Button
            variant={dirtyOrderOrDelete ? "primary" : "secondary"}
            size="sm"
            disabled={!canMergeAll || busy}
            onClick={() => mergeMut.mutate()}
          >
            {mergeMut.isPending ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Combine className="h-3.5 w-3.5" />
            )}
            Merge All Chunks
          </Button>
        </div>
      </div>

      <div className="space-y-2.5">
        {job.chunks.map((ch, idx) => {
          const isEditing = editingId === ch.id;
          const versionedSrc = ch.download_url
            ? `${ch.download_url}?v=${encodeURIComponent(ch.updated_at)}`
            : null;
          return (
            <div
              key={ch.id}
              className="rounded-[0.5rem] border border-black/15 bg-[#FFFFFF] p-3.5 space-y-2.5"
            >
              <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="font-mono-num font-bold text-[#3B5BFF]">
                      #{ch.sequence_number}
                    </span>
                    <Badge
                      tone={
                        ch.status === "completed"
                          ? "success"
                          : ch.status === "failed"
                          ? "danger"
                          : "warning"
                      }
                    >
                      {ch.status}
                    </Badge>
                    <span className="text-[#666666] font-mono-num">
                      {formatDuration(ch.duration)}
                    </span>
                    {ch.retry_count > 0 ? (
                      <span className="text-[#000000] font-mono-num bg-[#FFF8CC] px-1.5 border border-black/25">
                        retries: {ch.retry_count}
                      </span>
                    ) : null}
                  </div>
                  {!isEditing ? (
                    <p className="text-xs text-[#000000] leading-relaxed">{ch.input_text}</p>
                  ) : null}
                </div>

                <div className="flex flex-wrap items-center gap-1 shrink-0">
                  <select
                    aria-label={`Speaking style for chunk ${ch.sequence_number}`}
                    value={ch.style}
                    disabled={busy}
                    onChange={(e) =>
                      updateMut.mutate({
                        chunkId: ch.id,
                        style: e.target.value as SpeakingStyle,
                        regenerate: false,
                      })
                    }
                    className="h-9 rounded-none border border-black/25 bg-[#FFFFFF] px-2 text-[11px] text-[#000000]"
                  >
                    {SPEAKING_STYLES.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                  </select>

                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={idx === 0 || busy}
                    aria-label={`Move chunk ${ch.sequence_number} up`}
                    onClick={() => moveChunk(idx, -1)}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={idx === job.chunks.length - 1 || busy}
                    aria-label={`Move chunk ${ch.sequence_number} down`}
                    onClick={() => moveChunk(idx, 1)}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={`Edit chunk ${ch.sequence_number}`}
                    onClick={() => (isEditing ? setEditingId(null) : beginEdit(ch))}
                  >
                    {isEditing ? <X className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={busy}
                    aria-label={`Regenerate chunk ${ch.sequence_number}`}
                    onClick={() => retryMut.mutate(ch.id)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={job.chunks.length <= 1 || busy}
                    aria-label={`Delete chunk ${ch.sequence_number}`}
                    onClick={() => deleteMut.mutate(ch.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-[#B91C1C]" />
                  </Button>
                </div>
              </div>

              {isEditing ? (
                <div className="space-y-2 pt-2 border-t border-black/12">
                  <textarea
                    aria-label={`Edit text for chunk ${ch.sequence_number}`}
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    rows={3}
                    className="w-full rounded-none border border-black/25 bg-[#F7F8FC] p-2.5 text-xs text-[#000000] focus:border-[#3B5BFF] focus:outline-none"
                  />
                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <select
                      aria-label="Draft chunk style"
                      value={draftStyle}
                      onChange={(e) => setDraftStyle(e.target.value as SpeakingStyle)}
                      className="h-9 rounded-none border border-black/25 bg-[#FFFFFF] px-2 text-xs text-[#000000]"
                    >
                      {SPEAKING_STYLES.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </select>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={!draftText.trim() || busy}
                      onClick={() =>
                        updateMut.mutate({
                          chunkId: ch.id,
                          input_text: draftText.trim(),
                          style: draftStyle,
                          regenerate: false,
                        })
                      }
                    >
                      Save Text
                    </Button>
                    <Button
                      variant="primary"
                      size="sm"
                      disabled={!draftText.trim() || busy}
                      onClick={() =>
                        updateMut.mutate({
                          chunkId: ch.id,
                          input_text: draftText.trim(),
                          style: draftStyle,
                          regenerate: true,
                        })
                      }
                    >
                      <RefreshCw className="h-3.5 w-3.5" /> Save & Regenerate
                    </Button>
                  </div>
                </div>
              ) : null}

              {ch.error_message ? (
                <p className="text-[11px] text-[#991B1B]">{ch.error_message}</p>
              ) : null}

              {versionedSrc ? (
                <WaveformPlayer
                  src={versionedSrc}
                  compact
                  downloadName={`chunk_${ch.sequence_number}.wav`}
                />
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}
