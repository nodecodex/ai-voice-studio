use crate::audio::AudioEngineState;
use crate::sidecar::SidecarState;
use crate::transcription::{
    list_models, SttEngineOverview, SttLanguage, SttModelInfo, SttOrchestratorState, SttRequest,
    SttSessionConfig, SttSessionState,
};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, State};

#[derive(Debug, Clone, Deserialize)]
pub struct SaveTranscriptionPayload {
    pub title: String,
    pub transcript_raw: String,
    pub transcript_enhanced: Option<String>,
    pub language: String,
    pub model_name: String,
    pub duration: f32,
}

#[derive(Debug, Clone, Serialize)]
pub struct BenchmarkSampleResult {
    pub file: String,
    pub language_hint: String,
    pub text: String,
    pub detected_language: Option<String>,
    pub duration_sec: f32,
    pub inference_ms: f64,
    pub rtf: f64,
    pub engine_id: String,
    pub model_id: String,
}

#[tauri::command]
pub async fn get_stt_engine_overview() -> SttEngineOverview {
    crate::transcription::current_overview().await
}

#[tauri::command]
pub async fn list_stt_models(state: State<'_, SttOrchestratorState>) -> Result<Vec<SttModelInfo>, String> {
    Ok(list_models(state.backend_url()).await)
}

#[tauri::command]
pub fn start_stt_session(
    app: AppHandle,
    stt: State<'_, SttOrchestratorState>,
    audio: State<'_, AudioEngineState>,
    config: Option<SttSessionConfig>,
) -> Result<SttSessionState, String> {
    let rt = tauri::async_runtime::handle().inner().clone();
    stt.start(config.unwrap_or_default(), &audio, app, rt)
}

#[tauri::command]
pub fn pause_stt_session(
    stt: State<'_, SttOrchestratorState>,
    audio: State<'_, AudioEngineState>,
) -> Result<SttSessionState, String> {
    stt.pause(&audio)
}

#[tauri::command]
pub fn resume_stt_session(
    stt: State<'_, SttOrchestratorState>,
    audio: State<'_, AudioEngineState>,
) -> Result<SttSessionState, String> {
    stt.resume(&audio)
}

#[tauri::command]
pub async fn stop_stt_session(
    stt: State<'_, SttOrchestratorState>,
    audio: State<'_, AudioEngineState>,
) -> Result<SttSessionState, String> {
    let stt_clone = stt.inner().clone();
    let audio_clone = audio.inner().clone();
    tokio::task::spawn_blocking(move || stt_clone.stop_blocking(&audio_clone))
        .await
        .map_err(|e| format!("Failed joining STT stop task: {e}"))
}

#[tauri::command]
pub fn get_stt_session_state(stt: State<'_, SttOrchestratorState>) -> SttSessionState {
    stt.state()
}

#[tauri::command]
pub fn clear_stt_transcript(stt: State<'_, SttOrchestratorState>) -> SttSessionState {
    stt.clear_transcript()
}

#[tauri::command]
pub async fn save_stt_transcription(
    stt: State<'_, SttOrchestratorState>,
    payload: SaveTranscriptionPayload,
) -> Result<serde_json::Value, String> {
    let url = format!("{}/api/stt/transcriptions", stt.backend_url());
    let client = reqwest::Client::builder()
        .timeout(std::time::Duration::from_secs(10))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let body = serde_json::json!({
        "title": payload.title,
        "transcript_raw": payload.transcript_raw,
        "transcript_enhanced": payload.transcript_enhanced,
        "language": payload.language,
        "model_name": payload.model_name,
        "duration": payload.duration,
    });
    let resp = client
        .post(&url)
        .json(&body)
        .send()
        .await
        .map_err(|e| format!("Failed saving transcription to SQLite sidecar: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Sidecar returned HTTP {}", resp.status()));
    }
    resp.json::<serde_json::Value>()
        .await
        .map_err(|e| format!("Invalid save response JSON: {e}"))
}

#[tauri::command]
pub async fn benchmark_stt_samples(
    stt: State<'_, SttOrchestratorState>,
    engine_id: Option<String>,
    model_id: Option<String>,
) -> Result<Vec<BenchmarkSampleResult>, String> {
    let engine_name = engine_id.unwrap_or_else(|| "faster-whisper".to_string());
    let model = model_id.unwrap_or_else(|| "small".to_string());
    let stt_clone = stt.inner().clone();
    let rt = tauri::async_runtime::handle().inner().clone();

    tokio::task::spawn_blocking(move || {
        let root = SidecarState::discover_project_root()
            .ok_or_else(|| "Could not locate project root for sample WAV files.".to_string())?;
        let samples_dir = root.join("backend").join("storage").join("outputs").join("phase3_samples");
        let engine = stt_clone.build_engine(&engine_name, rt)?;

        let targets = [
            ("sample_en_female.wav", SttLanguage::En),
            ("sample_hi_female.wav", SttLanguage::Hi),
            ("sample_hinglish_mixed.wav", SttLanguage::Hinglish),
        ];

        let mut results = Vec::new();
        for (name, lang) in targets {
            let path = samples_dir.join(name);
            if !path.is_file() {
                continue;
            }
            let wav_bytes = std::fs::read(&path)
                .map_err(|e| format!("Failed reading {}: {e}", path.display()))?;
            let res = engine.transcribe(&SttRequest {
                wav_bytes,
                sample_rate: 24_000,
                model_id: model.clone(),
                language: lang,
                custom_vocabulary: vec!["AI Voice Studio".to_string(), "Python".to_string()],
                vad_filter: true,
            })?;
            let rtf = if res.duration_sec > 0.0 {
                (res.inference_ms / 1000.0) / res.duration_sec as f64
            } else {
                0.0
            };
            results.push(BenchmarkSampleResult {
                file: name.to_string(),
                language_hint: lang.as_api_str().to_string(),
                text: res.text,
                detected_language: res.language,
                duration_sec: res.duration_sec,
                inference_ms: res.inference_ms,
                rtf,
                engine_id: res.engine_id,
                model_id: res.model_id,
            });
        }
        Ok(results)
    })
    .await
    .map_err(|e| format!("Benchmark task failed: {e}"))?
}
