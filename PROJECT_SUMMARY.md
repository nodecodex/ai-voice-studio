# AI Voice Studio — Project Summary (`v0.2.0`)

**AI Voice Studio** ek **100% free, local-first, privacy-focused** platform hai jo **ElevenLabs-style Text-to-Speech (TTS)** aur **Wispr Flow-style Real-Time Speech-to-Text (STT) + Windows System-Wide Voice Dictation** ko ek hi Web Studio aur Native Windows Desktop App me combine karta hai — bina kisi mandatory paid cloud API ya login/account ke.

---

## 1. Ye Project Kya Karta Hai?

AI Voice Studio do directions me local AI voice workflows chalata hai:

- **Text → Speech (TTS):** Hindi (Devanagari), Hinglish (mixed Hindi + English), aur English scripts ko natural AI voice audio (`WAV` / `MP3`) me convert karta hai.
- **Speech → Text (STT):** Microphone se live bolkar words ko real-time text me likhta hai (`Hindi`, `English`, `Hinglish`, `Auto Detect`), automatic overlap deduplication ke saath.
- **System-Wide Dictation (Windows):** Kisi bhi Windows app (Chrome, Edge, VS Code, Notepad, Word, WhatsApp Desktop) me `Ctrl+Space` dabakar bolte hi Unicode text (including Hindi Devanagari) seedha active cursor par insert karta hai.
- **Optional AI Cleanup:** Chahe to raw transcript ko grammar, punctuation, filler removal, ya developer vocabulary rules se clean kar sakte ho (default **OFF** rehta hai).

---

## 2. Kya Problem Solve Karta Hai?

| Problem | AI Voice Studio ka Solution |
|---|---|
| Paid cloud APIs (ElevenLabs, Wispr Flow, etc.) expensive aur subscription-based hoti hain | Core TTS (`Kokoro v1.0 ONNX`), STT (`faster-whisper`), aur VAD sab **100% free & local** chalte hain |
| Cloud services me user voice aur text external servers par upload hota hai | Audio aur transcripts strictly **`127.0.0.1` localhost** par process hote hain; zero external audio upload |
| Hinglish aur technical terms (`Next.js`, `Docker`, `Rust`, `Python`) ko kai tools translate ya corrupt kar dete hain | Mixed-script run handling + custom vocabulary support se **original spoken language preserve** hoti hai |
| Browser-only web apps dusre Windows apps me globally type nahi kar sakte | Native **Rust + Tauri 2 + Win32 APIs** (`RegisterHotKey`, `GetAsyncKeyState`, `WS_EX_NOACTIVATE`, `SendInput`) real system-wide dictation dete hain |
| Hindi Devanagari keyboard typing slow hoti hai aur character-by-character simulation fail hota hai | Safe `KEYEVENTF_UNICODE` + optional clipboard backup/paste/restore fallback with duplicate prevention |
| Mandatory signup/login local tools me unnecessary friction banata hai | **No login, no account, no signup** — open karo aur seedha use karo |

---

## 3. Key Features

### A. Text-to-Speech (TTS) Studio
- Hindi, Hinglish, aur English narration with **Kokoro v1.0 ONNX** (default local model, ~337 MB FP32).
- **12 speaking styles**, speed control, draft saving, `.txt` upload, aur Web Audio API `<canvas>` waveform preview.
- **Long-Script Chunk Engine:** Paragraph/sentence boundaries (`।`, `॥`, `.`, `?`, `!`) respect karke chunking, per-chunk edit/regenerate/reorder/delete, aur FFmpeg merge (`loudnorm`, uniform sample rate, custom silence gap).
- **WAV / MP3 export** aur optional **ElevenLabs-compatible API** support (API key Windows Credential Manager me).

### B. Real-Time Speech-to-Text (STT)
- In-app **Voice to Text / Speech to Text** workspace with Start, Stop, Pause/Resume, Copy, Clear, Export TXT, Save to History.
- **PARTIAL** (provisional) aur **FINAL** (committed) state separation with boundary overlap deduplication taaki words repeat na hon.
- Configurable model selector (`tiny`, `base`, `small` installed ~464 MB, `medium`, `large-v3`; auto-download nahi hota) + language modes (`Auto Detect`, `Hindi`, `English`, `Hinglish / Mixed`).
- Custom vocabulary input for developer & domain terms.
- Automatic Windows CUDA check (`cublas64_12.dll` missing hone par CPU `int8` safe fallback).

