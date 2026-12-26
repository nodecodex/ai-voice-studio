"""Careful script preprocessing for Hindi, English, and Hinglish narration.

Rules enforced from PRD Section 6:
- Preserve original script.
- Never translate user text automatically.
- Do not silently alter names, numbers, technical terms, or abbreviations.
- Offer optional Roman Hindi transliteration with an explicit previewable diff/note.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

# High-frequency everyday Roman Hindi words (strictly lowercase exact matches, avoiding English collisions).
# Intentionally conservative so names, technical words, acronyms, and English words remain untouched.
_ROMAN_HINDI_MAP: dict[str, str] = {
    "namaste": "नमस्ते",
    "namaskar": "नमस्कार",
    "aap": "आप",
    "aapka": "आपका",
    "aapki": "आपकी",
    "aapke": "आपके",
    "main": "मैं",
    "hum": "हम",
    "humein": "हमें",
    "hamara": "हमारा",
    "hamari": "हमारी",
    "mera": "मेरा",
    "meri": "मेरी",
    "mere": "मेरे",
    "yeh": "यह",
    "woh": "वह",
    "kya": "क्या",
    "kyun": "क्यों",
    "kaise": "कैसे",
    "kab": "कब",
    "kahan": "कहाँ",
    "nahi": "नहीं",
    "nahin": "नहीं",
    "haan": "हाँ",
    "bahut": "बहुत",
    "accha": "अच्छा",
    "achha": "अच्छा",
    "achhi": "अच्छी",
    "bhi": "भी",
    "hai": "है",
    "hain": "हैं",
    "tha": "था",
    "thi": "थी",
    "the": "थे",
    "aur": "और",
    "lekin": "लेकिन",
    "magar": "मगर",
    "kyunki": "क्योंकि",
    "agar": "अगर",
    "toh": "तो",
    "par": "पर",
    "mein": "में",
    "ka": "का",
    "ki": "की",
    "ke": "के",
    "ko": "को",
    "se": "से",
    "ne": "ने",
    "karta": "करता",
    "karti": "करती",
    "karte": "करते",
    "karna": "करना",
    "karne": "करने",
    "karo": "करो",
    "karein": "करें",
    "hoga": "होगा",
    "hogi": "होगी",
    "honge": "होंगे",
    "hona": "होना",
    "raha": "रहा",
    "rahi": "रही",
    "rahe": "रहे",
    "gaya": "गया",
    "gayi": "गई",
    "gaye": "गये",
    "chahiye": "चाहिए",
    "doston": "दोस्तों",
    "dost": "दोस्त",
    "aaj": "आज",
    "kal": "कल",
    "abhi": "अभी",
    "jab": "जब",
    "tab": "तब",
    "sab": "सब",
    "sabhi": "सभी",
    "kuch": "कुछ",
    "sirf": "सिर्फ",
    "swagat": "स्वागत",
    "shukriya": "शुक्रिया",
    "dhanyavaad": "धन्यवाद",
    "dhanyavad": "धन्यवाद",
    "baat": "बात",
    "kaam": "काम",
    "samay": "समय",
    "zindagi": "ज़िंदगी",
    "duniya": "दुनिया",
    "samajh": "समझ",
    "dekho": "देखो",
    "dekhein": "देखें",
    "suno": "सुनो",
    "batao": "बताओ",
    "batate": "बताते",
    "shuru": "शुरू",
    "khatam": "खत्म",
}

_DEVANAGARI_RE = re.compile(r"[\u0900-\u097F]")
_LATIN_RE = re.compile(r"[A-Za-z]")
_WORD_RE = re.compile(r"[\u0900-\u097FA-Za-z0-9']+")
_WHITESPACE_RE = re.compile(r"[ \t\f\v]+")
_MULTI_NEWLINE_RE = re.compile(r"\n{3,}")
_TOKEN_SPLIT_RE = re.compile(r"(\s+|[,.;:!?।॥()\[\]{}\"'“”‘’—–-]+)")
_HINDI_COMMON_LATIN = set(_ROMAN_HINDI_MAP.keys()) | {"bhai", "yaar", "matlab", "bilkul", "zaroor", "thoda", "zyada"}


@dataclass
class TextSegment:
    text: str
    script: str  # devanagari | latin | mixed | numeric | punctuation
    detected_language: str  # hi | en | hinglish | neutral


@dataclass
class PreprocessedScript:
    original_text: str
    normalized_text: str
    language: str
    char_count: int
    word_count: int
    estimated_duration_sec: float
    transliteration_applied: bool
    transliteration_note: str | None
    segments: list[TextSegment] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)


def detect_script_kind(text: str) -> str:
    has_dev = bool(_DEVANAGARI_RE.search(text))
    has_lat = bool(_LATIN_RE.search(text))
    if has_dev and has_lat:
        return "mixed"
    if has_dev:
        return "devanagari"
    if has_lat:
        return "latin"
    if any(ch.isdigit() for ch in text):
        return "numeric"
    return "punctuation"


def detect_segment_language(text: str, default_language: str) -> str:
    kind = detect_script_kind(text)
    if kind == "devanagari":
        return "hi"
    if kind == "mixed":
        return "hinglish"
    if kind == "latin":
        words = [w.lower() for w in _WORD_RE.findall(text)]
        if words and sum(1 for w in words if w in _HINDI_COMMON_LATIN) >= max(1, len(words) // 3):
            return "hinglish"
        return "en"
    return "neutral"


def _apply_conservative_transliteration(text: str) -> tuple[str, int]:
    """Transliterate exact lowercase/titlecase common Roman Hindi words only.

    Leaves ALL-CAPS acronyms (API, AI, PDF), digits, emails/URLs, and unknown proper nouns unchanged.
    """
    replacements = 0
    parts = _TOKEN_SPLIT_RE.split(text)
    out: list[str] = []
    for part in parts:
        if not part:
            continue
        # Preserve acronyms, mixed alphanumeric technical terms, URLs, and capitalized middle-sentence names
        if any(ch.isdigit() for ch in part) or "@" in part or "/" in part:
            out.append(part)
            continue
        if len(part) >= 2 and part.isupper():
            out.append(part)
            continue
        # Only transliterate pure ASCII alphabetic tokens matching our conservative table
        if part.isascii() and part.isalpha():
            mapped = _ROMAN_HINDI_MAP.get(part.lower())
            if mapped and (part.islower() or part.istitle()):
                # Skip ambiguous English word "the" when surrounded by clearly English words
                if part.lower() == "the":
                    out.append(part)
                    continue
                out.append(mapped)
                replacements += 1
                continue
        out.append(part)
    return "".join(out), replacements


def _normalize_whitespace(text: str) -> str:
    # Normalize CRLF/CR to LF and collapse repeated spaces while preserving paragraph breaks.
    text = text.replace("\r\n", "\n").replace("\r", "\n")
    lines = [_WHITESPACE_RE.sub(" ", line).strip() for line in text.split("\n")]
    normalized = "\n".join(lines)
    normalized = _MULTI_NEWLINE_RE.sub("\n\n", normalized).strip()
    return normalized


def _build_segments(text: str, default_language: str) -> list[TextSegment]:
    if not text:
        return []
    segments: list[TextSegment] = []
    raw_chunks = re.split(r"(\n+)", text)
    for chunk in raw_chunks:
        if not chunk or chunk.isspace():
            continue
        # Group consecutive words by script family for cleaner language-aware previews
        tokens = chunk.split()
        if not tokens:
            continue
        buf: list[str] = [tokens[0]]
        cur_kind = detect_script_kind(tokens[0])
        for tok in tokens[1:]:
            tok_kind = detect_script_kind(tok)
            # Attach punctuation/numbers to current segment so previews stay readable
            if tok_kind in {"punctuation", "numeric"} or tok_kind == cur_kind:
                buf.append(tok)
            else:
                seg_text = " ".join(buf)
                segments.append(
                    TextSegment(
                        text=seg_text,
                        script=cur_kind,
                        detected_language=detect_segment_language(seg_text, default_language),
                    )
                )
                buf = [tok]
                cur_kind = tok_kind
        seg_text = " ".join(buf)
        segments.append(
            TextSegment(
                text=seg_text,
                script=cur_kind,
                detected_language=detect_segment_language(seg_text, default_language),
            )
        )
    return segments


def estimate_duration_seconds(word_count: int, language: str, speed: float = 1.0) -> float:
    wpm_by_lang = {"hi": 135.0, "en": 150.0, "hinglish": 142.0}
    base_wpm = wpm_by_lang.get(language, 142.0)
    effective_wpm = max(60.0, base_wpm * max(0.5, min(2.0, speed)))
    if word_count <= 0:
        return 0.0
    return round((word_count / effective_wpm) * 60.0, 2)


def preprocess_script(
    text: str,
    *,
    language: str = "hi",
    transliterate_roman_hindi: bool = False,
    speed: float = 1.0,
) -> PreprocessedScript:
    """Normalize whitespace, analyze Hindi/English/Hinglish segments, and optionally transliterate."""
    normalized = _normalize_whitespace(text)
    warnings: list[str] = []
    translit_applied = False
    translit_note: str | None = None

    if transliterate_roman_hindi:
        converted, count = _apply_conservative_transliteration(normalized)
        normalized = converted
        translit_applied = count > 0
        translit_note = (
            f"Conservative Roman Hindi transliteration replaced {count} common word(s). "
            "Names, acronyms, numbers, and technical terms were preserved untouched."
        )
        if count == 0:
            warnings.append("Transliteration was requested, but no conservative Roman Hindi words matched.")

    segments = _build_segments(normalized, language)
    word_count = len(_WORD_RE.findall(normalized))
    char_count = len(normalized)
    est_sec = estimate_duration_seconds(word_count, language, speed)

    has_latin = any(seg.script == "latin" for seg in segments)
    has_dev = any(seg.script == "devanagari" for seg in segments)
    if language == "hi" and has_latin and not transliterate_roman_hindi:
        warnings.append(
            "Hindi mode detected Latin/English text. Original text is preserved; switch to 'Hinglish' or enable "
            "optional transliteration preview if Roman Hindi words need Devanagari conversion."
        )
    if language == "hinglish" and has_latin and has_dev:
        warnings.append(
            "Mixed Devanagari + Latin Hinglish script detected. Review segment preview before generation."
        )
    elif language == "hinglish" and has_latin and not has_dev and not transliterate_roman_hindi:
        warnings.append(
            "Pure Roman Hinglish detected. Some TTS engines pronounce Hindi words better in Devanagari; "
            "try the optional transliteration preview without losing names or technical words."
        )

    return PreprocessedScript(
        original_text=text,
        normalized_text=normalized,
        language=language,
        char_count=char_count,
        word_count=word_count,
        estimated_duration_sec=est_sec,
        transliteration_applied=translit_applied,
        transliteration_note=translit_note,
        segments=segments,
        warnings=warnings,
    )
