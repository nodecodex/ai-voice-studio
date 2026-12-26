/// Fixed-capacity in-memory 16 kHz mono PCM ring buffer (zero unnecessary disk writes).
#[derive(Debug)]
pub struct AudioRingBuffer {
    buf: Vec<f32>,
    write_pos: usize,
    len: usize,
    total_written: u64,
    dropped_samples: u64,
    sample_rate: u32,
}

impl AudioRingBuffer {
    pub fn new(sample_rate: u32, capacity_seconds: u32) -> Self {
        let cap = (sample_rate.max(8_000) as usize)
            .saturating_mul(capacity_seconds.max(1) as usize);
        Self {
            buf: vec![0.0; cap],
            write_pos: 0,
            len: 0,
            total_written: 0,
            dropped_samples: 0,
            sample_rate: sample_rate.max(8_000),
        }
    }

    pub fn capacity(&self) -> usize {
        self.buf.len()
    }

    pub fn len(&self) -> usize {
        self.len
    }

    pub fn is_empty(&self) -> bool {
        self.len == 0
    }

    pub fn total_written(&self) -> u64 {
        self.total_written
    }

    pub fn dropped_samples(&self) -> u64 {
        self.dropped_samples
    }

    pub fn sample_rate(&self) -> u32 {
        self.sample_rate
    }

    pub fn duration_sec(&self) -> f32 {
        self.len as f32 / self.sample_rate as f32
    }

    pub fn clear(&mut self) {
        self.write_pos = 0;
        self.len = 0;
        self.total_written = 0;
        self.dropped_samples = 0;
    }

    pub fn push_slice(&mut self, samples: &[f32]) {
        if samples.is_empty() || self.buf.is_empty() {
            return;
        }
        let cap = self.buf.len();
        for &s in samples {
            let clamped = if s.is_finite() { s.clamp(-1.0, 1.0) } else { 0.0 };
            self.buf[self.write_pos] = clamped;
            self.write_pos = (self.write_pos + 1) % cap;
            if self.len < cap {
                self.len += 1;
            } else {
                self.dropped_samples = self.dropped_samples.saturating_add(1);
            }
            self.total_written = self.total_written.saturating_add(1);
        }
    }

    /// Reads up to the last `max_samples` in chronological order.
    pub fn latest(&self, max_samples: usize) -> Vec<f32> {
        let count = max_samples.min(self.len);
        if count == 0 {
            return Vec::new();
        }
        let cap = self.buf.len();
        let start = (self.write_pos + cap - count) % cap;
        let mut out = Vec::with_capacity(count);
        for i in 0..count {
            out.push(self.buf[(start + i) % cap]);
        }
        out
    }

    /// Reads all samples written strictly after `cursor` and returns `(samples, new_cursor)`.
    /// If the writer lapped the reader, returns the oldest still-retained samples.
    pub fn read_since(&self, cursor: u64) -> (Vec<f32>, u64) {
        if self.total_written <= cursor {
            return (Vec::new(), self.total_written);
        }
        let available = (self.total_written - cursor) as usize;
        let count = available.min(self.len);
        (self.latest(count), self.total_written)
    }
}

/// Stateful streaming channel downmixer + linear resampler to mono PCM.
#[derive(Debug)]
pub struct MonoResampler {
    src_rate: f64,
    dst_rate: f64,
    ratio: f64,
    phase: f64,
    prev_sample: Option<f32>,
}

impl MonoResampler {
    pub fn new(src_rate: u32, dst_rate: u32) -> Self {
        let src = src_rate.max(1) as f64;
        let dst = dst_rate.max(1) as f64;
        Self {
            src_rate: src,
            dst_rate: dst,
            ratio: src / dst,
            phase: 0.0,
            prev_sample: None,
        }
    }

    pub fn src_rate(&self) -> u32 {
        self.src_rate as u32
    }

    pub fn dst_rate(&self) -> u32 {
        self.dst_rate as u32
    }

    pub fn reset(&mut self) {
        self.phase = 0.0;
        self.prev_sample = None;
    }

    /// Converts interleaved multi-channel samples into mono at `dst_rate` and appends to `out`.
    pub fn process_interleaved(&mut self, input: &[f32], channels: usize, out: &mut Vec<f32>) {
        if input.is_empty() || channels == 0 {
            return;
        }
        let frame_count = input.len() / channels;
        if frame_count == 0 {
            return;
        }

        let mut mono = Vec::with_capacity(frame_count);
        for frame in input.chunks_exact(channels) {
            let sum: f32 = frame.iter().copied().sum();
            let avg = sum / channels as f32;
            mono.push(if avg.is_finite() { avg.clamp(-1.0, 1.0) } else { 0.0 });
        }

        if (self.src_rate - self.dst_rate).abs() < 1.0 {
            out.extend_from_slice(&mono);
            self.prev_sample = mono.last().copied();
            return;
        }

        // Linear interpolation across chunk boundaries using `prev_sample` as virtual index -1.
        let total = mono.len() as f64;
        while self.phase < total {
            let idx = self.phase.floor() as isize;
            let frac = (self.phase - idx as f64) as f32;
            let s0 = if idx < 0 {
                self.prev_sample.unwrap_or(mono[0])
            } else {
                mono[idx as usize]
            };
            let s1 = if (idx + 1) as usize >= mono.len() {
                mono[mono.len() - 1]
            } else {
                mono[(idx + 1) as usize]
            };
            out.push(s0 + (s1 - s0) * frac);
            self.phase += self.ratio;
        }
        self.phase -= total;
        self.prev_sample = mono.last().copied();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ring_buffer_wraps_and_tracks_dropped() {
        let mut rb = AudioRingBuffer::new(8_000, 1);
        assert_eq!(rb.capacity(), 8_000);
        let chunk: Vec<f32> = (0..10_000).map(|i| (i as f32) / 10_000.0).collect();
        rb.push_slice(&chunk);
        assert_eq!(rb.len(), 8_000);
        assert_eq!(rb.total_written(), 10_000);
        assert_eq!(rb.dropped_samples(), 2_000);
        let tail = rb.latest(3);
        assert!((tail[0] - 0.9997).abs() < 1e-4);
        assert!((tail[2] - 0.9999).abs() < 1e-4);
    }

    #[test]
    fn ring_buffer_read_since_tracks_cursor() {
        let mut rb = AudioRingBuffer::new(16_000, 2);
        rb.push_slice(&[0.1, 0.2, 0.3]);
        let (batch1, c1) = rb.read_since(0);
        assert_eq!(batch1.len(), 3);
        assert_eq!(c1, 3);
        let (empty, c2) = rb.read_since(c1);
        assert!(empty.is_empty());
        assert_eq!(c2, 3);
        rb.push_slice(&[0.4, 0.5]);
        let (batch2, c3) = rb.read_since(c2);
        assert_eq!(batch2.len(), 2);
        assert!((batch2[1] - 0.5).abs() < 1e-6);
        assert_eq!(c3, 5);
    }

    #[test]
    fn resampler_downmixes_and_converts_48k_to_16k() {
        let mut rs = MonoResampler::new(48_000, 16_000);
        // 480 stereo frames (10 ms @ 48 kHz) -> ~160 mono frames (10 ms @ 16 kHz)
        let mut interleaved = Vec::with_capacity(480 * 2);
        for _ in 0..480 {
            interleaved.push(0.6);
            interleaved.push(-0.2);
        }
        let mut out = Vec::new();
        rs.process_interleaved(&interleaved, 2, &mut out);
        assert!((159..=161).contains(&out.len()));
        for s in out {
            assert!((s - 0.2).abs() < 1e-4);
        }
    }
}
