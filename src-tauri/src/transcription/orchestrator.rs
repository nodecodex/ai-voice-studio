use super::engine::{
    encode_wav_pcm16, merge_without_duplicate, SttEngine, SttLanguage, SttRequest,
};
use super::faster_whisper::FasterWhisperSidecarEngine;
use super::whisper_cpp::WhisperCppEngine;
use crate::audio::{AudioEngineState, AudioUtteranceSink, CaptureConfig, TARGET_SAMPLE_RATE_HZ};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, SystemTime, UNIX_EPOCH};
use tauri::{AppHandle, Emitter};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SttSessionConfig {
    pub engine_id: String,
    pub model_id: String,
    pub language: SttLanguage,
    pub custom_vocabulary: Vec<String>,
    pub device_index: Option<usize>,
    pub vad_threshold: Option<f32>,
    pub min_silence_ms: Option<u32>,
    pub partial_interval_ms: Option<u32>,
    pub gain: Option<f32>,
}

impl Default for SttSessionConfig {
    fn default() -> Self {
        Self {
            engine_id: "faster-whisper".to_string(),
            model_id: "small".to_string(),
            language: SttLanguage::Auto,
            custom_vocabulary: Vec::new(),
            device_index: None,
            vad_threshold: Some(0.018),
            min_silence_ms: Some(750),
            partial_interval_ms: Some(1200),
            gain: Some(1.0),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct SttSessionState {
    pub active: bool,
    pub paused: bool,
    pub state: String, // idle | listening | transcribing | error
    pub session_id: Option<String>,
    pub engine_id: String,
    pub model_id: String,
    pub language: SttLanguage,
    pub committed_text: String,
    pub partial_text: String,
    pub utterances_committed: u64,
    pub last_inference_ms: Option<f64>,
    pub last_duration_sec: Option<f32>,
    pub last_detected_language: Option<String>,
    pub error: Option<String>,
}

impl Default for SttSessionState {
    fn default() -> Self {
        Self {
            active: false,
            paused: false,
            state: "idle".to_string(),
            session_id: None,
            engine_id: "faster-whisper".to_string(),
            model_id: "small".to_string(),
            language: SttLanguage::Auto,
            committed_text: String::new(),
            partial_text: String::new(),
            utterances_committed: 0,
            last_inference_ms: None,
            last_duration_sec: None,
            last_detected_language: None,
            error: None,
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct SttPartialEvent {
    pub session_id: String,
    pub seq: u64,
    pub text: String,
    pub language: Option<String>,
    pub inference_ms: f64,
    pub model_id: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct SttFinalEvent {
    pub session_id: String,
    pub seq: u64,
    pub text: String,
    pub full_transcript: String,
    pub language: Option<String>,
    pub duration_sec: f32,
    pub inference_ms: f64,
    pub model_id: String,
}

enum SttWorkerJob {
    Partial(Vec<f32>),
    Final(Vec<f32>),
    DrainAndStop,
}

struct SinkAdapter {
    tx: Sender<SttWorkerJob>,
    partial_in_flight: Arc<AtomicBool>,
    state: Arc<Mutex<SttSessionState>>,
    app: Option<AppHandle>,
}

impl AudioUtteranceSink for SinkAdapter {
    fn on_partial_speech(&self, pcm_16k: Vec<f32>) {
        // Drop stale partials if an inference call is already running so real-time latency never piles up.
        if self
            .partial_in_flight
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_ok()
            && self.tx.send(SttWorkerJob::Partial(pcm_16k)).is_err()
        {
            self.partial_in_flight.store(false, Ordering::SeqCst);
        }
    }

    fn on_final_utterance(&self, pcm_16k: Vec<f32>) {
        let _ = self.tx.send(SttWorkerJob::Final(pcm_16k));
    }

    fn on_audio_error(&self, message: String) {
        let snapshot = {
            let mut guard = self.state.lock().unwrap_or_else(|e| e.into_inner());
            guard.state = "error".to_string();
            guard.error = Some(message);
            guard.clone()
        };
        if let Some(handle) = &self.app {
            let _ = handle.emit("stt://status", &snapshot);
        }
    }
}

struct ActiveWorker {
    tx: Sender<SttWorkerJob>,
    handle: JoinHandle<()>,
}

#[derive(Clone)]
pub struct SttOrchestratorState {
    session: Arc<Mutex<SttSessionState>>,
    worker: Arc<Mutex<Option<ActiveWorker>>>,
    seq: Arc<AtomicU64>,
    backend_url: String,
}

impl Default for SttOrchestratorState {
    fn default() -> Self {
        Self::new(crate::sidecar::DEFAULT_BACKEND_URL.to_string())
    }
}

impl SttOrchestratorState {
    pub fn new(backend_url: String) -> Self {
        Self {
            session: Arc::new(Mutex::new(SttSessionState::default())),
            worker: Arc::new(Mutex::new(None)),
            seq: Arc::new(AtomicU64::new(0)),
            backend_url,
        }
    }

    pub fn backend_url(&self) -> &str {
        &self.backend_url
    }

    pub fn build_engine(
        &self,
        engine_id: &str,
        rt_handle: tokio::runtime::Handle,
    ) -> Result<Box<dyn SttEngine>, String> {
        match engine_id {
            "faster-whisper" => Ok(Box::new(FasterWhisperSidecarEngine::new(
                self.backend_url.clone(),
                rt_handle,
            ))),
            "whisper-cpp" => {
                let engine = WhisperCppEngine::discover();
                if !engine.is_available() {
                    return Err(engine.availability_note());
                }
                Ok(Box::new(engine))
            }
            other => Err(format!("Unsupported STT engine '{other}'.")),
        }
    }

    pub fn state(&self) -> SttSessionState {
        self.session
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone()
    }

    pub fn clear_transcript(&self) -> SttSessionState {
        let mut guard = self.session.lock().unwrap_or_else(|e| e.into_inner());
        guard.committed_text.clear();
        guard.partial_text.clear();
        guard.utterances_committed = 0;
        guard.last_inference_ms = None;
        guard.last_duration_sec = None;
        guard.error = None;
        guard.clone()
    }

    pub fn start(
        &self,
        cfg: SttSessionConfig,
        audio: &AudioEngineState,
        app: AppHandle,
        rt_handle: tokio::runtime::Handle,
    ) -> Result<SttSessionState, String> {
        self.stop_blocking(audio);

        let engine = self.build_engine(&cfg.engine_id, rt_handle)?;
        if !engine.is_available() {
            return Err(engine.availability_note());
        }

        let session_id = format!(
            "stt-{}",
            SystemTime::now()
                .duration_since(UNIX_EPOCH)
                .map(|d| d.as_millis())
                .unwrap_or(0)
        );
        self.seq.store(0, Ordering::SeqCst);

        let initial = {
            let mut guard = self.session.lock().unwrap_or_else(|e| e.into_inner());
            guard.active = true;
            guard.paused = false;
            guard.state = "listening".to_string();
            guard.session_id = Some(session_id.clone());
            guard.engine_id = cfg.engine_id.clone();
            guard.model_id = cfg.model_id.clone();
            guard.language = cfg.language;
            guard.partial_text.clear();
            guard.error = None;
            guard.clone()
        };
        let _ = app.emit("stt://status", &initial);

        let (tx, rx) = mpsc::channel::<SttWorkerJob>();
        let partial_in_flight = Arc::new(AtomicBool::new(false));
        let sink: Arc<dyn AudioUtteranceSink> = Arc::new(SinkAdapter {
            tx: tx.clone(),
            partial_in_flight: Arc::clone(&partial_in_flight),
            state: Arc::clone(&self.session),
            app: Some(app.clone()),
        });

        let capture_cfg = CaptureConfig {
            device_index: cfg.device_index,
            vad_threshold: cfg.vad_threshold,
            min_silence_ms: cfg.min_silence_ms,
            buffer_seconds: Some(30),
            gain: cfg.gain,
        };
        let partial_interval_ms = cfg.partial_interval_ms.unwrap_or(1200);

        if let Err(err) = audio.start_with_sink(capture_cfg, Some(app.clone()), Some(sink), partial_interval_ms) {
            let failed = {
                let mut guard = self.session.lock().unwrap_or_else(|e| e.into_inner());
                guard.active = false;
                guard.state = "error".to_string();
                guard.error = Some(err.clone());
                guard.clone()
            };
            let _ = app.emit("stt://status", &failed);
            return Err(err);
        }

        let state_ref = Arc::clone(&self.session);
        let seq_ref = Arc::clone(&self.seq);
        let worker_app = app.clone();
        let worker_cfg = cfg.clone();

        // Single serialized inference worker so duplicate Whisper processes are never spawned.
        let handle = std::thread::Builder::new()
            .name("ai-voice-studio-stt-worker".to_string())
            .spawn(move || {
                for job in rx {
                    match job {
                        SttWorkerJob::Partial(samples) => {
                            let wav_bytes = encode_wav_pcm16(&samples, TARGET_SAMPLE_RATE_HZ);
                            let req = SttRequest {
                                wav_bytes,
                                sample_rate: TARGET_SAMPLE_RATE_HZ,
                                model_id: worker_cfg.model_id.clone(),
                                language: worker_cfg.language,
                                custom_vocabulary: worker_cfg.custom_vocabulary.clone(),
                                vad_filter: false,
                            };
                            if let Ok(res) = engine.transcribe(&req) {
                                if !res.text.is_empty() {
                                    let seq = seq_ref.fetch_add(1, Ordering::SeqCst) + 1;
                                    {
                                        let mut guard =
                                            state_ref.lock().unwrap_or_else(|e| e.into_inner());
                                        guard.partial_text = res.text.clone();
                                        guard.last_inference_ms = Some(res.inference_ms);
                                        guard.last_detected_language = res.language.clone();
                                    }
                                    let _ = worker_app.emit(
                                        "stt://partial",
                                        &SttPartialEvent {
                                            session_id: session_id.clone(),
                                            seq,
                                            text: res.text,
                                            language: res.language,
                                            inference_ms: res.inference_ms,
                                            model_id: res.model_id,
                                        },
                                    );
                                }
                            }
                            partial_in_flight.store(false, Ordering::SeqCst);
                        }
                        SttWorkerJob::Final(samples) => {
                            let snapshot = {
                                let mut guard =
                                    state_ref.lock().unwrap_or_else(|e| e.into_inner());
                                guard.state = "transcribing".to_string();
                                guard.clone()
                            };
                            let _ = worker_app.emit("stt://status", &snapshot);

                            let wav_bytes = encode_wav_pcm16(&samples, TARGET_SAMPLE_RATE_HZ);
                            let req = SttRequest {
                                wav_bytes,
                                sample_rate: TARGET_SAMPLE_RATE_HZ,
                                model_id: worker_cfg.model_id.clone(),
                                language: worker_cfg.language,
                                custom_vocabulary: worker_cfg.custom_vocabulary.clone(),
                                vad_filter: true,
                            };
                            match engine.transcribe(&req) {
                                Ok(res) => {
                                    let seq = seq_ref.fetch_add(1, Ordering::SeqCst) + 1;
                                    let full_transcript = {
                                        let mut guard =
                                            state_ref.lock().unwrap_or_else(|e| e.into_inner());
                                        guard.partial_text.clear();
                                        guard.committed_text = merge_without_duplicate(
                                            &guard.committed_text,
                                            &res.text,
                                        );
                                        if !res.text.is_empty() {
                                            guard.utterances_committed += 1;
                                        }
                                        guard.last_inference_ms = Some(res.inference_ms);
                                        guard.last_duration_sec = Some(res.duration_sec);
                                        guard.last_detected_language = res.language.clone();
                                        if guard.active {
                                            guard.state = "listening".to_string();
                                        }
                                        guard.error = None;
                                        let full = guard.committed_text.clone();
                                        let _ = worker_app.emit("stt://status", &guard.clone());
                                        full
                                    };
                                    if !res.text.is_empty() {
                                        let _ = worker_app.emit(
                                            "stt://final",
                                            &SttFinalEvent {
                                                session_id: session_id.clone(),
                                                seq,
                                                text: res.text,
                                                full_transcript,
                                                language: res.language,
                                                duration_sec: res.duration_sec,
                                                inference_ms: res.inference_ms,
                                                model_id: res.model_id,
                                            },
                                        );
                                    }
                                }
                                Err(err) => {
                                    let failed = {
                                        let mut guard =
                                            state_ref.lock().unwrap_or_else(|e| e.into_inner());
                                        guard.partial_text.clear();
                                        guard.error = Some(err);
                                        guard.state = if guard.active {
                                            "listening".to_string()
                                        } else {
                                            "error".to_string()
                                        };
                                        guard.clone()
                                    };
                                    let _ = worker_app.emit("stt://status", &failed);
                                }
                            }
                        }
                        SttWorkerJob::DrainAndStop => break,
                    }
                }
            })
            .map_err(|e| format!("Failed to spawn STT inference worker: {e}"))?;

        *self.worker.lock().unwrap_or_else(|e| e.into_inner()) = Some(ActiveWorker { tx, handle });
        Ok(self.state())
    }

    pub fn pause(&self, audio: &AudioEngineState) -> Result<SttSessionState, String> {
        audio.pause()?;
        let mut guard = self.session.lock().unwrap_or_else(|e| e.into_inner());
        guard.paused = true;
        Ok(guard.clone())
    }

    pub fn resume(&self, audio: &AudioEngineState) -> Result<SttSessionState, String> {
        audio.resume()?;
        let mut guard = self.session.lock().unwrap_or_else(|e| e.into_inner());
        guard.paused = false;
        Ok(guard.clone())
    }

    pub fn stop_blocking(&self, audio: &AudioEngineState) -> SttSessionState {
        // Stop mic first so VAD flush delivers any trailing word into `tx` before DrainAndStop.
        audio.stop_blocking();
        let active_worker = self.worker.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(worker) = active_worker {
            let _ = worker.tx.send(SttWorkerJob::DrainAndStop);
            // Allow queued final utterance to finish cleanly.
            let _ = worker.handle.join();
        }
        let mut guard = self.session.lock().unwrap_or_else(|e| e.into_inner());
        guard.active = false;
        guard.paused = false;
        guard.partial_text.clear();
        if guard.state != "error" {
            guard.state = "idle".to_string();
        }
        let _ = std::time::Duration::from_millis(0);
        guard.clone()
    }

    pub async fn shutdown_timeout(&self, audio: &AudioEngineState) {
        let this = self.clone();
        let audio = audio.clone();
        let _ = tokio::time::timeout(
            Duration::from_secs(10),
            tokio::task::spawn_blocking(move || this.stop_blocking(&audio)),
        )
        .await;
    }
}
