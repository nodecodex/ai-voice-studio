use serde::{Deserialize, Serialize};
use std::sync::atomic::{AtomicBool, AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::JoinHandle;
use std::time::Duration;

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum HotkeyMode {
    #[default]
    Toggle,
    PushToTalk,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ParsedShortcut {
    pub raw: String,
    pub modifiers: u32,
    pub vk: u32,
    pub all_vks: Vec<u32>,
}

#[derive(Debug, Clone, Serialize)]
pub struct HotkeyStatus {
    pub native_registered: bool,
    pub default_shortcut: String,
    pub active_shortcut: String,
    pub mode: String,
    pub error: Option<String>,
    pub note: String,
}

const MOD_ALT_CODE: u32 = 0x0001;
const MOD_CONTROL_CODE: u32 = 0x0002;
const MOD_SHIFT_CODE: u32 = 0x0004;
const MOD_WIN_CODE: u32 = 0x0008;

/// Parses strings like `"Ctrl+Space"`, `"Alt+Shift+D"`, or `"Ctrl+F9"` into Win32 modifiers + VK codes.
pub fn parse_shortcut(shortcut: &str) -> Result<ParsedShortcut, String> {
    let tokens: Vec<String> = shortcut
        .split('+')
        .map(|s| s.trim().to_lowercase())
        .filter(|s| !s.is_empty())
        .collect();
    if tokens.len() < 2 {
        return Err(format!(
            "Shortcut '{shortcut}' must include at least one modifier and one key (e.g. Ctrl+Space)."
        ));
    }

    let mut modifiers = 0u32;
    let mut all_vks = Vec::new();
    let mut main_key: Option<String> = None;

    for tok in &tokens {
        match tok.as_str() {
            "ctrl" | "control" => {
                modifiers |= MOD_CONTROL_CODE;
                all_vks.push(0x11);
            }
            "alt" => {
                modifiers |= MOD_ALT_CODE;
                all_vks.push(0x12);
            }
            "shift" => {
                modifiers |= MOD_SHIFT_CODE;
                all_vks.push(0x10);
            }
            "win" | "meta" => {
                modifiers |= MOD_WIN_CODE;
                all_vks.push(0x5B);
            }
            _ => {
                if main_key.is_none() {
                    main_key = Some(tok.clone());
                } else {
                    return Err(format!(
                        "Shortcut '{shortcut}' cannot contain multiple non-modifier keys."
                    ));
                }
            }
        }
    }

    let key = main_key.ok_or_else(|| format!("Shortcut '{shortcut}' is missing a main key."))?;
    if modifiers == 0 {
        return Err(format!("Shortcut '{shortcut}' requires a modifier (Ctrl, Alt, Shift, Win)."));
    }

    let vk = match key.as_str() {
        "space" => 0x20,
        "enter" => 0x0D,
        "tab" => 0x09,
        "esc" | "escape" => 0x1B,
        s if s.starts_with('f') => {
            let num: u32 = s[1..]
                .parse()
                .map_err(|_| format!("Unsupported function key '{s}'."))?;
            if (1..=12).contains(&num) {
                0x6F + num
            } else {
                return Err(format!("Function key '{s}' must be between F1 and F12."));
            }
        }
        s if s.len() == 1 => {
            let ch = s.chars().next().unwrap().to_ascii_uppercase();
            if ch.is_ascii_uppercase() || ch.is_ascii_digit() {
                ch as u32
            } else {
                return Err(format!("Unsupported key '{key}' in shortcut '{shortcut}'."));
            }
        }
        _ => return Err(format!("Unsupported key '{key}' in shortcut '{shortcut}'.")),
    };

    all_vks.push(vk);
    Ok(ParsedShortcut {
        raw: shortcut.trim().to_string(),
        modifiers,
        vk,
        all_vks,
    })
}

struct ListenerHandle {
    stop_flag: Arc<AtomicBool>,
    thread_id: Arc<AtomicU32>,
    join: JoinHandle<()>,
}

#[derive(Clone)]
pub struct GlobalHotkeyManager {
    active_shortcut: Arc<Mutex<String>>,
    mode: Arc<Mutex<HotkeyMode>>,
    registered: Arc<AtomicBool>,
    last_error: Arc<Mutex<Option<String>>>,
    listener: Arc<Mutex<Option<ListenerHandle>>>,
}

impl Default for GlobalHotkeyManager {
    fn default() -> Self {
        Self::new()
    }
}

impl GlobalHotkeyManager {
    pub fn new() -> Self {
        Self {
            active_shortcut: Arc::new(Mutex::new("Ctrl+Space".to_string())),
            mode: Arc::new(Mutex::new(HotkeyMode::Toggle)),
            registered: Arc::new(AtomicBool::new(false)),
            last_error: Arc::new(Mutex::new(None)),
            listener: Arc::new(Mutex::new(None)),
        }
    }

    pub fn status(&self) -> HotkeyStatus {
        let mode = *self.mode.lock().unwrap_or_else(|e| e.into_inner());
        let active_shortcut = self
            .active_shortcut
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .clone();
        let error = self.last_error.lock().unwrap_or_else(|e| e.into_inner()).clone();
        let reg = self.registered.load(Ordering::Relaxed);
        HotkeyStatus {
            native_registered: reg,
            default_shortcut: "Ctrl+Space".to_string(),
            active_shortcut,
            mode: match mode {
                HotkeyMode::Toggle => "toggle".to_string(),
                HotkeyMode::PushToTalk => "push_to_talk".to_string(),
            },
            error,
            note: if reg {
                "Win32 global hotkey listener is active (no admin privileges required).".to_string()
            } else {
                "Global hotkey listener is stopped. Enable it in Settings or Speech to Text."
                    .to_string()
            },
        }
    }

    pub fn start<FT, FP, FR>(
        &self,
        shortcut: &str,
        mode: HotkeyMode,
        on_toggle: FT,
        on_ptt_press: FP,
        on_ptt_release: FR,
    ) -> Result<HotkeyStatus, String>
    where
        FT: Fn() + Send + Sync + 'static,
        FP: Fn() + Send + Sync + 'static,
        FR: Fn() + Send + Sync + 'static,
    {
        self.stop();
        let parsed = parse_shortcut(shortcut)?;

        *self.active_shortcut.lock().unwrap_or_else(|e| e.into_inner()) = parsed.raw.clone();
        *self.mode.lock().unwrap_or_else(|e| e.into_inner()) = mode;
        *self.last_error.lock().unwrap_or_else(|e| e.into_inner()) = None;

        let stop_flag = Arc::new(AtomicBool::new(false));
        let thread_id = Arc::new(AtomicU32::new(0));
        let (init_tx, init_rx) = std::sync::mpsc::channel::<Result<(), String>>();

        let sf = Arc::clone(&stop_flag);
        let tid = Arc::clone(&thread_id);
        let reg = Arc::clone(&self.registered);
        let err_ref = Arc::clone(&self.last_error);

        let join = std::thread::Builder::new()
            .name("ai-voice-studio-hotkey".to_string())
            .spawn(move || {
                #[cfg(target_os = "windows")]
                {
                    match mode {
                        HotkeyMode::Toggle => {
                            run_win32_toggle(parsed, sf, tid, init_tx, on_toggle, reg, err_ref);
                        }
                        HotkeyMode::PushToTalk => {
                            run_win32_ptt(
                                parsed,
                                sf,
                                init_tx,
                                on_ptt_press,
                                on_ptt_release,
                                reg,
                            );
                        }
                    }
                }
                #[cfg(not(target_os = "windows"))]
                {
                    let _ = (parsed, sf, tid, on_toggle, on_ptt_press, on_ptt_release, reg, err_ref);
                    let _ = init_tx.send(Err("Global hotkeys require Windows.".to_string()));
                }
            })
            .map_err(|e| format!("Failed spawning global hotkey thread: {e}"))?;

        match init_rx.recv_timeout(Duration::from_secs(3)) {
            Ok(Ok(())) => {
                *self.listener.lock().unwrap_or_else(|e| e.into_inner()) = Some(ListenerHandle {
                    stop_flag,
                    thread_id,
                    join,
                });
                Ok(self.status())
            }
            Ok(Err(err)) => {
                let _ = join.join();
                *self.last_error.lock().unwrap_or_else(|e| e.into_inner()) = Some(err.clone());
                self.registered.store(false, Ordering::Relaxed);
                Err(err)
            }
            Err(_) => {
                stop_flag.store(true, Ordering::Relaxed);
                let _ = join.join();
                let err = "Timed out registering global hotkey.".to_string();
                *self.last_error.lock().unwrap_or_else(|e| e.into_inner()) = Some(err.clone());
                Err(err)
            }
        }
    }

    pub fn stop(&self) {
        let existing = self.listener.lock().unwrap_or_else(|e| e.into_inner()).take();
        if let Some(handle) = existing {
            handle.stop_flag.store(true, Ordering::Relaxed);
            #[cfg(target_os = "windows")]
            {
                let tid = handle.thread_id.load(Ordering::Relaxed);
                if tid != 0 {
                    unsafe {
                        windows_sys::Win32::UI::WindowsAndMessaging::PostThreadMessageW(
                            tid,
                            windows_sys::Win32::UI::WindowsAndMessaging::WM_QUIT,
                            0,
                            0,
                        );
                    }
                }
            }
            let _ = handle.join.join();
        }
        self.registered.store(false, Ordering::Relaxed);
    }
}

#[cfg(target_os = "windows")]
fn run_win32_toggle<FT: Fn() + Send + Sync + 'static>(
    parsed: ParsedShortcut,
    stop_flag: Arc<AtomicBool>,
    thread_id: Arc<AtomicU32>,
    init_tx: std::sync::mpsc::Sender<Result<(), String>>,
    on_toggle: FT,
    registered: Arc<AtomicBool>,
    last_error: Arc<Mutex<Option<String>>>,
) {
    use windows_sys::Win32::System::Threading::GetCurrentThreadId;
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        RegisterHotKey, UnregisterHotKey, MOD_NOREPEAT,
    };
    use windows_sys::Win32::UI::WindowsAndMessaging::{GetMessageW, MSG, WM_HOTKEY, WM_QUIT};

    const HOTKEY_ID: i32 = 0x4156;
    unsafe {
        let tid = GetCurrentThreadId();
        thread_id.store(tid, Ordering::Relaxed);

        let ok = RegisterHotKey(
            std::ptr::null_mut(),
            HOTKEY_ID,
            parsed.modifiers | MOD_NOREPEAT,
            parsed.vk,
        );
        if ok == 0 {
            let msg = format!(
                "Could not register global shortcut '{}' — another app (e.g. IME, PowerToys, or launcher) may already own it.",
                parsed.raw
            );
            *last_error.lock().unwrap_or_else(|e| e.into_inner()) = Some(msg.clone());
            let _ = init_tx.send(Err(msg));
            return;
        }

        registered.store(true, Ordering::Relaxed);
        let _ = init_tx.send(Ok(()));

        let mut msg: MSG = std::mem::zeroed();
        while !stop_flag.load(Ordering::Relaxed) {
            let ret = GetMessageW(&mut msg, std::ptr::null_mut(), 0, 0);
            if ret <= 0 || msg.message == WM_QUIT {
                break;
            }
            if msg.message == WM_HOTKEY && msg.wParam as i32 == HOTKEY_ID {
                on_toggle();
            }
        }

        UnregisterHotKey(std::ptr::null_mut(), HOTKEY_ID);
        registered.store(false, Ordering::Relaxed);
    }
}

