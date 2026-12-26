//! Secure OS credential storage backed by Windows Credential Manager (`keyring`).
//! Raw API keys never leave Rust, never touch frontend state/localStorage, and are never logged.

const SERVICE_NAME: &str = "com.aivoicestudio.desktop";

pub fn normalize_provider_key_name(provider: &str) -> Result<&'static str, String> {
    match provider.trim().to_lowercase().as_str() {
        "openrouter" => Ok("openrouter_api_key"),
        "groq" => Ok("groq_api_key"),
        "elevenlabs" => Ok("elevenlabs_api_key"),
        other => Err(format!("Unsupported secret provider '{other}'.")),
    }
}

pub fn set_provider_secret(provider: &str, api_key: &str) -> Result<(), String> {
    let account = normalize_provider_key_name(provider)?;
    let trimmed = api_key.trim();
    if trimmed.len() < 8 {
        return Err("API key appears too short. Paste a valid key.".to_string());
    }
    let entry = keyring::Entry::new(SERVICE_NAME, account)
        .map_err(|e| format!("Failed initializing OS credential entry: {e}"))?;
    entry
        .set_password(trimmed)
        .map_err(|e| format!("Failed storing credential in Windows Credential Manager: {e}"))
}

pub fn has_provider_secret(provider: &str) -> bool {
    let Ok(account) = normalize_provider_key_name(provider) else {
        return false;
    };
    let Ok(entry) = keyring::Entry::new(SERVICE_NAME, account) else {
        return false;
    };
    matches!(entry.get_password(), Ok(v) if !v.trim().is_empty())
}

pub fn delete_provider_secret(provider: &str) -> Result<(), String> {
    let account = normalize_provider_key_name(provider)?;
    let entry = keyring::Entry::new(SERVICE_NAME, account)
        .map_err(|e| format!("Failed initializing OS credential entry: {e}"))?;
    match entry.delete_credential() {
        Ok(()) | Err(keyring::Error::NoEntry) => Ok(()),
        Err(e) => Err(format!("Failed deleting credential: {e}")),
    }
}

/// Crate-private lookup — API keys are never exposed via Tauri IPC commands.
pub(crate) fn get_provider_secret_internal(provider: &str) -> Option<String> {
    let account = normalize_provider_key_name(provider).ok()?;
    let entry = keyring::Entry::new(SERVICE_NAME, account).ok()?;
    let val = entry.get_password().ok()?;
    let trimmed = val.trim().to_string();
    if trimmed.is_empty() {
        None
    } else {
        Some(trimmed)
    }
}
