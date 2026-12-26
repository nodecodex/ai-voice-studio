use super::engine::SttEngine;
use super::whisper_cpp::WhisperCppEngine;
use crate::sidecar::{SidecarState, DEFAULT_BACKEND_URL};
use serde::{Deserialize, Serialize};
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SttModelInfo {
    pub id: String,
    pub engine: String,
    pub display_name: String,
    pub weights_downloaded: bool,
    pub ready: bool,
    pub approximate_download_mb: u64,
    pub estimated_ram_mb_cpu: u64,
    pub hindi_quality: String,
    pub hinglish_quality: String,
    pub speed_rating: String,
    pub notes: String,
    pub missing_items: Vec<String>,
}

#[derive(Debug, Deserialize)]
struct SidecarModelStatus {
    id: String,
    display_name: String,
    weights_downloaded: bool,
    ready: bool,
    approximate_download_mb: u64,
    estimated_ram_mb_cpu: u64,
    hindi_quality: String,
    hinglish_quality: String,
    speed_rating: String,
    notes: String,
    missing_items: Vec<String>,
}

/// Discovers locally available STT models across faster-whisper and whisper.cpp.
/// Never auto-downloads models.
pub async fn list_models(backend_url: &str) -> Vec<SttModelInfo> {
    let mut models = Vec::new();

    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(3))
        .build()
        .ok();

    let fetched = if let Some(c) = client {
        let url = format!("{backend_url}/api/stt/models");
        match c.get(url).send().await {
            Ok(resp) if resp.status().is_success() => {
                resp.json::<Vec<SidecarModelStatus>>().await.ok()
            }
            _ => None,
        }
    } else {
        None
    };

    if let Some(sidecar_models) = fetched {
        for m in sidecar_models {
            models.push(SttModelInfo {
                id: m.id,
                engine: "faster-whisper".to_string(),
                display_name: m.display_name,
                weights_downloaded: m.weights_downloaded,
                ready: m.ready,
                approximate_download_mb: m.approximate_download_mb,
                estimated_ram_mb_cpu: m.estimated_ram_mb_cpu,
                hindi_quality: m.hindi_quality,
                hinglish_quality: m.hinglish_quality,
                speed_rating: m.speed_rating,
                notes: m.notes,
                missing_items: m.missing_items,
            });
        }
    } else {
        // Honest offline fallback: scan models/downloaded-models/whisper/* directly on disk.
        let root = SidecarState::discover_project_root();
        let small_present = root
            .as_ref()
            .map(|r| {
                r.join("models")
                    .join("downloaded-models")
                    .join("whisper")
                    .join("small")
                    .join("model.bin")
                    .is_file()
            })
            .unwrap_or(false);
        models.push(SttModelInfo {
            id: "small".to_string(),
            engine: "faster-whisper".to_string(),
            display_name: "Whisper Small (faster-whisper int8)".to_string(),
            weights_downloaded: small_present,
            ready: false,
            approximate_download_mb: 464,
            estimated_ram_mb_cpu: 950,
            hindi_quality: "Good".to_string(),
            hinglish_quality: "Moderate (minor Devanagari quirks)".to_string(),
            speed_rating: "Fast (0.34–0.50× RTF CPU)".to_string(),
            notes: "Sidecar offline; disk scan only. Start local backend to enable transcription."
                .to_string(),
            missing_items: if small_present {
                vec!["Local backend offline".to_string()]
            } else {
                vec!["models/downloaded-models/whisper/small/model.bin".to_string()]
            },
        });
    }

    let wcpp = WhisperCppEngine::discover();
    for (stem, bytes) in wcpp.list_ggml_models() {
        models.push(SttModelInfo {
            id: stem.clone(),
            engine: "whisper-cpp".to_string(),
            display_name: format!("{stem} (whisper.cpp GGML)"),
            weights_downloaded: true,
            ready: wcpp.is_available(),
            approximate_download_mb: bytes / (1024 * 1024),
            estimated_ram_mb_cpu: (bytes / (1024 * 1024)).saturating_mul(2),
            hindi_quality: "Depends on GGML variant".to_string(),
            hinglish_quality: "Unbenchmarked".to_string(),
            speed_rating: "Unbenchmarked".to_string(),
            notes: wcpp.availability_note(),
            missing_items: Vec::new(),
        });
    }

    models
}

pub fn default_backend_url() -> &'static str {
    DEFAULT_BACKEND_URL
}
