use crate::services::enhancement::{
    enhance_text, get_overview, EnhancementOverview, EnhancementRequest, EnhancementResult,
};
use crate::services::secrets::{delete_provider_secret, set_provider_secret};

#[tauri::command]
pub fn get_enhancement_status() -> EnhancementOverview {
    get_overview()
}

#[tauri::command]
pub fn save_provider_api_key(provider: String, api_key: String) -> Result<EnhancementOverview, String> {
    set_provider_secret(&provider, &api_key)?;
    Ok(get_overview())
}

#[tauri::command]
pub fn delete_provider_api_key(provider: String) -> Result<EnhancementOverview, String> {
    delete_provider_secret(&provider)?;
    Ok(get_overview())
}

#[tauri::command]
pub async fn run_text_enhancement(
    request: EnhancementRequest,
) -> Result<EnhancementResult, String> {
    enhance_text(request).await
}
