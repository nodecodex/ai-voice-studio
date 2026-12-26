//! Optional Windows per-user startup (`HKCU\...\Run`) with zero administrator rights required.

#[cfg(target_os = "windows")]
use std::os::windows::process::CommandExt;

#[cfg(target_os = "windows")]
const RUN_KEY: &str = r"HKCU\Software\Microsoft\Windows\CurrentVersion\Run";
#[cfg(target_os = "windows")]
const VALUE_NAME: &str = "AIVoiceStudioDesktop";
#[cfg(target_os = "windows")]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(target_os = "windows")]
pub fn is_autostart_enabled() -> bool {
    let mut cmd = std::process::Command::new("reg.exe");
    cmd.args(["query", RUN_KEY, "/v", VALUE_NAME])
        .creation_flags(CREATE_NO_WINDOW);
    matches!(cmd.output(), Ok(out) if out.status.success())
}

#[cfg(not(target_os = "windows"))]
pub fn is_autostart_enabled() -> bool {
    false
}

#[cfg(target_os = "windows")]
pub fn set_autostart_enabled(enabled: bool) -> Result<bool, String> {
    let mut cmd = std::process::Command::new("reg.exe");
    cmd.creation_flags(CREATE_NO_WINDOW);

    if enabled {
        let exe = std::env::current_exe()
            .map_err(|e| format!("Failed determining desktop executable path: {e}"))?;
        let quoted = format!("\"{}\"", exe.display());
        cmd.args([
            "add",
            RUN_KEY,
            "/v",
            VALUE_NAME,
            "/t",
            "REG_SZ",
            "/d",
            &quoted,
            "/f",
        ]);
    } else {
        cmd.args(["delete", RUN_KEY, "/v", VALUE_NAME, "/f"]);
    }

    let out = cmd
        .output()
        .map_err(|e| format!("Failed running reg.exe for startup configuration: {e}"))?;
    if !enabled && !out.status.success() {
        // Entry may already be absent when disabling.
        return Ok(false);
    }
    if !out.status.success() {
        let stderr = String::from_utf8_lossy(&out.stderr);
        return Err(format!("Failed updating Windows startup key: {}", stderr.trim()));
    }
    Ok(is_autostart_enabled())
}

#[cfg(not(target_os = "windows"))]
pub fn set_autostart_enabled(_enabled: bool) -> Result<bool, String> {
    Err("Windows startup integration is only available on Windows.".to_string())
}

