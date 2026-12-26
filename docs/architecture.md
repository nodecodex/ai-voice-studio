# Architecture & Implementation Plan — AI Voice Studio

## 1. Service Topology

- **Frontend** (Phase 4): Next.js (App Router), TypeScript, Tailwind CSS, shadcn/ui, Lucide icons, TanStack React Query on `http://127.0.0.1:3000`
- **Backend** (Phases 2–8): Python 3.11.16, FastAPI, Pydantic v2, SQLAlchemy 2, SQLite (WAL mode) on `http://127.0.0.1:8000`
- **Audio Engine**: Local FFmpeg / ffprobe subprocess pipeline (never shell-interpolated, never raw WAV byte concatenation)
- **Model Adapter Layer**:
  - `TTSEngineAdapter` abstract interface in `backend/app/engines/base.py`
  - `KokoroEngineAdapter` (lightweight CPU ONNX engine, Apache 2.0 / MIT, `backend/.venv` + `requirements-kokoro.txt`)
  - `ChatterboxEngineAdapter` (expressive multilingual/Hindi V3 engine with voice cloning, MIT, isolated optional `backend/.venv-chatterbox` + `requirements-chatterbox.txt`)
  - No silent model substitution and no mock audio fallbacks.

## 2. Directory Layout

```text
AI Voice Studio/
├── backend/
│   ├── app/
│   │   ├── api/            # FastAPI routers (/api/*)
│   │   ├── core/           # Config, logging, hardware inspection, security
│   │   ├── engines/        # Model adapter interface + Kokoro + Chatterbox + registry
│   │   ├── models/         # SQLAlchemy ORM + DB engine/session
│   │   ├── schemas/        # Pydantic v2 request/response contracts
│   │   ├── services/       # Preprocessor, chunker, audio FFmpeg service, job manager
│   │   ├── utils/          # Shared helpers
│   │   └── main.py         # App factory, CORS, lifespan hooks, startup recovery
│   ├── storage/
│   │   ├── projects/
│   │   ├── voices/
│   │   └── outputs/
│   ├── tests/              # Automated pytest suite
│   ├── pyproject.toml
│   ├── requirements.txt
│   ├── requirements-kokoro.txt
│   └── requirements-chatterbox.txt
├── frontend/               # Next.js App Router app (Phase 4)
├── models/
│   └── downloaded-models/  # Configurable via MODELS_DIR env var
├── scripts/                # Windows 11 setup/start/stop/health-check/download helpers
├── docs/
│   ├── environment-compatibility-report.md
│   └── architecture.md
├── .env.example
├── .gitignore
└── PRD.md
```

## 3. Security & Privacy Boundaries

- Binds to `127.0.0.1` by default (localhost-only); CORS allows only configured local frontend origins.
- Zero external API calls or telemetry for scripts, voice references, or outputs.
- All file paths stored in SQLite are relative keys resolved inside configured `STORAGE_DIR` / `MODELS_DIR` with strict containment checks (`resolve().is_relative_to(...)`).
- Public endpoints never accept arbitrary filesystem paths or return internal absolute paths.
- Audio uploads enforce max file size, extension allowlist, MIME/magic-byte verification, `ffprobe` validation, and explicit `consent_confirmed=true` for custom voice references.
- FFmpeg/ffprobe are invoked strictly via argument arrays (`shell=False`) with timeouts.

## 4. Phased Implementation Plan

| Phase | Scope | Verification Gate |
|---|---|---|
| **1. Environment & Architecture** | Inspect hardware/tools, check model sizes & licenses, document compatibility report & architecture, scaffold dirs/config | Report complete, directory layout created |
| **2. Backend Foundation & Compatibility** | Python 3.11 venv, SQLAlchemy schema, security/FFmpeg services, Hinglish preprocessor, chunker, model adapters, REST API, startup job recovery | `pytest` passes all Phase 2 tests |
| **3. Working TTS Engine & Sample Audio** | User approves model download size → install engine deps & weights → generate real Hindi & English WAV/MP3 samples | Playable audio verified (exists, nonzero duration, real intelligible speech) |
| **4. Frontend Dashboard** | Next.js dark-mode studio UI (Dashboard, TTS Workspace, Voice Library, My Projects, Audio History, Settings, waveform player, honest model capability badges) | Production build passes + browser E2E check |
| **5. Long-Script Chunking & Merging** | Full chunk editor UI + regenerate/reorder/delete/style per chunk + FFmpeg merge + retry failed chunks | Long multi-paragraph Hindi/English/Hinglish test merges cleanly |
| **6. Voice Library & Authorized References** | Built-in voice previews, reference audio upload + validation + consent confirmation + playback + model compatibility enforcement | Valid upload works, invalid/unconsented uploads rejected |
| **7. Dubbing Workspace** | Upload video/audio → FFmpeg extract → replacement script → synthesize narration → merge & export (no fake lip-sync claims) | Extract + generate + export flow verified |
| **8. Persistence & History** | Full project save/load/delete, audio history, settings persistence across restart | Backend restart persistence verified |
| **9. Security, Performance & Tests** | Hardening audit, path traversal tests, size limits, memory checks, full regression suite | All tests green |
| **10. Docs & Windows Scripts** | `README.md`, `setup.bat`, `start.bat`, `stop.bat`, `health-check.bat`, interactive model downloader | Clean Windows 11 startup verified |
