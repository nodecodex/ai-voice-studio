use serde::{Deserialize, Serialize};
use std::collections::VecDeque;

pub const VAD_FRAME_SAMPLES: usize = 512; // 32 ms @ 16 kHz

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VadConfig {
    pub sample_rate: u32,
    /// Minimum RMS speech trigger threshold (0.005..=0.20, default 0.018).
    pub threshold: f32,
    /// Hysteresis release threshold (lower than `threshold` to preserve trailing syllables).
    pub neg_threshold: f32,
    /// Pre-roll audio kept before detected speech start (ms).
    pub pre_roll_ms: u32,
    /// Trailing silence hangover before committing an utterance (ms).
    pub min_silence_ms: u32,
    /// Minimum active speech length required to commit (filters short clicks/pops).
    pub min_speech_ms: u32,
    /// Hard cap forcing flush of continuous long speech.
    pub max_utterance_sec: f32,
}

impl Default for VadConfig {
    fn default() -> Self {
        Self {
            sample_rate: 16_000,
            threshold: 0.018,
            neg_threshold: 0.011,
            pre_roll_ms: 320,
            min_silence_ms: 750,
            min_speech_ms: 200,
            max_utterance_sec: 18.0,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum VadState {
    Silence,
    Speaking,
    Hangover,
}

#[derive(Debug, Clone)]
pub struct VadFrameResult {
    pub energy_rms: f32,
    /// Heuristic confidence in [0.0, 1.0] (not a neural Silero probability).
    pub speech_probability: f32,
    pub state: VadState,
    pub is_speaking: bool,
    pub speech_started: bool,
    pub completed_utterance: Option<Vec<f32>>,
}

/// Pluggable VAD trait so Silero VAD ONNX can slot in cleanly during Phase 4.
pub trait VoiceActivityDetector: Send {
    fn name(&self) -> &'static str;
    fn reset(&mut self);
    fn push_samples(&mut self, samples: &[f32]) -> Vec<VadFrameResult>;
    fn flush(&mut self) -> Option<Vec<f32>>;
}

/// Lightweight pure-Rust adaptive RMS + zero-crossing-rate energy VAD.
/// Matches the pre-roll (320 ms), silence hangover (750 ms), and max-duration (18 s)
/// timing contract of `backend/app/stt/vad.py` with zero extra native dependencies.
pub struct AdaptiveEnergyVad {
    config: VadConfig,
    pending: Vec<f32>,
    pre_roll: VecDeque<Vec<f32>>,
    pre_roll_max_frames: usize,
    min_silence_samples: usize,
    min_speech_samples: usize,
    max_utterance_samples: usize,
    noise_floor: f32,
    in_speech: bool,
    speech_chunks: Vec<f32>,
    speech_samples: usize,
    silence_samples: usize,
}

impl AdaptiveEnergyVad {
    pub fn new(config: VadConfig) -> Self {
        let sr = config.sample_rate.max(8_000) as usize;
        let pre_roll_frames =
            (((config.pre_roll_ms as f32 / 1000.0) * sr as f32) / VAD_FRAME_SAMPLES as f32)
                .round()
                .max(1.0) as usize;
        Self {
            min_silence_samples: ((config.min_silence_ms as usize) * sr) / 1000,
            min_speech_samples: ((config.min_speech_ms as usize) * sr) / 1000,
            max_utterance_samples: (config.max_utterance_sec.max(1.0) * sr as f32) as usize,
            config,
            pending: Vec::with_capacity(VAD_FRAME_SAMPLES * 2),
            pre_roll: VecDeque::with_capacity(pre_roll_frames),
            pre_roll_max_frames: pre_roll_frames,
            noise_floor: 0.005,
            in_speech: false,
            speech_chunks: Vec::new(),
            speech_samples: 0,
            silence_samples: 0,
        }
    }

    pub fn update_config(&mut self, config: VadConfig) {
        let sr = config.sample_rate.max(8_000) as usize;
        self.min_silence_samples = ((config.min_silence_ms as usize) * sr) / 1000;
        self.min_speech_samples = ((config.min_speech_ms as usize) * sr) / 1000;
        self.max_utterance_samples = (config.max_utterance_sec.max(1.0) * sr as f32) as usize;
        self.pre_roll_max_frames =
            (((config.pre_roll_ms as f32 / 1000.0) * sr as f32) / VAD_FRAME_SAMPLES as f32)
                .round()
                .max(1.0) as usize;
        self.config = config;
    }

    /// Returns a snapshot of the currently in-progress speech segment (including pre-roll)
    /// for live partial transcription previews.
    pub fn active_utterance_snapshot(&self) -> Option<Vec<f32>> {
        if self.in_speech && self.speech_chunks.len() >= (self.config.sample_rate as usize / 2) {
            Some(self.speech_chunks.clone())
        } else {
            None
        }
    }

    fn compute_rms_and_zcr(frame: &[f32]) -> (f32, f32) {
        if frame.is_empty() {
            return (0.0, 0.0);
        }
        let mut sum_sq = 0.0_f64;
        let mut crossings = 0_usize;
        let mut prev = frame[0];
        for &s in frame {
            let v = s as f64;
            sum_sq += v * v;
            if (prev >= 0.0 && s < 0.0) || (prev < 0.0 && s >= 0.0) {
                crossings += 1;
            }
            prev = s;
        }
        let rms = (sum_sq / frame.len() as f64).sqrt() as f32;
        let zcr = crossings as f32 / frame.len() as f32;
        (rms, zcr)
    }

    fn process_frame(&mut self, frame: &[f32]) -> VadFrameResult {
        let (rms, zcr) = Self::compute_rms_and_zcr(frame);
        // Reject ultra-low DC rumble/desk thumps with near-zero crossings unless very loud.
        let plausible_voice = zcr >= 0.008 || rms >= self.config.threshold * 2.5;
        let dyn_start = (self.noise_floor * 2.8).max(self.config.threshold).min(0.25);
        let dyn_keep = (self.noise_floor * 1.9).max(self.config.neg_threshold).min(dyn_start * 0.85);

        let speech_prob = ((rms - self.noise_floor) / (dyn_start - self.noise_floor).max(0.004))
            .clamp(0.0, 1.0);

        let frame_is_speech = plausible_voice
            && if self.in_speech {
                rms >= dyn_keep
            } else {
                rms >= dyn_start
            };

        let mut speech_started = false;
        let mut completed_utterance = None;

        if !self.in_speech {
            if frame_is_speech {
                self.in_speech = true;
                speech_started = true;
                self.silence_samples = 0;
                self.speech_chunks.clear();
                for pre in self.pre_roll.drain(..) {
                    self.speech_chunks.extend_from_slice(&pre);
                }
                self.speech_chunks.extend_from_slice(frame);
                self.speech_samples = frame.len();
            } else {
                // Track ambient noise floor smoothly during silence.
                let alpha = if rms < self.noise_floor { 0.12 } else { 0.02 };
                self.noise_floor = (self.noise_floor * (1.0 - alpha) + rms * alpha).clamp(0.002, 0.03);
                if self.pre_roll.len() >= self.pre_roll_max_frames {
                    self.pre_roll.pop_front();
                }
                self.pre_roll.push_back(frame.to_vec());
            }
        } else {
            self.speech_chunks.extend_from_slice(frame);
            if frame_is_speech {
                self.speech_samples = self.speech_samples.saturating_add(frame.len());
                self.silence_samples = 0;
            } else {
                self.silence_samples = self.silence_samples.saturating_add(frame.len());
            }

            let reached_silence = self.silence_samples >= self.min_silence_samples;
            let reached_cap = self.speech_chunks.len() >= self.max_utterance_samples;

            if reached_silence || reached_cap {
                if self.speech_samples >= self.min_speech_samples {
                    completed_utterance = Some(std::mem::take(&mut self.speech_chunks));
                } else {
                    self.speech_chunks.clear();
                }
                self.in_speech = false;
                self.speech_samples = 0;
                self.silence_samples = 0;
                self.pre_roll.clear();
            }
        }

        let state = if !self.in_speech {
            VadState::Silence
        } else if self.silence_samples > 0 {
            VadState::Hangover
        } else {
            VadState::Speaking
        };

        VadFrameResult {
            energy_rms: rms,
            speech_probability: speech_prob,
            state,
            is_speaking: self.in_speech,
            speech_started,
            completed_utterance,
        }
    }
}

impl VoiceActivityDetector for AdaptiveEnergyVad {
    fn name(&self) -> &'static str {
        "adaptive-energy-vad"
    }

    fn reset(&mut self) {
        self.pending.clear();
        self.pre_roll.clear();
        self.noise_floor = 0.005;
        self.in_speech = false;
        self.speech_chunks.clear();
        self.speech_samples = 0;
        self.silence_samples = 0;
    }

    fn push_samples(&mut self, samples: &[f32]) -> Vec<VadFrameResult> {
        self.pending.extend_from_slice(samples);
        let mut results = Vec::new();
        while self.pending.len() >= VAD_FRAME_SAMPLES {
            let frame: Vec<f32> = self.pending.drain(..VAD_FRAME_SAMPLES).collect();
            results.push(self.process_frame(&frame));
        }
        results
    }

    fn flush(&mut self) -> Option<Vec<f32>> {
        if !self.in_speech {
            self.pending.clear();
            return None;
        }
        if !self.pending.is_empty() {
            self.speech_chunks.extend_from_slice(&self.pending);
            self.pending.clear();
        }
        let out = if self.speech_samples >= self.min_speech_samples {
            Some(std::mem::take(&mut self.speech_chunks))
        } else {
            self.speech_chunks.clear();
            None
        };
        self.in_speech = false;
        self.speech_samples = 0;
        self.silence_samples = 0;
        self.pre_roll.clear();
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sine_wave(samples: usize, amp: f32, freq_hz: f32, sample_rate: f32) -> Vec<f32> {
        (0..samples)
            .map(|i| amp * (2.0 * std::f32::consts::PI * freq_hz * i as f32 / sample_rate).sin())
            .collect()
    }

    #[test]
    fn silence_never_triggers_speech() {
        let mut vad = AdaptiveEnergyVad::new(VadConfig::default());
        let silence = vec![0.0_f32; 16_000 * 2];
        let results = vad.push_samples(&silence);
        assert!(!results.is_empty());
        assert!(results.iter().all(|r| !r.is_speaking && r.completed_utterance.is_none()));
    }

    #[test]
    fn speech_preserves_preroll_and_hangover() {
        let mut vad = AdaptiveEnergyVad::new(VadConfig::default());
        let mut audio = vec![0.0_f32; 8_000]; // 500 ms pre-speech silence
        audio.extend(sine_wave(9_600, 0.18, 280.0, 16_000.0)); // 600 ms voiced
        audio.extend(vec![0.0_f32; 16_000]); // 1000 ms trailing silence (> 750 ms hangover)
        let results = vad.push_samples(&audio);
        assert!(results.iter().any(|r| r.speech_started));
        let completed = results
            .into_iter()
            .find_map(|r| r.completed_utterance)
            .expect("utterance should commit after trailing silence hangover");
        // Expect ~320ms pre-roll + ~600ms speech + ~750ms hangover >= 1.3s
        assert!(completed.len() >= 20_000, "got {} samples", completed.len());
    }

    #[test]
    fn short_click_is_discarded() {
        let mut vad = AdaptiveEnergyVad::new(VadConfig::default());
        let mut audio = sine_wave(1_024, 0.2, 400.0, 16_000.0); // 64 ms < 200 ms min
        audio.extend(vec![0.0_f32; 16_000]);
        let results = vad.push_samples(&audio);
        assert!(results.iter().all(|r| r.completed_utterance.is_none()));
    }

    #[test]
    fn flush_commits_in_progress_speech_on_stop() {
        let mut vad = AdaptiveEnergyVad::new(VadConfig::default());
        let audio = sine_wave(8_000, 0.2, 300.0, 16_000.0); // 500 ms speech, no trailing silence
        let results = vad.push_samples(&audio);
        assert!(results.iter().all(|r| r.completed_utterance.is_none()));
        let flushed = vad.flush().expect("flush should emit active utterance");
        assert!(flushed.len() >= 7_500);
    }
}
