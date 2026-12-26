use crate::services::secrets::{get_provider_secret_internal, has_provider_secret};
use crate::sidecar::DEFAULT_BACKEND_URL;
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Serialize)]
pub struct TtsProviderOverview {
    pub active_provider: String,
    pub mode: String,
    pub elevenlabs_configured: bool,
    pub note: String,
}

#[derive(Debug, Clone, Deserialize)]
pub struct LocalTtsGeneratePayload {
    pub text: String,
    pub language: String,
    pub model_id: Option<String>,
    pub voice_id: String,
    pub style: String,
    pub speed: f32,
    pub output_format: String,
    pub silence_ms: Option<u32>,
}

#[derive(Debug, Clone, Deserialize)]
pub struct ElevenLabsGeneratePayload {
    pub text: String,
    pub voice_id: String,
    pub base_url: Option<String>,
    pub model_id: Option<String>,
    pub stability: Option<f32>,
    pub similarity_boost: Option<f32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct ElevenLabsAudioResult {
    pub audio_base64: String,
    pub mime_type: String,
    pub byte_len: usize,
    pub provider: String,
}

fn encode_base64(input: &[u8]) -> String {
    const TABLE: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::with_capacity(input.len().div_ceil(3) * 4);
    for chunk in input.chunks(3) {
        let b0 = chunk[0] as u32;
        let b1 = if chunk.len() > 1 { chunk[1] as u32 } else { 0 };
        let b2 = if chunk.len() > 2 { chunk[2] as u32 } else { 0 };
        let triple = (b0 << 16) | (b1 << 8) | b2;
        out.push(TABLE[((triple >> 18) & 0x3F) as usize] as char);
        out.push(TABLE[((triple >> 12) & 0x3F) as usize] as char);
        if chunk.len() > 1 {
            out.push(TABLE[((triple >> 6) & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
        if chunk.len() > 2 {
            out.push(TABLE[(triple & 0x3F) as usize] as char);
        } else {
            out.push('=');
        }
    }
    out
}

#[tauri::command]
pub fn get_tts_provider_overview() -> TtsProviderOverview {
    TtsProviderOverview {
        active_provider: "kokoro-v1.0-onnx".to_string(),
        mode: "Local Python Sidecar (127.0.0.1:8000)".to_string(),
        elevenlabs_configured: has_provider_secret("elevenlabs"),
        note: "Local Kokoro v1.0 ONNX preserves all voices, Hindi/Hinglish/English scripts, and FFmpeg exports. Optional ElevenLabs-compatible API reads its key exclusively from Windows Credential Manager."
            .to_string(),
    }
}

#[tauri::command]
pub async fn list_tts_voices(language: Option<String>) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let url = match language.as_deref().filter(|s| !s.is_empty() && *s != "all") {
        Some(lang) => format!("{DEFAULT_BACKEND_URL}/api/voices?language={lang}"),
        None => format!("{DEFAULT_BACKEND_URL}/api/voices"),
    };
    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Could not fetch voices from local sidecar: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Voices endpoint returned HTTP {}", resp.status()));
    }
    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid voices JSON: {e}"))
}

#[tauri::command]
pub async fn generate_tts_local(
    payload: LocalTtsGeneratePayload,
) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(15))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let body = serde_json::json!({
        "text": payload.text,
        "language": payload.language,
        "model_id": payload.model_id.unwrap_or_else(|| "kokoro-v1.0-onnx".to_string()),
        "voice_id": payload.voice_id,
        "style": payload.style,
        "speed": payload.speed,
        "output_format": payload.output_format,
        "silence_ms": payload.silence_ms.unwrap_or(250),
    });
    let resp = client
        .post(format!("{DEFAULT_BACKEND_URL}/api/tts/generate"))
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("TTS sidecar generate failed: {e}"))?;
    if !resp.status().is_success() {
        let code = resp.status();
        let txt = resp.text().await.unwrap_or_default();
        return Err(format!("TTS generate returned HTTP {code}: {txt}"));
    }
    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid generate response JSON: {e}"))
}

#[tauri::command]
pub async fn get_tts_job(job_id: String) -> Result<serde_json::Value, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let resp = client
        .get(format!("{DEFAULT_BACKEND_URL}/api/jobs/{job_id}"))
        .send()
        .await
        .map_err(|e| format!("Job status request failed: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Job status returned HTTP {}", resp.status()));
    }
    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid job JSON: {e}"))
}

