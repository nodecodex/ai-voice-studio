pub mod autostart;
pub mod history;
pub mod settings;

pub use settings::DesktopPreferences;
use serde::Serialize;

/// Desktop database configuration (shares SQLite WAL database `ai_voice_studio.db` with sidecar).
#[derive(Debug, Clone, Serialize)]
pub struct DesktopShellConfig {
    pub default_theme: String,
    pub ai_enhancement_default: bool,
    pub store_raw_audio_default: bool,
    pub backend_url: String,
    pub database_path_hint: String,
    pub autostart_enabled: bool,
}

impl Default for DesktopShellConfig {
    fn default() -> Self {
        let prefs = settings::load_preferences_from_path(&settings::preferences_file_path());
        Self {
            default_theme: prefs.default_theme,
            ai_enhancement_default: prefs.ai_enhancement_default,
            store_raw_audio_default: prefs.store_raw_audio,
            backend_url: crate::sidecar::DEFAULT_BACKEND_URL.to_string(),
            database_path_hint: "backend/storage/ai_voice_studio.db".to_string(),
            autostart_enabled: autostart::is_autostart_enabled(),
        }
    }
}
