use serde::Serialize;
use std::collections::hash_map::DefaultHasher;
use std::hash::{Hash, Hasher};
use std::sync::Mutex;
use std::time::{Duration, Instant};

#[derive(Debug, Clone, Serialize)]
pub struct TextInsertionStatus {
    pub native_sendinput_ready: bool,
    pub unicode_safe: bool,
    pub clipboard_restore_supported: bool,
    pub note: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct InsertionResult {
    pub inserted: bool,
    pub method: String, // send_input | clipboard_paste | skipped_duplicate | manual_copy
    pub char_count: usize,
    pub error: Option<String>,
}

pub fn text_insertion_status() -> TextInsertionStatus {
    TextInsertionStatus {
        native_sendinput_ready: cfg!(target_os = "windows"),
        unicode_safe: true,
        clipboard_restore_supported: true,
        note: "Win32 SendInput KEYEVENTF_UNICODE (Devanagari + surrogate pairs) with safe clipboard backup/paste/restore fallback and duplicate debounce.".to_string(),
    }
}

/// Prevents inserting the same finalized transcript twice within a short window or same sequence ID.
pub struct InsertionGuard {
    last_seq: Option<u64>,
    last_hash: Option<u64>,
    last_at: Option<Instant>,
    debounce: Duration,
}

impl Default for InsertionGuard {
    fn default() -> Self {
        Self::new(Duration::from_millis(1500))
    }
}

impl InsertionGuard {
    pub fn new(debounce: Duration) -> Self {
        Self {
            last_seq: None,
            last_hash: None,
            last_at: None,
            debounce,
        }
    }

    pub fn should_insert(&mut self, text: &str, seq: Option<u64>) -> bool {
        let trimmed = text.trim();
        if trimmed.is_empty() {
            return false;
        }
        let mut hasher = DefaultHasher::new();
        trimmed.hash(&mut hasher);
        let h = hasher.finish();

        if let Some(s) = seq {
            if self.last_seq == Some(s) {
                return false;
            }
        }
        if let (Some(prev_h), Some(prev_at)) = (self.last_hash, self.last_at) {
            if prev_h == h && prev_at.elapsed() < self.debounce {
                return false;
            }
        }

        self.last_seq = seq;
        self.last_hash = Some(h);
        self.last_at = Some(Instant::now());
        true
    }
}

/// Encodes UTF-8 text (including Hindi Devanagari and emoji surrogate pairs) into UTF-16 code units,
/// mapping `\n` to Enter (`0x000A` sentinel handled by `SendInput`) and stripping `\r`.
pub fn encode_utf16_key_units(text: &str) -> Vec<u16> {
    let mut units = Vec::with_capacity(text.len());
    for u in text.encode_utf16() {
        if u == 0x000D {
            continue;
        }
        units.push(u);
    }
    units
}

static GLOBAL_GUARD: Mutex<Option<InsertionGuard>> = Mutex::new(None);

fn check_and_mark_global_guard(text: &str, seq: Option<u64>) -> bool {
    let mut opt = GLOBAL_GUARD.lock().unwrap_or_else(|e| e.into_inner());
    let guard = opt.get_or_insert_with(InsertionGuard::default);
    guard.should_insert(text, seq)
}

#[cfg(target_os = "windows")]
const CF_UNICODETEXT: u32 = 13;

#[cfg(target_os = "windows")]
fn read_clipboard_unicode() -> Option<String> {
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, GetClipboardData, OpenClipboard,
    };
    use windows_sys::Win32::System::Memory::{GlobalLock, GlobalUnlock};

    unsafe {
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return None;
        }
        let result = (|| {
            let handle = GetClipboardData(CF_UNICODETEXT);
            if handle.is_null() {
                return None;
            }
            let ptr = GlobalLock(handle as _) as *const u16;
            if ptr.is_null() {
                return None;
            }
            let mut len = 0usize;
            while *ptr.add(len) != 0 {
                len += 1;
            }
            let slice = std::slice::from_raw_parts(ptr, len);
            let s = String::from_utf16_lossy(slice);
            GlobalUnlock(handle as _);
            Some(s)
        })();
        CloseClipboard();
        result
    }
}

#[cfg(target_os = "windows")]
pub fn write_clipboard_unicode(text: &str) -> Result<(), String> {
    use windows_sys::Win32::Foundation::GlobalFree;
    use windows_sys::Win32::System::DataExchange::{
        CloseClipboard, EmptyClipboard, OpenClipboard, SetClipboardData,
    };
    use windows_sys::Win32::System::Memory::{
        GlobalAlloc, GlobalLock, GlobalUnlock, GMEM_MOVEABLE,
    };

    let mut utf16: Vec<u16> = text.encode_utf16().collect();
    utf16.push(0);
    let byte_len = utf16.len() * 2;

    unsafe {
        if OpenClipboard(std::ptr::null_mut()) == 0 {
            return Err("Could not open Windows clipboard (locked by another app).".to_string());
        }
        EmptyClipboard();
        let hmem = GlobalAlloc(GMEM_MOVEABLE, byte_len);
        if hmem.is_null() {
            CloseClipboard();
            return Err("GlobalAlloc failed for clipboard Unicode buffer.".to_string());
        }
        let dst = GlobalLock(hmem) as *mut u16;
        if dst.is_null() {
            GlobalFree(hmem);
            CloseClipboard();
            return Err("GlobalLock failed for clipboard Unicode buffer.".to_string());
        }
        std::ptr::copy_nonoverlapping(utf16.as_ptr(), dst, utf16.len());
        GlobalUnlock(hmem);
        if SetClipboardData(CF_UNICODETEXT, hmem as _).is_null() {
            GlobalFree(hmem);
            CloseClipboard();
            return Err("SetClipboardData failed.".to_string());
        }
        CloseClipboard();
        Ok(())
    }
}

