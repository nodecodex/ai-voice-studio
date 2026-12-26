# Project: AI Voice Studio — Local AI Text-to-Speech & Dubbing Platform

Act as a Senior AI Engineer, Full-Stack Developer, Python ML Engineer, UI/UX Designer, and DevOps Engineer.

Build a production-quality, locally running AI Voice Studio that generates natural, expressive, human-like narration from text scripts.

The target voice quality should be comparable in style to ElevenLabs, but the entire primary workflow must use free, locally running, open-source models without paid API dependencies.

## 1. Primary objectives

Build an application that allows users to:

- Paste or upload scripts.
- Generate natural Hindi, Hinglish, and English narration.
- Select male and female voices.
- Upload an authorized voice reference recording for voice cloning or voice conditioning.
- Control speaking style, emotions, pace, and expressiveness.
- Generate long-form narration without truncation.
- Preview, regenerate, and download audio.
- Save previous projects and generated audio.
- Generate dubbing in multiple segments and merge them into one audio file.

Do not use ElevenLabs API, paid cloud TTS APIs, or paid LLM APIs in the default implementation.

## 2. First inspect the development environment

Before implementing anything, inspect:

- Windows version.
- Python version.
- Node.js and npm versions.
- Available RAM.
- Available disk space.
- GPU model, VRAM, and CUDA availability.
- FFmpeg availability.
- Existing project directory and dependencies.

Create an environment compatibility report.

Do not assume an NVIDIA GPU exists.

Support:
1. NVIDIA GPU acceleration where compatible.
2. CPU inference as a fallback.
3. Clear warnings when the machine does not have enough memory.

Do not automatically download large AI models without informing the user about their approximate download size and storage requirements.

## 3. Technology stack

Frontend:
- Next.js (App Router)
- TypeScript
- Tailwind CSS
- shadcn/ui
- Lucide icons
- React Query or equivalent server-state management

Backend:
- Python 3.11
- FastAPI
- Pydantic
- SQLAlchemy
- SQLite

AI:
- Primary candidate: Chatterbox Multilingual V3.
- Evaluate its Hindi language pack.
- Evaluate Kokoro as a lightweight alternative.
- Use only models whose licenses permit the intended use.
- Check model availability, maintenance status, installation requirements, and hardware compatibility before selecting a default.
- Build a model adapter architecture so models can be replaced without rewriting the application.

Audio:
- FFmpeg
- SoundFile
- Librosa where necessary

Storage:
- Local filesystem for audio files.
- SQLite for project metadata and settings.

## 4. Application architecture

Create two independent services:

Frontend: http://localhost:3000

Backend: http://localhost:8000

Suggested architecture:

frontend/
  app/
  components/
  hooks/
  lib/
  types/

backend/
  app/
    api/
    core/
    models/
    schemas/
    services/
    engines/
    utils/
  storage/
    projects/
    voices/
    outputs/
  tests/

models/
  downloaded-models/

scripts/
docs/

Use environment variables for configurable paths and settings.

Never expose internal filesystem paths or unrestricted file access through public endpoints.

## 5. Main UI design

Create a premium dark-themed dashboard.

Design inspiration:
- ElevenLabs
- Descript
- Professional audio production software

Design requirements:
- Clean dark interface.
- Modern typography.
- Professional spacing.
- Responsive design.
- Smooth loading states.
- Audio waveform visualization.
- No unnecessary gradients or decorative elements.
- Accessible controls.

Main navigation:

1. Dashboard
2. Text to Speech
3. Voice Library
4. My Projects
5. Audio History
6. Settings

## 6. Text-to-Speech workspace

Create a professional script editor.

Required features:

- Large text editor.
- Character count.
- Word count.
- Estimated speech duration.
- Paste text.
- Upload TXT files.
- Clear script.
- Save draft.
- Generate speech.

Language options:
- Hindi
- English
- Hinglish

Important: Hinglish means mixed Hindi and English, including Roman Hindi.

Implement script preprocessing carefully:
- Preserve original script.
- Do not translate the user's text automatically.
- Allow Roman Hindi transliteration as an optional operation.
- Detect English and Hindi segments where possible.
- Provide language-specific pronunciation handling.
- Let the user preview normalized text before generation.

Do not silently change names, numbers, technical words, or abbreviations.

## 7. Voice library

Create a voice library with:

- Male voices.
- Female voices.
- Voice preview.
- Voice name.
- Language support.
- Voice description.
- Voice type.
- Model compatibility.

Allow users to add their own authorized voice references.

Voice reference workflow:
1. Upload WAV, MP3, or supported audio.
2. Validate file format and duration.
3. Listen to the reference recording.
4. Confirm the user has permission to use the voice.
5. Save the reference in the local voice library.
6. Use it for supported voice-conditioned generation.

Do not claim that every model supports arbitrary voice cloning. Show the actual capabilities of each model.

Do not imitate a real person's voice without their authorization.

## 8. Emotion and speaking controls

Create these speaking styles:

- Natural
- Conversational
- Professional
- Cinematic
- Storytelling
- Documentary
- Excited
- Sad
- Serious
- Motivational
- Calm
- Dramatic

Provide controls for:
- Speaking speed.
- Expressiveness.
- Voice similarity where supported.
- Emotion exaggeration where supported.
- Generation parameters.

Use model-specific controls and sensible defaults.

Do not pretend that an emotion selector works if the selected model cannot implement it.

## 9. Long script processing engine

This is a critical feature.

Long scripts must not fail because of model input-length restrictions.

Implement:

1. Text validation.
2. Sentence detection.
3. Paragraph detection.
4. Intelligent chunking.
5. Preservation of sentence boundaries.
6. Per-chunk synthesis.
7. Retry failed chunks.
8. Audio normalization.
9. Silence management.
10. Final audio merging.

