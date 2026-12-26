use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager, PhysicalPosition};

#[derive(Debug, Clone, Serialize)]
pub struct OverlayPayload {
    pub state: String, // idle | listening | processing | completed | error
    pub preview_text: String,
    pub target_app: Option<String>,
    pub message: Option<String>,
    pub always_on_top: bool,
}

impl Default for OverlayPayload {
    fn default() -> Self {
        Self {
            state: "idle".to_string(),
            preview_text: String::new(),
            target_app: None,
            message: None,
            always_on_top: true,
        }
    }
}

/// Applies Win32 `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW` so showing or interacting with the overlay
/// does not steal keyboard focus from the user's active Windows application.
#[cfg(target_os = "windows")]
pub fn apply_no_activate_style(app: &AppHandle) {
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, SWP_FRAMECHANGED,
        SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, SWP_NOZORDER, WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
    };

    if let Some(win) = app.get_webview_window("overlay") {
        if let Ok(hwnd) = win.hwnd() {
            unsafe {
                let raw = hwnd.0 as _;
                let ex = GetWindowLongPtrW(raw, GWL_EXSTYLE);
                let next = ex | (WS_EX_NOACTIVATE as isize) | (WS_EX_TOOLWINDOW as isize);
                SetWindowLongPtrW(raw, GWL_EXSTYLE, next);
                SetWindowPos(
                    raw,
                    std::ptr::null_mut(),
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
        }
    }
}

#[cfg(not(target_os = "windows"))]
pub fn apply_no_activate_style(_app: &AppHandle) {}

pub fn position_overlay_bottom_center(app: &AppHandle) {
    let Some(win) = app.get_webview_window("overlay") else {
        return;
    };
    if let Ok(Some(monitor)) = win.current_monitor().or_else(|_| win.primary_monitor()) {
        let m_size = monitor.size();
        let m_pos = monitor.position();
        let w_size = win.outer_size().unwrap_or(tauri::PhysicalSize {
            width: 360,
            height: 116,
        });
        let x = m_pos.x + ((m_size.width as i32 - w_size.width as i32) / 2);
        let y = m_pos.y + (m_size.height as i32 - w_size.height as i32 - 64);
        let _ = win.set_position(PhysicalPosition::new(x, y));
    }
}

pub fn show_overlay(app: &AppHandle, payload: &OverlayPayload) {
    apply_no_activate_style(app);
    position_overlay_bottom_center(app);
    if let Some(win) = app.get_webview_window("overlay") {
        let _ = win.set_always_on_top(payload.always_on_top);
        let _ = win.show();
    }
    let _ = app.emit("overlay://state", payload);
}

pub fn update_overlay(app: &AppHandle, payload: &OverlayPayload) {
    let _ = app.emit("overlay://state", payload);
}

pub fn hide_overlay(app: &AppHandle) {
    if let Some(win) = app.get_webview_window("overlay") {
        let _ = win.hide();
    }
    let _ = app.emit("overlay://state", &OverlayPayload::default());
}
