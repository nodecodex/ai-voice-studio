use crate::audio::AudioEngineState;
use crate::transcription::{SttLanguage, SttOrchestratorState, SttSessionConfig};
use crate::windows::active_window::{detect_active_window, ActiveWindowInfo};
use crate::windows::global_hotkey::{GlobalHotkeyManager, HotkeyMode, HotkeyStatus};
use crate::windows::overlay::{hide_overlay, show_overlay, update_overlay, OverlayPayload};
use crate::windows::text_insertion::{insert_text_safely, InsertionResult};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Duration;
use tauri::{AppHandle, EventId, Listener, Manager};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GlobalDictationConfig {
    pub shortcut: String,
    pub mode: HotkeyMode,
    pub auto_insert_text: bool,
    pub allow_clipboard_fallback: bool,
    pub overlay_always_on_top: bool,
    pub engine_id: String,
    pub model_id: String,
    pub language: SttLanguage,
    pub device_index: Option<usize>,
}

impl Default for GlobalDictationConfig {
    fn default() -> Self {
        Self {
            shortcut: "Ctrl+Space".to_string(),
            mode: HotkeyMode::Toggle,
            auto_insert_text: true,
            allow_clipboard_fallback: true,
            overlay_always_on_top: true,
            engine_id: "faster-whisper".to_string(),
            model_id: "small".to_string(),
            language: SttLanguage::Auto,
            device_index: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct GlobalDictationSnapshot {
    pub dictating: bool,
    pub hotkey: HotkeyStatus,
    pub config: GlobalDictationConfig,
    pub last_target: Option<ActiveWindowInfo>,
    pub last_insertion: Option<InsertionResult>,
    pub last_error: Option<String>,
}

#[derive(Clone)]
pub struct GlobalDictationState {
    dictating: Arc<AtomicBool>,
    seq: Arc<AtomicU64>,
    config: Arc<Mutex<GlobalDictationConfig>>,
    target: Arc<Mutex<Option<ActiveWindowInfo>>>,
    last_insertion: Arc<Mutex<Option<InsertionResult>>>,
    last_error: Arc<Mutex<Option<String>>>,
    partial_listener: Arc<Mutex<Option<EventId>>>,
    hotkey: GlobalHotkeyManager,
}

impl Default for GlobalDictationState {
    fn default() -> Self {
        Self::new()
    }
}

impl GlobalDictationState {
    pub fn new() -> Self {
        Self {
            dictating: Arc::new(AtomicBool::new(false)),
            seq: Arc::new(AtomicU64::new(1)),
            config: Arc::new(Mutex::new(GlobalDictationConfig::default())),
            target: Arc::new(Mutex::new(None)),
            last_insertion: Arc::new(Mutex::new(None)),
            last_error: Arc::new(Mutex::new(None)),
            partial_listener: Arc::new(Mutex::new(None)),
            hotkey: GlobalHotkeyManager::new(),
        }
    }

    pub fn snapshot(&self) -> GlobalDictationSnapshot {
        GlobalDictationSnapshot {
            dictating: self.dictating.load(Ordering::Relaxed),
            hotkey: self.hotkey.status(),
            config: self.config.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            last_target: self.target.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            last_insertion: self
                .last_insertion
                .lock()
                .unwrap_or_else(|e| e.into_inner())
                .clone(),
            last_error: self.last_error.lock().unwrap_or_else(|e| e.into_inner()).clone(),
        }
    }

    pub fn hotkey_status(&self) -> HotkeyStatus {
        self.hotkey.status()
    }

    pub fn update_config(&self, cfg: GlobalDictationConfig) {
        *self.config.lock().unwrap_or_else(|e| e.into_inner()) = cfg;
    }

    pub fn enable_hotkey(&self, app: AppHandle, cfg: Option<GlobalDictationConfig>) -> Result<GlobalDictationSnapshot, String> {
        let active_cfg = if let Some(next) = cfg {
            self.update_config(next.clone());
            next
        } else {
            self.config.lock().unwrap_or_else(|e| e.into_inner()).clone()
        };

        let toggle_self = self.clone();
        let toggle_app = app.clone();
        let press_self = self.clone();
        let press_app = app.clone();
        let release_self = self.clone();
        let release_app = app.clone();

        self.hotkey.start(
            &active_cfg.shortcut,
            active_cfg.mode,
            move || {
                let s = toggle_self.clone();
                let a = toggle_app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = s.toggle_dictation(a).await;
                });
            },
            move || {
                let s = press_self.clone();
                let a = press_app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = s.begin_dictation(a).await;
                });
            },
            move || {
                let s = release_self.clone();
                let a = release_app.clone();
                tauri::async_runtime::spawn(async move {
                    let _ = s.finish_dictation(a, true).await;
                });
            },
        )?;

