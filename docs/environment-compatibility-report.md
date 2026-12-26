# Environment Compatibility Report — AI Voice Studio

Generated during **Phase 1: Environment Inspection & Architecture** on **2026-12-25**.

## 1. Host System Snapshot

| Component | Detected Value | Status | Notes |
|---|---|---|---|
| **OS** | Microsoft Windows 11 Home Single Language (10.0.26300, Build 26300, 64-bit) | OK | Target platform matches PRD |
| **CPU** | AMD Ryzen 5 5600H (6 cores / 12 threads) | OK | Fast enough for real-time Kokoro ONNX CPU inference |
| **RAM** | 15.34 GB total (**1.13 GB free at inspection time**) | WARNING | High background usage (Chrome, Memory Compression, IDE, ChatGPT). Close heavy apps before running PyTorch/Chatterbox inference |
| **Discrete GPU** | NVIDIA GeForce GTX 1650 (**4.0 GB VRAM**, Turing sm_75, Driver 610.91, CUDA UMD 13.3) | WARNING | Insufficient for FP32 Chatterbox (~6–8 GB VRAM). FP16 may barely fit short chunks; must be tested carefully |
| **Integrated GPU** | AMD Radeon Graphics (0.5 GB adapter RAM) | Info | Not used for ML inference |
| **Disk `D:\` (workspace)** | **14.67 GB free** (136.70 GB used) | WARNING | Very tight for PyTorch CUDA (~5–7 GB) + Chatterbox weights (~3.1–5.1 GB). Plenty for Kokoro ONNX (~550 MB total) |
| **Disk `C:\`** | **36.12 GB free** (288.59 GB used) | OK | Better candidate for optional large model storage via `MODELS_DIR` if needed |
| **Python (system)** | Python 3.13.7 (`C:\Python313\python.exe`) | Info | Not recommended as default ML env due to wheel constraints |
| **Python 3.11 (via `uv`)** | CPython 3.11.16 (`uv` managed) | OK | Matches PRD (`Python 3.11`) and works with both `kokoro-onnx` (`<3.14`) and `chatterbox-tts` (`>=3.10`) |
| **Node.js / npm / pnpm** | Node `v24.19.0`, npm `12.2.0`, pnpm `12.14.0` | OK | Ready for Next.js App Router frontend in Phase 4 |
| **FFmpeg / ffprobe** | FFmpeg `9.1-essentials_build` (`C:\ProgramData\chocolatey\bin\ffmpeg.exe`) | OK | Available for validation, conversion, normalization, merging, and dubbing extraction |
| **eSpeak NG (system)** | Not installed globally | Info | Handled inside Python via `espeakng-loader` (0.2.4) for Kokoro Hindi/English G2P — no manual MSI needed |
| **Git / build tools** | Git 2.51.0, `uv`, `choco`, `winget`, `rustc`/`cargo` | OK | Ready for Windows 11 setup |

## 2. Existing Workspace State

Before Phase 1 scaffolding, `d:\project-products\AI Voice Studio` contained only:
- `PRD.md` (12,604 bytes)

No existing Hugging Face (`~/.cache/huggingface`) or PyTorch (`~/.cache/torch`) model caches were found.

## 3. TTS Model Evaluation & Compatibility Matrix

All sizes below were verified live against the GitHub Releases API and Hugging Face API on 2026-12-25. **No model weights are downloaded automatically.**

### Candidate A: Kokoro v1.0 ONNX (`thewh1teagle/kokoro-onnx` + `hexgrad/Kokoro-82M`)

- **License**: Apache 2.0 (model weights), MIT (`kokoro-onnx` wrapper)
- **PyPI version**: `kokoro-onnx 0.6.1` (`requires_python >=3.10,<3.14`, requires `numpy>=2.0.2`, `espeakng-loader>=0.2.4`, `onnxruntime>=1.20.1`, `phonemizer>=3.4.0`)
- **Weights & exact sizes**:
  - `kokoro-v1.0.onnx` (FP32, best quality): **310.45 MB**
  - `kokoro-v1.0.fp16.onnx` (FP16 alternative): **169.24 MB**
  - `kokoro-v1.0.fp16-gpu.onnx` (FP16 GPU alternative): **169.24 MB**
  - `kokoro-v1.0.int8.onnx` (INT8 smallest): **88.08 MB**
  - `voices-v1.0.bin` (required, 54 voices incl. Hindi & English): **26.91 MB**
  - **Total weights**: **337.36 MB** (FP32) / **196.15 MB** (FP16) / **114.99 MB** (INT8)
- **Python runtime footprint**: ~200–250 MB (no PyTorch required)
- **RAM / VRAM**: ~300–600 MB RAM on CPU; 0 MB VRAM required
- **Languages**: Hindi (`hf_alpha`, `hf_beta`, `hm_omega`, `hm_psi`), US/UK English (`af_*`, `am_*`, `bf_*`, `bm_*`), plus other languages
- **Capabilities & honest limitations**:
  - Zero-shot voice cloning: **NOT supported**
  - Native emotion exaggeration / voice similarity sliders: **NOT supported**
  - Speed control (`0.5x–2.0x`): **Supported**
  - Speaking style presets: Mapped conservatively to speed and inter-chunk pause cadence only (explicitly disclosed in API/UI)
  - Hinglish: Mixed Devanagari + Roman/English text must be segment-split or optionally transliterated; raw Roman Hindi pronunciation via eSpeak NG is limited compared to neural multilingual LLMs
- **Hardware verdict on this machine**: **EXCELLENT FIT — Recommended first working engine.**

### Candidate B: Chatterbox Multilingual V3 / Hindi (`ResembleAI/Chatterbox-Multilingual-hi` + `ResembleAI/chatterbox`)

- **License**: MIT (weights and `chatterbox-tts` 0.1.7)
- **PyPI version**: `chatterbox-tts 0.1.7` (`requires_python >=3.10`)
- **Critical dependency conflict discovered**:
  - `chatterbox-tts 0.1.7` pins `numpy<2.0.0,>=1.24.0` on Python `<3.13`, `torch==2.6.0`, `torchaudio==2.6.0`, `transformers==5.2.0`, `diffusers==0.29.0`, `safetensors==0.5.3`, and `gradio==6.8.0`.
  - `kokoro-onnx 0.6.1` requires `numpy>=2.0.2`.
  - **Resolution**: Isolate Chatterbox inside its own optional virtual environment (`backend/.venv-chatterbox`) and invoke it through a dedicated worker adapter rather than sharing `backend/.venv`.
- **Weights & exact sizes**:
  - Hindi pack (`ResembleAI/Chatterbox-Multilingual-hi`):
    - `t3_hi.safetensors`: **2,044.67 MB** (~2.00 GB, FP32)
    - `s3gen_v3.safetensors`: **1,007.44 MB** (~0.98 GB)
    - `grapheme_mtl_merged_expanded_v1.json`: **0.07 MB**
  - Shared companion assets (`ResembleAI/chatterbox`):
    - `ve.safetensors`: **5.43 MB**
    - `mtl_tokenizer.json`: **0.06 MB**
    - `Cangjie5_TC.json`: **1.83 MB**
  - Optional 23-language checkpoint (`ResembleAI/chatterbox`, for English + multilingual/Hinglish):
    - `t3_mtl23ls_v3.safetensors`: **2,044.67 MB** (~2.00 GB)
  - **Total weights**: **~3.06 GB** (Hindi-only) or **~5.06 GB** (Hindi + 23-language V3)
- **Python runtime footprint**: ~2.5–3 GB download / **~5–7 GB installed** (PyTorch CUDA + dependencies)
- **Total disk needed**: **~8–12 GB** (very tight on `D:\` which only has **14.67 GB free**)
- **VRAM / RAM**:
  - FP32 weights alone (~3.06 GB) leave <0.9 GB on the GTX 1650 (4 GB VRAM) → **will OOM in FP32**.
  - FP16 (~1.55 GB weights) is a tight experimental fit on GTX 1650 (Turing supports FP16, not native BF16).
  - CPU fallback is supported but very slow and demands ~5–6 GB free RAM (currently only 1.13 GB free).
- **Capabilities**:
  - Zero-shot voice cloning from authorized reference audio: **Supported**
  - Emotion exaggeration control: **Supported**
  - Native Hindi & expressive narration (including PerTh audio watermarking): **Supported**
- **Hardware verdict on this machine**: **OPTIONAL / RESOURCE-CONSTRAINED.** Store weights on `C:\` (36.12 GB free) via `MODELS_DIR` if installing alongside the app, and close memory-heavy apps before inference.

## 4. Recommended Strategy

1. Use **Python 3.11.16** (already installed via `uv`) for `backend/.venv`.
2. Build **Phase 2** (database, security, FFmpeg audio pipeline, Hinglish preprocessor, chunker, background jobs, REST API, tests) with **zero automatic model downloads** and **zero mock audio**.
3. For **Phase 3**, get user confirmation on model download size:
   - **Recommended**: Download **Kokoro v1.0 ONNX (FP32, 337 MB)** first to verify real Hindi & English speech end-to-end immediately with zero hardware risk.
   - **Optional**: Install **Chatterbox Multilingual V3 Hindi (~3.06 GB weights + isolated PyTorch venv)** afterwards for expressive voice cloning (preferably pointing `MODELS_DIR` to a drive with >=15 GB free space).
