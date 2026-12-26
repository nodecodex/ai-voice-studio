# Real-Time AI Speech-to-Text (STT) & Global Dictation — Architecture & Plan

Generated during **STT Phase 1: Existing Project Inspection & Architecture**.

## 1. Existing Architecture Inspection

- **Frontend**: Next.js 16.5.3 (App Router, TypeScript, Tailwind v4, React Query) on `127.0.0.1:3000`.
- **Backend**: FastAPI + Python 3.11.16 (`backend/.venv`) + SQLite (WAL mode) on `127.0.0.1:8000`.
- **Desktop shell**: **None** (web-only architecture today).
  - Therefore, **Mode B (Global Windows Dictation)** cannot rely on browser APIs. It will use a dedicated lightweight native Windows companion service (`companion/`) built with Python 3.11 + `tkinter` (already bundled) + Win32 `RegisterHotKey` + Win32 `SendInput` Unicode insertion + safe clipboard-paste fallback with restore.
- **Audio input hardware detected**:
  - `Microphone Array (AMD Audio Device)` (active Windows AudioEndpoint)
- **Host constraints**:
  - RAM: `15.34 GB` total (**`1.52 GB` free at inspection** — tight!)
  - Disk: `D:\` **`13.69 GB` free**, `C:\` **`39.49 GB` free**
  - GPU: `NVIDIA GeForce GTX 1650` (**`4 GB` VRAM**, Turing sm_75)
  - Existing venv packages: `numpy==2.4.6`, `onnxruntime==1.32.0`, `soundfile==0.14.0`, `cffi==2.1.1`, `websockets==17.4`, `tkinter` present.
- **Existing TTS isolation**: All TTS logic stays untouched in `backend/app/engines/` and `backend/app/services/`. All STT logic lives in `backend/app/stt/`.

## 2. Engine Evaluation: `faster-whisper` vs `whisper.cpp`

| Factor | `faster-whisper 1.2.1` (Selected Primary) | `whisper.cpp` (Future Adapter) |
|---|---|---|
| **Runtime** | CTranslate2 (`ctranslate2 4.9.5`) Python wheels, zero manual C++ build on Windows | Requires native binary compilation or external prebuilt exe |
| **Hindi / English / Hinglish** | Strong multilingual Whisper weights; supports `initial_prompt` conditioning for Hinglish & technical terms | Same Whisper weights, equivalent accuracy |
| **VAD** | Bundles **Silero VAD ONNX** assets — runs directly via existing `onnxruntime==1.32.0` (**zero PyTorch needed!**) | Needs separate VAD integration |
| **CPU performance** | Fast `int8` quantization on Ryzen 5 5600H (6C/12T) | Very fast native AVX2/GGML |
| **GPU performance** | CUDA `int8_float16` / `float16` (with automatic safe CPU fallback) | Vulkan / CUDA |
| **Package conflict** | Compatible with existing `numpy==2.4.6` & `onnxruntime==1.32.0` | N/A |

**Decision**: Use **`faster-whisper`** as primary adapter behind `STTEngineAdapter`, keeping `whisper.cpp` pluggable later without touching API/UI.

## 3. Verified Model Sizes (HuggingFace API, Zero Auto-Downloads)

| Model | Exact Download Size | Est. RAM (INT8 CPU) | Hindi / Hinglish Quality | Fit on This PC |
|---|---:|---:|---|---|
| `tiny` | **74.6 MB** | ~400 MB | Weak on Hindi & code-switching | Fits easily (English tests / ultra-fast) |
| `base` | **141.0 MB** | ~500 MB | Basic Hindi & English | Fits easily (good lightweight starter) |
| `small` | **463.7 MB** | ~1.0 GB | **Best balance for Hindi / English / Hinglish** | **Recommended default** |
| `medium` | **1,459.7 MB** | ~2.5 GB | Strong Hindi & Hinglish | Tight while heavy apps are open |
| `large-v3` | **2,947.7 MB** | ~4.5–6.0 GB | Best accuracy | Exceeds GTX 1650 4 GB VRAM & tight on free RAM |

## 4. Real-Time Pipeline Design (No Fake Token Streaming)

`faster-whisper` transcribes utterances/windows rather than emitting native incremental tokens. Phase 3 will orchestrate streaming cleanly:

```text
Microphone (16 kHz mono PCM via sounddevice)
  → Ring Buffer + Pre-Roll (300 ms)
  → Silero VAD (ONNX via existing onnxruntime — zero PyTorch)
  → Sliding Window Scheduler (configurable chunk & partial interval)
  → FasterWhisperAdapter (singleton, int8 CPU or CUDA with fallback)
  → PARTIAL / FINAL Transcript State Machine (sequence_number + longest-prefix / timestamp dedup)
  → Optional AI Formatter (OFF by default — preserves meaning & technical terms)
  → In-App WebSocket UI (Mode A) OR Win32 Unicode Text Insertion (Mode B)
```

## 5. Security & Privacy Boundaries

- Zero audio transmitted to external servers by default.
- Microphone is captured strictly while dictation is active (`start`/`pause`/`resume`/`stop` explicit state machine).
- Audio lives in memory buffers only (no unnecessary temp WAV files written to disk).
- Uploaded audio for `/api/stt/transcribe` reuses `validate_upload_bytes` (magic bytes, MIME, size caps).
- Companion service binds/communicates over localhost `127.0.0.1` only.

## 6. 10-Phase Roadmap

| Phase | Scope | Status |
|---|---|---|
| **1** | Inspect architecture, audio hardware, model sizes & plan | Complete |
| **2** | `requirements-stt.txt`, `STTEngineAdapter`, `FasterWhisperAdapter`, `sounddevice` 16 kHz mic capture, `/api/stt/*` REST API, `download_whisper.py`, tests | Complete (pending model download choice for real-speech test) |
| **3** | Silero VAD (ONNX) + sliding-window streaming orchestrator + `PARTIAL`/`FINAL` dedup + `/api/stt/ws` WebSocket + real Hindi/English/Hinglish latency test | Next |
| **4** | In-app **Voice to Text** page (`/stt`) in sidebar with live mic level, pause/resume, progressive text, copy/export/save | Planned |
| **5** | Native Windows companion (`companion/`) with customizable global hotkey (`Ctrl+Space`, Toggle & Push-to-Talk) + Win32 Unicode `SendInput` & clipboard-paste restore | Planned |
| **6** | Non-focus-stealing draggable always-on-top floating recording overlay (`tkinter`, `IDLE`/`LISTENING`/`PROCESSING`/`COMPLETED`/`ERROR`) | Planned |
| **7** | Optional AI text enhancement (OFF by default: punctuation, filler removal, paragraph formatting, preserve technical terms) | Planned |
| **8** | `Transcription` SQLAlchemy table, Voice Typing settings UI, history edit/copy/delete/export | Planned |
| **9** | Full real-speech benchmark (Hindi/English/Hinglish/tech words/disconnection/duplicate prevention/Chrome/Notepad/VS Code) & security sweep | Planned |
| **10** | Docs & Windows companion launch script integration (`start-dictation.bat`, README update) | Planned |
