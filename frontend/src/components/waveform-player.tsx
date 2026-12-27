"use client";

import { Download, Pause, Play, Volume2 } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { cn, formatDuration } from "@/lib/utils";

interface WaveformPlayerProps {
  src: string;
  title?: string;
  downloadName?: string;
  compact?: boolean;
  className?: string;
}

export function WaveformPlayer({
  src,
  title,
  downloadName,
  compact = false,
  className,
}: WaveformPlayerProps) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [peaks, setPeaks] = useState<number[]>([]);
  const [canvasWidth, setCanvasWidth] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [decodeError, setDecodeError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setPeaks([]);
    setDecodeError(false);
    setIsPlaying(false);
    setCurrentTime(0);

    async function loadWaveform() {
      try {
        const res = await fetch(src);
        if (!res.ok) throw new Error("fetch failed");
        const arrBuf = await res.arrayBuffer();
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        const ctx = new AudioCtx();
        const decoded = await ctx.decodeAudioData(arrBuf.slice(0));
        await ctx.close();
        if (cancelled) return;

        setDuration(decoded.duration);
        const channel = decoded.getChannelData(0);
        const barCount = 140;
        const blockSize = Math.max(1, Math.floor(channel.length / barCount));
        const nextPeaks: number[] = [];
        for (let i = 0; i < barCount; i++) {
          const start = i * blockSize;
          let sum = 0;
          let max = 0;
          for (let j = 0; j < blockSize && start + j < channel.length; j++) {
            const abs = Math.abs(channel[start + j]);
            sum += abs;
            if (abs > max) max = abs;
          }
          const avg = sum / blockSize;
          nextPeaks.push(Math.max(0.08, Math.min(1, avg * 0.55 + max * 0.45)));
        }
        const highest = Math.max(...nextPeaks, 0.01);
        setPeaks(nextPeaks.map((p) => p / highest));
      } catch {
        if (!cancelled) setDecodeError(true);
      }
    }

    loadWaveform();
    return () => {
      cancelled = true;
    };
  }, [src]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => {
      const w = Math.round(entries[0]?.contentRect.width ?? 0);
      if (w > 0) setCanvasWidth(w);
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [decodeError]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || peaks.length === 0) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(100, canvasWidth || rect.width);
    const height = Math.max(28, rect.height);
    if (canvas.width !== Math.round(width * dpr) || canvas.height !== Math.round(height * dpr)) {
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
    }

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, width, height);

    const progress = duration > 0 ? Math.min(1, currentTime / duration) : 0;
    const barWidth = compact ? 2.5 : 3;
    const gap = compact ? 2.5 : 2.5;
    const count = Math.max(16, Math.floor((width + gap) / (barWidth + gap)));
    const totalW = count * barWidth + (count - 1) * gap;
    const startX = Math.max(0, (width - totalW) / 2);
    const midY = height / 2;

    for (let i = 0; i < count; i++) {
      const srcIdx = Math.min(
        peaks.length - 1,
        Math.floor((i / count) * peaks.length)
      );
      const amp = peaks[srcIdx] ?? 0.08;
      const x = startX + i * (barWidth + gap);
      const barH = Math.max(3, amp * (height - 6));
      const played = progress > 0 && i / count <= progress;
      ctx.fillStyle = played ? "#3B5BFF" : "#D4D9E6";
      ctx.beginPath();
      ctx.roundRect(x, midY - barH / 2, barWidth, barH, 1);
      ctx.fill();
    }
  }, [peaks, currentTime, duration, compact, canvasWidth]);

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().catch(() => setIsPlaying(false));
    } else {
      el.pause();
    }
  };

  const handleSeek = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const el = audioRef.current;
    const rect = e.currentTarget.getBoundingClientRect();
    if (!el || !duration) return;
    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    el.currentTime = ratio * duration;
    setCurrentTime(el.currentTime);
  };

  return (
    <div
      className={cn(
        "flex items-center gap-3 rounded-[0.5rem] border border-black/15 bg-[#F7F8FC]",
        compact ? "px-2.5 py-2" : "px-3.5 py-3",
        className
      )}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || duration)}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={() => {
          setIsPlaying(false);
          setCurrentTime(0);
        }}
      />

      <button
        type="button"
        onClick={togglePlay}
        aria-label={isPlaying ? "Pause audio" : "Play audio"}
        className={cn(
          "flex shrink-0 items-center justify-center rounded-none bg-[#FFE600] text-[#000000] border border-[#000000] hover:bg-[#f2d900] transition-colors cursor-pointer",
          "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BFF]",
          compact ? "h-9 w-9" : "h-10 w-10"
        )}
      >
        {isPlaying ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4 translate-x-px" />}
      </button>

      <div className="min-w-0 flex-1 space-y-1">
        {title ? (
          <div className="flex items-center justify-between gap-2 text-xs">
            <span className="truncate font-semibold text-[#000000]">{title}</span>
            <span className="font-mono-num shrink-0 whitespace-nowrap text-[11px] text-[#3B5BFF] font-medium">
              {formatDuration(currentTime)} / {formatDuration(duration)}
            </span>
          </div>
        ) : null}

        {decodeError ? (
          <div className="flex items-center gap-2 text-xs text-[#666666]">
            <Volume2 className="h-3.5 w-3.5" />
            <audio src={src} controls className="h-7 w-full" />
          </div>
        ) : (
          <div className="flex flex-col sm:flex-row sm:items-center gap-1 sm:gap-2 min-w-0">
            <canvas
              ref={canvasRef}
              onClick={handleSeek}
              role="slider"
              aria-label="Audio playback position"
              aria-valuemin={0}
              aria-valuemax={Math.round(duration || 0)}
              aria-valuenow={Math.round(currentTime)}
              tabIndex={0}
              onKeyDown={(e) => {
                const el = audioRef.current;
                if (!el) return;
                if (e.key === "ArrowRight") el.currentTime = Math.min(duration, el.currentTime + 2);
                if (e.key === "ArrowLeft") el.currentTime = Math.max(0, el.currentTime - 2);
                if (e.key === " ") {
                  e.preventDefault();
                  togglePlay();
                }
              }}
              className={cn(
                "w-full min-w-0 flex-1 cursor-pointer focus-visible:outline-2 focus-visible:outline-[#3B5BFF]",
                compact ? "h-7 sm:h-8" : "h-10 sm:h-11"
              )}
            />
            {!title ? (
              <span className="font-mono-num shrink-0 whitespace-nowrap text-[11px] text-[#666666]">
                {formatDuration(currentTime)} / {formatDuration(duration)}
              </span>
            ) : null}
          </div>
        )}
      </div>

      {downloadName !== undefined ? (
        <a
          href={src}
          download={downloadName || true}
          aria-label="Download audio"
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-none border border-[#000000] bg-[#FFFFFF] text-[#000000] hover:bg-[#3B5BFF] hover:text-[#FFFFFF] hover:border-[#3B5BFF] transition-colors"
        >
          <Download className="h-4 w-4" />
        </a>
      ) : null}
    </div>
  );
}
