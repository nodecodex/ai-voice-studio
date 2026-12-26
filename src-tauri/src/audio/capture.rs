use super::audio_buffer::{AudioRingBuffer, MonoResampler};
use super::vad::{AdaptiveEnergyVad, VadConfig, VadState, VoiceActivityDetector};
use cpal::traits::{DeviceTrait, HostTrait, StreamTrait};
use cpal::{SampleFormat, Stream, StreamConfig};
use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU32, AtomicU64, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};
use tauri::{AppHandle, Emitter};

pub const TARGET_SAMPLE_RATE_HZ: u32 = 16_000;

/// Callback hook allowing Phase 4 STT orchestration to consume live speech segments
/// directly from the native Rust cpal + VAD worker thread with zero disk writes.
pub trait AudioUtteranceSink: Send + Sync {
    fn on_partial_speech(&self, pcm_16k: Vec<f32>);
    fn on_final_utterance(&self, pcm_16k: Vec<f32>);
    fn on_audio_error(&self, message: String);
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AudioInputDevice {
    pub index: usize,
    pub name: String,
    pub max_channels: u16,
    pub sample_rate_hz: u32,
    pub is_default: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CaptureConfig {
    pub device_index: Option<usize>,
    pub vad_threshold: Option<f32>,
    pub min_silence_ms: Option<u32>,
    pub buffer_seconds: Option<u32>,
    pub gain: Option<f32>,
}

impl Default for CaptureConfig {
    fn default() -> Self {
        Self {
            device_index: None,
            vad_threshold: Some(0.018),
            min_silence_ms: Some(750),
            buffer_seconds: Some(30),
            gain: Some(1.0),
        }
    }
}

#[derive(Debug, Clone, Serialize)]
pub struct AudioTelemetry {
    pub capturing: bool,
    pub paused: bool,
    pub device_name: Option<String>,
    pub input_sample_rate_hz: u32,
    pub output_sample_rate_hz: u32,
    pub input_channels: u16,
    pub rms_level: f32,
    pub peak_level: f32,
    pub duration_sec: f32,
    pub vad_state: VadState,
    pub is_speaking: bool,
    pub speech_probability: f32,
    pub utterances_detected: u64,
    pub buffered_samples: usize,
    pub buffered_sec: f32,
    pub dropped_samples: u64,
    pub vad_engine: String,
    pub error: Option<String>,
}

impl Default for AudioTelemetry {
    fn default() -> Self {
        Self {
            capturing: false,
            paused: false,
            device_name: None,
            input_sample_rate_hz: 0,
            output_sample_rate_hz: TARGET_SAMPLE_RATE_HZ,
            input_channels: 0,
            rms_level: 0.0,
            peak_level: 0.0,
            duration_sec: 0.0,
            vad_state: VadState::Silence,
            is_speaking: false,
            speech_probability: 0.0,
            utterances_detected: 0,
            buffered_samples: 0,
            buffered_sec: 0.0,
            dropped_samples: 0,
            vad_engine: "adaptive-energy-vad".to_string(),
            error: None,
        }
    }
}

enum WorkerCmd {
    Pause,
    Resume,
    Stop,
}

struct SharedMetrics {
    paused: AtomicBool,
    rms_bits: AtomicU32,
    peak_bits: AtomicU32,
    utterances: AtomicU64,
    error: Mutex<Option<String>>,
    telemetry: Mutex<AudioTelemetry>,
}

struct RunningSession {
    cmd_tx: Sender<WorkerCmd>,
    join_handle: JoinHandle<()>,
}

#[derive(Clone)]
pub struct AudioEngineState {
    metrics: Arc<SharedMetrics>,
    ring: Arc<Mutex<AudioRingBuffer>>,
    session: Arc<Mutex<Option<RunningSession>>>,
}

impl Default for AudioEngineState {
    fn default() -> Self {
        Self::new()
    }
}

impl AudioEngineState {
    pub fn new() -> Self {
        Self {
            metrics: Arc::new(SharedMetrics {
                paused: AtomicBool::new(false),
                rms_bits: AtomicU32::new(0),
                peak_bits: AtomicU32::new(0),
                utterances: AtomicU64::new(0),
                error: Mutex::new(None),
                telemetry: Mutex::new(AudioTelemetry::default()),
            }),
            ring: Arc::new(Mutex::new(AudioRingBuffer::new(TARGET_SAMPLE_RATE_HZ, 30))),
            session: Arc::new(Mutex::new(None)),
        }
    }

    pub fn list_devices(&self) -> Result<Vec<AudioInputDevice>, String> {
        let host = cpal::default_host();
        let default_name = host
            .default_input_device()
            .and_then(|d| d.name().ok());
        let devices = host
            .input_devices()
            .map_err(|e| format!("Failed to enumerate audio input devices: {e}"))?;

        let mut list = Vec::new();
        for (index, dev) in devices.enumerate() {
            let name = dev.name().unwrap_or_else(|_| format!("Input Device {index}"));
            let cfg = dev.default_input_config().ok();
            let (max_channels, sample_rate_hz) = cfg
                .map(|c| (c.channels(), c.sample_rate().0))
                .unwrap_or((1, TARGET_SAMPLE_RATE_HZ));
            let is_default = default_name.as_deref() == Some(name.as_str());
            list.push(AudioInputDevice {
                index,
                name,
                max_channels,
                sample_rate_hz,
                is_default,
            });
        }
        Ok(list)
    }

    pub fn telemetry(&self) -> AudioTelemetry {
        let mut t = self
            .metrics
            .telemetry
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        if let Ok(rb) = self.ring.lock() {
            t.buffered_samples = rb.len();
            t.buffered_sec = rb.duration_sec();
            t.dropped_samples = rb.dropped_samples();
        }
        t.paused = self.metrics.paused.load(Ordering::Relaxed);
        t.utterances_detected = self.metrics.utterances.load(Ordering::Relaxed);
        if t.error.is_none() {
            t.error = self.metrics.error.lock().unwrap_or_else(|e| e.into_inner()).clone();
        }
        t
    }

    pub fn start(&self, config: CaptureConfig, app: Option<AppHandle>) -> Result<AudioTelemetry, String> {
        self.start_with_sink(config, app, None, 1100)
    }

    pub fn start_with_sink(
        &self,
        config: CaptureConfig,
        app: Option<AppHandle>,
        sink: Option<Arc<dyn AudioUtteranceSink>>,
        partial_interval_ms: u32,
    ) -> Result<AudioTelemetry, String> {
        // Cleanly release any previous capture thread first.
        self.stop_blocking();

        let buffer_seconds = config.buffer_seconds.unwrap_or(30).clamp(5, 120);
        let gain = config.gain.unwrap_or(1.0).clamp(0.1, 4.0);
        let vad_cfg = VadConfig {
            sample_rate: TARGET_SAMPLE_RATE_HZ,
            threshold: config.vad_threshold.unwrap_or(0.018).clamp(0.004, 0.25),
            neg_threshold: (config.vad_threshold.unwrap_or(0.018) * 0.62).clamp(0.002, 0.20),
            min_silence_ms: config.min_silence_ms.unwrap_or(750).clamp(250, 3000),
            ..VadConfig::default()
        };

        {
            let mut rb = self.ring.lock().unwrap_or_else(|e| e.into_inner());
            *rb = AudioRingBuffer::new(TARGET_SAMPLE_RATE_HZ, buffer_seconds);
        }
        self.metrics.paused.store(false, Ordering::Relaxed);
        self.metrics.rms_bits.store(0, Ordering::Relaxed);
        self.metrics.peak_bits.store(0, Ordering::Relaxed);
        self.metrics.utterances.store(0, Ordering::Relaxed);
        *self.metrics.error.lock().unwrap_or_else(|e| e.into_inner()) = None;

        let (cmd_tx, cmd_rx) = mpsc::channel::<WorkerCmd>();
        let (init_tx, init_rx) = mpsc::channel::<Result<AudioTelemetry, String>>();

        let metrics = Arc::clone(&self.metrics);
        let ring = Arc::clone(&self.ring);
        let partial_ms = partial_interval_ms.clamp(400, 4000);

        // Dedicate an OS thread to own the `!Send` cpal::Stream on Windows WASAPI.
        let join_handle = std::thread::Builder::new()
            .name("ai-voice-studio-audio-capture".to_string())
            .spawn(move || {
                run_capture_worker(
                    config.device_index,
                    gain,
                    vad_cfg,
                    cmd_rx,
                    init_tx,
                    metrics,
                    ring,
                    app,
                    sink,
                    partial_ms,
                );
            })
            .map_err(|e| format!("Failed to spawn audio capture thread: {e}"))?;

        match init_rx.recv_timeout(Duration::from_secs(5)) {
            Ok(Ok(telemetry)) => {
                *self.session.lock().unwrap_or_else(|e| e.into_inner()) = Some(RunningSession {
                    cmd_tx,
                    join_handle,
                });
                Ok(telemetry)
            }
            Ok(Err(err)) => {
                let _ = join_handle.join();
                *self.metrics.error.lock().unwrap_or_else(|e| e.into_inner()) = Some(err.clone());
                Err(err)
            }
            Err(_) => {
                let _ = cmd_tx.send(WorkerCmd::Stop);
                let _ = join_handle.join();
                let err = "Timed out initializing microphone input stream.".to_string();
                *self.metrics.error.lock().unwrap_or_else(|e| e.into_inner()) = Some(err.clone());
                Err(err)
            }
        }
    }

    pub fn pause(&self) -> Result<AudioTelemetry, String> {
        let guard = self.session.lock().unwrap_or_else(|e| e.into_inner());
        let Some(sess) = guard.as_ref() else {
            return Err("No active microphone capture session to pause.".to_string());
        };
        let _ = sess.cmd_tx.send(WorkerCmd::Pause);
        self.metrics.paused.store(true, Ordering::Relaxed);
        Ok(self.telemetry())
    }

    pub fn resume(&self) -> Result<AudioTelemetry, String> {
        let guard = self.session.lock().unwrap_or_else(|e| e.into_inner());
        let Some(sess) = guard.as_ref() else {
            return Err("No active microphone capture session to resume.".to_string());
        };
        let _ = sess.cmd_tx.send(WorkerCmd::Resume);
        self.metrics.paused.store(false, Ordering::Relaxed);
        Ok(self.telemetry())
    }

    pub fn stop_blocking(&self) -> AudioTelemetry {
        let existing = self.session.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(sess) = existing {
            let _ = sess.cmd_tx.send(WorkerCmd::Stop);
            let _ = sess.join_handle.join();
        }
        self.metrics.paused.store(false, Ordering::Relaxed);
        self.telemetry()
    }
}

#[allow(clippy::too_many_arguments)]
fn run_capture_worker(
    device_index: Option<usize>,
    gain: f32,
    vad_cfg: VadConfig,
    cmd_rx: mpsc::Receiver<WorkerCmd>,
    init_tx: mpsc::Sender<Result<AudioTelemetry, String>>,
    metrics: Arc<SharedMetrics>,
    ring: Arc<Mutex<AudioRingBuffer>>,
    app: Option<AppHandle>,
    sink: Option<Arc<dyn AudioUtteranceSink>>,
    partial_interval_ms: u32,
) {
    let host = cpal::default_host();
    let device = match device_index {
        Some(idx) => host.input_devices().ok().and_then(|mut it| it.nth(idx)),
        None => host.default_input_device(),
    };

    let Some(device) = device else {
        let _ = init_tx.send(Err(match device_index {
            Some(idx) => format!("Selected microphone device index {idx} is not available."),
            None => "No microphone input device found. Connect a microphone and try again."
                .to_string(),
        }));
        return;
    };

    let device_name = device.name().unwrap_or_else(|_| "Unknown Microphone".to_string());
    let supported_cfg = match device.default_input_config() {
        Ok(cfg) => cfg,
        Err(e) => {
            let _ = init_tx.send(Err(format!(
                "Failed to read default format for '{device_name}': {e}"
            )));
            return;
        }
    };

    let sample_format = supported_cfg.sample_format();
    let stream_cfg: StreamConfig = supported_cfg.into();
    let src_rate = stream_cfg.sample_rate.0;
    let channels = stream_cfg.channels as usize;

    let resampler = Arc::new(Mutex::new(MonoResampler::new(src_rate, TARGET_SAMPLE_RATE_HZ)));
    let paused_flag = &metrics.paused;
    let stream_failed = Arc::new(AtomicBool::new(false));

    let err_metrics = Arc::clone(&metrics);
    let err_flag = Arc::clone(&stream_failed);
    let err_app = app.clone();
    let err_sink = sink.clone();
    let err_cb = move |err: cpal::StreamError| {
        let msg = format!("Microphone stream error (device may have disconnected): {err}");
        err_flag.store(true, Ordering::Relaxed);
        *err_metrics.error.lock().unwrap_or_else(|e| e.into_inner()) = Some(msg.clone());
        if let Some(s) = &err_sink {
            s.on_audio_error(msg.clone());
        }
        if let Some(handle) = &err_app {
            let _ = handle.emit("audio://error", &msg);
        }
    };

    let cb_ring = Arc::clone(&ring);
    let cb_resampler = Arc::clone(&resampler);
    let cb_metrics = Arc::clone(&metrics);

    let push_f32 = move |samples: &[f32]| {
        if cb_metrics.paused.load(Ordering::Relaxed) || samples.is_empty() {
            return;
        }
        let mut mono_16k = Vec::with_capacity((samples.len() / channels.max(1)).max(1) + 4);
        if let Ok(mut rs) = cb_resampler.try_lock() {
            rs.process_interleaved(samples, channels, &mut mono_16k);
        } else {
            return;
        }
        if gain != 1.0 {
            for s in &mut mono_16k {
                *s = (*s * gain).clamp(-1.0, 1.0);
            }
        }
        if mono_16k.is_empty() {
            return;
        }
        let mut sum_sq = 0.0_f64;
        let mut peak = 0.0_f32;
        for &s in &mono_16k {
            let a = s.abs();
            if a > peak {
                peak = a;
            }
            sum_sq += (s as f64) * (s as f64);
        }
        let rms = (sum_sq / mono_16k.len() as f64).sqrt() as f32;
        cb_metrics.rms_bits.store(rms.to_bits(), Ordering::Relaxed);
        cb_metrics.peak_bits.store(peak.to_bits(), Ordering::Relaxed);
        if let Ok(mut rb) = cb_ring.try_lock() {
            rb.push_slice(&mono_16k);
        }
    };

    let stream: Result<Stream, cpal::BuildStreamError> = match sample_format {
        SampleFormat::F32 => device.build_input_stream(
            &stream_cfg,
            move |data: &[f32], _| push_f32(data),
            err_cb,
            None,
        ),
        SampleFormat::I16 => device.build_input_stream(
            &stream_cfg,
            move |data: &[i16], _| {
                let converted: Vec<f32> = data.iter().map(|&v| v as f32 / i16::MAX as f32).collect();
                push_f32(&converted);
            },
            err_cb,
            None,
        ),
        SampleFormat::U16 => device.build_input_stream(
            &stream_cfg,
            move |data: &[u16], _| {
                let converted: Vec<f32> = data
                    .iter()
                    .map(|&v| (v as f32 - 32768.0) / 32768.0)
                    .collect();
                push_f32(&converted);
            },
            err_cb,
            None,
        ),
        other => {
            let _ = init_tx.send(Err(format!("Unsupported microphone sample format: {other:?}")));
            return;
        }
    };

    let stream = match stream {
        Ok(s) => s,
        Err(e) => {
            let _ = init_tx.send(Err(format!(
                "Could not open microphone stream for '{device_name}': {e}"
            )));
            return;
        }
    };

    if let Err(e) = stream.play() {
        let _ = init_tx.send(Err(format!("Failed to start microphone capture: {e}")));
        return;
    }

    let initial_telemetry = AudioTelemetry {
        capturing: true,
        paused: false,
        device_name: Some(device_name.clone()),
        input_sample_rate_hz: src_rate,
        output_sample_rate_hz: TARGET_SAMPLE_RATE_HZ,
        input_channels: stream_cfg.channels,
        vad_engine: "adaptive-energy-vad".to_string(),
        ..AudioTelemetry::default()
    };
    *metrics.telemetry.lock().unwrap_or_else(|e| e.into_inner()) = initial_telemetry.clone();
    let _ = init_tx.send(Ok(initial_telemetry));

    let mut vad = AdaptiveEnergyVad::new(vad_cfg);
    let mut read_cursor: u64 = 0;
    let started_at = Instant::now();
    let mut last_emit = Instant::now();
    let mut last_partial = Instant::now();
    let mut last_vad_state = VadState::Silence;
    let mut last_prob = 0.0_f32;
    let mut last_speaking = false;

    loop {
        if stream_failed.load(Ordering::Relaxed) {
            break;
        }
        match cmd_rx.try_recv() {
            Ok(WorkerCmd::Stop) | Err(mpsc::TryRecvError::Disconnected) => break,
            Ok(WorkerCmd::Pause) => {
                paused_flag.store(true, Ordering::Relaxed);
                metrics.rms_bits.store(0, Ordering::Relaxed);
                metrics.peak_bits.store(0, Ordering::Relaxed);
            }
            Ok(WorkerCmd::Resume) => {
                paused_flag.store(false, Ordering::Relaxed);
            }
            Err(mpsc::TryRecvError::Empty) => {}
        }

        if !paused_flag.load(Ordering::Relaxed) {
            let (new_samples, next_cursor) = {
                let rb = ring.lock().unwrap_or_else(|e| e.into_inner());
                rb.read_since(read_cursor)
            };
            read_cursor = next_cursor;

            if !new_samples.is_empty() {
                for frame in vad.push_samples(&new_samples) {
                    last_vad_state = frame.state;
                    last_prob = frame.speech_probability;
                    last_speaking = frame.is_speaking;
                    if let Some(utt) = frame.completed_utterance {
                        metrics.utterances.fetch_add(1, Ordering::Relaxed);
                        last_partial = Instant::now();
                        if let Some(s) = &sink {
                            s.on_final_utterance(utt);
                        }
                    }
                }

                if last_speaking
                    && last_partial.elapsed() >= Duration::from_millis(partial_interval_ms as u64)
                {
                    if let Some(s) = &sink {
                        if let Some(snapshot) = vad.active_utterance_snapshot() {
                            last_partial = Instant::now();
                            s.on_partial_speech(snapshot);
                        }
                    }
                }
            }
        }

        if last_emit.elapsed() >= Duration::from_millis(80) {
            last_emit = Instant::now();
            let (buffered_samples, buffered_sec, dropped_samples) = {
                let rb = ring.lock().unwrap_or_else(|e| e.into_inner());
                (rb.len(), rb.duration_sec(), rb.dropped_samples())
            };
            let snapshot = AudioTelemetry {
                capturing: true,
                paused: paused_flag.load(Ordering::Relaxed),
                device_name: Some(device_name.clone()),
                input_sample_rate_hz: src_rate,
                output_sample_rate_hz: TARGET_SAMPLE_RATE_HZ,
                input_channels: stream_cfg.channels,
                rms_level: f32::from_bits(metrics.rms_bits.load(Ordering::Relaxed)),
                peak_level: f32::from_bits(metrics.peak_bits.load(Ordering::Relaxed)),
                duration_sec: started_at.elapsed().as_secs_f32(),
                vad_state: last_vad_state,
                is_speaking: last_speaking,
                speech_probability: last_prob,
                utterances_detected: metrics.utterances.load(Ordering::Relaxed),
                buffered_samples,
                buffered_sec,
                dropped_samples,
                vad_engine: vad.name().to_string(),
                error: metrics.error.lock().unwrap_or_else(|e| e.into_inner()).clone(),
            };
            *metrics.telemetry.lock().unwrap_or_else(|e| e.into_inner()) = snapshot.clone();
            if let Some(handle) = &app {
                let _ = handle.emit("audio://level", &snapshot);
            }
        }

        std::thread::sleep(Duration::from_millis(25));
    }

    // Commit any active speech segment on Stop before releasing the microphone stream.
    if let Some(utt) = vad.flush() {
        metrics.utterances.fetch_add(1, Ordering::Relaxed);
        if let Some(s) = &sink {
            s.on_final_utterance(utt);
        }
    }
    drop(stream);

    let (buffered_samples, buffered_sec, dropped_samples) = {
        let rb = ring.lock().unwrap_or_else(|e| e.into_inner());
        (rb.len(), rb.duration_sec(), rb.dropped_samples())
    };
    let stopped = AudioTelemetry {
        capturing: false,
        paused: false,
        device_name: Some(device_name),
        input_sample_rate_hz: src_rate,
        output_sample_rate_hz: TARGET_SAMPLE_RATE_HZ,
        input_channels: stream_cfg.channels,
        rms_level: 0.0,
        peak_level: 0.0,
        duration_sec: started_at.elapsed().as_secs_f32(),
        vad_state: VadState::Silence,
        is_speaking: false,
        speech_probability: 0.0,
        utterances_detected: metrics.utterances.load(Ordering::Relaxed),
        buffered_samples,
        buffered_sec,
        dropped_samples,
        vad_engine: vad.name().to_string(),
        error: metrics.error.lock().unwrap_or_else(|e| e.into_inner()).clone(),
    };
    *metrics.telemetry.lock().unwrap_or_else(|e| e.into_inner()) = stopped.clone();
    if let Some(handle) = &app {
        let _ = handle.emit("audio://level", &stopped);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn live_wasapi_enumerate_and_brief_capture() {
        let engine = AudioEngineState::new();
        let devices = engine.list_devices().expect("WASAPI device enumeration should succeed");
        println!("Enumerated {} native input device(s):", devices.len());
        for d in &devices {
            println!(
                "  [{}] {} | {} Hz | {} ch | default={}",
                d.index, d.name, d.sample_rate_hz, d.max_channels, d.is_default
            );
        }

        // Verify graceful error handling on non-existent device index.
        let bad = engine.start(
            CaptureConfig {
                device_index: Some(9999),
                ..CaptureConfig::default()
            },
            None,
        );
        assert!(bad.is_err(), "non-existent device index must return Err");

        if !devices.is_empty() {
            let started = engine
                .start(CaptureConfig::default(), None)
                .expect("default WASAPI microphone stream should open");
            assert!(started.capturing);
            assert!(started.input_sample_rate_hz > 0);
            std::thread::sleep(Duration::from_millis(350));
            let paused = engine.pause().expect("pause should succeed");
            assert!(paused.paused);
            let resumed = engine.resume().expect("resume should succeed");
            assert!(!resumed.paused);
            let stopped = engine.stop_blocking();
            assert!(!stopped.capturing);
            println!(
                "Live capture ok: {} ({} Hz -> 16000 Hz, buffered={} samples, dropped={})",
                stopped.device_name.as_deref().unwrap_or("unknown"),
                stopped.input_sample_rate_hz,
                stopped.buffered_samples,
                stopped.dropped_samples
            );
        }
    }

    #[test]
    fn live_wasapi_sustained_and_restart_cycles() {
        let engine = AudioEngineState::new();
        let devices = engine.list_devices().expect("enumerate");
        if devices.is_empty() {
            return;
        }
        for cycle in 1..=3 {
            let s = engine.start(CaptureConfig::default(), None).expect("start cycle");
            assert!(s.capturing);
            std::thread::sleep(Duration::from_millis(900));
            let mid = engine.telemetry();
            assert!(mid.buffered_samples >= 10_000, "cycle {cycle}: too few samples ({})", mid.buffered_samples);
            assert_eq!(mid.dropped_samples, 0, "cycle {cycle}: unexpected dropped samples");
            let stopped = engine.stop_blocking();
            assert!(!stopped.capturing);
            println!(
                "Cycle {cycle}/3 ok: {} samples, dropped={}, duration={:.2}s",
                stopped.buffered_samples, stopped.dropped_samples, stopped.duration_sec
            );
        }
    }
}
