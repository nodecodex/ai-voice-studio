"""Intelligent sentence- and paragraph-boundary preserving chunker for long scripts."""

from __future__ import annotations

import re
from dataclasses import dataclass

from app.services.text_preprocessor import detect_segment_language, estimate_duration_seconds

_ABBREVIATIONS = {"mr.", "mrs.", "ms.", "dr.", "prof.", "st.", "vs.", "etc.", "e.g.", "i.e.", "sr.", "jr."}
_SENTENCE_END_CHARS = set(".!?।॥")
_WORD_RE = re.compile(r"[\u0900-\u097FA-Za-z0-9']+")


@dataclass
class TextChunk:
    sequence_number: int
    text: str
    char_count: int
    word_count: int
    detected_language: str
    estimated_duration_sec: float


def split_into_sentences(paragraph: str) -> list[str]:
    """Split a paragraph into sentences respecting Hindi danda (।/॥), English punctuation, and abbreviations."""
    text = paragraph.strip()
    if not text:
        return []

    sentences: list[str] = []
    start = 0
    n = len(text)
    i = 0
    while i < n:
        ch = text[i]
        if ch in _SENTENCE_END_CHARS:
            # Handle decimal numbers like 3.14
            if ch == "." and i > 0 and i + 1 < n and text[i - 1].isdigit() and text[i + 1].isdigit():
                i += 1
                continue
            # Consume consecutive terminators (e.g., "...", "?!", "॥")
            j = i + 1
            while j < n and (text[j] in _SENTENCE_END_CHARS or text[j] in "\"'”’)]}"):
                j += 1

            candidate = text[start:j].strip()
            last_word = candidate.split()[-1].lower().rstrip("\"'”’)]}") if candidate.split() else ""
            if ch == "." and last_word in _ABBREVIATIONS:
                i = j
                continue

            if j == n or text[j].isspace():
                if candidate:
                    sentences.append(candidate)
                while j < n and text[j].isspace():
                    j += 1
                start = j
                i = j
                continue
        i += 1

    remainder = text[start:].strip()
    if remainder:
        sentences.append(remainder)
    return sentences


def _split_oversized_sentence(sentence: str, max_chars: int) -> list[str]:
    """Split a single sentence longer than max_chars at natural clauses or word boundaries."""
    if len(sentence) <= max_chars:
        return [sentence]

    pieces: list[str] = []
    remaining = sentence.strip()
    while len(remaining) > max_chars:
        window = remaining[:max_chars]
        # Prefer clause boundary (; , — :) past 40% of max_chars
        cut = -1
        for sep in ("; ", ", ", " — ", " - ", ": ", " "):
            idx = window.rfind(sep)
            if idx >= int(max_chars * 0.4):
                cut = idx + len(sep)
                break
        if cut == -1:
            # Absolute fallback: split at last space, or hard cut only for unbroken mega-tokens
            sp = window.rfind(" ")
            cut = sp + 1 if sp > 0 else max_chars
        chunk = remaining[:cut].strip()
        if chunk:
            pieces.append(chunk)
        remaining = remaining[cut:].strip()
    if remaining:
        pieces.append(remaining)
    return pieces


def chunk_script(
    text: str,
    *,
    max_chars: int = 280,
    language: str = "hi",
    speed: float = 1.0,
) -> list[TextChunk]:
    """Break a script into synthesis-safe chunks without losing text or breaking sentences unnecessarily."""
    cleaned = text.strip()
    if not cleaned:
        return []

    paragraphs = [p.strip() for p in re.split(r"\n\s*\n+", cleaned) if p.strip()]
    raw_chunks: list[str] = []

    for paragraph in paragraphs:
        # Preserve single line breaks within a paragraph as spaces for smoother narration
        flat_para = re.sub(r"\s*\n\s*", " ", paragraph).strip()
        sentences = split_into_sentences(flat_para)
        current = ""
        for sent in sentences:
            for piece in _split_oversized_sentence(sent, max_chars):
                if not current:
                    current = piece
                elif len(current) + 1 + len(piece) <= max_chars:
                    current = f"{current} {piece}"
                else:
                    raw_chunks.append(current)
                    current = piece
        if current:
            raw_chunks.append(current)

    chunks: list[TextChunk] = []
    for idx, chunk_text in enumerate(raw_chunks, start=1):
        word_count = len(_WORD_RE.findall(chunk_text))
        det_lang = detect_segment_language(chunk_text, language)
        chunks.append(
            TextChunk(
                sequence_number=idx,
                text=chunk_text,
                char_count=len(chunk_text),
                word_count=word_count,
                detected_language=det_lang,
                estimated_duration_sec=estimate_duration_seconds(word_count, det_lang if det_lang != "neutral" else language, speed),
            )
        )
    return chunks