#[cfg(target_os = "windows")]
fn send_ctrl_v() -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, VK_CONTROL, VK_V,
    };

    unsafe {
        let events = [
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_CONTROL,
                        wScan: 0,
                        dwFlags: 0,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_V,
                        wScan: 0,
                        dwFlags: 0,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_V,
                        wScan: 0,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            },
            INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_CONTROL,
                        wScan: 0,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            },
        ];
        SendInput(
            events.len() as u32,
            events.as_ptr(),
            std::mem::size_of::<INPUT>() as i32,
        ) == events.len() as u32
    }
}

#[cfg(target_os = "windows")]
fn send_unicode_via_send_input(text: &str) -> bool {
    use windows_sys::Win32::UI::Input::KeyboardAndMouse::{
        SendInput, INPUT, INPUT_0, INPUT_KEYBOARD, KEYBDINPUT, KEYEVENTF_KEYUP, KEYEVENTF_UNICODE,
        VK_RETURN,
    };

    let units = encode_utf16_key_units(text);
    if units.is_empty() {
        return true;
    }

    let mut events = Vec::with_capacity(units.len() * 2);
    for u in units {
        if u == 0x000A {
            events.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_RETURN,
                        wScan: 0,
                        dwFlags: 0,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            });
            events.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: VK_RETURN,
                        wScan: 0,
                        dwFlags: KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            });
        } else {
            events.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: 0,
                        wScan: u,
                        dwFlags: KEYEVENTF_UNICODE,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            });
            events.push(INPUT {
                r#type: INPUT_KEYBOARD,
                Anonymous: INPUT_0 {
                    ki: KEYBDINPUT {
                        wVk: 0,
                        wScan: u,
                        dwFlags: KEYEVENTF_UNICODE | KEYEVENTF_KEYUP,
                        time: 0,
                        dwExtraInfo: 0,
                    },
                },
            });
        }
    }

    // Send in manageable batches so long transcripts don't exceed OS input queue limits.
    for chunk in events.chunks(64) {
        let sent = unsafe {
            SendInput(
                chunk.len() as u32,
                chunk.as_ptr(),
                std::mem::size_of::<INPUT>() as i32,
            )
        };
        if sent != chunk.len() as u32 {
            return false;
        }
    }
    true
}

pub fn insert_text_safely(
    text: &str,
    target_hwnd: Option<isize>,
    allow_clipboard_fallback: bool,
    seq: Option<u64>,
) -> InsertionResult {
    let char_count = text.chars().count();
    if !check_and_mark_global_guard(text, seq) {
        return InsertionResult {
            inserted: false,
            method: "skipped_duplicate".to_string(),
            char_count,
            error: None,
        };
    }

    #[cfg(not(target_os = "windows"))]
    {
        let _ = (target_hwnd, allow_clipboard_fallback);
        return InsertionResult {
            inserted: false,
            method: "manual_copy".to_string(),
            char_count,
            error: Some("System-wide text insertion is only supported on Windows.".to_string()),
        };
    }

    #[cfg(target_os = "windows")]
    {
        if let Some(hwnd) = target_hwnd {
            if hwnd != 0 {
                unsafe {
                    windows_sys::Win32::UI::WindowsAndMessaging::SetForegroundWindow(hwnd as _);
                }
                std::thread::sleep(Duration::from_millis(45));
            }
        }

        // Strategy 1: Direct Unicode SendInput for short/medium text (leaves clipboard untouched).
        if char_count <= 450 && send_unicode_via_send_input(text) {
            return InsertionResult {
                inserted: true,
                method: "send_input".to_string(),
                char_count,
                error: None,
            };
        }

        // Strategy 2: Safe clipboard backup -> paste -> restore fallback (with user permission).
        if allow_clipboard_fallback {
            let previous = read_clipboard_unicode();
            if let Err(err) = write_clipboard_unicode(text) {
                return InsertionResult {
                    inserted: false,
                    method: "manual_copy".to_string(),
                    char_count,
                    error: Some(err),
                };
            }
            let pasted = send_ctrl_v();
            std::thread::sleep(Duration::from_millis(180));
            if let Some(prev) = previous {
                let _ = write_clipboard_unicode(&prev);
            }
            if pasted {
                return InsertionResult {
                    inserted: true,
                    method: "clipboard_paste".to_string(),
                    char_count,
                    error: None,
                };
            }
        }

        InsertionResult {
            inserted: false,
            method: "manual_copy".to_string(),
            char_count,
            error: Some(
                "Target application rejected automated input. Text preserved for manual copy."
                    .to_string(),
            ),
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn encodes_hindi_devanagari_and_newlines_cleanly() {
        let sample = "नमस्ते\r\nAI 🚀";
        let units = encode_utf16_key_units(sample);
        assert!(!units.contains(&0x000D));
        assert!(units.contains(&0x000A));
        let reconstructed = String::from_utf16(&units).expect("valid UTF-16");
        assert_eq!(reconstructed, "नमस्ते\nAI 🚀");
    }

    #[test]
    fn insertion_guard_blocks_duplicate_seq_and_recent_text() {
        let mut g = InsertionGuard::new(Duration::from_secs(2));
        assert!(g.should_insert("Hello world", Some(1)));
        assert!(!g.should_insert("Different text", Some(1))); // same seq
        assert!(!g.should_insert("Hello world", Some(2))); // duplicate content within debounce
        assert!(g.should_insert("New sentence", Some(3)));
    }
}
