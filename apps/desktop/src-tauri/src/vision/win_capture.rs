//! Pure external visual read-only Windows client-area minimap ROI capturer.
//! Direct pure-Rust port of `vision-lab/win_capture.py`.
//!
//! Strict safety & privacy guarantees:
//! - NEVER opens game process handles, NEVER reads/writes process memory, NEVER injects DLLs.
//! - NEVER captures or reads the bottom-right UID region: computes the top-right minimap ROI
//!   directly from Win32 `GetClientRect` + `ClientToScreen` and `BitBlt`s ONLY that small patch in RAM.

use serde::Serialize;

use super::calibration::{
    estimate_circle_from_client, CircleGeom, MinimapAnchorConfig, DEFAULT_ANCHOR,
};
use super::{resize_bgr, BgrImage};

const GAME_TITLE_KEYWORDS: &[&str] = &["绝区零", "zenlesszonezero", "zenless zone zero"];

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct WindowInfo {
    pub hwnd: i64,
    pub title: String,
    #[serde(skip_serializing)]
    pub client_left: i32,
    #[serde(skip_serializing)]
    pub client_top: i32,
    pub client_width: usize,
    pub client_height: usize,
    pub is_game: bool,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MonitorInfo {
    pub id: String,
    pub label: String,
    #[serde(skip_serializing)]
    pub left: i32,
    #[serde(skip_serializing)]
    pub top: i32,
    pub width: usize,
    pub height: usize,
}

pub struct RoiCaptureResult {
    pub ok: bool,
    pub state: &'static str,
    pub message: String,
    pub frame_bgr: Option<BgrImage>,
    pub geom: Option<CircleGeom>,
    pub window: Option<WindowInfo>,
}

fn is_game_title(title: &str) -> bool {
    let trimmed = title.trim();
    if trimmed.is_empty() {
        return false;
    }
    let low = trimmed.to_lowercase();
    if trimmed.contains("黑水基地") || trimmed.contains("战术地图") || low.contains("blackwater") {
        return false;
    }
    GAME_TITLE_KEYWORDS.iter().any(|k| low.contains(k))
}

#[cfg(windows)]
mod imp {
    use std::ffi::c_void;
    use std::sync::Once;

    use windows::core::BOOL;
    use windows::Win32::Foundation::{HWND, LPARAM, POINT, RECT};
    use windows::Win32::Graphics::Gdi::{
        BitBlt, ClientToScreen, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject,
        EnumDisplayMonitors, GetDC, GetDIBits, GetMonitorInfoW, ReleaseDC, SelectObject,
        BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HDC, HMONITOR, MONITORINFO, SRCCOPY,
    };
    use windows::Win32::UI::HiDpi::{
        SetProcessDpiAwareness, SetProcessDpiAwarenessContext,
        DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, PROCESS_PER_MONITOR_DPI_AWARE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClientRect, GetWindowTextLengthW, GetWindowTextW, IsIconic, IsWindow,
        IsWindowVisible,
    };

    use super::*;

    static DPI_INIT: Once = Once::new();

    pub fn ensure_dpi_awareness() {
        DPI_INIT.call_once(|| unsafe {
            if SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2).is_err() {
                let _ = SetProcessDpiAwareness(PROCESS_PER_MONITOR_DPI_AWARE);
            }
        });
    }

    fn read_window_title(hwnd: HWND) -> String {
        unsafe {
            let len = GetWindowTextLengthW(hwnd);
            if len <= 0 {
                return String::new();
            }
            let mut buf = vec![0u16; (len as usize) + 1];
            let got = GetWindowTextW(hwnd, &mut buf);
            if got <= 0 {
                return String::new();
            }
            String::from_utf16_lossy(&buf[..got as usize])
        }
    }

    pub fn get_window_info(hwnd_val: isize) -> Option<WindowInfo> {
        ensure_dpi_awareness();
        if hwnd_val == 0 {
            return None;
        }
        let hwnd = HWND(hwnd_val as *mut c_void);
        unsafe {
            if !IsWindow(Some(hwnd)).as_bool()
                || !IsWindowVisible(hwnd).as_bool()
                || IsIconic(hwnd).as_bool()
            {
                return None;
            }
            let mut rect = RECT::default();
            if GetClientRect(hwnd, &mut rect).is_err() {
                return None;
            }
            let w = (rect.right - rect.left).max(0) as usize;
            let h = (rect.bottom - rect.top).max(0) as usize;
            if w < 320 || h < 200 {
                return None;
            }
            let mut pt = POINT { x: 0, y: 0 };
            if !ClientToScreen(hwnd, &mut pt).as_bool() {
                return None;
            }
            let title = read_window_title(hwnd);
            Some(WindowInfo {
                hwnd: hwnd_val as i64,
                is_game: is_game_title(&title),
                title,
                client_left: pt.x,
                client_top: pt.y,
                client_width: w,
                client_height: h,
            })
        }
    }

    pub fn is_window_valid(hwnd_val: isize) -> bool {
        if hwnd_val == 0 {
            return false;
        }
        let hwnd = HWND(hwnd_val as *mut c_void);
        unsafe { IsWindow(Some(hwnd)).as_bool() }
    }

    pub fn is_window_minimized(hwnd_val: isize) -> bool {
        if hwnd_val == 0 {
            return false;
        }
        let hwnd = HWND(hwnd_val as *mut c_void);
        unsafe { IsIconic(hwnd).as_bool() }
    }

    unsafe extern "system" fn enum_windows_proc(hwnd: HWND, lparam: LPARAM) -> BOOL {
        let out = &mut *(lparam.0 as *mut Vec<WindowInfo>);
        if let Some(info) = get_window_info(hwnd.0 as isize) {
            if !info.title.trim().is_empty() && info.client_width >= 640 && info.client_height >= 360
            {
                out.push(info);
            }
        }
        BOOL(1)
    }

    pub fn list_candidate_windows() -> Vec<WindowInfo> {
        ensure_dpi_awareness();
        let mut found: Vec<WindowInfo> = Vec::new();
        unsafe {
            let ptr = &mut found as *mut Vec<WindowInfo> as isize;
            let _ = EnumWindows(Some(enum_windows_proc), LPARAM(ptr));
        }
        found.sort_by(|a, b| {
            let ga = if a.is_game { 0 } else { 1 };
            let gb = if b.is_game { 0 } else { 1 };
            ga.cmp(&gb).then_with(|| {
                (b.client_width * b.client_height).cmp(&(a.client_width * a.client_height))
            })
        });
        found
    }

    unsafe extern "system" fn enum_monitors_proc(
        hmon: HMONITOR,
        _hdc: HDC,
        _rect: *mut RECT,
        lparam: LPARAM,
    ) -> BOOL {
        let out = &mut *(lparam.0 as *mut Vec<MonitorInfo>);
        let mut mi = MONITORINFO {
            cbSize: std::mem::size_of::<MONITORINFO>() as u32,
            ..Default::default()
        };
        if GetMonitorInfoW(hmon, &mut mi).as_bool() {
            let idx = out.len() + 1;
            let w = (mi.rcMonitor.right - mi.rcMonitor.left).max(0) as usize;
            let h = (mi.rcMonitor.bottom - mi.rcMonitor.top).max(0) as usize;
            out.push(MonitorInfo {
                id: format!("monitor:{idx}"),
                label: format!("显示器 {idx} ({w}×{h})"),
                left: mi.rcMonitor.left,
                top: mi.rcMonitor.top,
                width: w,
                height: h,
            });
        }
        BOOL(1)
    }

    pub fn list_monitors() -> Vec<MonitorInfo> {
        ensure_dpi_awareness();
        let mut mons = Vec::new();
        unsafe {
            let ptr = &mut mons as *mut Vec<MonitorInfo> as isize;
            let _ = EnumDisplayMonitors(None, None, Some(enum_monitors_proc), LPARAM(ptr));
        }
        mons
    }

    /// Grab ONLY a small screen patch `(left, top, width, height)` in memory via Win32 GDI BitBlt.
    pub fn grab_screen_rect_bgr(
        left: i32,
        top: i32,
        width: usize,
        height: usize,
    ) -> Result<BgrImage, String> {
        if width == 0 || height == 0 {
            return Err("empty capture rect".to_string());
        }
        unsafe {
            let screen_dc = GetDC(None);
            if screen_dc.is_invalid() {
                return Err("GetDC(screen) failed".to_string());
            }
            let mem_dc = CreateCompatibleDC(Some(screen_dc));
            if mem_dc.is_invalid() {
                let _ = ReleaseDC(None, screen_dc);
                return Err("CreateCompatibleDC failed".to_string());
            }
            let bmp = CreateCompatibleBitmap(screen_dc, width as i32, height as i32);
            if bmp.is_invalid() {
                let _ = DeleteDC(mem_dc);
                let _ = ReleaseDC(None, screen_dc);
                return Err("CreateCompatibleBitmap failed".to_string());
            }
            let old_obj = SelectObject(mem_dc, bmp.into());
            let blt_res = BitBlt(
                mem_dc,
                0,
                0,
                width as i32,
                height as i32,
                Some(screen_dc),
                left,
                top,
                SRCCOPY,
            );
            if blt_res.is_err() {
                let _ = SelectObject(mem_dc, old_obj);
                let _ = DeleteObject(bmp.into());
                let _ = DeleteDC(mem_dc);
                let _ = ReleaseDC(None, screen_dc);
                return Err("BitBlt failed".to_string());
            }

            let mut bmi = BITMAPINFO {
                bmiHeader: BITMAPINFOHEADER {
                    biSize: std::mem::size_of::<BITMAPINFOHEADER>() as u32,
                    biWidth: width as i32,
                    biHeight: -(height as i32), // top-down DIB
                    biPlanes: 1,
                    biBitCount: 32,
                    biCompression: BI_RGB.0,
                    ..Default::default()
                },
                ..Default::default()
            };
            let mut bgra = vec![0u8; width * height * 4];
            let lines = GetDIBits(
                mem_dc,
                bmp,
                0,
                height as u32,
                Some(bgra.as_mut_ptr() as *mut c_void),
                &mut bmi,
                DIB_RGB_COLORS,
            );

            let _ = SelectObject(mem_dc, old_obj);
            let _ = DeleteObject(bmp.into());
            let _ = DeleteDC(mem_dc);
            let _ = ReleaseDC(None, screen_dc);

            if lines == 0 {
                return Err("GetDIBits returned 0 lines".to_string());
            }

            let mut bgr = Vec::with_capacity(width * height * 3);
            for px in bgra.as_chunks::<4>().0 {
                bgr.push(px[0]);
                bgr.push(px[1]);
                bgr.push(px[2]);
            }
            Ok(BgrImage {
                width,
                height,
                data: bgr,
            })
        }
    }
}

