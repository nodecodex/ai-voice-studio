pub mod active_window;
pub mod dictation_service;
pub mod global_hotkey;
pub mod overlay;
pub mod text_insertion;
pub mod tray;

pub use active_window::{detect_active_window, ActiveWindowInfo};
pub use dictation_service::{GlobalDictationConfig, GlobalDictationSnapshot, GlobalDictationState};
pub use global_hotkey::{parse_shortcut, HotkeyMode, HotkeyStatus};
pub use overlay::{hide_overlay, show_overlay, OverlayPayload};
pub use text_insertion::{
    encode_utf16_key_units, insert_text_safely, text_insertion_status, InsertionGuard,
    InsertionResult, TextInsertionStatus,
};
