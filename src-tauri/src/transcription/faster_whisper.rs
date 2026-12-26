use super::engine::{SttEngine, SttRequest, SttResult};
use crate::sidecar::DEFAULT_BACKEND_URL;
use serde::Deserialize;
use std::time::Duration;

#[derive(Debug, Deserialize)]
struct SidecarTranscribeResponse {
    text: String,
    language: Option<String>,
    language_probability: Option<f32>,
    duration_sec: f32,
    inference_ms: f64,
    model_id: String,
    device_used: Option<String>,
}

/// Calls the local-only Python `faster-whisper` FastAPI sidecar (`127.0.0.1:8000`).
pub struct FasterWhisperSidecarEngine {
    backend_url: String,
    client: reqwest::Client,
    runtime_handle: tokio::runtime::Handle,
}

impl FasterWhisperSidecarEngine {
    pub fn new(backend_url: String, runtime_handle: tokio::runtime::Handle) -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(45))
            .build()
            .expect("failed to build STT sidecar HTTP client");
        Self {
            backend_url,
            client,
            runtime_handle,
        }
    }

    pub fn default_with_handle(runtime_handle: tokio::runtime::Handle) -> Self {
        Self::new(DEFAULT_BACKEND_URL.to_string(), runtime_handle)
    }
}

/// Async probe checking whether the local sidecar reports at least one ready Whisper model.
pub async fn sidecar_has_ready_whisper(backend_url: &str) -> bool {
    let Ok(client) = reqwest::Client::builder()
        .timeout(Duration::from_secs(2))
        .build()
    else {
        return false;
    };
    let url = format!("{backend_url}/api/stt/models");
    let Ok(resp) = client.get(url).send().await else {
        return false;
    };
    if !resp.status().is_success() {
        return false;
    }
    let Ok(json) = resp.json::<serde_json::Value>().await else {
        return false;
    };
    json.as_array()
        .map(|arr| {
            arr.iter()
                .any(|m| m.get("ready").and_then(|v| v.as_bool()).unwrap_or(false))
        })
        .unwrap_or(false)
}

fn sidecar_reports_ready_model(backend_url: &str, handle: &tokio::runtime::Handle) -> bool {
    let url = backend_url.to_string();
    let h = handle.clone();
    std::thread::spawn(move || h.block_on(sidecar_has_ready_whisper(&url)))
        .join()
        .unwrap_or(false)
}

fn append_form_field(body: &mut Vec<u8>, boundary: &str, name: &str, value: &str) {
    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(
        format!("Content-Disposition: form-data; name=\"{name}\"\r\n\r\n").as_bytes(),
    );
    body.extend_from_slice(value.as_bytes());
    body.extend_from_slice(b"\r\n");
}

fn build_multipart_body(req: &SttRequest) -> (String, Vec<u8>) {
    let boundary = "----AIVoiceStudioRustBoundary9f7c2a";
    let mut body = Vec::with_capacity(req.wav_bytes.len() + 512);

    append_form_field(&mut body, boundary, "model_id", &req.model_id);
    append_form_field(&mut body, boundary, "language", req.language.as_api_str());
    append_form_field(
        &mut body,
        boundary,
        "custom_vocabulary",
        &req.custom_vocabulary.join(", "),
    );
    append_form_field(
        &mut body,
        boundary,
        "vad_filter",
        if req.vad_filter { "true" } else { "false" },
    );

    body.extend_from_slice(format!("--{boundary}\r\n").as_bytes());
    body.extend_from_slice(
        b"Content-Disposition: form-data; name=\"file\"; filename=\"utterance.wav\"\r\n",
    );
    body.extend_from_slice(b"Content-Type: audio/wav\r\n\r\n");
    body.extend_from_slice(&req.wav_bytes);
    body.extend_from_slice(b"\r\n");
    body.extend_from_slice(format!("--{boundary}--\r\n").as_bytes());

    (
        format!("multipart/form-data; boundary={boundary}"),
        body,
    )
}

