use crate::sidecar::{BackendStatus, SidecarState};
use serde::Serialize;
use tauri::State;

#[derive(Debug, Clone, Serialize)]
pub struct AppInfo {
    pub name: String,
    pub version: String,
    pub os: String,
    pub arch: String,
    pub runtime: String,
    pub backend_url: String,
    pub phase_completed: u8,
}

#[derive(Debug, Clone, Serialize)]
pub struct PhaseItem {
    pub phase: u8,
    pub name: String,
    pub status: String,
    pub summary: String,
}

#[tauri::command]
pub fn get_app_info(state: State<'_, SidecarState>) -> AppInfo {
    AppInfo {
        name: "AI Voice Studio".to_string(),
        version: env!("CARGO_PKG_VERSION").to_string(),
        os: std::env::consts::OS.to_string(),
        arch: std::env::consts::ARCH.to_string(),
        runtime: "Tauri 2 + Rust + React/Vite".to_string(),
        backend_url: state.backend_url().to_string(),
        phase_completed: 10,
    }
}

#[tauri::command]
pub async fn get_backend_status(state: State<'_, SidecarState>) -> Result<BackendStatus, String> {
    Ok(state.status().await)
}

#[tauri::command]
pub async fn start_backend_sidecar(state: State<'_, SidecarState>) -> Result<BackendStatus, String> {
    state.ensure_running().await
}

#[tauri::command]
pub async fn stop_backend_sidecar(state: State<'_, SidecarState>) -> Result<BackendStatus, String> {
    state.stop_if_managed_blocking();
    Ok(state.status().await)
}

#[tauri::command]
pub fn get_phase_status() -> Vec<PhaseItem> {
    vec![
        PhaseItem {
            phase: 1,
            name: "Repository Audit".to_string(),
            status: "complete".to_string(),
            summary: "Inspected TTS, STT, SQLite schema, WebView2, MSVC, disk and RAM constraints."
                .to_string(),
        },
        PhaseItem {
            phase: 2,
            name: "Rust Desktop Foundation".to_string(),
            status: "complete".to_string(),
            summary: "Tauri 2 shell, React/Vite/TS/Tailwind/Zustand UI, managed Python sidecar lifecycle."
                .to_string(),
        },
        PhaseItem {
            phase: 3,
            name: "Rust Audio Engine".to_string(),
            status: "complete".to_string(),
            summary: "Native cpal 16 kHz capture, ring buffer, resampling, and pre-roll/hangover adaptive energy VAD."
                .to_string(),
        },
        PhaseItem {
            phase: 4,
            name: "Local STT Engine".to_string(),
            status: "complete".to_string(),
            summary: "SttEngine trait wired to faster-whisper sidecar + honest whisper.cpp adapter, live partial/final dedup, and EN/HI/Hinglish benchmark."
                .to_string(),
        },
        PhaseItem {
            phase: 5,
            name: "Global Dictation & Overlay".to_string(),
            status: "complete".to_string(),
            summary: "Native Win32 global hotkeys (Toggle/PTT), active-window detection, WS_EX_NOACTIVATE overlay, Unicode SendInput + clipboard restore, and system tray."
                .to_string(),
        },
        PhaseItem {
            phase: 6,
            name: "AI Text Enhancement".to_string(),
            status: "complete".to_string(),
            summary: "Optional local + OpenRouter/Groq enhancement with Windows Credential Manager secrets (OFF by default, raw kept separate)."
                .to_string(),
        },
        PhaseItem {
            phase: 7,
            name: "TTS Studio Integration".to_string(),
            status: "complete".to_string(),
            summary: "Full Kokoro TTS synthesis, voice previews, WAV/MP3 export, plus optional ElevenLabs-compatible API (OS keyring)."
                .to_string(),
        },
        PhaseItem {
            phase: 8,
            name: "SQLite & Settings".to_string(),
            status: "complete".to_string(),
            summary: "Persisted desktop preferences synced to SQLite, interactive history delete/clear/export, privacy defaults, and optional HKCU Windows startup."
                .to_string(),
        },
        PhaseItem {
            phase: 9,
            name: "Testing & Optimization".to_string(),
            status: "complete".to_string(),
            summary: "28/28 pytest, 22/22 Rust tests incl. sustained WASAPI restarts, clippy clean, exe startup/RAM & UI responsive verified."
                .to_string(),
        },
        PhaseItem {
            phase: 10,
            name: "Production Installer".to_string(),
            status: "complete".to_string(),
            summary: "Windows NSIS/MSI release bundle, desktop architecture docs, release checklist, and final build verification."
                .to_string(),
        },
    ]
}
