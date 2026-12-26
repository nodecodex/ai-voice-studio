pub mod audio;
pub mod commands;
pub mod database;
pub mod services;
pub mod sidecar;
pub mod transcription;
pub mod windows;

use audio::AudioEngineState;
use sidecar::SidecarState;
use tauri::{Manager, RunEvent};
use transcription::SttOrchestratorState;
use windows::GlobalDictationState;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let sidecar_state = SidecarState::new();
    let audio_state = AudioEngineState::new();
    let stt_state = SttOrchestratorState::default();
    let dictation_state = GlobalDictationState::new();
    let app = tauri::Builder::default()
        .manage(sidecar_state)
        .manage(audio_state)
        .manage(stt_state)
        .manage(dictation_state)
        .invoke_handler(tauri::generate_handler![
            commands::system::get_app_info,
            commands::system::get_backend_status,
            commands::system::start_backend_sidecar,
            commands::system::stop_backend_sidecar,
            commands::system::get_phase_status,
            commands::stt::get_stt_engine_overview,
            commands::stt::list_stt_models,
            commands::stt::start_stt_session,
            commands::stt::pause_stt_session,
            commands::stt::resume_stt_session,
            commands::stt::stop_stt_session,
            commands::stt::get_stt_session_state,
            commands::stt::clear_stt_transcript,
            commands::stt::save_stt_transcription,
            commands::stt::benchmark_stt_samples,
            commands::tts::get_tts_provider_overview,
            commands::tts::list_tts_voices,
            commands::tts::generate_tts_local,
            commands::tts::get_tts_job,
            commands::tts::generate_tts_elevenlabs,
            commands::audio::get_audio_engine_status,
            commands::audio::list_audio_devices,
            commands::audio::start_audio_capture,
            commands::audio::pause_audio_capture,
            commands::audio::resume_audio_capture,
            commands::audio::stop_audio_capture,
            commands::audio::get_audio_telemetry,
            commands::hotkeys::get_hotkey_status,
            commands::hotkeys::get_global_dictation_snapshot,
            commands::hotkeys::enable_global_hotkey,
            commands::hotkeys::disable_global_hotkey,
            commands::hotkeys::toggle_global_dictation,
            commands::hotkeys::stop_global_dictation,
            commands::hotkeys::detect_current_window,
            commands::hotkeys::show_overlay_preview,
            commands::hotkeys::hide_overlay_preview,
            commands::text_insertion::get_text_insertion_status,
            commands::text_insertion::test_insert_text,
            commands::enhancement::get_enhancement_status,
            commands::enhancement::save_provider_api_key,
            commands::enhancement::delete_provider_api_key,
            commands::enhancement::run_text_enhancement,
            commands::settings::get_desktop_shell_config,
            commands::settings::get_desktop_preferences,
            commands::settings::save_desktop_preferences,
            commands::settings::delete_history_transcription,
            commands::settings::clear_history_transcriptions,
            commands::settings::delete_history_generation,
        ])
        .setup(|app| {
            let _ = windows::tray::setup_system_tray(app.handle());
            windows::overlay::apply_no_activate_style(app.handle());
            let state = app.state::<SidecarState>().inner().clone();
            // Auto-connect to an existing localhost backend or spawn the local Python sidecar asynchronously.
            tauri::async_runtime::spawn(async move {
                let _ = state.ensure_running().await;
            });
            Ok(())
        })
        .build(tauri::generate_context!())
        .expect("error while building AI Voice Studio desktop application");

    app.run(|app_handle, event| {
        if matches!(event, RunEvent::Exit | RunEvent::ExitRequested { .. }) {
            app_handle.state::<GlobalDictationState>().shutdown();
            let audio = app_handle.state::<AudioEngineState>();
            app_handle.state::<SttOrchestratorState>().stop_blocking(&audio);
            audio.stop_blocking();
            app_handle.state::<SidecarState>().stop_if_managed_blocking();
        }
    });
}
