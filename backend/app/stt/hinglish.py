"""Deterministic Devanagari-to-Roman Hinglish transliteration with schwa deletion.

Runs 100% locally with zero external dependencies or API calls.
Preserves all Latin/English words, technical terms, numbers, and punctuation untouched.
"""

from __future__ import annotations

import re

_DEVANAGARI_RUN_RE = re.compile(r"[\u0900-\u097F]+")

# High-frequency everyday Hindi words with natural WhatsApp/Roman Hinglish spellings.
_COMMON_HINGLISH_WORDS: dict[str, str] = {
    "मैं": "main",
    "में": "mein",
    "मे": "me",
    "हूँ": "hoon",
    "हूं": "hoon",
    "हो": "ho",
    "है": "hai",
    "हैं": "hain",
    "था": "tha",
    "थी": "thi",
    "थे": "the",
    "थीं": "thin",
    "नहीं": "nahi",
    "नही": "nahi",
    "हाँ": "haan",
    "हां": "haan",
    "हा": "haan",
    "क्या": "kya",
    "क्यों": "kyun",
    "कैसे": "kaise",
    "कब": "kab",
    "कहाँ": "kahan",
    "कहां": "kahan",
    "कौन": "kaun",
    "किसको": "kisko",
    "किसका": "kiska",
    "किसकी": "kiski",
    "किसे": "kise",
    "यह": "yeh",
    "ये": "ye",
    "वह": "woh",
    "वो": "wo",
    "इस": "is",
    "इसको": "isko",
    "इसमें": "isme",
    "इसका": "iska",
    "इसकी": "iski",
    "इसके": "iske",
    "उस": "us",
    "उसको": "usko",
    "उसमें": "usme",
    "उसका": "uska",
    "उसकी": "uski",
    "उसके": "uske",
    "हम": "hum",
    "हमें": "humein",
    "हमारा": "hamara",
    "हमारी": "hamari",
    "हमारे": "hamare",
    "तुम": "tum",
    "तुम्हें": "tumhein",
    "तुम्हारा": "tumhara",
    "आप": "aap",
    "आपको": "aapko",
    "आपका": "aapka",
    "आपकी": "aapki",
    "आपके": "aapke",
    "मेरा": "mera",
    "मेरी": "meri",
    "मेरे": "mere",
    "मुझे": "mujhe",
    "मुझको": "mujhko",
    "और": "aur",
    "या": "ya",
    "पर": "par",
    "तो": "to",
    "ही": "hi",
    "भी": "bhi",
    "से": "se",
    "ने": "ne",
    "को": "ko",
    "का": "ka",
    "की": "ki",
    "के": "ke",
    "तक": "tak",
    "जब": "jab",
    "तब": "tab",
    "अब": "ab",
    "अभी": "abhi",
    "अगर": "agar",
    "मगर": "magar",
    "लेकिन": "lekin",
    "क्योंकि": "kyunki",
    "कि": "ki",
    "कर": "kar",
    "करना": "karna",
    "करने": "karne",
    "करनी": "karni",
    "करता": "karta",
    "करती": "karti",
    "करते": "karte",
    "करो": "karo",
    "करें": "karein",
    "रहा": "raha",
    "रही": "rahi",
    "रहे": "rahe",
    "गया": "gaya",
    "गयी": "gayi",
    "गई": "gayi",
    "गये": "gaye",
    "गए": "gaye",
    "होगा": "hoga",
    "होगी": "hogi",
    "होंगे": "honge",
    "होना": "hona",
    "होता": "hota",
    "होती": "hoti",
    "होते": "hote",
    "बोल": "bol",
    "बोलना": "bolna",
    "बोलता": "bolta",
    "बोलती": "bolti",
    "बोलते": "bolte",
    "लिख": "likh",
    "लिखना": "likhna",
    "लिखा": "likha",
    "सकता": "sakta",
    "सकती": "sakti",
    "सकते": "sakte",
    "चाहिए": "chahiye",
    "सही": "sahi",
    "गलत": "galat",
    "अच्छा": "achha",
    "अच्छी": "achhi",
    "अच्छे": "achhe",
    "बहुत": "bahut",
    "थोड़ा": "thoda",
    "ज्यादा": "zyada",
    "ज़्यादा": "zyada",
    "कुछ": "kuch",
    "सब": "sab",
    "सभी": "sabhi",
    "सिर्फ": "sirf",
    "सिर्फ़": "sirf",
    "आज": "aaj",
    "कल": "kal",
    "बात": "baat",
    "बारे": "baare",
    "काम": "kaam",
    "नाम": "naam",
    "समय": "samay",
    "समझ": "samajh",
    "देखो": "dekho",
    "सुनो": "suno",
    "बताओ": "batao",
    "शुरू": "shuru",
    "खत्म": "khatam",
    "नमस्ते": "namaste",
    "नमस्कार": "namaskar",
    "नमस्ती": "namaste",
    "दोस्त": "dost",
    "दोस्तो": "dosto",
    "दोस्तों": "doston",
    "स्वागत": "swagat",
    "शुक्रिया": "shukriya",
    "धन्यवाद": "dhanyavaad",
    "बिल्कुल": "bilkul",
    "ज़रूर": "zaroor",
    "जरूर": "zaroor",
    "मतलब": "matlab",
    "भाई": "bhai",
    "यार": "yaar",
    "हिंदी": "hindi",
    "हिन्दी": "hindi",
    "इंग्लिश": "english",
    "हिंग्लिश": "hinglish",
    "बंग्लिश": "hinglish",
    "वॉइस": "voice",
    "टेक्स्ट": "text",
    "टाइप": "type",
    "एप्लीकेशन": "application",
    "एप्लिकेशन": "application",
    "कंप्यूटर": "computer",
    "ऑफलाइन": "offline",
    "पायथन": "python",
    "कहानी": "kahani",
    "दिलचस्प": "dilchasp",
    "दुनिया": "duniya",
    "देना": "dena",
    "देता": "deta",
    "देते": "dete",
    "लेना": "lena",
    "वाला": "wala",
    "वाली": "wali",
    "वाले": "wale",
    "साथ": "saath",
    "बिना": "bina",
    "तरह": "tarah",
    "पूरी": "poori",
    "पूरा": "poora",
    "क्योंकि": "kyunki",
    "जबकि": "jabki",
    "फिर": "phir",
    "अपने": "apne",
    "अपना": "apna",
    "अपनी": "apni",
    "आपसे": "aapse",
    "अभी": "abhi",
    "यहाँ": "yahan",
    "वहाँ": "wahan",
    "यही": "yahi",
    "वही": "wahi",
    "इसे": "ise",
    "उसे": "use",
    "जिसे": "jise",
    "जो": "jo",
    "जिस": "jis",
    "एक": "ek",
    "दो": "do",
    "तीन": "teen",
}

