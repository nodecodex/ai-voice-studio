use crate::windows::{
    detect_active_window, hide_overlay, show_overlay, ActiveWindowInfo, GlobalDictationConfig,
    GlobalDictationSnapshot, GlobalDictationState, HotkeyStatus, OverlayPayload,
};
use tauri::{AppHandle, State};

#[tauri::command]
pub fn get_hotkey_status(state: State<'_, GlobalDictationState>) -> HotkeyStatus {
    state.hotkey_status()
}

#[tauri::command]
pub fn get_global_dictation_snapshot(
    state: State<'_, GlobalDictationState>,
) -> GlobalDictationSnapshot {
    state.snapshot()
}

#[tauri::command]
pub fn enable_global_hotkey(
    app: AppHandle,
    state: State<'_, GlobalDictationState>,
    config: Option<GlobalDictationConfig>,
) -> Result<GlobalDictationSnapshot, String> {
    state.enable_hotkey(app, config)
}

#[tauri::command]
pub fn disable_global_hotkey(state: State<'_, GlobalDictationState>) -> GlobalDictationSnapshot {
    state.disable_hotkey()
}

#[tauri::command]
pub async fn toggle_global_dictation(
    app: AppHandle,
    state: State<'_, GlobalDictationState>,
) -> Result<GlobalDictationSnapshot, String> {
    state.toggle_dictation(app).await
}

#[tauri::command]
pub async fn stop_global_dictation(
    app: AppHandle,
    state: State<'_, GlobalDictationState>,
    insert_output: Option<bool>,
) -> Result<GlobalDictationSnapshot, String> {
    state
        .finish_dictation(app, insert_output.unwrap_or(true))
        .await
}

#[tauri::command]
pub fn detect_current_window() -> Option<ActiveWindowInfo> {
    detect_active_window()
}

#[tauri::command]
pub fn show_overlay_preview(app: AppHandle, state: Option<String>, text: Option<String>) {
    show_overlay(
        &app,
        &OverlayPayload {
            state: state.unwrap_or_else(|| "listening".to_string()),
            preview_text: text.unwrap_or_else(|| "नमस्ते! Testing AI Voice Studio overlay...".to_string()),
            target_app: detect_active_window().map(|w| w.process_name),
            message: Some("Preview mode (non-focus-stealing)".to_string()),
            always_on_top: true,
        },
    );
}

#[tauri::command]
pub fn hide_overlay_preview(app: AppHandle) {
    hide_overlay(&app);
}