#[tauri::command]
pub async fn generate_tts_elevenlabs(
    payload: ElevenLabsGeneratePayload,
) -> Result<ElevenLabsAudioResult, String> {
    let api_key = get_provider_secret_internal("elevenlabs").ok_or_else(|| {
        "No ElevenLabs API key saved in Windows Credential Manager. Add one below or use Local Kokoro."
            .to_string()
    })?;
    let base = payload
        .base_url
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .unwrap_or("https://api.elevenlabs.io")
        .trim_end_matches('/');
    if !base.starts_with("https://") && !base.starts_with("http://") {
        return Err("Base URL must start with http:// or https://.".to_string());
    }
    let voice_id = payload.voice_id.trim();
    if voice_id.is_empty() {
        return Err("Voice ID is required for ElevenLabs-compatible synthesis.".to_string());
    }
    let url = format!("{base}/v1/text-to-speech/{voice_id}");
    let body = serde_json::json!({
        "text": payload.text,
        "model_id": payload.model_id.unwrap_or_else(|| "eleven_multilingual_v2".to_string()),
        "voice_settings": {
            "stability": payload.stability.unwrap_or(0.5).clamp(0.0, 1.0),
            "similarity_boost": payload.similarity_boost.unwrap_or(0.75).clamp(0.0, 1.0),
        }
    });

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(30))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let resp = client
        .post(&url)
        .header("xi-api-key", api_key)
        .header("Accept", "audio/mpeg")
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("ElevenLabs request failed: {e}"))?;
    if !resp.status().is_success() {
        let code = resp.status();
        let detail = resp.text().await.unwrap_or_default();
        let snippet: String = detail.chars().take(240).collect();
        return Err(format!("ElevenLabs API returned HTTP {code}: {snippet}"));
    }
    let bytes = resp
        .bytes()
        .await
        .map_err(|e| format!("Failed reading synthesized audio bytes: {e}"))?;
    Ok(ElevenLabsAudioResult {
        audio_base64: encode_base64(&bytes),
        mime_type: "audio/mpeg".to_string(),
        byte_len: bytes.len(),
        provider: "elevenlabs".to_string(),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_encodes_rfc4648_vectors() {
        assert_eq!(encode_base64(b""), "");
        assert_eq!(encode_base64(b"f"), "Zg==");
        assert_eq!(encode_base64(b"fo"), "Zm8=");
        assert_eq!(encode_base64(b"foo"), "Zm9v");
        assert_eq!(encode_base64(b"foobar"), "Zm9vYmFy");
    }

    #[test]
    fn live_kokoro_tts_end_to_end_via_sidecar() {
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        rt.block_on(async {
            let voices = list_tts_voices(Some("en".to_string()))
                .await
                .expect("voices endpoint must respond");
            let arr = voices.as_array().expect("voices array");
            assert!(!arr.is_empty(), "expected at least one English voice");
            let voice_id = arr[0]
                .get("id")
                .and_then(|v| v.as_str())
                .expect("voice id")
                .to_string();

            let job = generate_tts_local(LocalTtsGeneratePayload {
                text: "Desktop Rust Tauri TTS check complete.".to_string(),
                language: "en".to_string(),
                model_id: Some("kokoro-v1.0-onnx".to_string()),
                voice_id,
                style: "natural".to_string(),
                speed: 1.0,
                output_format: "wav".to_string(),
                silence_ms: Some(200),
            })
            .await
            .expect("generate must enqueue job");

            let job_id = job.get("id").and_then(|v| v.as_str()).expect("job id").to_string();
            let mut completed: Option<serde_json::Value> = None;
            for _ in 0..40 {
                let status = get_tts_job(job_id.clone()).await.expect("poll job");
                let st = status.get("status").and_then(|v| v.as_str()).unwrap_or("");
                if st == "completed" {
                    completed = Some(status);
                    break;
                }
                if st == "failed" {
                    panic!("TTS job failed: {status}");
                }
                tokio::time::sleep(Duration::from_millis(500)).await;
            }
            let done = completed.expect("TTS job should complete within 20s");
            let dur = done.get("duration").and_then(|v| v.as_f64()).unwrap_or(0.0);
            let dl = done.get("download_url").and_then(|v| v.as_str()).unwrap_or("");
            assert!(dur > 0.5, "expected real audio duration, got {dur}");
            assert!(!dl.is_empty(), "expected non-empty download_url");
            println!("TTS OK: job={job_id} duration={dur:.2}s url={dl}");

            // Clean up synthetic smoke-test generation so SQLite history stays tidy.
            let client = reqwest::Client::new();
            let _ = client
                .delete(format!("{DEFAULT_BACKEND_URL}/api/generations/{job_id}"))
                .send()
                .await;
        });
    }
}
