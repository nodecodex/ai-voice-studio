use crate::windows::{insert_text_safely, text_insertion_status, InsertionResult, TextInsertionStatus};

#[tauri::command]
pub fn get_text_insertion_status() -> TextInsertionStatus {
    text_insertion_status()
}

#[tauri::command]
pub async fn test_insert_text(
    text: String,
    allow_clipboard_fallback: Option<bool>,
    delay_ms: Option<u64>,
) -> Result<InsertionResult, String> {
    let wait = delay_ms.unwrap_or(2000).min(8000);
    let allow_cb = allow_clipboard_fallback.unwrap_or(true);
    tokio::time::sleep(std::time::Duration::from_millis(wait)).await;
    tokio::task::spawn_blocking(move || insert_text_safely(&text, None, allow_cb, None))
        .await
        .map_err(|e| format!("Text insertion worker failed: {e}"))
}