### C. System-Wide Global Dictation & Floating Overlay (Windows)
- Global shortcut (default `Ctrl+Space`, customizable) with **Toggle** aur **Push-to-Talk** modes.
- Active window detection (`GetForegroundWindow` + process name/PID).
- Compact **always-on-top floating overlay** (`WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW`) jo user ka typing focus steal nahi karta.
- States: `IDLE`, `LISTENING`, `PROCESSING`, `COMPLETED`, `ERROR` with live preview, Stop & Cancel buttons.
- System Tray icon & menu integration.

### D. Optional AI Text Enhancement
- Default **OFF** — raw transcription kabhi overwrite nahi hota; raw & enhanced alag store hote hain.
- Modes: `raw`, `grammar_punctuation`, `professional`, `casual`, `developer`.
- **Local offline rule formatter** (zero API) + optional **OpenRouter / Groq** API integration via OS keyring.

### E. Voice Library, Dubbing, Projects & History
- Built-in Hindi & English Kokoro voices with sample previews.
- Authorized voice reference upload (magic-byte + MIME + `ffprobe` validation + consent check) for cloning-capable models (`Chatterbox Multilingual V3` optional).
- **Dubbing workspace:** Video/audio uploads se clean mono WAV extraction + replacement narration synthesis/export.
- Shared **SQLite (`ai_voice_studio.db`)** history for TTS generations, STT transcriptions, projects, and settings (search, copy, delete, clear).
- Optional per-user Windows startup (`HKCU\...\Run`, admin rights ki zaroorat nahi).

