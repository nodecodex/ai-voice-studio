pub mod engine;
pub mod faster_whisper;
pub mod model_manager;
pub mod orchestrator;
pub mod whisper_cpp;

pub use engine::{encode_wav_pcm16, merge_without_duplicate, SttEngine, SttLanguage, SttRequest, SttResult};
pub use model_manager::{list_models, SttModelInfo};
pub use orchestrator::{SttOrchestratorState, SttSessionConfig, SttSessionState};

use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct SttEngineDescriptor {
    pub id: String,
    pub display_name: String,
    pub backend_kind: String,
    pub available: bool,
    pub notes: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SttEngineOverview {
    pub default_engine: String,
    pub engines: Vec<SttEngineDescriptor>,
}

pub async fn current_overview() -> SttEngineOverview {
    let fw_local = crate::sidecar::SidecarState::discover_project_root()
        .map(|r| {
            r.join("models")
                .join("downloaded-models")
                .join("whisper")
                .join("small")
                .join("model.bin")
                .is_file()
        })
        .unwrap_or(false);
    let fw_sidecar = if fw_local {
        true
    } else {
        faster_whisper::sidecar_has_ready_whisper(crate::sidecar::DEFAULT_BACKEND_URL).await
    };
    let fw_avail = fw_local || fw_sidecar;
    let wcpp = whisper_cpp::WhisperCppEngine::discover();

    SttEngineOverview {
        default_engine: "faster-whisper".to_string(),
        engines: vec![
            SttEngineDescriptor {
                id: "faster-whisper".to_string(),
                display_name: "faster-whisper (small, int8)".to_string(),
                backend_kind: "python-sidecar".to_string(),
                available: fw_avail,
                notes: if fw_avail {
                    "Ready via local 127.0.0.1:8000 sidecar with bundled Silero VAD v6 ONNX."
                        .to_string()
                } else {
                    "Start the local sidecar (127.0.0.1:8000) or verify Whisper small weights."
                        .to_string()
                },
            },
            SttEngineDescriptor {
                id: "whisper-cpp".to_string(),
                display_name: "whisper.cpp (native / prebuilt)".to_string(),
                backend_kind: "native-binary".to_string(),
                available: wcpp.is_available(),
                notes: wcpp.availability_note(),
            },
        ],
    }
}
