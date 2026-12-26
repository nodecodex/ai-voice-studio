# AI Voice Studio — Local AI Text-to-Speech & Dubbing Platform

A local, open-source, zero-paid-API AI Voice Studio built with **Next.js 16 (App Router)**, **FastAPI**, **SQLite**, **FFmpeg**, and a pluggable TTS model adapter architecture.

Generates natural **Hindi**, **Hinglish**, and **English** speech completely offline on your machine.

---

## Features

- **Voice to Text & Global Dictation (`/stt` + `companion/`)**: Real-time local Speech-to-Text powered by `faster-whisper` (`small` ~464 MB downloaded, optional `tiny`/`base`/`medium`/`large-v3`), Silero VAD v6 (`onnxruntime`, zero PyTorch), `PARTIAL`/`FINAL` overlap deduplication, optional rule-based text cleanup (OFF by default), SQLite transcription history + `.txt` export, and a native Windows global dictation companion (`start-dictation.bat`, `Ctrl+Space` Toggle/Push-to-Talk, non-focus-stealing `tkinter` overlay, Win32 Unicode `SendInput` + safe clipboard-paste restore).
- **Text to Speech Studio (`/tts`)**: Devanagari, Hinglish, and English script editor with live character/word/duration stats, `.txt` upload, draft saving, optional conservative Roman Hindi transliteration (never auto-translates or alters names/acronyms/numbers), segment & chunk preview, 12 speaking styles, honest model-gated controls, real Web Audio API `<canvas>` waveform player, and WAV/MP3 export.
- **Long-Script Chunk Engine**: Sentence- and paragraph-boundary preserving chunking (supports Hindi `।`/`॥`, English `.?!`, abbreviations like `Dr.`, decimals like `3.14`). Per-chunk inline text editing, speaking style override, single-chunk regeneration, Move Up/Down reordering, deletion with automatic renumbering, and FFmpeg merging (`loudnorm`, uniform sample rate/mono, custom silence gap).
- **Voice Library (`/voices`)**: Built-in Hindi (`hf_alpha`, `hf_beta`, `hm_omega`, `hm_psi`) and English voices with cached preview audio, plus authorized custom voice reference upload (magic-byte + MIME + `ffprobe` validation + mandatory permission confirmation) for cloning-capable models.
- **Dubbing Workspace (`/dubbing`)**: Extract clean mono WAV audio from video/audio uploads via FFmpeg, preview the waveform, write/paste a replacement script, synthesize replacement narration, and export WAV/MP3. *(v1 does not claim frame-accurate lip-sync, auto-transcription, or multi-speaker diarization.)*
- **My Projects (`/projects`) & Audio History (`/history`)**: Full SQLite persistence across restarts, multi-track FFmpeg audio merge, interrupted-job recovery on startup, and cleanup deletion.
- **Settings & Diagnostics (`/settings`)**: Persistent studio defaults, live RAM/disk/GPU/FFmpeg diagnostics, and honest model compatibility warnings.

---

## Verified Local Model Support

| Model | License | Download Size | Runtime | Capabilities & Limitations |
|---|---|---|---|---|
| **Kokoro v1.0 ONNX (Default)** | Apache 2.0 / MIT | **~337 MB** FP32 (`kokoro-v1.0.onnx` 310 MB + `voices-v1.0.bin` 27 MB); alternatives: FP16 (~196 MB), INT8 (~115 MB) | `onnxruntime` (CPU, `backend\.venv`) | Fast (0.38×–0.59× RTF on Ryzen 5 5600H CPU). Built-in Hindi & English voices. Mixed Devanagari/Latin Hinglish automatically splits by script run to avoid spoken `espeak-ng` `(en)`/`(hi)` markers. **No voice cloning; no native emotion exaggeration** (styles adjust speed & pauses conservatively). |
| **Chatterbox Multilingual V3 (Hindi Pack, Optional)** | MIT | **~3.06 GB** weights (+2.04 GB if adding 23-lang V3) | PyTorch (isolated `backend\.venv-chatterbox`) | Zero-shot voice cloning, emotion exaggeration, expressive Hindi. **Not auto-installed** due to disk (~8–12 GB total with PyTorch), RAM (>=6 GB free recommended), and VRAM (FP32 exceeds 4 GB VRAM; GTX 1650 FP16 is experimental). Set `MODELS_DIR` to a drive with more free space before installing. |

---

## Native Windows Desktop App (Rust + Tauri 2)

A native Windows 10/11 desktop shell lives in `src-tauri/` + `desktop/` (Vite + React 19 + TypeScript + Tailwind v4 + Zustand), preserving the local Python sidecar while moving OS-level features natively into Rust:

