use crate::sidecar::DEFAULT_BACKEND_URL;
use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use std::time::Duration;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DesktopPreferences {
    pub default_theme: String,
    pub default_stt_engine: String,
    pub default_stt_model: String,
    pub default_tts_provider: String,
    pub default_language: String,
    pub hotkey_shortcut: String,
    pub hotkey_mode: String,
    pub auto_insert_text: bool,
    pub allow_clipboard_fallback: bool,
    pub overlay_always_on_top: bool,
    pub ai_enhancement_default: bool,
    pub store_raw_audio: bool,
    pub save_transcript_history: bool,
    pub start_with_windows: bool,
}

impl Default for DesktopPreferences {
    fn default() -> Self {
        Self {
            default_theme: "dark".to_string(),
            default_stt_engine: "faster-whisper".to_string(),
            default_stt_model: "small".to_string(),
            default_tts_provider: "kokoro-v1.0-onnx".to_string(),
            default_language: "auto".to_string(),
            hotkey_shortcut: "Ctrl+Space".to_string(),
            hotkey_mode: "toggle".to_string(),
            auto_insert_text: true,
            allow_clipboard_fallback: true,
            overlay_always_on_top: true,
            ai_enhancement_default: false,
            store_raw_audio: false,
            save_transcript_history: true,
            start_with_windows: false,
        }
    }
}

pub fn preferences_file_path() -> PathBuf {
    if let Some(appdata) = std::env::var_os("APPDATA") {
        return PathBuf::from(appdata)
            .join("com.aivoicestudio.desktop")
            .join("desktop-settings.json");
    }
    if let Some(home) = std::env::var_os("HOME") {
        return PathBuf::from(home)
            .join(".config")
            .join("ai-voice-studio")
            .join("desktop-settings.json");
    }
    PathBuf::from("desktop-settings.json")
}

pub fn load_preferences_from_path(path: &std::path::Path) -> DesktopPreferences {
    let Ok(raw) = std::fs::read_to_string(path) else {
        return DesktopPreferences::default();
    };
    serde_json::from_str::<DesktopPreferences>(&raw).unwrap_or_default()
}

pub fn save_preferences_to_path(
    path: &std::path::Path,
    prefs: &DesktopPreferences,
) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        std::fs::create_dir_all(parent)
            .map_err(|e| format!("Failed creating settings directory: {e}"))?;
    }
    let json = serde_json::to_string_pretty(prefs)
        .map_err(|e| format!("Failed serializing desktop preferences: {e}"))?;
    let tmp = path.with_extension("json.tmp");
    std::fs::write(&tmp, json).map_err(|e| format!("Failed writing temp settings file: {e}"))?;
    std::fs::rename(&tmp, path).map_err(|e| format!("Failed finalizing settings file: {e}"))
}

pub async fn sync_preferences_to_sqlite_sidecar(prefs: &DesktopPreferences) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;

    // Sync user_settings (TTS defaults)
    let tts_lang = match prefs.default_language.as_str() {
        "hi" | "en" | "hinglish" => prefs.default_language.as_str(),
        _ => "hi",
    };
    let _ = client
        .put(format!("{DEFAULT_BACKEND_URL}/api/settings"))
        .json(&serde_json::json!({
            "preferred_language": tts_lang,
            "default_model": prefs.default_tts_provider,
        }))
        .send()
        .await;

    // Sync stt_settings (preserving existing fields via GET -> merge -> PUT)
    let current = match client
        .get(format!("{DEFAULT_BACKEND_URL}/api/stt/settings"))
        .send()
        .await
    {
        Ok(r) if r.status().is_success() => r.json::<serde_json::Value>().await.ok(),
        _ => return Err("Could not reach local SQLite sidecar to sync STT settings.".to_string()),
    };

    if let Some(mut obj) = current {
        if let Some(map) = obj.as_object_mut() {
            map.insert(
                "model_name".to_string(),
                serde_json::Value::String(prefs.default_stt_model.clone()),
            );
            map.insert(
                "language".to_string(),
                serde_json::Value::String(prefs.default_language.clone()),
            );
            map.insert(
                "shortcut".to_string(),
                serde_json::Value::String(prefs.hotkey_shortcut.clone()),
            );
            map.insert(
                "shortcut_mode".to_string(),
                serde_json::Value::String(prefs.hotkey_mode.clone()),
            );
            map.insert(
                "auto_insert_text".to_string(),
                serde_json::Value::Bool(prefs.auto_insert_text),
            );
            map.insert(
                "overlay_always_on_top".to_string(),
                serde_json::Value::Bool(prefs.overlay_always_on_top),
            );
            map.insert(
                "enhance_enabled".to_string(),
                serde_json::Value::Bool(prefs.ai_enhancement_default),
            );
            map.insert(
                "retain_audio".to_string(),
                serde_json::Value::Bool(prefs.store_raw_audio),
            );
            map.insert(
                "save_history".to_string(),
                serde_json::Value::Bool(prefs.save_transcript_history),
            );
        }
        let resp = client
            .put(format!("{DEFAULT_BACKEND_URL}/api/stt/settings"))
            .json(&obj)
            .send()
            .await
            .map_err(|e| format!("Failed updating SQLite STT settings: {e}"))?;
        if !resp.status().is_success() {
            return Err(format!("SQLite STT settings returned HTTP {}", resp.status()));
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn desktop_preferences_round_trip_and_safe_defaults() {
        let defaults = DesktopPreferences::default();
        assert!(!defaults.ai_enhancement_default);
        assert!(!defaults.store_raw_audio);
        assert!(!defaults.start_with_windows);
        assert_eq!(defaults.hotkey_shortcut, "Ctrl+Space");

        let dir = std::env::temp_dir().join(format!(
            "avs_prefs_test_{}",
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .unwrap()
                .as_nanos()
        ));
        let path = dir.join("desktop-settings.json");
        let custom = DesktopPreferences {
            hotkey_shortcut: "Alt+Space".to_string(),
            hotkey_mode: "push_to_talk".to_string(),
            default_language: "hinglish".to_string(),
            store_raw_audio: false,
            ..DesktopPreferences::default()
        };
        save_preferences_to_path(&path, &custom).expect("save prefs");
        let loaded = load_preferences_from_path(&path);
        assert_eq!(loaded.hotkey_shortcut, "Alt+Space");
        assert_eq!(loaded.hotkey_mode, "push_to_talk");
        assert_eq!(loaded.default_language, "hinglish");
        assert!(!loaded.store_raw_audio);
        let _ = std::fs::remove_dir_all(&dir);
    }
}
