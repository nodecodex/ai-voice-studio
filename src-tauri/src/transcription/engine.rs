use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum SttLanguage {
    #[default]
    Auto,
    Hi,
    En,
    Hinglish,
}

impl SttLanguage {
    pub fn as_api_str(self) -> &'static str {
        match self {
            Self::Auto => "auto",
            Self::Hi => "hi",
            Self::En => "en",
            Self::Hinglish => "hinglish",
        }
    }
}

#[derive(Debug, Clone)]
pub struct SttRequest {
    pub wav_bytes: Vec<u8>,
    pub sample_rate: u32,
    pub model_id: String,
    pub language: SttLanguage,
    pub custom_vocabulary: Vec<String>,
    pub vad_filter: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SttResult {
    pub text: String,
    pub language: Option<String>,
    pub language_probability: Option<f32>,
    pub duration_sec: f32,
    pub inference_ms: f64,
    pub model_id: String,
    pub engine_id: String,
    pub device_used: Option<String>,
}

/// Abstract local speech-to-text engine contract (faster-whisper sidecar & whisper.cpp).
pub trait SttEngine: Send + Sync {
    fn id(&self) -> &'static str;
    fn display_name(&self) -> &'static str;
    fn is_available(&self) -> bool;
    fn availability_note(&self) -> String;
    fn transcribe(&self, req: &SttRequest) -> Result<SttResult, String>;
}

/// Encodes mono f32 PCM samples in [-1.0, 1.0] into an in-memory 16-bit RIFF/WAV buffer
/// (zero temporary disk writes for real-time streaming inference).
pub fn encode_wav_pcm16(samples: &[f32], sample_rate: u32) -> Vec<u8> {
    let data_len = (samples.len().saturating_mul(2)) as u32;
    let riff_len = 36u32.saturating_add(data_len);
    let byte_rate = sample_rate.saturating_mul(2);
    let mut out = Vec::with_capacity(44 + data_len as usize);
    out.extend_from_slice(b"RIFF");
    out.extend_from_slice(&riff_len.to_le_bytes());
    out.extend_from_slice(b"WAVE");
    out.extend_from_slice(b"fmt ");
    out.extend_from_slice(&16u32.to_le_bytes()); // PCM chunk size
    out.extend_from_slice(&1u16.to_le_bytes()); // PCM format
    out.extend_from_slice(&1u16.to_le_bytes()); // mono
    out.extend_from_slice(&sample_rate.to_le_bytes());
    out.extend_from_slice(&byte_rate.to_le_bytes());
    out.extend_from_slice(&2u16.to_le_bytes()); // block align
    out.extend_from_slice(&16u16.to_le_bytes()); // bits per sample
    out.extend_from_slice(b"data");
    out.extend_from_slice(&data_len.to_le_bytes());
    for &s in samples {
        let clamped = if s.is_finite() { s.clamp(-1.0, 1.0) } else { 0.0 };
        let pcm = (clamped * 32767.0).round() as i16;
        out.extend_from_slice(&pcm.to_le_bytes());
    }
    out
}

fn normalize_word(word: &str) -> String {
    word.chars()
        .filter(|c| c.is_ascii_alphanumeric() || ('\u{0900}'..='\u{097F}').contains(c))
        .flat_map(|c| c.to_lowercase())
        .collect()
}

/// Appends a finalized transcript segment while suppressing up to 8-word boundary overlaps
/// (supports English, Devanagari Hindi, and mixed Hinglish without repeating words).
pub fn merge_without_duplicate(committed: &str, incoming: &str) -> String {
    let inc = incoming.trim();
    let base = committed.trim();
    if inc.is_empty() {
        return base.to_string();
    }
    if base.is_empty() {
        return inc.to_string();
    }

    let prev_words: Vec<&str> = base.split_whitespace().collect();
    let next_words: Vec<&str> = inc.split_whitespace().collect();
    let max_overlap = prev_words.len().min(next_words.len()).min(8);

    let mut overlap = 0usize;
    for k in (1..=max_overlap).rev() {
        let tail: Vec<String> = prev_words[prev_words.len() - k..]
            .iter()
            .map(|w| normalize_word(w))
            .collect();
        let head: Vec<String> = next_words[..k]
            .iter()
            .map(|w| normalize_word(w))
            .collect();
        if tail == head && tail.iter().any(|s| !s.is_empty()) {
            overlap = k;
            break;
        }
    }

    let remaining = &next_words[overlap..];
    if remaining.is_empty() {
        base.to_string()
    } else {
        format!("{base} {}", remaining.join(" "))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_valid_pcm16_wav_header() {
        let samples = vec![0.0_f32, 0.5, -0.5, 1.0, -1.0];
        let wav = encode_wav_pcm16(&samples, 16_000);
        assert_eq!(&wav[0..4], b"RIFF");
        assert_eq!(&wav[8..12], b"WAVE");
        assert_eq!(&wav[12..16], b"fmt ");
        assert_eq!(&wav[36..40], b"data");
        assert_eq!(wav.len(), 44 + samples.len() * 2);
        let sr = u32::from_le_bytes([wav[24], wav[25], wav[26], wav[27]]);
        assert_eq!(sr, 16_000);
        let data_len = u32::from_le_bytes([wav[40], wav[41], wav[42], wav[43]]);
        assert_eq!(data_len, 10);
    }

    #[test]
    fn suppresses_english_and_hinglish_boundary_overlaps() {
        assert_eq!(
            merge_without_duplicate("Hello world from", "from AI Voice Studio."),
            "Hello world from AI Voice Studio."
        );
        assert_eq!(
            merge_without_duplicate("Hello world.", "hello world"),
            "Hello world."
        );
        assert_eq!(
            merge_without_duplicate("नमस्ते दोस्तों आज", "आज हम Rust test करेंगे"),
            "नमस्ते दोस्तों आज हम Rust test करेंगे"
        );
        assert_eq!(
            merge_without_duplicate("Yaar mujhe ek app", "banani hai with Next.js"),
            "Yaar mujhe ek app banani hai with Next.js"
        );
    }
}
