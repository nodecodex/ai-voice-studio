use crate::audio::{
    AudioEngineState, AudioEngineStatus, AudioInputDevice, AudioTelemetry, CaptureConfig,
};
use tauri::{AppHandle, State};

#[tauri::command]
pub fn get_audio_engine_status() -> AudioEngineStatus {
    crate::audio::current_status()
}

#[tauri::command]
pub fn list_audio_devices(state: State<'_, AudioEngineState>) -> Result<Vec<AudioInputDevice>, String> {
    state.list_devices()
}

#[tauri::command]
pub fn start_audio_capture(
    app: AppHandle,
    state: State<'_, AudioEngineState>,
    config: Option<CaptureConfig>,
) -> Result<AudioTelemetry, String> {
    state.start(config.unwrap_or_default(), Some(app))
}

#[tauri::command]
pub fn pause_audio_capture(state: State<'_, AudioEngineState>) -> Result<AudioTelemetry, String> {
    state.pause()
}

#[tauri::command]
pub fn resume_audio_capture(state: State<'_, AudioEngineState>) -> Result<AudioTelemetry, String> {
    state.resume()
}

#[tauri::command]
pub fn stop_audio_capture(state: State<'_, AudioEngineState>) -> AudioTelemetry {
    state.stop_blocking()
}

#[tauri::command]
pub fn get_audio_telemetry(state: State<'_, AudioEngineState>) -> AudioTelemetry {
    state.telemetry()
}