_INDEPENDENT_VOWELS: dict[str, str] = {
    "अ": "a",
    "आ": "aa",
    "इ": "i",
    "ई": "ee",
    "उ": "u",
    "ऊ": "oo",
    "ऋ": "ri",
    "ए": "e",
    "ऐ": "ai",
    "ओ": "o",
    "औ": "au",
    "ऑ": "o",
    "ॲ": "ae",
    "ऍ": "e",
}

_MATRAS: dict[str, str] = {
    "ा": "a",
    "ि": "i",
    "ी": "i",
    "ु": "u",
    "ू": "u",
    "ृ": "ri",
    "े": "e",
    "ै": "ai",
    "ो": "o",
    "ौ": "au",
    "ॉ": "o",
    "ॅ": "e",
}

_CONSONANTS: dict[str, str] = {
    "क": "k",
    "ख": "kh",
    "ग": "g",
    "घ": "gh",
    "ङ": "n",
    "च": "ch",
    "छ": "chh",
    "ज": "j",
    "झ": "jh",
    "ञ": "n",
    "ट": "t",
    "ठ": "th",
    "ड": "d",
    "ढ": "dh",
    "ण": "n",
    "त": "t",
    "थ": "th",
    "द": "d",
    "ध": "dh",
    "न": "n",
    "प": "p",
    "फ": "ph",
    "ब": "b",
    "भ": "bh",
    "म": "m",
    "य": "y",
    "र": "r",
    "ल": "l",
    "व": "v",
    "श": "sh",
    "ष": "sh",
    "स": "s",
    "ह": "h",
    "ळ": "l",
    "क़": "q",
    "ख़": "kh",
    "ग़": "gh",
    "ज़": "z",
    "ड़": "r",
    "ढ़": "rh",
    "फ़": "f",
}

_NUKTA_MAP: dict[str, str] = {
    "क": "q",
    "ख": "kh",
    "ग": "gh",
    "ज": "z",
    "ड": "r",
    "ढ": "rh",
    "फ": "f",
}

_VIRAMA = "्"
_NUKTA = "़"
_ANUSVARA = "ं"
_CHANDRABINDU = "ँ"
_VISARGA = "ः"
_DIGITS = str.maketrans("०१२३४५६७८९", "0123456789")


def _transliterate_word(word: str) -> str:
    if word in _COMMON_HINGLISH_WORDS:
        return _COMMON_HINGLISH_WORDS[word]

    chars = word.replace("।", ".").replace("॥", ".").translate(_DIGITS)
    n = len(chars)
    out: list[str] = []
    i = 0

    while i < n:
        ch = chars[i]
        if ch in _INDEPENDENT_VOWELS:
            out.append(_INDEPENDENT_VOWELS[ch])
            i += 1
            continue

        if ch in _CONSONANTS:
            base = _CONSONANTS[ch]
            if i + 1 < n and chars[i + 1] == _NUKTA:
                base = _NUKTA_MAP.get(ch, base)
                i += 1
            out.append(base)

            nxt = chars[i + 1] if i + 1 < n else ""
            if nxt == _VIRAMA:
                i += 2
                continue
            if nxt in _MATRAS:
                out.append(_MATRAS[nxt])
                i += 2
                continue
            # Schwa deletion: drop inherent 'a' at word end (e.g., नाम -> nam, बात -> bat)
            # and before a single final vowel-less consonant? Keep it simple and predictable.
            if i + 1 < n and chars[i + 1] in _CONSONANTS:
                out.append("a")
            elif i + 1 < n and chars[i + 1] in (_ANUSVARA, _CHANDRABINDU, _VISARGA):
                out.append("a")
            i += 1
            continue

        if ch in (_ANUSVARA, _CHANDRABINDU):
            nxt = chars[i + 1] if i + 1 < n else ""
            out.append("m" if nxt in ("प", "फ", "ब", "भ", "म") else "n")
            i += 1
            continue

        if ch == _VISARGA:
            out.append("h")
            i += 1
            continue

        if ch in _MATRAS:
            out.append(_MATRAS[ch])
            i += 1
            continue

        if ch == _VIRAMA or ch == _NUKTA:
            i += 1
            continue

        out.append(ch)
        i += 1

    return "".join(out)


def devanagari_to_hinglish(text: str) -> str:
    """Convert Devanagari runs inside text to natural Roman Hinglish, keeping English untouched."""
    if not text:
        return text
    replaced = text.replace("।", ".").replace("॥", ".")
    if not _DEVANAGARI_RUN_RE.search(replaced):
        return replaced
    return _DEVANAGARI_RUN_RE.sub(lambda m: _transliterate_word(m.group(0)), replaced)