#[cfg(not(windows))]
mod imp {
    use super::*;
    pub fn ensure_dpi_awareness() {}
    pub fn get_window_info(_hwnd: isize) -> Option<WindowInfo> {
        None
    }
    pub fn is_window_valid(_hwnd: isize) -> bool {
        false
    }
    pub fn is_window_minimized(_hwnd: isize) -> bool {
        false
    }
    pub fn list_candidate_windows() -> Vec<WindowInfo> {
        Vec::new()
    }
    pub fn list_monitors() -> Vec<MonitorInfo> {
        Vec::new()
    }
    pub fn grab_screen_rect_bgr(
        _left: i32,
        _top: i32,
        _width: usize,
        _height: usize,
    ) -> Result<BgrImage, String> {
        Err("Screen capture is only supported on Windows".to_string())
    }
}

pub use imp::{ensure_dpi_awareness, list_candidate_windows, list_monitors};

pub fn find_game_window() -> Option<WindowInfo> {
    list_candidate_windows().into_iter().find(|w| w.is_game)
}

pub fn grab_minimap_roi(target: &str, anchor: MinimapAnchorConfig) -> RoiCaptureResult {
    ensure_dpi_awareness();
    let win_info = if let Some(mon_str) = target.strip_prefix("monitor:") {
        let mon_idx: usize = match mon_str.parse() {
            Ok(v) if v >= 1 => v,
            _ => {
                return RoiCaptureResult {
                    ok: false,
                    state: "window_not_found",
                    message: format!("未找到指定显示器: {target}"),
                    frame_bgr: None,
                    geom: None,
                    window: None,
                };
            }
        };
        let mons = list_monitors();
        let Some(mon) = mons.get(mon_idx - 1) else {
            return RoiCaptureResult {
                ok: false,
                state: "window_not_found",
                message: format!("未找到指定显示器: {target}"),
                frame_bgr: None,
                geom: None,
                window: None,
            };
        };
        WindowInfo {
            hwnd: -(mon_idx as i64),
            title: format!("显示器 {mon_idx}"),
            client_left: mon.left,
            client_top: mon.top,
            client_width: mon.width,
            client_height: mon.height,
            is_game: false,
        }
    } else if target.is_empty() || target == "auto" {
        match find_game_window() {
            Some(w) => w,
            None => {
                return RoiCaptureResult {
                    ok: false,
                    state: "window_not_found",
                    message: "未检测到《绝区零》窗口（请启动游戏并保持无边框全屏或窗口模式）"
                        .to_string(),
                    frame_bgr: None,
                    geom: None,
                    window: None,
                };
            }
        }
    } else {
        let hwnd_val: isize = match target.parse() {
            Ok(v) => v,
            Err(_) => {
                return RoiCaptureResult {
                    ok: false,
                    state: "window_not_found",
                    message: format!("无效的窗口句柄: {target}"),
                    frame_bgr: None,
                    geom: None,
                    window: None,
                };
            }
        };
        if !imp::is_window_valid(hwnd_val) {
            return RoiCaptureResult {
                ok: false,
                state: "window_not_found",
                message: "目标窗口已关闭".to_string(),
                frame_bgr: None,
                geom: None,
                window: None,
            };
        }
        if imp::is_window_minimized(hwnd_val) {
            return RoiCaptureResult {
                ok: false,
                state: "window_minimized",
                message: "目标窗口已最小化，暂停抓帧".to_string(),
                frame_bgr: None,
                geom: None,
                window: None,
            };
        }
        match imp::get_window_info(hwnd_val) {
            Some(w) => w,
            None => {
                return RoiCaptureResult {
                    ok: false,
                    state: "window_too_small",
                    message: "目标窗口尺寸过小或不可见".to_string(),
                    frame_bgr: None,
                    geom: None,
                    window: None,
                };
            }
        }
    };

    let cw = win_info.client_width;
    let ch = win_info.client_height;
    if cw < 640 || ch < 360 {
        return RoiCaptureResult {
            ok: false,
            state: "window_too_small",
            message: format!("客户区过小 ({cw}×{ch})"),
            frame_bgr: None,
            geom: None,
            window: Some(win_info),
        };
    }

    let client_geom = estimate_circle_from_client(cw, ch, anchor);
    let r = client_geom.r_outer;

    let rx1 = ((client_geom.cx - r * 1.32).floor() as isize).max(0) as usize;
    let ry1 = ((client_geom.cy - r * 1.28).floor() as isize).max(0) as usize;
    let rx2 = ((client_geom.cx + r * 1.28).ceil() as isize).min(cw as isize) as usize;
    let ry2 = ((client_geom.cy + r * 1.66).ceil() as isize).min(ch as isize) as usize;

    if rx2 <= rx1 || ry2 <= ry1 || (rx2 - rx1) < 80 || (ry2 - ry1) < 80 {
        return RoiCaptureResult {
            ok: false,
            state: "out_of_bounds",
            message: "小地图区域超出客户区范围".to_string(),
            frame_bgr: None,
            geom: None,
            window: Some(win_info),
        };
    }

    let roi_w = rx2 - rx1;
    let roi_h = ry2 - ry1;
    let mut bgr = match imp::grab_screen_rect_bgr(
        win_info.client_left + rx1 as i32,
        win_info.client_top + ry1 as i32,
        roi_w,
        roi_h,
    ) {
        Ok(img) => img,
        Err(err) => {
            return RoiCaptureResult {
                ok: false,
                state: "capture_error",
                message: format!("截屏失败: {err}"),
                frame_bgr: None,
                geom: None,
                window: Some(win_info),
            };
        }
    };

    let (mean_val, max_val) = bgr.mean_and_max();
    if mean_val < 1.5 && max_val < 6 {
        return RoiCaptureResult {
            ok: false,
            state: "black_frame",
            message: "画面全黑：请将《绝区零》切换为「无边框全屏」或「窗口模式」".to_string(),
            frame_bgr: None,
            geom: None,
            window: Some(win_info),
        };
    }

    let mut local_geom = CircleGeom {
        cx: client_geom.cx - rx1 as f64,
        cy: client_geom.cy - ry1 as f64,
        r_outer: r,
    };

    if r > 112.0 {
        let scale = 100.0 / r;
        let new_w = ((bgr.width as f64 * scale).round() as usize).max(80);
        let new_h = ((bgr.height as f64 * scale).round() as usize).max(80);
        let sx = new_w as f64 / bgr.width as f64;
        let sy = new_h as f64 / bgr.height as f64;
        bgr = resize_bgr(&bgr, new_w, new_h);
        local_geom = CircleGeom {
            cx: local_geom.cx * sx,
            cy: local_geom.cy * sy,
            r_outer: r * 0.5 * (sx + sy),
        };
    }

    RoiCaptureResult {
        ok: true,
        state: "ok",
        message: "ok".to_string(),
        frame_bgr: Some(bgr),
        geom: Some(local_geom),
        window: Some(win_info),
    }
}

pub fn grab_minimap_roi_default(target: &str) -> RoiCaptureResult {
    grab_minimap_roi(target, DEFAULT_ANCHOR)
}
