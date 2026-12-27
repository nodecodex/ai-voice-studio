"""Streaming STT orchestration with Silero VAD, PARTIAL/FINAL state, and duplicate suppression."""

from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass, field

import numpy as np

from app.stt.base import STTEngineAdapter
from app.stt.vad import StreamingSileroVAD, VadConfig

logger = logging.getLogger(__name__)

_WORD_NORM_RE = re.compile(r"[^\u0900-\u097FA-Za-z0-9]+")


def _normalize_word(word: str) -> str:
    return _WORD_NORM_RE.sub("", word).lower()


def merge_without_duplicate(committed_text: str, new_segment_text: str) -> str:
    """Append a finalized utterance while suppressing boundary word overlaps."""
    incoming = new_segment_text.strip()
    if not incoming:
        return committed_text.strip()
    if not committed_text.strip():
        return incoming

    prev_words = committed_text.strip().split()
    next_words = incoming.split()
    max_overlap = min(len(prev_words), len(next_words), 8)

    overlap = 0
    for k in range(max_overlap, 0, -1):
        prev_tail = [_normalize_word(w) for w in prev_words[-k:]]
        next_head = [_normalize_word(w) for w in next_words[:k]]
        if prev_tail == next_head and any(prev_tail):
            overlap = k
            break

    trimmed = next_words[overlap:]
    if not trimmed:
        return committed_text.strip()
    return f"{committed_text.strip()} {' '.join(trimmed)}".strip()


@dataclass
class CommittedSegment:
    sequence_number: int
    text: str
    language: str | None
    duration_sec: float
    inference_ms: float


@dataclass
class StreamMetrics:
    vad_processing_ms: float = 0.0
    first_partial_latency_ms: float | None = None
    last_final_latency_ms: float | None = None
    total_audio_sec: float = 0.0
    utterances_committed: int = 0


@dataclass
class StreamEvent:
    type: str  # partial | final | speech_start
    sequence_number: int
    text: str
    full_text: str
    language: str | None = None
    duration_sec: float = 0.0
    inference_ms: float = 0.0


@dataclass
class StreamingSessionConfig:
    model_id: str = "small"
    language: str = "auto"
    custom_vocabulary: list[str] = field(default_factory=list)
    vad_threshold: float = 0.5
    silence_ms: int = 750
    partial_interval_ms: int = 1100
    min_partial_audio_ms: int = 900


