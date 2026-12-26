use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct ActiveWindowInfo {
    pub hwnd: isize,
    pub pid: u32,
    pub title: String,
    pub process_name: String,
    pub known_target: bool,
}

fn is_known_app(process_name: &str) -> bool {
    let lower = process_name.to_lowercase();
    [
        "chrome.exe",
        "msedge.exe",
        "code.exe",
        "notepad.exe",
        "whatsapp.exe",
        "winword.exe",
        "discord.exe",
        "slack.exe",
        "windowsterminal.exe",
        "firefox.exe",
        "brave.exe",
    ]
    .iter()
    .any(|name| lower == *name)
}

#[cfg(target_os = "windows")]
pub fn detect_active_window() -> Option<ActiveWindowInfo> {
    use windows_sys::Win32::Foundation::CloseHandle;
    use windows_sys::Win32::System::Threading::{
        OpenProcess, QueryFullProcessImageNameW, PROCESS_QUERY_LIMITED_INFORMATION,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GetForegroundWindow, GetWindowTextW, GetWindowThreadProcessId,
    };

    unsafe {
        let hwnd = GetForegroundWindow();
        if hwnd.is_null() {
            return None;
        }

        let mut title_buf = [0u16; 512];
        let title_len = GetWindowTextW(hwnd, title_buf.as_mut_ptr(), title_buf.len() as i32);
        let title = if title_len > 0 {
            String::from_utf16_lossy(&title_buf[..title_len as usize])
        } else {
            String::new()
        };

        let mut pid: u32 = 0;
        GetWindowThreadProcessId(hwnd, &mut pid);

        let mut process_name = String::new();
        if pid != 0 {
            let proc_handle = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
            if !proc_handle.is_null() {
                let mut path_buf = [0u16; 1024];
                let mut size = path_buf.len() as u32;
                if QueryFullProcessImageNameW(proc_handle, 0, path_buf.as_mut_ptr(), &mut size) != 0
                    && size > 0
                {
                    let full = String::from_utf16_lossy(&path_buf[..size as usize]);
                    process_name = std::path::Path::new(&full)
                        .file_name()
                        .and_then(|n| n.to_str())
                        .unwrap_or("")
                        .to_string();
                }
                CloseHandle(proc_handle);
            }
        }

        let known_target = is_known_app(&process_name);
        Some(ActiveWindowInfo {
            hwnd: hwnd as isize,
            pid,
            title,
            process_name,
            known_target,
        })
    }
}

#[cfg(not(target_os = "windows"))]
pub fn detect_active_window() -> Option<ActiveWindowInfo> {
    None
}
