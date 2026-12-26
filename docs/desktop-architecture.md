# AI Voice Studio — Native Rust Desktop Architecture

Local-first Windows 10/11 desktop application built with **Tauri 2 + Rust + React 19 + TypeScript + Vite + Tailwind v4 + Zustand**, reusing the existing Python FastAPI sidecar (`127.0.0.1:8000`) for Kokoro v1.0 ONNX TTS, FFmpeg audio processing, and `faster-whisper` STT.

## Component Overview

```text
desktop/ (Vite + React 19 + TS + Tailwind v4 + Zustand)
  ├── Dashboard, Speech to Text, Text to Speech, AI Text Enhancement, History, Settings
  └── #overlay (compact always-on-top dictation pill)
        │  Tauri IPC commands + events (audio://*, stt://*, overlay://*)
src-tauri/ (Rust + Tauri 2)
  ├── sidecar.rs                  Managed Python FastAPI lifecycle (no shell=True, CREATE_NO_WINDOW)
  ├── audio/
  │   ├── audio_buffer.rs         Fixed 16 kHz mono ring buffer + stateful linear resampler
  │   ├── vad.rs                  VoiceActivityDetector trait + AdaptiveEnergyVad (320 ms pre-roll, 750 ms hangover)
  │   └── capture.rs              Dedicated OS thread owning !Send cpal WASAPI stream
  ├── transcription/
  │   ├── engine.rs               SttEngine trait, in-memory PCM16 WAV encoder, Devanagari+Latin overlap dedup
  │   ├── faster_whisper.rs       Local sidecar adapter (multipart in-memory WAV, zero temp files)
  │   ├── whisper_cpp.rs          Optional whisper-cli.exe adapter (no -tr auto-translation)
  │   ├── model_manager.rs        Local model discovery (never auto-downloads)
  │   └── orchestrator.rs         Serialized worker connecting AudioEngineState → PARTIAL/FINAL events
  ├── windows/
  │   ├── active_window.rs        GetForegroundWindow + QueryFullProcessImageNameW
  │   ├── global_hotkey.rs        RegisterHotKey (Toggle) + GetAsyncKeyState (Push-to-Talk)
  │   ├── text_insertion.rs       SendInput KEYEVENTF_UNICODE + safe clipboard backup/paste/restore + debounce
  │   ├── overlay.rs              WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW positioning & event control
  │   ├── dictation_service.rs    Hotkey → active window → overlay → STT → insertion coordinator
  │   └── tray.rs                 Tauri 2 System Tray icon & menu
  ├── services/
  │   ├── secrets.rs              Windows Credential Manager (`keyring`), crate-private reads only
  │   └── enhancement.rs          OFF by default; local rule formatter + optional OpenRouter/Groq clients
  └── database/
      ├── settings.rs             Atomic `%APPDATA%\com.aivoicestudio.desktop\desktop-settings.json` synced to SQLite
      ├── history.rs              Search/delete/clear wrappers against shared `ai_voice_studio.db`
      └── autostart.rs            Optional `HKCU\...\Run` startup key (no admin rights)
```

## Build & Run Commands

Always set `CARGO_TARGET_DIR` to a drive with ample free space if your workspace drive is tight (e.g. `C:\cargo-target\ai-voice-studio`):

```powershell
# Development desktop window
.\start-desktop.bat

# Release executable + Windows NSIS/MSI installers
.\build-desktop-release.bat

# Rust unit + live hardware/sidecar tests
cd src-tauri
$env:CARGO_TARGET_DIR = "C:\cargo-target\ai-voice-studio"
$env:CARGO_BUILD_JOBS = "2"
cargo test --lib -- --nocapture

# Frontend typecheck & production bundle
cd ..\desktop
pnpm build
```

## Security & Privacy Defaults

- **100% local-first**: STT and Kokoro TTS run strictly on `127.0.0.1`; zero external audio upload by default.
- **No frontend secrets**: OpenRouter, Groq, and ElevenLabs API keys live exclusively in Windows Credential Manager via Rust `keyring` and are never returned over IPC.
- **AI Enhancement OFF by default**: Raw transcriptions are stored and displayed separately from enhanced text.
- **No raw audio retention by default**: `store_raw_audio = false`; capture buffers stay in memory.
- **No admin required**: Uses `HKCU\...\Run` for optional startup and standard Win32 user-session APIs.

