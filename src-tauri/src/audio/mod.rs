pub mod audio_buffer;
pub mod capture;
pub mod vad;

pub use capture::{
    AudioEngineState, AudioInputDevice, AudioTelemetry, AudioUtteranceSink, CaptureConfig,
    TARGET_SAMPLE_RATE_HZ,
};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct AudioEngineStatus {
    pub native_capture_ready: bool,
    pub sample_rate_hz: u32,
    pub active_driver: String,
    pub vad_engine: String,
    pub note: String,
}

pub fn current_status() -> AudioEngineStatus {
    AudioEngineStatus {
        native_capture_ready: true,
        sample_rate_hz: TARGET_SAMPLE_RATE_HZ,
        active_driver: "cpal-wasapi (native Rust)".to_string(),
        vad_engine: "adaptive-energy-vad (Silero ONNX pluggable in Phase 4)".to_string(),
        note: "Native 16 kHz mono capture, ring buffer, resampling, and pre-roll/hangover VAD are active."
            .to_string(),
    }
}
