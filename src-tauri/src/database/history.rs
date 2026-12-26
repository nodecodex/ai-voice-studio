use crate::sidecar::DEFAULT_BACKEND_URL;
use std::time::Duration;

pub async fn delete_transcription(id: &str) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let resp = client
        .delete(format!("{DEFAULT_BACKEND_URL}/api/stt/transcriptions/{id}"))
        .send()
        .await
        .map_err(|e| format!("Failed deleting transcription: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Delete transcription returned HTTP {}", resp.status()));
    }
    Ok(())
}

pub async fn clear_all_transcriptions() -> Result<u64, String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(8))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let resp = client
        .delete(format!("{DEFAULT_BACKEND_URL}/api/stt/transcriptions"))
        .send()
        .await
        .map_err(|e| format!("Failed clearing transcriptions: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Clear transcriptions returned HTTP {}", resp.status()));
    }
    let json = resp.json::<serde_json::Value>().await.unwrap_or_default();
    Ok(json
        .get("deleted_count")
        .and_then(|v| v.as_u64())
        .unwrap_or(0))
}

pub async fn delete_generation(id: &str) -> Result<(), String> {
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(6))
        .build()
        .map_err(|e| format!("HTTP client error: {e}"))?;
    let resp = client
        .delete(format!("{DEFAULT_BACKEND_URL}/api/generations/{id}"))
        .send()
        .await
        .map_err(|e| format!("Failed deleting generation: {e}"))?;
    if !resp.status().is_success() {
        return Err(format!("Delete generation returned HTTP {}", resp.status()));
    }
    Ok(())
}
