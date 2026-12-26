use crate::database::autostart::{is_autostart_enabled, set_autostart_enabled};
use crate::database::history::{clear_all_transcriptions, delete_generation, delete_transcription};
use crate::database::settings::{
    load_preferences_from_path, preferences_file_path, save_preferences_to_path,
    sync_preferences_to_sqlite_sidecar,
};
use crate::database::{DesktopPreferences, DesktopShellConfig};

#[tauri::command]
pub fn get_desktop_shell_config() -> DesktopShellConfig {
    DesktopShellConfig::default()
}

#[tauri::command]
pub fn get_desktop_preferences() -> DesktopPreferences {
    let mut prefs = load_preferences_from_path(&preferences_file_path());
    prefs.start_with_windows = is_autostart_enabled();
    prefs
}

#[tauri::command]
pub async fn save_desktop_preferences(
    mut prefs: DesktopPreferences,
) -> Result<DesktopPreferences, String> {
    // Sync Windows HKCU Run entry cleanly when toggled.
    let actual_autostart = set_autostart_enabled(prefs.start_with_windows).unwrap_or(false);
    prefs.start_with_windows = actual_autostart;

    save_preferences_to_path(&preferences_file_path(), &prefs)?;
    // Best-effort sync to SQLite sidecar (keeps local JSON saved even if sidecar is temporarily offline).
    let _ = sync_preferences_to_sqlite_sidecar(&prefs).await;
    Ok(prefs)
}

#[tauri::command]
pub async fn delete_history_transcription(id: String) -> Result<String, String> {
    delete_transcription(&id).await?;
    Ok(id)
}

#[tauri::command]
pub async fn clear_history_transcriptions() -> Result<u64, String> {
    clear_all_transcriptions().await
}

#[tauri::command]
pub async fn delete_history_generation(id: String) -> Result<String, String> {
    delete_generation(&id).await?;
    Ok(id)
}