impl SttEngine for FasterWhisperSidecarEngine {
    fn id(&self) -> &'static str {
        "faster-whisper"
    }

    fn display_name(&self) -> &'static str {
        "faster-whisper (Python sidecar)"
    }

    fn is_available(&self) -> bool {
        let local_found = crate::sidecar::SidecarState::discover_project_root()
            .map(|r| {
                r.join("models")
                    .join("downloaded-models")
                    .join("whisper")
                    .join("small")
                    .join("model.bin")
                    .is_file()
            })
            .unwrap_or(false);
        if local_found {
            return true;
        }
        // When installed outside the repo (e.g. %LOCALAPPDATA%\Programs\AI Voice Studio),
        // check the running local FastAPI sidecar directly so STT stays usable.
        sidecar_reports_ready_model(&self.backend_url, &self.runtime_handle)
    }

    fn availability_note(&self) -> String {
        if self.is_available() {
            "Local faster-whisper small model ready via 127.0.0.1:8000 sidecar.".to_string()
        } else {
            "Whisper small weights not found locally and sidecar at 127.0.0.1:8000 is offline or missing weights."
                .to_string()
        }
    }

    fn transcribe(&self, req: &SttRequest) -> Result<SttResult, String> {
        let (content_type, body) = build_multipart_body(req);
        let url = format!("{}/api/stt/transcribe", self.backend_url);
        let client = self.client.clone();

        let parsed: SidecarTranscribeResponse = self.runtime_handle.block_on(async move {
            let resp = client
                .post(&url)
                .header(reqwest::header::CONTENT_TYPE, content_type)
                .body(body)
                .send()
                .await
                .map_err(|e| format!("Sidecar STT request failed ({url}): {e}"))?;

            if !resp.status().is_success() {
                let status = resp.status();
                let detail = resp.text().await.unwrap_or_default();
                return Err(format!("Sidecar STT returned HTTP {status}: {detail}"));
            }

            resp.json::<SidecarTranscribeResponse>()
                .await
                .map_err(|e| format!("Invalid sidecar STT JSON: {e}"))
        })?;

        Ok(SttResult {
            text: parsed.text.trim().to_string(),
            language: parsed.language,
            language_probability: parsed.language_probability,
            duration_sec: parsed.duration_sec,
            inference_ms: parsed.inference_ms,
            model_id: parsed.model_id,
            engine_id: self.id().to_string(),
            device_used: parsed.device_used,
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::transcription::engine::SttLanguage;

    #[test]
    fn real_en_hi_hinglish_via_rust_stt_engine() {
        let rt = tokio::runtime::Runtime::new().expect("tokio runtime");
        let engine = FasterWhisperSidecarEngine::default_with_handle(rt.handle().clone());
        assert!(engine.is_available(), "faster-whisper small weights should exist locally");

        let root = crate::sidecar::SidecarState::discover_project_root().expect("project root");
        let samples_dir = root.join("backend").join("storage").join("outputs").join("phase3_samples");
        let cases = [
            ("sample_en_female.wav", SttLanguage::En),
            ("sample_hi_female.wav", SttLanguage::Hi),
            ("sample_hinglish_mixed.wav", SttLanguage::Hinglish),
        ];

        for (file, lang) in cases {
            let path = samples_dir.join(file);
            assert!(path.is_file(), "missing sample {}", path.display());
            let wav_bytes = std::fs::read(&path).expect("read sample wav");
            let res = engine
                .transcribe(&SttRequest {
                    wav_bytes,
                    sample_rate: 24_000,
                    model_id: "small".to_string(),
                    language: lang,
                    custom_vocabulary: vec!["AI Voice Studio".to_string(), "Python".to_string()],
                    vad_filter: true,
                })
                .expect("sidecar STT transcription must succeed on real sample");
            let rtf = if res.duration_sec > 0.0 {
                (res.inference_ms / 1000.0) / res.duration_sec as f64
            } else {
                0.0
            };
            println!(
                "BENCH [{} | {}] {:.2}s audio | {:.0}ms ({:.2}x RTF) | text={}",
                file,
                lang.as_api_str(),
                res.duration_sec,
                res.inference_ms,
                rtf,
                res.text
            );
            assert!(!res.text.is_empty(), "transcript must not be empty for {file}");
        }
    }
}