Each chunk should maintain consistent voice settings.

Allow the user to:
- Regenerate an individual chunk.
- Preview an individual chunk.
- Change a chunk's speaking style.
- Reorder chunks.
- Delete a chunk.
- Merge all chunks.

Never concatenate audio by simply joining raw WAV bytes. Use FFmpeg or a proper audio-processing pipeline with consistent sample rate, channel count, and encoding.

## 10. Dubbing workspace

Build a separate dubbing workspace.

Initial version:
- Upload an existing video or audio file.
- Extract audio using FFmpeg.
- Upload or enter the translated script.
- Generate the replacement narration.
- Merge narration into a new audio track.
- Export the final audio.

Future-ready architecture:
- Automatic transcription.
- Subtitle generation.
- Timestamp alignment.
- Speaker detection.
- Multiple speaker dubbing.
- Video audio-track replacement.
- Background audio preservation.

Do not claim frame-accurate lip-sync in the first version.

## 11. API endpoints

Implement these endpoints:

GET /api/health

GET /api/models

GET /api/voices

POST /api/voices/upload

DELETE /api/voices/{voice_id}

POST /api/tts/preview

POST /api/tts/generate

GET /api/jobs/{job_id}

POST /api/jobs/{job_id}/retry

GET /api/projects

POST /api/projects

GET /api/projects/{project_id}

DELETE /api/projects/{project_id}

POST /api/audio/merge

GET /api/audio/{audio_id}/download

POST /api/dubbing/extract-audio

Use background jobs for long-running inference.

Return job IDs immediately and expose generation progress through polling or WebSockets.

Implement proper validation, error responses, and logging.

## 12. Database schema

Create SQLAlchemy models:

UserSettings:
- id
- preferred_language
- default_voice_id
- default_model
- default_speed
- created_at
- updated_at

Project:
- id
- title
- original_script
- language
- status
- created_at
- updated_at

Voice:
- id
- name
- language
- model_id
- reference_audio_path
- is_custom
- created_at

Generation:
- id
- project_id
- voice_id
- model_id
- input_text
- output_audio_path
- status
- duration
- error_message
- created_at

GenerationChunk:
- id
- generation_id
- sequence_number
- input_text
- output_audio_path
- status
- duration

## 13. Production-quality requirements

Implement:

- Input validation.
- File size restrictions.
- Supported MIME-type validation.
- Secure file handling.
- Path traversal protection.
- Localhost-only binding by default.
- No arbitrary command execution.
- Safe FFmpeg subprocess calls.
- Structured logging.
- Job cleanup.
- Failed-job recovery.
- Model loading only once per worker.
- Graceful application shutdown.
- API documentation.
- Health checks.

Do not expose uploaded reference recordings or generated audio to other users.

Do not send any scripts or voice recordings to external services.

## 14. Testing requirements

Create automated tests for:

- API health.
- Model availability.
- Voice upload.
- Invalid audio uploads.
- Script validation.
- Short-script generation.
- Hindi generation.
- English generation.
- Hinglish preprocessing.
- Long-script chunking.
- Failed chunk retries.
- Audio merging.
- Download endpoints.
- Project persistence.

Create an actual sample audio generation test.

Do not mark TTS functionality complete just because the API returns HTTP 200.

Verify that the resulting audio file exists, is playable, has a nonzero duration, and contains intelligible speech.

## 15. Installation and startup

Create:

- README.md
- requirements.txt or pyproject.toml
- package.json
- .env.example
- .gitignore
- setup.bat
- start.bat
- stop.bat
- health-check.bat

The setup script should:
- Verify prerequisites.
- Create Python virtual environment.
- Install dependencies.
- Check FFmpeg.
- Prepare model directories.
- Guide the user through model downloads.
- Run compatibility checks.

The start script should:
- Start the Python backend.
- Start the Next.js frontend.
- Display both URLs.
- Provide clear error messages.

Make all scripts Windows 11 compatible.

## 16. Development phases

Follow this order:

Phase 1: Environment inspection and architecture.

Phase 2: Backend foundation and model compatibility.

Phase 3: Implement one working TTS model and generate sample audio.

Phase 4: Build the complete frontend.

Phase 5: Implement long-script chunking and merging.

Phase 6: Voice library and authorized voice references.

Phase 7: Dubbing workspace.

Phase 8: Database persistence and project history.

Phase 9: Security, performance, and automated testing.

Phase 10: Documentation and final setup scripts.

Do not implement all phases blindly in one pass.

Complete each phase, run its tests, fix errors, and then proceed.

## 17. Important development instructions

- Inspect before modifying.
- Do not overwrite existing project files without inspecting them.
- Do not install unnecessary dependencies.
- Never hardcode machine-specific paths.
- Do not use mock audio as a substitute for real TTS.
- Do not build a frontend-only demo.
- Do not leave important features as TODOs.
- Do not silently substitute a different AI model.
- Document model limitations.
- Keep frontend and backend responsibilities separate.
- Prefer maintainable, modular code.
- Ensure all features work on Windows 11.

## 18. Definition of Done

The project is complete only when:

1. The application runs locally.
2. A user can paste a Hindi script.
3. A user can select a voice.
4. Actual AI speech is generated.
5. The generated audio can be previewed.
6. Long scripts can be generated through chunks.
7. Chunks can be merged.
8. MP3/WAV downloads work.
9. Projects persist after restarting the application.
10. The application runs without requiring a paid API.

Start by inspecting the environment and producing a detailed implementation plan. Then begin Phase 1.

Your priority is working, high-quality audio generation—not just an attractive dashboard.