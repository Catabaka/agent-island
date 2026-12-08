//! Island window behaviour: Win32 extended styles, top-center placement and
//! dynamic click-through (only the capsule itself receives the mouse).

use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Deserialize;
use tauri::{Emitter, PhysicalPosition, WebviewWindow};

/// Interactive area in CSS pixels, relative to the webview's top-left corner.
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
pub struct HitRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl HitRect {
    /// `px`/`py` in CSS pixels relative to the webview. `pad` adds hysteresis.
    pub fn contains(&self, px: f64, py: f64, pad: f64) -> bool {
        px >= self.x - pad
            && px <= self.x + self.width + pad
            && py >= self.y - pad
            && py <= self.y + self.height + pad
    }
}

#[cfg(windows)]
mod win32 {
    use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};

    use windows_sys::Win32::Foundation::{HWND, LPARAM, LRESULT, WPARAM};
    use windows_sys::Win32::UI::Shell::{DefSubclassProc, SetWindowSubclass};
    use windows_sys::Win32::UI::WindowsAndMessaging::{
        GWL_EXSTYLE, MA_NOACTIVATE, STYLESTRUCT, SWP_NOACTIVATE, WINDOWPOS, WM_MOUSEACTIVATE,
        WM_STYLECHANGING, WM_WINDOWPOSCHANGING, WS_EX_APPWINDOW, WS_EX_NOACTIVATE,
        WS_EX_TOOLWINDOW,
    };

    const SUBCLASS_ID: usize = 0x4149_534C; // "AISL"

    /// True while a text field in the island needs the keyboard. Only then may
    /// the window activate; otherwise it never takes focus.
    pub static ALLOW_ACTIVATE: AtomicBool = AtomicBool::new(false);
    /// Foreground window before we took focus, given back afterwards.
    pub static PREV_FOREGROUND: AtomicIsize = AtomicIsize::new(0);

    /// tao recomputes `GWL_EXSTYLE` from its own flags whenever window state
    /// changes (show, click-through, topmost ...), which would wipe our bits.
    /// This subclass enforces them on every style change and turns every
    /// show/move into a non-activating one.
    unsafe extern "system" fn proc(
        hwnd: HWND,
        msg: u32,
        wparam: WPARAM,
        lparam: LPARAM,
        _id: usize,
        _data: usize,
    ) -> LRESULT {
        let allow = ALLOW_ACTIVATE.load(Ordering::Relaxed);
        match msg {
            WM_STYLECHANGING if wparam as i32 == GWL_EXSTYLE => {
                let ss = &mut *(lparam as *mut STYLESTRUCT);
                let base = (ss.styleNew | WS_EX_TOOLWINDOW) & !WS_EX_APPWINDOW;
                ss.styleNew = if allow { base & !WS_EX_NOACTIVATE } else { base | WS_EX_NOACTIVATE };
            }
            WM_WINDOWPOSCHANGING if !allow => {
                let wp = &mut *(lparam as *mut WINDOWPOS);
                wp.flags |= SWP_NOACTIVATE;
            }
            WM_MOUSEACTIVATE if !allow => return MA_NOACTIVATE as LRESULT,
            _ => {}
        }
        DefSubclassProc(hwnd, msg, wparam, lparam)
    }

    /// Must be called on the thread that owns the window (Tauri's main thread).
    pub unsafe fn install(hwnd: HWND) -> bool {
        SetWindowSubclass(hwnd, Some(proc), SUBCLASS_ID, 0) != 0
    }
}

/// Adds `WS_EX_NOACTIVATE | WS_EX_TOOLWINDOW` so the island never steals focus
/// and never shows up in Alt-Tab, and re-asserts topmost. Call on the main thread.
pub fn apply_win32_styles(window: &WebviewWindow) {
    #[cfg(windows)]
    {
        use windows_sys::Win32::Foundation::HWND;
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetWindowLongPtrW, SetWindowLongPtrW, SetWindowPos, GWL_EXSTYLE, HWND_TOPMOST,
            SWP_FRAMECHANGED, SWP_NOACTIVATE, SWP_NOMOVE, SWP_NOSIZE, WS_EX_APPWINDOW,
            WS_EX_NOACTIVATE, WS_EX_TOOLWINDOW,
        };
        if let Ok(hwnd) = window.hwnd() {
            let h = hwnd.0 as HWND;
            unsafe {
                // Idempotent: re-installing the same subclass id just updates it.
                if !win32::install(h) {
                    eprintln!("[agent-island] SetWindowSubclass failed");
                }
                let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
                let new_ex = (ex | WS_EX_NOACTIVATE as isize | WS_EX_TOOLWINDOW as isize)
                    & !(WS_EX_APPWINDOW as isize);
                SetWindowLongPtrW(h, GWL_EXSTYLE, new_ex);
                SetWindowPos(
                    h,
                    HWND_TOPMOST,
                    0,
                    0,
                    0,
                    0,
                    SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE | SWP_FRAMECHANGED,
                );
            }
        }
    }
    #[cfg(not(windows))]
    let _ = window;
}

