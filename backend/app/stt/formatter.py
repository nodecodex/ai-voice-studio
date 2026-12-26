"""Optional local rule-based text enhancement for raw STT transcripts.

Design rules (PRD Section 7):
- OFF by default so dictation remains fast.
- Never changes original meaning or hallucinates missing words.
- Preserves technical terminology and custom dictionary casing.
- Always keeps raw_text separate from enhanced_text.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_MULTI_SPACE_RE = re.compile(r"[ \t]+")
_SPACE_BEFORE_PUNCT_RE = re.compile(r"\s+([,.;:!?।])")
_DUP_WORD_RE = re.compile(r"\b([\u0900-\u097FA-Za-z]+)(?:\s+\1\b)+", re.IGNORECASE)

_ENGLISH_FILLERS = [
    r"\b(?:um+|uh+|erm+|hmm+|ah+)\b[, ]*",
    r"\byou know\b[, ]*",
    r"\bso basically\b[, ]*",
]
_HINGLISH_FILLERS = [
    r"\bmatlab\b(?:\s+ki)?[, ]*",
    r"\bमतलब(?:\s+कि)?[, ]*",
]

_GRAMMAR_FIXES: list[tuple[re.Pattern[str], str]] = [
    (re.compile(r"\bi\b"), "I"),
    (re.compile(r"\bim\b", re.IGNORECASE), "I'm"),
    (re.compile(r"\bdont\b", re.IGNORECASE), "don't"),
    (re.compile(r"\bcant\b", re.IGNORECASE), "can't"),
    (re.compile(r"\bwont\b", re.IGNORECASE), "won't"),
    (re.compile(r"\breal time\b", re.IGNORECASE), "real-time"),
    (re.compile(r"\bspeech to text\b", re.IGNORECASE), "speech-to-text"),
    (re.compile(r"\btext to speech\b", re.IGNORECASE), "text-to-speech"),
]

_LIST_MARKERS_RE = re.compile(
    r"\b(?:first|firstly|point one|number one|second|secondly|point two|number two|third|thirdly|point three|number three|fourth|finally)\b[: ,]*",
    re.IGNORECASE,
)


@dataclass
class FormatOptions:
    add_punctuation: bool = True
    remove_fillers: bool = False
    grammar_cleanup: bool = False
    format_paragraphs: bool = False
    format_lists: bool = False
    custom_vocabulary: list[str] | None = None


@dataclass
class FormatResult:
    raw_text: str
    enhanced_text: str
    applied_steps: list[str]


def _restore_custom_terms(text: str, vocab: list[str] | None) -> str:
    if not vocab:
        return text
    out = text
    for term in vocab:
        clean = term.strip()
        if len(clean) < 2:
            continue
        pattern = re.compile(rf"(?<!\w){re.escape(clean)}(?!\w)", re.IGNORECASE)
        out = pattern.sub(clean, out)
    return out


def _capitalize_sentences(text: str) -> str:
    def _cap(match: re.Match[str]) -> str:
        return match.group(1) + match.group(2).upper()

    return re.sub(r"(^|[.!?।]\s+)([a-z])", _cap, text)


def _format_spoken_list(text: str) -> tuple[str, bool]:
    matches = list(_LIST_MARKERS_RE.finditer(text))
    if len(matches) < 2:
        return text, False
    prefix = text[: matches[0].start()].strip().rstrip(",;:")
    items: list[str] = []
    for i, m in enumerate(matches):
        end = matches[i + 1].start() if i + 1 < len(matches) else len(text)
        body = text[m.end() : end].strip(" ,;.")
        if body:
            items.append(f"- {body[0].upper() + body[1:] if body[0].isascii() else body}")
    if len(items) < 2:
        return text, False
    out = (prefix + ":\n" if prefix else "") + "\n".join(items)
    return out, True


def enhance_transcript(raw_text: str, options: FormatOptions) -> FormatResult:
    """Apply requested conservative cleanup steps while keeping raw_text untouched."""
    text = raw_text.strip()
    if not text:
        return FormatResult(raw_text=raw_text, enhanced_text="", applied_steps=[])

    steps: list[str] = []

    if options.remove_fillers:
        before = text
        for pat in _ENGLISH_FILLERS + _HINGLISH_FILLERS:
            text = re.sub(pat, " ", text, flags=re.IGNORECASE)
        text = _DUP_WORD_RE.sub(r"\1", text)
        text = _MULTI_SPACE_RE.sub(" ", text).strip()
        if text != before:
            steps.append("remove_fillers")

    if options.grammar_cleanup:
        before = text
        for pat, repl in _GRAMMAR_FIXES:
            text = pat.sub(repl, text)
        if text != before:
            steps.append("grammar_cleanup")

    if options.format_lists:
        converted, changed = _format_spoken_list(text)
        if changed:
            text = converted
            steps.append("format_lists")

    if options.add_punctuation:
        text = _SPACE_BEFORE_PUNCT_RE.sub(r"\1", text)
        text = _MULTI_SPACE_RE.sub(" ", text).strip()
        text = _capitalize_sentences(text)
        if text and text[-1] not in ".!?।॥":
            # Use Hindi danda if sentence is predominantly Devanagari
            dev_count = len(_DEVANAGARI_RE.findall(text))
            lat_count = len(re.findall(r"[A-Za-z]", text))
            text += "।" if dev_count > lat_count else "."
        steps.append("add_punctuation")

    if options.format_paragraphs and "\n" not in text:
        sentences = re.split(r"(?<=[.!?।])\s+", text)
        if len(sentences) >= 4:
            grouped = [" ".join(sentences[i : i + 2]) for i in range(0, len(sentences), 2)]
            text = "\n\n".join(grouped)
            steps.append("format_paragraphs")

    if options.custom_vocabulary:
        text = _restore_custom_terms(text, options.custom_vocabulary)
        steps.append("custom_vocabulary")

    return FormatResult(raw_text=raw_text, enhanced_text=text.strip(), applied_steps=steps)