        Ok(self.snapshot())
    }

    pub fn disable_hotkey(&self) -> GlobalDictationSnapshot {
        self.hotkey.stop();
        self.snapshot()
    }

    pub async fn toggle_dictation(&self, app: AppHandle) -> Result<GlobalDictationSnapshot, String> {
        if self.dictating.load(Ordering::Relaxed) {
            self.finish_dictation(app, true).await
        } else {
            self.begin_dictation(app).await
        }
    }

    pub async fn begin_dictation(&self, app: AppHandle) -> Result<GlobalDictationSnapshot, String> {
        if self.dictating.swap(true, Ordering::SeqCst) {
            return Ok(self.snapshot());
        }

        let cfg = self.config.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let target = detect_active_window();
        *self.target.lock().unwrap_or_else(|e| e.into_inner()) = target.clone();
        *self.last_error.lock().unwrap_or_else(|e| e.into_inner()) = None;

        let target_label = target.as_ref().map(|t| {
            if !t.process_name.is_empty() {
                t.process_name.clone()
            } else {
                t.title.clone()
            }
        });

        show_overlay(
            &app,
            &OverlayPayload {
                state: "listening".to_string(),
                preview_text: String::new(),
                target_app: target_label.clone(),
                message: Some("Listening...".to_string()),
                always_on_top: cfg.overlay_always_on_top,
            },
        );

        let stt = app.state::<SttOrchestratorState>().inner().clone();
        let audio = app.state::<AudioEngineState>().inner().clone();
        stt.clear_transcript();

        let rt = tauri::async_runtime::handle().inner().clone();
        let stt_cfg = SttSessionConfig {
            engine_id: cfg.engine_id,
            model_id: cfg.model_id,
            language: cfg.language,
            custom_vocabulary: Vec::new(),
            device_index: cfg.device_index,
            vad_threshold: Some(0.018),
            min_silence_ms: Some(750),
            partial_interval_ms: Some(1100),
            gain: Some(1.0),
        };

        if let Err(err) = stt.start(stt_cfg, &audio, app.clone(), rt) {
            self.dictating.store(false, Ordering::SeqCst);
            *self.last_error.lock().unwrap_or_else(|e| e.into_inner()) = Some(err.clone());
            update_overlay(
                &app,
                &OverlayPayload {
                    state: "error".to_string(),
                    preview_text: String::new(),
                    target_app: target_label,
                    message: Some(err.clone()),
                    always_on_top: cfg.overlay_always_on_top,
                },
            );
            return Err(err);
        }

        // Mirror live partial transcripts into the floating overlay while listening (unregistered on finish).
        if let Some(prev_id) = self
            .partial_listener
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
        {
            app.unlisten(prev_id);
        }
        let ov_app = app.clone();
        let flag = Arc::clone(&self.dictating);
        let aot = cfg.overlay_always_on_top;
        let t_lbl = target_label;
        let listener_id = app.listen("stt://partial", move |evt| {
            if !flag.load(Ordering::Relaxed) {
                return;
            }
            if let Ok(json) = serde_json::from_str::<serde_json::Value>(evt.payload()) {
                let text = json
                    .get("text")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .to_string();
                update_overlay(
                    &ov_app,
                    &OverlayPayload {
                        state: "listening".to_string(),
                        preview_text: text,
                        target_app: t_lbl.clone(),
                        message: None,
                        always_on_top: aot,
                    },
                );
            }
        });
        *self
            .partial_listener
            .lock()
            .unwrap_or_else(|e| e.into_inner()) = Some(listener_id);

        Ok(self.snapshot())
    }

    pub async fn finish_dictation(
        &self,
        app: AppHandle,
        insert_output: bool,
    ) -> Result<GlobalDictationSnapshot, String> {
        if !self.dictating.swap(false, Ordering::SeqCst) {
            return Ok(self.snapshot());
        }
        if let Some(id) = self
            .partial_listener
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .take()
        {
            app.unlisten(id);
        }

        let cfg = self.config.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let target = self.target.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let target_label = target.as_ref().map(|t| t.process_name.clone());

        if !insert_output {
            let stt = app.state::<SttOrchestratorState>().inner().clone();
            let audio = app.state::<AudioEngineState>().inner().clone();
            let _ = tokio::task::spawn_blocking(move || stt.stop_blocking(&audio)).await;
            hide_overlay(&app);
            return Ok(self.snapshot());
        }

        update_overlay(
            &app,
            &OverlayPayload {
                state: "processing".to_string(),
                preview_text: String::new(),
                target_app: target_label.clone(),
                message: Some("Finalizing transcript...".to_string()),
                always_on_top: cfg.overlay_always_on_top,
            },
        );

        let stt = app.state::<SttOrchestratorState>().inner().clone();
        let audio = app.state::<AudioEngineState>().inner().clone();
        let final_state = tokio::task::spawn_blocking(move || stt.stop_blocking(&audio))
            .await
            .map_err(|e| format!("Failed finalizing dictation: {e}"))?;

        let text = final_state.committed_text.trim().to_string();
        if text.is_empty() {
            update_overlay(
                &app,
                &OverlayPayload {
                    state: "error".to_string(),
                    preview_text: String::new(),
                    target_app: target_label,
                    message: Some("No speech detected.".to_string()),
                    always_on_top: cfg.overlay_always_on_top,
                },
            );
            let hide_app = app.clone();
            tokio::spawn(async move {
                tokio::time::sleep(Duration::from_millis(1400)).await;
                hide_overlay(&hide_app);
            });
            return Ok(self.snapshot());
        }

        if cfg.auto_insert_text {
            let seq = self.seq.fetch_add(1, Ordering::SeqCst);
            let hwnd = target.as_ref().map(|t| t.hwnd);
            let allow_cb = cfg.allow_clipboard_fallback;
            let text_clone = text.clone();
            let result = tokio::task::spawn_blocking(move || {
                insert_text_safely(&text_clone, hwnd, allow_cb, Some(seq))
            })
            .await
            .map_err(|e| format!("Insertion worker failed: {e}"))?;
            *self.last_insertion.lock().unwrap_or_else(|e| e.into_inner()) = Some(result.clone());

            update_overlay(
                &app,
                &OverlayPayload {
                    state: if result.inserted { "completed" } else { "error" }.to_string(),
                    preview_text: text,
                    target_app: target_label,
                    message: if result.inserted {
                        Some(format!("Inserted via {}", result.method))
                    } else {
                        result.error.clone()
                    },
                    always_on_top: cfg.overlay_always_on_top,
                },
            );
        } else {
            update_overlay(
                &app,
                &OverlayPayload {
                    state: "completed".to_string(),
                    preview_text: text,
                    target_app: target_label,
                    message: Some("Ready (auto-insert disabled)".to_string()),
                    always_on_top: cfg.overlay_always_on_top,
                },
            );
        }

        let hide_app = app.clone();
        tokio::spawn(async move {
            tokio::time::sleep(Duration::from_millis(1800)).await;
            hide_overlay(&hide_app);
        });
        Ok(self.snapshot())
    }

    pub fn shutdown(&self) {
        self.dictating.store(false, Ordering::SeqCst);
        self.hotkey.stop();
    }
}