/// Lets the island take keyboard focus while one of its text fields is being
/// edited (`enable = true`), then restores the no-activate style and hands the
/// foreground back to whatever window had it (`enable = false`).
pub fn set_keyboard_focus(window: &WebviewWindow, enable: bool) {
    #[cfg(windows)]
    {
        use std::sync::atomic::Ordering;
        use windows_sys::Win32::Foundation::HWND;
        use windows_sys::Win32::UI::WindowsAndMessaging::{
            GetForegroundWindow, GetWindowLongPtrW, IsWindow, SetForegroundWindow,
            SetWindowLongPtrW, GWL_EXSTYLE, WS_EX_NOACTIVATE,
        };
        let Ok(hwnd) = window.hwnd() else { return };
        let h = hwnd.0 as HWND;
        unsafe {
            if enable {
                if !win32::ALLOW_ACTIVATE.swap(true, Ordering::SeqCst) {
                    let fg = GetForegroundWindow();
                    if fg != h {
                        win32::PREV_FOREGROUND.store(fg as isize, Ordering::SeqCst);
                    }
                }
                let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
                SetWindowLongPtrW(h, GWL_EXSTYLE, ex & !(WS_EX_NOACTIVATE as isize));
                // The user just clicked the island, so this process owns the
                // last input event and may take the foreground.
                if SetForegroundWindow(h) == 0 || GetForegroundWindow() != h {
                    let _ = window.set_focus();
                }
            } else {
                if !win32::ALLOW_ACTIVATE.swap(false, Ordering::SeqCst) {
                    return;
                }
                let ex = GetWindowLongPtrW(h, GWL_EXSTYLE);
                SetWindowLongPtrW(h, GWL_EXSTYLE, ex | WS_EX_NOACTIVATE as isize);
                let prev = win32::PREV_FOREGROUND.swap(0, Ordering::SeqCst) as HWND;
                if GetForegroundWindow() == h && !prev.is_null() && IsWindow(prev) != 0 {
                    SetForegroundWindow(prev);
                }
            }
        }
    }
    #[cfg(not(windows))]
    let _ = (window, enable);
}

/// Places the window at the top center of the primary monitor.
pub fn position_top_center(window: &WebviewWindow) {
    let monitor = window
        .primary_monitor()
        .ok()
        .flatten()
        .or_else(|| window.current_monitor().ok().flatten());
    let (Some(m), Ok(size)) = (monitor, window.outer_size()) else { return };
    let x = m.position().x + (m.size().width as i32 - size.width as i32) / 2;
    let y = m.position().y;
    let _ = window.set_position(PhysicalPosition::new(x, y));
}

#[cfg(windows)]
fn cursor_physical() -> Option<(f64, f64)> {
    use windows_sys::Win32::Foundation::POINT;
    use windows_sys::Win32::UI::WindowsAndMessaging::GetCursorPos;
    let mut p = POINT { x: 0, y: 0 };
    // Tauri processes are per-monitor DPI aware, so this is in physical pixels.
    (unsafe { GetCursorPos(&mut p) } != 0).then_some((p.x as f64, p.y as f64))
}

#[cfg(not(windows))]
fn cursor_physical() -> Option<(f64, f64)> {
    None
}

/// Poll interval while the cursor is near the capsule (snappy hover).
const POLL_NEAR: Duration = Duration::from_millis(8);
/// Poll interval while the cursor is far away (cheap idle).
const POLL_FAR: Duration = Duration::from_millis(20);
/// "Near" = within this many CSS px of the interactive rect.
const NEAR_MARGIN: f64 = 140.0;

/// Polls the cursor and toggles `set_ignore_cursor_events` so that
/// transparent pixels pass clicks through to whatever is underneath.
/// Also emits `island://hover` (bool) because a click-through webview never
/// sees `mouseleave`. Polling is adaptive: ~125 Hz near the capsule, 50 Hz
/// elsewhere, so hover reacts within one frame without burning CPU.
pub fn spawn_hit_test_loop(window: WebviewWindow, region: Arc<Mutex<Option<HitRect>>>) {
    std::thread::Builder::new()
        .name("hit-test".into())
        .spawn(move || {
            let mut inside_prev: Option<bool> = None;
            let mut geom: Option<(f64, f64, f64)> = None;
            let mut geom_at = Instant::now() - Duration::from_secs(10);
            let mut interval = POLL_FAR;
            loop {
                std::thread::sleep(interval);
                // Window geometry rarely changes; refresh it twice a second.
                if geom_at.elapsed() > Duration::from_millis(500) {
                    geom = match (window.inner_position(), window.scale_factor()) {
                        (Ok(p), Ok(sf)) => Some((p.x as f64, p.y as f64, sf)),
                        _ => None,
                    };
                    geom_at = Instant::now();
                }
                let rect = *region.lock().unwrap();
                let pad = if inside_prev == Some(true) { 4.0 } else { 0.0 };
                let (inside, near) = match (rect, geom, cursor_physical()) {
                    (Some(r), Some((wx, wy, sf)), Some((cx, cy))) => {
                        let (px, py) = ((cx - wx) / sf, (cy - wy) / sf);
                        (r.contains(px, py, pad), r.contains(px, py, NEAR_MARGIN))
                    }
                    _ => (false, false),
                };
                interval = if near { POLL_NEAR } else { POLL_FAR };
                if inside_prev != Some(inside) {
                    // Emit first: the UI animation is what the user perceives.
                    let _ = window.emit("island://hover", inside);
                    let _ = window.set_ignore_cursor_events(!inside);
                    inside_prev = Some(inside);
                }
            }
        })
        .expect("spawn hit-test thread");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hit_rect_contains_with_padding() {
        let r = HitRect { x: 100.0, y: 0.0, width: 200.0, height: 40.0 };
        assert!(r.contains(150.0, 20.0, 0.0));
        assert!(!r.contains(99.0, 20.0, 0.0));
        assert!(r.contains(97.0, 20.0, 4.0));
        assert!(!r.contains(150.0, 45.0, 4.0));
    }
}