#[cfg(target_os = "windows")]
fn run_win32_ptt<FP, FR>(
    parsed: ParsedShortcut,
    stop_flag: Arc<AtomicBool>,
    init_tx: std::sync::mpsc::Sender<Result<(), String>>,
    on_press: FP,
    on_release: FR,
    registered: Arc<AtomicBool>,
) where
    FP: Fn() + Send + Sync + 'static,
    FR: Fn() + Send + Sync + 'static,
{
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::GetAsyncKeyState;

    registered.store(true, Ordering::Relaxed);
    let _ = init_tx.send(Ok(()));
    let mut was_down = false;

    while !stop_flag.load(Ordering::Relaxed) {
        let all_down = parsed
            .all_vks
            .iter()
            .all(|&vk| unsafe { (GetAsyncKeyState(vk as i32) as u16 & 0x8000) != 0 });
        if all_down && !was_down {
            was_down = true;
            on_press();
        } else if !all_down && was_down {
            was_down = false;
            on_release();
        }
        std::thread::sleep(Duration::from_millis(25));
    }
    registered.store(false, Ordering::Relaxed);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_valid_shortcuts() {
        let p = parse_shortcut("Ctrl+Space").expect("Ctrl+Space valid");
        assert_eq!(p.modifiers, MOD_CONTROL_CODE);
        assert_eq!(p.vk, 0x20);
        assert_eq!(p.all_vks, vec![0x11, 0x20]);

        let p2 = parse_shortcut("alt+shift+f9").expect("Alt+Shift+F9 valid");
        assert_eq!(p2.modifiers, MOD_ALT_CODE | MOD_SHIFT_CODE);
        assert_eq!(p2.vk, 0x6F + 9);
    }

    #[test]
    fn rejects_invalid_shortcuts() {
        assert!(parse_shortcut("space").is_err());
        assert!(parse_shortcut("ctrl+a+b").is_err());
        assert!(parse_shortcut("ctrl+f15").is_err());
    }
}
