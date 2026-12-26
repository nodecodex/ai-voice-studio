use crate::windows::dictation_service::GlobalDictationState;
use tauri::menu::{Menu, MenuItem};
use tauri::tray::{MouseButton, MouseButtonState, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager};

pub fn setup_system_tray(app: &AppHandle) -> Result<(), String> {
    let show_item = MenuItem::with_id(app, "show", "Show AI Voice Studio", true, None::<&str>)
        .map_err(|e| format!("Tray menu error: {e}"))?;
    let toggle_item =
        MenuItem::with_id(app, "toggle_dictation", "Toggle Dictation", true, None::<&str>)
            .map_err(|e| format!("Tray menu error: {e}"))?;
    let overlay_item =
        MenuItem::with_id(app, "toggle_overlay", "Show / Hide Overlay", true, None::<&str>)
            .map_err(|e| format!("Tray menu error: {e}"))?;
    let quit_item = MenuItem::with_id(app, "quit", "Quit", true, None::<&str>)
        .map_err(|e| format!("Tray menu error: {e}"))?;

    let menu = Menu::with_items(app, &[&show_item, &toggle_item, &overlay_item, &quit_item])
        .map_err(|e| format!("Tray menu build error: {e}"))?;

    let mut builder = TrayIconBuilder::new()
        .menu(&menu)
        .tooltip("AI Voice Studio — Local TTS & Global Dictation")
        .on_menu_event(|app, event| match event.id.as_ref() {
            "show" => {
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
            }
            "toggle_dictation" => {
                let svc = app.state::<GlobalDictationState>().inner().clone();
                let handle = app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = svc.toggle_dictation(handle).await;
                });
            }
            "toggle_overlay" => {
                if let Some(ov) = app.get_webview_window("overlay") {
                    if ov.is_visible().unwrap_or(false) {
                        crate::windows::overlay::hide_overlay(app);
                    } else {
                        crate::windows::overlay::show_overlay(
                            app,
                            &crate::windows::overlay::OverlayPayload::default(),
                        );
                    }
                }
            }
            "quit" => {
                app.exit(0);
            }
            _ => {}
        })
        .on_tray_icon_event(|tray, event| {
            if let TrayIconEvent::Click {
                button: MouseButton::Left,
                button_state: MouseButtonState::Up,
                ..
            } = event
            {
                let app = tray.app_handle();
                if let Some(win) = app.get_webview_window("main") {
                    let _ = win.show();
                    let _ = win.unminimize();
                    let _ = win.set_focus();
                }
            }
        });

    if let Some(icon) = app.default_window_icon() {
        builder = builder.icon(icon.clone());
    }

    builder
        .build(app)
        .map_err(|e| format!("Failed creating system tray icon: {e}"))?;
    Ok(())
}
