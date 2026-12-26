use super::engine::{SttEngine, SttLanguage, SttRequest, SttResult};
use crate::sidecar::SidecarState;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

/// Managed local `whisper.cpp` CLI adapter implementing `SttEngine`.
/// Never invokes `shell=True`, never auto-downloads models, and never passes `-tr`
/// (preserving original spoken Hindi/English/Hinglish without automatic translation).
pub struct WhisperCppEngine {
    binary_path: Option<PathBuf>,
    models_dir: Option<PathBuf>,
}

impl Default for WhisperCppEngine {
    fn default() -> Self {
        Self::discover()
    }
}

impl WhisperCppEngine {
    pub fn discover() -> Self {
        let project_root = SidecarState::discover_project_root();
        let binary_path = find_whisper_cpp_binary(project_root.as_deref());
        let models_dir = project_root.map(|r| {
            r.join("models")
                .join("downloaded-models")
                .join("whisper-cpp")
        });
        Self {
            binary_path,
            models_dir,
        }
    }

    pub fn list_ggml_models(&self) -> Vec<(String, u64)> {
        let Some(dir) = &self.models_dir else {
            return Vec::new();
        };
        let Ok(entries) = std::fs::read_dir(dir) else {
            return Vec::new();
        };
        let mut found = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            if path.extension().and_then(|e| e.to_str()) == Some("bin") {
                if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
                    let size = entry.metadata().map(|m| m.len()).unwrap_or(0);
                    found.push((stem.to_string(), size));
                }
            }
        }
        found.sort_by(|a, b| a.0.cmp(&b.0));
        found
    }

    fn resolve_model_path(&self, model_id: &str) -> Option<PathBuf> {
        let dir = self.models_dir.as_ref()?;
        let direct = dir.join(format!("{model_id}.bin"));
        if direct.is_file() {
            return Some(direct);
        }
        let prefixed = dir.join(format!("ggml-{model_id}.bin"));
        if prefixed.is_file() {
            return Some(prefixed);
        }
        None
    }
}

fn find_whisper_cpp_binary(project_root: Option<&Path>) -> Option<PathBuf> {
    if let Some(env_bin) = std::env::var_os("WHISPER_CPP_BIN") {
        let p = PathBuf::from(env_bin);
        if p.is_file() {
            return Some(p);
        }
    }
    if let Some(root) = project_root {
        for rel in [
            "tools/whisper-cpp/whisper-cli.exe",
            "tools/whisper-cpp/main.exe",
        ] {
            let candidate = root.join(rel);
            if candidate.is_file() {
                return Some(candidate);
            }
        }
    }
    if let Some(path_var) = std::env::var_os("PATH") {
        for dir in std::env::split_paths(&path_var) {
            for name in ["whisper-cli.exe", "whisper-cli"] {
                let candidate = dir.join(name);
                if candidate.is_file() {
                    return Some(candidate);
                }
            }
        }
    }
    None
}

impl SttEngine for WhisperCppEngine {
    fn id(&self) -> &'static str {
        "whisper-cpp"
    }

    fn display_name(&self) -> &'static str {
        "whisper.cpp (native binary)"
    }

    fn is_available(&self) -> bool {
        self.binary_path.is_some() && !self.list_ggml_models().is_empty()
    }

    fn availability_note(&self) -> String {
        match (&self.binary_path, self.list_ggml_models().is_empty()) {
            (None, _) => {
                "Not installed: no whisper-cli.exe found (set WHISPER_CPP_BIN or place binary under tools/whisper-cpp/). CMake is not on PATH."
                    .to_string()
            }
            (Some(bin), true) => format!(
                "Binary found ({}), but no ggml-*.bin models exist under models/downloaded-models/whisper-cpp/.",
                bin.display()
            ),
            (Some(bin), false) => format!(
                "Ready via {} with {} local GGML model(s).",
                bin.display(),
                self.list_ggml_models().len()
            ),
        }
    }

    fn transcribe(&self, req: &SttRequest) -> Result<SttResult, String> {
        let bin = self
            .binary_path
            .as_ref()
            .ok_or_else(|| self.availability_note())?;
        let model_path = self.resolve_model_path(&req.model_id).ok_or_else(|| {
            format!(
                "whisper.cpp GGML model '{}' not found under models/downloaded-models/whisper-cpp/.",
                req.model_id
            )
        })?;

        let stamp = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_nanos())
            .unwrap_or(0);
        let tmp_wav = std::env::temp_dir().join(format!("avs_wcpp_{stamp}.wav"));
        std::fs::write(&tmp_wav, &req.wav_bytes)
            .map_err(|e| format!("Failed to stage temporary WAV for whisper.cpp: {e}"))?;

        let lang_arg = match req.language {
            SttLanguage::Auto | SttLanguage::Hinglish => "auto",
            SttLanguage::Hi => "hi",
            SttLanguage::En => "en",
        };

        let mut cmd = Command::new(bin);
        cmd.arg("-m")
            .arg(&model_path)
            .arg("-f")
            .arg(&tmp_wav)
            .arg("-l")
            .arg(lang_arg)
            .arg("-nt")
            .arg("-np")
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped());

        #[cfg(target_os = "windows")]
        cmd.creation_flags(CREATE_NO_WINDOW);

        let started = Instant::now();
        let output = cmd.output();
        let elapsed_ms = started.elapsed().as_secs_f64() * 1000.0;
        let _ = std::fs::remove_file(&tmp_wav);

        let output = output.map_err(|e| format!("Failed to execute whisper.cpp: {e}"))?;
        if !output.status.success() {
            let stderr = String::from_utf8_lossy(&output.stderr);
            return Err(format!("whisper.cpp exited with {}: {}", output.status, stderr.trim()));
        }

        let text = String::from_utf8_lossy(&output.stdout).trim().to_string();
        let duration_sec = (req.wav_bytes.len().saturating_sub(44) as f32 / 2.0)
            / req.sample_rate.max(1) as f32;

        Ok(SttResult {
            text,
            language: Some(lang_arg.to_string()),
            language_probability: None,
            duration_sec,
            inference_ms: elapsed_ms,
            model_id: req.model_id.clone(),
            engine_id: self.id().to_string(),
            device_used: Some("cpu".to_string()),
        })
    }
}