class StreamingSTTOrchestrator:
    """Turns continuous 16 kHz PCM into ordered PARTIAL and committed FINAL transcripts.

    Uses Silero VAD v6 ONNX to avoid running Whisper on silence, and tracks sequence
    numbers + boundary overlap deduplication so committed words never duplicate.
    """

    def __init__(self, engine: STTEngineAdapter, config: StreamingSessionConfig) -> None:
        self.engine = engine
        self.config = config
        self.vad = StreamingSileroVAD(
            VadConfig(
                threshold=config.vad_threshold,
                neg_threshold=max(0.1, config.vad_threshold - 0.15),
                min_silence_ms=config.silence_ms,
            )
        )
        self.sequence_number = 1
        self.committed_segments: list[CommittedSegment] = []
        self.committed_text = ""
        self.current_partial = ""
        self.metrics = StreamMetrics()

        self._session_started_at = time.monotonic()
        self._utterance_started_at: float | None = None
        self._last_partial_at = 0.0

    def reset(self) -> None:
        self.vad.reset()
        self.sequence_number = 1
        self.committed_segments.clear()
        self.committed_text = ""
        self.current_partial = ""
        self.metrics = StreamMetrics()
        self._session_started_at = time.monotonic()
        self._utterance_started_at = None
        self._last_partial_at = 0.0

    def _commit_utterance(self, audio_pcm: np.ndarray) -> StreamEvent | None:
        if audio_pcm.size < 1600:  # <100 ms
            return None
        res = self.engine.transcribe_audio(
            audio_pcm,
            model_id=self.config.model_id,
            language=self.config.language,
            custom_vocabulary=self.config.custom_vocabulary,
            vad_filter=False,  # already gated by StreamingSileroVAD
        )
        raw_text = res.text.strip()
        self.current_partial = ""
        self._utterance_started_at = None
        self.metrics.last_final_latency_ms = res.inference_ms

        if not raw_text:
            return None

        merged = merge_without_duplicate(self.committed_text, raw_text)
        # Skip pure duplicate utterance
        if merged == self.committed_text:
            return None

        seq = self.sequence_number
        self.sequence_number += 1
        self.committed_text = merged
        self.committed_segments.append(
            CommittedSegment(
                sequence_number=seq,
                text=raw_text,
                language=res.language,
                duration_sec=res.duration_sec,
                inference_ms=res.inference_ms,
            )
        )
        self.metrics.utterances_committed += 1
        return StreamEvent(
            type="final",
            sequence_number=seq,
            text=raw_text,
            full_text=self.committed_text,
            language=res.language,
            duration_sec=res.duration_sec,
            inference_ms=res.inference_ms,
        )

    def _maybe_emit_partial(self) -> StreamEvent | None:
        if not self.vad.is_speaking:
            return None
        now = time.monotonic()
        if (now - self._last_partial_at) * 1000.0 < self.config.partial_interval_ms:
            return None
        active = self.vad.get_active_audio()
        if (active.size / 16.0) < self.config.min_partial_audio_ms:
            return None

        # Limit partial window to trailing 5.5s for snappy live previews on CPU
        window = active[-88000:] if active.size > 88000 else active
        try:
            res = self.engine.transcribe_audio(
                window,
                model_id=self.config.model_id,
                language=self.config.language,
                custom_vocabulary=self.config.custom_vocabulary,
                vad_filter=False,
                is_partial=True,
            )
        finally:
            # Update cooldown *after* inference finishes so CPU transcription never backlogs.
            self._last_partial_at = time.monotonic()
        text = res.text.strip()
        if not text:
            return None
        self.current_partial = text
        if self.metrics.first_partial_latency_ms is None and self._utterance_started_at is not None:
            self.metrics.first_partial_latency_ms = round((time.monotonic() - self._utterance_started_at) * 1000, 1)

        preview_full = merge_without_duplicate(self.committed_text, text)
        return StreamEvent(
            type="partial",
            sequence_number=self.sequence_number,
            text=text,
            full_text=preview_full,
            language=res.language,
            duration_sec=res.duration_sec,
            inference_ms=res.inference_ms,
        )

    def process_chunk(self, pcm_16k: np.ndarray, *, emit_partials: bool = True) -> list[StreamEvent]:
        if pcm_16k.size == 0:
            return []
        self.metrics.total_audio_sec = round(self.metrics.total_audio_sec + (pcm_16k.size / 16000.0), 3)

        t_vad = time.perf_counter()
        vad_events = self.vad.push_audio(pcm_16k)
        self.metrics.vad_processing_ms = round(
            self.metrics.vad_processing_ms + (time.perf_counter() - t_vad) * 1000.0, 2
        )

        out: list[StreamEvent] = []
        for ev in vad_events:
            if ev.speech_started and self._utterance_started_at is None:
                self._utterance_started_at = time.monotonic()
                self._last_partial_at = time.monotonic()
                out.append(
                    StreamEvent(
                        type="speech_start",
                        sequence_number=self.sequence_number,
                        text="",
                        full_text=self.committed_text,
                    )
                )
            if ev.completed_utterance is not None:
                final_ev = self._commit_utterance(ev.completed_utterance)
                if final_ev is not None:
                    out.append(final_ev)

        if emit_partials and not any(e.type == "final" for e in out):
            partial_ev = self._maybe_emit_partial()
            if partial_ev is not None:
                out.append(partial_ev)
        return out

    def finalize(self) -> list[StreamEvent]:
        trailing = self.vad.flush()
        if trailing is None:
            self.current_partial = ""
            return []
        ev = self._commit_utterance(trailing)
        return [ev] if ev is not None else []