## Measured Test Results (Host: Ryzen 5 5600H, GTX 1650 4 GB, 16 GB RAM, Win 11)

- **Backend regression (`pytest -v`)**: `28 passed, 0 failed` (`60.34s`).
- **Rust Clippy (`--lib --tests -- -D warnings`)**: `0 warnings, 0 errors`.
- **Rust tests (`cargo test --lib`)**: `22 passed, 0 failed` (`11.95s`).
  - Native WASAPI capture (`Microphone Array (AMD Audio Device)`, 48 kHz stereo → 16 kHz mono): 3 restart cycles, `0` dropped samples.
  - Real `faster-whisper-small` (CPU `int8`) via Rust `SttEngine`: EN `0.31–0.40× RTF` (exact), HI `0.38–0.46× RTF`, Hinglish `0.42–0.56× RTF`.
  - Live Kokoro v1.0 ONNX synthesis via Rust: `2.65s` WAV output, clean job deletion.
- **Desktop UI audit (Playwright)**: `14/14` routes/overlay checks passed (`1280×800` & `390×844`), `0` errors, `0` overflow.
- **Host process startup/RAM**: `ai-voice-studio-desktop.exe` `WorkingSet = 42.5 MB`, `CPU = 0.14s` (WebView2 renderer and Python sidecar allocate separately).

## Known Limitations

- **Sidecar required for full TTS/STT**: The NSIS/MSI installers bundle the native Tauri desktop binary and frontend assets; local Python `.venv`, FFmpeg, and downloaded AI models (`models/downloaded-models/`) must be present relative to the repo/deployment directory (not bundled into the installer to avoid 1+ GB downloads).
- **`whisper.cpp` not preinstalled**: Adapter is implemented and honest; requires a user-supplied `whisper-cli.exe` (`WHISPER_CPP_BIN` or `tools/whisper-cpp/`) and GGML models under `models/downloaded-models/whisper-cpp/`.
- **Missing CUDA `cublas64_12.dll`**: On hosts without CUDA 12 runtime DLLs, `faster-whisper` automatically falls back to CPU `int8`.
- **Whisper `small` Hindi quirks**: Devanagari and English technical terms are preserved without translation, but occasional Hindi spelling errors occur on the `small` model.
- **VAD engine**: Native Rust capture uses `AdaptiveEnergyVad` (adaptive RMS + ZCR + pre-roll/hangover); Silero VAD v6 ONNX remains active in the Python sidecar path.

## Release Checklist

- [x] `desktop/` `tsc --noEmit && vite build` clean
- [x] `src-tauri/` `cargo clippy --lib --tests -- -D warnings` clean
- [x] `src-tauri/` `cargo test --lib` (`22/22`) passing
- [x] `backend/` `pytest -v` (`28/28`) passing
- [x] Windows icons (`32x32.png`, `128x128.png`, `128x128@2x.png`, `icon.ico`) & bundle metadata configured
- [x] Release NSIS installer built: `C:\cargo-target\ai-voice-studio\release\bundle\nsis\AI-Voice-Studio_0.1.0_x64-setup.exe` (`1.84 MB`), wrapping `ai-voice-studio-desktop.exe` (`5.47 MB`, `WorkingSet = 32.2 MB` host process) via [ai-voice-studio.nsi](file:///d:/project-products/AI%20Voice%20Studio/src-tauri/installer/ai-voice-studio.nsi)
- [ ] Manual interactive check: test `Ctrl+Space` & Hindi Unicode insertion in Chrome, Edge, Notepad, VS Code, WhatsApp Desktop
- [ ] Manual optional check: test OpenRouter/Groq & ElevenLabs with user API keys
- [ ] Manual clean-machine install check of the NSIS setup installer (and ensure backend `.venv`, FFmpeg, and downloaded models are deployed alongside it)