### F. SaaS Landing Page & Direct Windows Installer
- **Next.js 16 Landing Page** (`/`) styled strictly with [DESIGN.md](file:///d:/project-products/AI%20Voice%20Studio/DESIGN.md) editorial system (light `#FFFFFF` canvas, `#000000` ink, `#3B5BFF` electric blue, `#2A3FCC` deep-blue footer, sharp zero-radius `#FFE600` CTAs).
- **100% Free Forever / No Login Required** pricing section + live Windows installer download route (`/downloads/windows`).
- **NSIS Windows Installer (`v0.2.0`):** `2.39 MB`, purani running desktop app ko automatically close karke safe upgrade karta hai.

---

## 4. System Design & Architecture

```mermaid
flowchart TD
    User["User (Keyboard, Mic, Speakers)"] --> DesktopUI["Tauri 2 Desktop UI (React 19 + Vite + Zustand)"]
    User --> WebUI["Web Studio & Landing Page (Next.js 16 :3000)"]
    User --> WinApps["Active Windows App (Chrome, VS Code, Notepad, Word)"]

    DesktopUI -->|"Tauri IPC Commands & Events"| RustCore["Rust Native Core (src-tauri)"]
    DesktopUI --> Overlay["Floating Overlay (#overlay, WS_EX_NOACTIVATE)"]

    subgraph RustLayer["Native OS Layer (Rust)"]
        RustCore --> Audio["Audio Engine (cpal WASAPI 16 kHz Ring Buffer + Adaptive VAD)"]
        RustCore --> Hotkey["Global Hotkey (RegisterHotKey / GetAsyncKeyState)"]
        RustCore --> Inserter["Text Insertion (SendInput Unicode + Clipboard Restore)"]
        RustCore --> Keyring["OS Secrets (Windows Credential Manager via keyring)"]
        RustCore --> Enhance["Text Enhancement (Local Rules / Optional OpenRouter & Groq)"]
        RustCore --> SidecarMgr["Managed Sidecar Lifecycle (no shell=True)"]
    end

    Audio -->|"In-Memory PCM16 WAV"| SttTrait["SttEngine Trait (faster-whisper / whisper.cpp)"]
    SttTrait -->|"HTTP 127.0.0.1:8000"| FastAPI["Python FastAPI Sidecar (:8000)"]
    WebUI -->|"REST API (127.0.0.1:8000)"| FastAPI
    RustCore -->|"TTS / History / Settings"| FastAPI
    Inserter --> WinApps

    subgraph LocalEngine["Local AI & Persistence Layer"]
        FastAPI --> Kokoro["Kokoro v1.0 ONNX (TTS CPU)"]
        FastAPI --> Whisper["faster-whisper small int8 + Silero VAD v6 (STT)"]
        FastAPI --> FFmpeg["FFmpeg / ffprobe (WAV/MP3 Merge & Extract)"]
        FastAPI --> SQLite["SQLite WAL (ai_voice_studio.db)"]
    end
```

### Repository Layout

```text
AI Voice Studio/
├── src-tauri/          # Native Rust + Tauri 2 desktop backend, Win32 APIs, NSIS script
├── desktop/            # Desktop React 19 + Vite + Tailwind v4 + Zustand UI (+ #overlay)
├── frontend/           # Next.js 16 App Router SaaS landing page + Web Studio
├── backend/            # Python 3.11 FastAPI sidecar (TTS, STT, FFmpeg, SQLite WAL)
├── models/             # Local AI weights (kokoro/, whisper/) — configurable via MODELS_DIR
├── companion/          # Standalone Win32 Python dictation prototype
├── scripts/            # Consent-based model download scripts (Kokoro / Whisper)
├── docs/               # Architecture, STT plan, environment compatibility report
├── DESIGN.md           # Editorial UI design system (colors, type, sharp yellow CTAs)
├── build-desktop-release.bat
└── start-desktop.bat / start.bat / setup.bat / stop.bat
```

### Real-Time Dictation Audio Pipeline
`Microphone` → `cpal WASAPI (48 kHz stereo)` → `Linear Resample (16 kHz mono)` → `Ring Buffer` → `VAD (pre-roll + hangover)` → `In-Memory PCM16 WAV` → `faster-whisper / SttEngine` → `PARTIAL / FINAL Overlap Dedup` → `Optional Enhancement (OFF by default)` → `Win32 Unicode SendInput / Clipboard Fallback`.

---

## 5. Kaise Useful Hai? (Real-World Use Cases)

- **Developers:** VS Code, terminal, ya AI chat me Hinglish/English bolkar fast prompts, comments, documentation likhna — technical keywords preserve hote hain.
- **Content Creators & YouTubers:** Hindi, Hinglish, aur English video voiceovers, narration, aur dubbed replacement audio bina expensive subscriptions ke generate karna.
- **Daily Typing & Messaging:** WhatsApp Desktop, Chrome, Word, aur Notepad me bina typing speed ke pressure ke Hindi/English dictate karna.
- **Students & Writers:** Long-form notes, scripts, aur transcripts locally save, edit, export (`.txt`), aur search karna.
- **Privacy-Sensitive Teams:** Confidential scripts aur voice recordings ko machine se bahar bheje bina local hardware par process karna.

---

## 6. Technology Stack

| Layer | Technologies |
|---|---|
| **Desktop Shell** | **Rust** (edition 2021), **Tauri 2** (`tray-icon`), `tokio`, `reqwest` (`rustls-tls`), `serde` / `serde_json` |
| **Native Windows & Audio** | `cpal 0.15` (WASAPI), `windows-sys 0.61` (`RegisterHotKey`, `GetAsyncKeyState`, `SendInput`, `WS_EX_NOACTIVATE`), `keyring 3` (Windows Credential Manager) |
| **Desktop Frontend** | **React 19**, **TypeScript 5.9**, **Vite 7**, **Tailwind CSS v4**, **Zustand 5**, `lucide-react` |
| **Web Frontend & Landing** | **Next.js 16.5** (App Router, Turbopack), **React 19.3**, **Tailwind CSS v4**, **TanStack React Query 5**, **Playwright 1.66** |
| **Local Backend Sidecar** | **Python 3.11**, **FastAPI**, **Uvicorn**, **Pydantic v2**, **SQLAlchemy 2**, **NumPy**, **SoundFile**, **psutil**, **pytest** |
| **Local AI / Speech Models** | **Kokoro v1.0 ONNX** (`kokoro-onnx 0.6.1`, Apache 2.0/MIT, ~337 MB FP32), **faster-whisper 1.2.1** (`small int8`, ~464 MB), **Silero VAD v6** (ONNX, zero PyTorch), optional `whisper.cpp` CLI adapter & optional `Chatterbox Multilingual V3` |
| **Media & Storage** | **FFmpeg / ffprobe**, **SQLite (WAL mode)**, atomic JSON settings (`%APPDATA%\com.aivoicestudio.desktop\`), `NSIS v3.13` installer |
| **Optional Cloud (BYOK Only)** | OpenRouter / Groq (text enhancement), ElevenLabs-compatible API (TTS) — strictly optional, OFF by default, keys stored only in OS keyring |
| **Design System** | [DESIGN.md](file:///d:/project-products/AI%20Voice%20Studio/DESIGN.md) (`#FFFFFF`, `#000000`, `#3B5BFF`, `#2A3FCC`, `#FFE600`, zero gradients, sharp zero-radius CTAs) |

---

## 7. Security, Privacy & Performance Snapshot

### Privacy & Security
- **Localhost-only:** Backend `127.0.0.1:8000` par bind hota hai; core audio/text kabhi bahar upload nahi hota.
- **No Frontend Secrets:** Optional API keys sirf Rust `keyring` → Windows Credential Manager me rehti hain.
- **No Raw Audio Retention by Default:** `store_raw_audio = false`; microphone sirf active dictation me capture karta hai.
- **Safe Process & File Handling:** `ffmpeg`/`ffprobe`/sidecar strictly argument arrays (`shell=False`) se invoke hote hain; upload validation (size, extension, MIME, magic bytes, `ffprobe`) aur `resolve().relative_to(...)` path-traversal checks active hain.

### Measured Benchmarks (Ryzen 5 5600H, 16 GB RAM, GTX 1650 4 GB, Win 11)
- **STT (`faster-whisper-small`, CPU `int8` via Rust `SttEngine`):** English `0.36× RTF`, Hindi `0.42× RTF`, Hinglish `0.43× RTF`.
- **TTS (`Kokoro v1.0 ONNX`, CPU):** `0.38×–0.59× RTF`; live Rust end-to-end WAV test `2.65s` audio in `3.29s`.
- **Native WASAPI Capture:** 48 kHz stereo → 16 kHz mono, 3 restart cycles, `0` dropped samples.
- **Automated Tests:** `28/28` Python `pytest`, `22/22` Rust unit/hardware tests (`0` clippy warnings), `14/14` Desktop Playwright checks (`1280×800` & `390×844`, `0` errors, `0` overflow).

### Known Limitations
- Full TTS/STT ke liye local Python `.venv`, FFmpeg, aur downloaded models machine par hone zaroori hain (1+ GB weights installer ke andar bundle nahi kiye gaye).
- `whisper.cpp` adapter ready hai par binary/GGML models user-supplied hain (preinstalled nahi).
- CUDA `cublas64_12.dll` missing hone par `faster-whisper` automatically CPU `int8` par fallback karta hai.
- `small` model par Hindi/Hinglish me kabhi-kabhi minor Devanagari spelling quirks aa sakte hain.

---

## 8. Quick Build & Install Reference (`v0.2.0`)

- **Latest Windows Installer (`2.39 MB`):** `C:\cargo-target\ai-voice-studio\release\bundle\nsis\AI-Voice-Studio_0.2.0_x64-setup.exe`
  - **SHA-256:** `315871919D7FEA3D927FA139959E0DACEB595E1810BF63249FA55461C1250C68`
- **Desktop Build Script:** `build-desktop-release.bat` (auto-reads version from `src-tauri/tauri.conf.json`, uses `CARGO_TARGET_DIR=C:\cargo-target\ai-voice-studio`, `CARGO_BUILD_JOBS=2`)
- **Web Studio Start:** `start.bat` (`http://127.0.0.1:3000`, backend `http://127.0.0.1:8000`)
- **More Docs:** [README.md](file:///d:/project-products/AI%20Voice%20Studio/README.md) · [docs/desktop-architecture.md](file:///d:/project-products/AI%20Voice%20Studio/docs/desktop-architecture.md) · [DESIGN.md](file:///d:/project-products/AI%20Voice%20Studio/DESIGN.md)
