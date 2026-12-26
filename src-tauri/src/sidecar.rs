use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex};
use std::time::Duration;

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

pub const DEFAULT_BACKEND_URL: &str = "http://127.0.0.1:8000";

#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BackendStatus {
    pub online: bool,
    pub managed_by_desktop: bool,
    pub url: String,
    pub project_root: Option<String>,
    pub python_path: Option<String>,
    pub ready_models: Vec<String>,
    pub database_ok: bool,
    pub ffmpeg_ok: bool,
    pub active_jobs: u64,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Default)]
struct InnerState {
    child: Option<Child>,
    managed_by_desktop: bool,
    last_error: Option<String>,
}

#[derive(Clone)]
pub struct SidecarState {
    inner: Arc<Mutex<InnerState>>,
    client: reqwest::Client,
    backend_url: String,
}

impl Default for SidecarState {
    fn default() -> Self {
        Self::new()
    }
}

impl SidecarState {
    pub fn new() -> Self {
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(3))
            .build()
            .expect("failed to construct localhost HTTP client");
        Self {
            inner: Arc::new(Mutex::new(InnerState::default())),
            client,
            backend_url: DEFAULT_BACKEND_URL.to_string(),
        }
    }

    pub fn backend_url(&self) -> &str {
        &self.backend_url
    }

    pub fn discover_project_root() -> Option<PathBuf> {
        let mut candidates = Vec::new();
        if let Ok(cwd) = std::env::current_dir() {
            candidates.push(cwd);
        }
        if let Ok(exe) = std::env::current_exe() {
            if let Some(dir) = exe.parent() {
                candidates.push(dir.to_path_buf());
            }
        }
        for start in candidates {
            for ancestor in start.ancestors().take(6) {
                if ancestor.join("backend").join("app").join("main.py").is_file() {
                    return Some(ancestor.to_path_buf());
                }
            }
        }
        None
    }

    fn discover_python(project_root: &Path) -> Option<PathBuf> {
        let win_venv = project_root
            .join("backend")
            .join(".venv")
            .join("Scripts")
            .join("python.exe");
        if win_venv.is_file() {
            return Some(win_venv);
        }
        let unix_venv = project_root
            .join("backend")
            .join(".venv")
            .join("bin")
            .join("python");
        if unix_venv.is_file() {
            return Some(unix_venv);
        }
        None
    }

    async fn fetch_health(&self) -> Result<serde_json::Value, String> {
        let url = format!("{}/api/health", self.backend_url);
        let resp = self
            .client
            .get(&url)
            .send()
            .await
            .map_err(|err| format!("Backend unreachable at {url}: {err}"))?;
        if !resp.status().is_success() {
            return Err(format!("Backend returned HTTP {}", resp.status()));
        }
        resp.json::<serde_json::Value>()
            .await
            .map_err(|err| format!("Invalid health JSON: {err}"))
    }

    pub async fn status(&self) -> BackendStatus {
        let project_root = Self::discover_project_root();
        let python_path = project_root
            .as_deref()
            .and_then(Self::discover_python)
            .map(|p| p.display().to_string());
        let (managed_by_desktop, last_error) = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(child) = guard.child.as_mut() {
                if let Ok(Some(_exit)) = child.try_wait() {
                    guard.child = None;
                    guard.managed_by_desktop = false;
                }
            }
            (guard.managed_by_desktop, guard.last_error.clone())
        };

        match self.fetch_health().await {
            Ok(json) => {
                let ready_models = json
                    .get("ready_models")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter()
                            .filter_map(|item| item.as_str().map(String::from))
                            .collect()
                    })
                    .unwrap_or_default();
                BackendStatus {
                    online: true,
                    managed_by_desktop,
                    url: self.backend_url.clone(),
                    project_root: project_root.map(|p| p.display().to_string()),
                    python_path,
                    ready_models,
                    database_ok: json
                        .get("database_ok")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false),
                    ffmpeg_ok: json
                        .get("ffmpeg_ok")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false),
                    active_jobs: json
                        .get("active_jobs")
                        .and_then(|v| v.as_u64())
                        .unwrap_or(0),
                    version: json
                        .get("version")
                        .and_then(|v| v.as_str())
                        .map(String::from),
                    error: None,
                }
            }
            Err(err) => BackendStatus {
                online: false,
                managed_by_desktop,
                url: self.backend_url.clone(),
                project_root: project_root.map(|p| p.display().to_string()),
                python_path,
                ready_models: Vec::new(),
                database_ok: false,
                ffmpeg_ok: false,
                active_jobs: 0,
                version: None,
                error: last_error.or(Some(err)),
            },
        }
    }

    pub async fn ensure_running(&self) -> Result<BackendStatus, String> {
        if self.fetch_health().await.is_ok() {
            {
                let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
                guard.last_error = None;
            }
            return Ok(self.status().await);
        }

        let project_root = Self::discover_project_root().ok_or_else(|| {
            "Could not locate backend/app/main.py relative to the desktop binary.".to_string()
        })?;
        let python_bin = Self::discover_python(&project_root).ok_or_else(|| {
            "Could not locate backend/.venv Python interpreter. Run setup.bat first.".to_string()
        })?;
        let backend_dir = project_root.join("backend");

        let already_spawned = {
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(child) = guard.child.as_mut() {
                if let Ok(None) = child.try_wait() {
                    true
                } else {
                    guard.child = None;
                    guard.managed_by_desktop = false;
                    false
                }
            } else {
                false
            }
        };

        if already_spawned {
            return self.wait_until_healthy(Duration::from_secs(12)).await;
        }

        {
            let mut cmd = Command::new(&python_bin);
            cmd.current_dir(&backend_dir)
                .args([
                    "-m",
                    "uvicorn",
                    "app.main:app",
                    "--host",
                    "127.0.0.1",
                    "--port",
                    "8000",
                ])
                .stdin(Stdio::null())
                .stdout(Stdio::null())
                .stderr(Stdio::null());

            #[cfg(target_os = "windows")]
            cmd.creation_flags(CREATE_NO_WINDOW);

            let spawn_result = cmd.spawn();
            let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
            match spawn_result {
                Ok(child) => {
                    guard.child = Some(child);
                    guard.managed_by_desktop = true;
                    guard.last_error = None;
                }
                Err(err) => {
                    let msg = format!("Failed to spawn Python sidecar: {err}");
                    guard.last_error = Some(msg.clone());
                    return Err(msg);
                }
            }
        }

        self.wait_until_healthy(Duration::from_secs(15)).await
    }

    async fn wait_until_healthy(&self, timeout: Duration) -> Result<BackendStatus, String> {
        let start = tokio::time::Instant::now();
        while start.elapsed() < timeout {
            if self.fetch_health().await.is_ok() {
                return Ok(self.status().await);
            }
            tokio::time::sleep(Duration::from_millis(350)).await;
        }
        let msg = "Timed out waiting for local backend sidecar health check.".to_string();
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        guard.last_error = Some(msg.clone());
        Err(msg)
    }

    pub fn stop_if_managed_blocking(&self) {
        let mut guard = self.inner.lock().unwrap_or_else(|e| e.into_inner());
        if let Some(mut child) = guard.child.take() {
            let _ = child.kill();
            let _ = child.wait();
        }
        guard.managed_by_desktop = false;
    }
}