- **Native Audio Engine (`cpal` WASAPI)**: 16 kHz mono ring buffer, resampling, and pre-roll/hangover adaptive energy VAD.
- **Local STT Engine**: `SttEngine` trait wired to `faster-whisper` (sidecar, automatic cuBLAS-missing CPU `int8` fallback) plus an optional `whisper.cpp` CLI adapter.
- **Global Dictation & Floating Overlay**: Win32 `RegisterHotKey` (Toggle) + `GetAsyncKeyState` (Push-to-Talk), active-window detection, `WS_EX_NOACTIVATE` overlay pill, `SendInput` Unicode insertion (Hindi Devanagari + English + surrogate pairs) with safe clipboard restore, and system tray.
- **AI Text Enhancement (OFF by default)**: Offline rule formatter + optional OpenRouter/Groq clients reading API keys exclusively from Windows Credential Manager (`keyring`).
- **TTS Studio**: Local Kokoro v1.0 ONNX synthesis + optional ElevenLabs-compatible API (`keyring`).
- **Settings, History & Startup**: Persisted preferences synced to `ai_voice_studio.db`, search/delete/clear history, privacy defaults, and optional per-user Windows startup (`HKCU\...\Run`).

Run or build (sets `CARGO_TARGET_DIR=C:\cargo-target\ai-voice-studio` and `CARGO_BUILD_JOBS=2` to protect tight workspace drives/RAM):

```bat
start-desktop.bat
build-desktop-release.bat
```

See [docs/desktop-architecture.md](docs/desktop-architecture.md) for architecture details, measured benchmarks, known limitations, and the release checklist.

---

## Quick Start (Windows 11 — Web Studio)

1. **Prerequisites**: Python 3.11 (or `uv`), Node.js 20+, `pnpm` (or `npm`), and `FFmpeg`/`ffprobe` on `PATH`.
2. **Setup**: Double-click or run `setup.bat`. It creates `backend\.venv`, installs core + Kokoro packages, builds `frontend\`, and prompts you before downloading Kokoro weights (~337 MB FP32).
3. **Start**: Run `start.bat`.
   - Frontend: `http://127.0.0.1:3000`
   - Backend API & Swagger Docs: `http://127.0.0.1:8000/docs`
4. **Health Check**: Run `health-check.bat`.
5. **Stop**: Run `stop.bat`.

Manual Kokoro weight download (if skipped during setup):

```bat
backend\.venv\Scripts\python.exe scripts\download_kokoro.py --variant fp32
```

---

## Architecture

```text
AI Voice Studio/
├── backend/
│   ├── app/
│   │   ├── api/            # FastAPI routers (/api/*)
│   │   ├── core/           # Config, structured JSON logs, hardware report, security
│   │   ├── engines/        # TTSEngineAdapter + Kokoro + Chatterbox + registry
│   │   ├── models/         # SQLAlchemy ORM & SQLite WAL session
│   │   ├── schemas/        # Pydantic v2 contracts
│   │   ├── services/       # Hinglish preprocessor, chunker, FFmpeg, job manager
│   │   └── main.py         # App factory, CORS, lifespan & restart recovery
│   ├── storage/            # Runtime DB, projects, authorized voices, outputs
│   └── tests/              # Automated pytest suite (Phases 2–9)
├── frontend/               # Next.js 16 App Router + Tailwind v4 + React Query
├── models/
│   └── downloaded-models/  # Configurable via MODELS_DIR in .env
├── docs/
│   ├── architecture.md
│   └── environment-compatibility-report.md
├── scripts/
│   └── download_kokoro.py
├── setup.bat
├── start.bat
├── stop.bat
├── health-check.bat
└── .env.example
```

---

## API Overview

- `GET /api/health` · `GET /api/models`
- `GET /api/voices` · `GET /api/voices/{voice_id}/sample` · `POST /api/voices/upload` · `GET /api/voices/{voice_id}/reference` · `DELETE /api/voices/{voice_id}`
- `POST /api/tts/preview` · `POST /api/tts/generate`
- `GET /api/jobs/{job_id}` · `POST /api/jobs/{job_id}/retry` · `PATCH /api/jobs/{job_id}/chunks/{chunk_id}` · `DELETE /api/jobs/{job_id}/chunks/{chunk_id}` · `POST /api/jobs/{job_id}/chunks/reorder` · `POST /api/jobs/{job_id}/merge`
- `GET /api/generations` · `DELETE /api/generations/{job_id}`
- `GET /api/projects` · `POST /api/projects` · `GET /api/projects/{id}` · `PATCH /api/projects/{id}` · `DELETE /api/projects/{id}`
- `POST /api/audio/merge` · `GET /api/audio/{audio_id}/download` · `POST /api/dubbing/extract-audio`
- `GET /api/settings` · `PUT /api/settings`

---

## Security & Privacy

- Localhost-only binding (`127.0.0.1`) by default.
- Zero external API calls for user scripts, voice references, or outputs.
- All file lookups go through SQLite IDs with strict `resolve().relative_to(...)` path-traversal protection.
- Audio/video uploads enforce size caps, extension allowlists, MIME checks, magic-byte sniffing, and `ffprobe` validation.
- External binaries (`ffmpeg`, `ffprobe`, `nvidia-smi`) are invoked strictly via argument arrays (`shell=False`).

---

## Running Automated Tests

```bat
cd backend
.venv\Scripts\python.exe -m pytest -v
```

```bat
cd frontend
pnpm typecheck && pnpm build
```

See [environment-compatibility-report.md](docs/environment-compatibility-report.md) for host hardware constraints and exact dependency conflict notes (`numpy>=2.0.2` for Kokoro vs `numpy<2.0.0` for Chatterbox).
