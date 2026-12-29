//! Pure external visual read-only Windows client-area minimap ROI capturer.
//! Primary backend: Windows.Graphics.Capture (WGC) per-window capture with GPU-side ROI crop
//! (works even when the game window is partially occluded by the map overlay; never reads UID).
//! Automatic fallback: Win32 GDI `BitBlt` (used for monitor targets or when WGC is unavailable).
//!
//! Strict safety & privacy guarantees:
//! - NEVER opens game process handles, NEVER reads/writes process memory, NEVER injects DLLs.
//! - NEVER copies or reads the bottom-right UID region into CPU RAM: only the top-right minimap
//!   ROI patch is staged (`CopySubresourceRegion` in WGC / `BitBlt` in GDI).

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
    pub backend: &'static str,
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
    use std::cell::RefCell;
    use std::ffi::c_void;
    use std::sync::Once;
    use std::thread;
    use std::time::Duration;

    use windows::core::{BOOL, Interface};
    use windows::Graphics::Capture::{
        Direct3D11CaptureFramePool, GraphicsCaptureItem, GraphicsCaptureSession,
    };
    use windows::Graphics::DirectX::Direct3D11::IDirect3DDevice;
    use windows::Graphics::DirectX::DirectXPixelFormat;
    use windows::Graphics::SizeInt32;
    use windows::Win32::Foundation::{HMODULE, HWND, LPARAM, POINT, RECT};
    use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_HARDWARE;
    use windows::Win32::Graphics::Direct3D11::{
        D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D, D3D11_BOX,
        D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAPPED_SUBRESOURCE,
        D3D11_MAP_READ, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
    };
    use windows::Win32::Graphics::Dwm::{DwmGetWindowAttribute, DWMWA_EXTENDED_FRAME_BOUNDS};
    use windows::Win32::Graphics::Dxgi::Common::{DXGI_FORMAT, DXGI_SAMPLE_DESC};
    use windows::Win32::Graphics::Dxgi::IDXGIDevice;
    use windows::Win32::Graphics::Gdi::{
        BitBlt, ClientToScreen, CreateCompatibleBitmap, CreateCompatibleDC, DeleteDC, DeleteObject,
        EnumDisplayMonitors, GetDC, GetDIBits, GetMonitorInfoW, ReleaseDC, SelectObject,
        BITMAPINFO, BITMAPINFOHEADER, BI_RGB, DIB_RGB_COLORS, HDC, HMONITOR, MONITORINFO, SRCCOPY,
    };
    use windows::Win32::System::WinRT::Direct3D11::{
        CreateDirect3D11DeviceFromDXGIDevice, IDirect3DDxgiInterfaceAccess,
    };
    use windows::Win32::System::WinRT::Graphics::Capture::IGraphicsCaptureItemInterop;
    use windows::Win32::System::WinRT::{RoInitialize, RO_INIT_MULTITHREADED};
    use windows::Win32::UI::HiDpi::{
        SetProcessDpiAwareness, SetProcessDpiAwarenessContext,
        DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2, PROCESS_PER_MONITOR_DPI_AWARE,
    };
    use windows::Win32::UI::WindowsAndMessaging::{
        EnumWindows, GetClientRect, GetWindowRect, GetWindowTextLengthW, GetWindowTextW, IsIconic,
        IsWindow, IsWindowVisible,
    };

    use super::*;

    static DPI_INIT: Once = Once::new();

    thread_local! {
        static WINRT_THREAD_INIT: RefCell<bool> = const { RefCell::new(false) };
        static WGC_SESSION: RefCell<Option<WgcWindowSession>> = const { RefCell::new(None) };
    }

    fn ensure_winrt_thread() {
        WINRT_THREAD_INIT.with(|cell| {
            let mut inited = cell.borrow_mut();
            if !*inited {
                unsafe {
                    let _ = RoInitialize(RO_INIT_MULTITHREADED);
                }
                *inited = true;
            }
        });
    }

    fn get_window_visual_bounds(hwnd: HWND) -> Option<RECT> {
        let mut rect = RECT::default();
        unsafe {
            let ok = DwmGetWindowAttribute(
                hwnd,
                DWMWA_EXTENDED_FRAME_BOUNDS,
                &mut rect as *mut RECT as *mut c_void,
                std::mem::size_of::<RECT>() as u32,
            )
            .is_ok();
            if ok {
                return Some(rect);
            }
            if GetWindowRect(hwnd, &mut rect).is_ok() {
                return Some(rect);
            }
        }
        None
    }

    struct WgcWindowSession {
        hwnd: isize,
        d3d_device: ID3D11Device,
        d3d_context: ID3D11DeviceContext,
        winrt_device: IDirect3DDevice,
        _item: GraphicsCaptureItem,
        frame_pool: Direct3D11CaptureFramePool,
        session: GraphicsCaptureSession,
        pool_size: SizeInt32,
        staging_tex: Option<(u32, u32, DXGI_FORMAT, ID3D11Texture2D)>,
        last_roi: Option<((usize, usize, usize, usize), BgrImage)>,
    }

    impl Drop for WgcWindowSession {
        fn drop(&mut self) {
            let _ = self.session.Close();
            let _ = self.frame_pool.Close();
        }
    }

    impl WgcWindowSession {
        fn new(hwnd_val: isize) -> Result<Self, String> {
            ensure_winrt_thread();
            if !GraphicsCaptureSession::IsSupported().unwrap_or(false) {
                return Err("WGC not supported on this Windows build".to_string());
            }

            let hwnd = HWND(hwnd_val as *mut c_void);
            let mut d3d_device: Option<ID3D11Device> = None;
            let mut d3d_context: Option<ID3D11DeviceContext> = None;
            unsafe {
                D3D11CreateDevice(
                    None,
                    D3D_DRIVER_TYPE_HARDWARE,
                    HMODULE::default(),
                    D3D11_CREATE_DEVICE_BGRA_SUPPORT,
                    None,
                    D3D11_SDK_VERSION,
                    Some(&mut d3d_device),
                    None,
                    Some(&mut d3d_context),
                )
                .map_err(|e| format!("D3D11CreateDevice failed: {e}"))?;
            }
            let d3d_device = d3d_device.ok_or_else(|| "D3D11 device missing".to_string())?;
            let d3d_context = d3d_context.ok_or_else(|| "D3D11 context missing".to_string())?;

            let dxgi_device: IDXGIDevice = d3d_device
                .cast()
                .map_err(|e| format!("cast IDXGIDevice failed: {e}"))?;
            let inspectable = unsafe {
                CreateDirect3D11DeviceFromDXGIDevice(&dxgi_device)
                    .map_err(|e| format!("CreateDirect3D11DeviceFromDXGIDevice failed: {e}"))?
            };
            let winrt_device: IDirect3DDevice = inspectable
                .cast()
                .map_err(|e| format!("cast IDirect3DDevice failed: {e}"))?;

            let interop = windows::core::factory::<GraphicsCaptureItem, IGraphicsCaptureItemInterop>()
                .map_err(|e| format!("IGraphicsCaptureItemInterop factory failed: {e}"))?;
            let item: GraphicsCaptureItem = unsafe {
                interop
                    .CreateForWindow(hwnd)
                    .map_err(|e| format!("CreateForWindow failed: {e}"))?
            };

            let item_size = item
                .Size()
                .map_err(|e| format!("GraphicsCaptureItem::Size failed: {e}"))?;
            if item_size.Width <= 0 || item_size.Height <= 0 {
                return Err("WGC item size is zero".to_string());
            }

            let frame_pool = Direct3D11CaptureFramePool::CreateFreeThreaded(
                &winrt_device,
                DirectXPixelFormat::B8G8R8A8UIntNormalized,
                2,
                item_size,
            )
            .map_err(|e| format!("CreateFreeThreaded failed: {e}"))?;

            let session = frame_pool
                .CreateCaptureSession(&item)
                .map_err(|e| format!("CreateCaptureSession failed: {e}"))?;

            // Hide mouse cursor and yellow capture border where supported (Win11 / Win10 2104+)
            let _ = session.SetIsCursorCaptureEnabled(false);
            let _ = session.SetIsBorderRequired(false);

            session
                .StartCapture()
                .map_err(|e| format!("StartCapture failed: {e}"))?;

            Ok(Self {
                hwnd: hwnd_val,
                d3d_device,
                d3d_context,
                winrt_device,
                _item: item,
                frame_pool,
                session,
                pool_size: item_size,
                staging_tex: None,
                last_roi: None,
            })
        }

        fn ensure_staging(
            &mut self,
            w: u32,
            h: u32,
            format: DXGI_FORMAT,
        ) -> Result<ID3D11Texture2D, String> {
            if let Some((sw, sh, sfmt, ref tex)) = self.staging_tex {
                if sw == w && sh == h && sfmt == format {
                    return Ok(tex.clone());
                }
            }
            let desc = D3D11_TEXTURE2D_DESC {
                Width: w,
                Height: h,
                MipLevels: 1,
                ArraySize: 1,
                Format: format,
                SampleDesc: DXGI_SAMPLE_DESC {
                    Count: 1,
                    Quality: 0,
                },
                Usage: D3D11_USAGE_STAGING,
                BindFlags: 0,
                CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
                MiscFlags: 0,
            };
            let mut tex: Option<ID3D11Texture2D> = None;
            unsafe {
                self.d3d_device
                    .CreateTexture2D(&desc, None, Some(&mut tex))
                    .map_err(|e| format!("CreateTexture2D(staging) failed: {e}"))?;
            }
            let tex = tex.ok_or_else(|| "staging texture missing".to_string())?;
            self.staging_tex = Some((w, h, format, tex.clone()));
            Ok(tex)
        }

        fn grab_roi(
            &mut self,
            win: &WindowInfo,
            rx1: usize,
            ry1: usize,
            roi_w: usize,
            roi_h: usize,
        ) -> Result<BgrImage, String> {
            let mut latest = None;
            while let Ok(f) = self.frame_pool.TryGetNextFrame() {
                latest = Some(f);
            }

            let roi_key = (rx1, ry1, roi_w, roi_h);

            // On first grab after creating a session, wait briefly for DWM to deliver frame #1.
            if latest.is_none() && self.last_roi.is_none() {
                for _ in 0..14 {
                    thread::sleep(Duration::from_millis(12));
                    while let Ok(f) = self.frame_pool.TryGetNextFrame() {
                        latest = Some(f);
                    }
                    if latest.is_some() {
                        break;
                    }
                }
            }

            let Some(frame) = latest else {
                // WGC is DWM dirty-rect driven: if no new frame arrived, window pixels are unchanged.
                if let Some((prev_key, ref img)) = self.last_roi {
                    if prev_key == roi_key {
                        return Ok(img.clone());
                    }
                }
                return Err("WGC no new frame available".to_string());
            };

            let content_size = frame
                .ContentSize()
                .map_err(|e| format!("frame ContentSize failed: {e}"))?;
            if content_size.Width > 0
                && content_size.Height > 0
                && (content_size.Width != self.pool_size.Width
                    || content_size.Height != self.pool_size.Height)
            {
                let _ = self.frame_pool.Recreate(
                    &self.winrt_device,
                    DirectXPixelFormat::B8G8R8A8UIntNormalized,
                    2,
                    content_size,
                );
                self.pool_size = content_size;
            }

            let surface = frame
                .Surface()
                .map_err(|e| format!("frame Surface failed: {e}"))?;
            let access: IDirect3DDxgiInterfaceAccess = surface
                .cast()
                .map_err(|e| format!("cast IDirect3DDxgiInterfaceAccess failed: {e}"))?;
            let frame_tex: ID3D11Texture2D = unsafe {
                access
                    .GetInterface()
                    .map_err(|e| format!("GetInterface(ID3D11Texture2D) failed: {e}"))?
            };

            let mut desc = D3D11_TEXTURE2D_DESC::default();
            unsafe {
                frame_tex.GetDesc(&mut desc);
            }
            if desc.Width == 0 || desc.Height == 0 {
                return Err("WGC texture empty".to_string());
            }

            let hwnd = HWND(self.hwnd as *mut c_void);
            let (off_x, off_y) = match get_window_visual_bounds(hwnd) {
                Some(bounds) => (
                    (win.client_left - bounds.left).max(0) as u32,
                    (win.client_top - bounds.top).max(0) as u32,
                ),
                None => (0, 0),
            };

            let src_left = (off_x + rx1 as u32).min(desc.Width.saturating_sub(1));
            let src_top = (off_y + ry1 as u32).min(desc.Height.saturating_sub(1));
            let src_right = (src_left + roi_w as u32).min(desc.Width);
            let src_bottom = (src_top + roi_h as u32).min(desc.Height);
            let copy_w = src_right.saturating_sub(src_left);
            let copy_h = src_bottom.saturating_sub(src_top);
            if copy_w < 32 || copy_h < 32 {
                return Err(format!(
                    "WGC ROI out of bounds ({copy_w}x{copy_h} in {}x{})",
                    desc.Width, desc.Height
                ));
            }

            let staging = self.ensure_staging(copy_w, copy_h, desc.Format)?;
            let src_box = D3D11_BOX {
                left: src_left,
                top: src_top,
                front: 0,
                right: src_right,
                bottom: src_bottom,
                back: 1,
            };

            let bgr_img = unsafe {
                self.d3d_context.CopySubresourceRegion(
                    &staging,
                    0,
                    0,
                    0,
                    0,
                    &frame_tex,
                    0,
                    Some(&src_box),
                );
                let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
                self.d3d_context
                    .Map(&staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
                    .map_err(|e| format!("D3D11 Map(staging) failed: {e}"))?;

                let row_pitch = mapped.RowPitch as usize;
                let w = copy_w as usize;
                let h = copy_h as usize;
                let mut bgr = Vec::with_capacity(w * h * 3);
                let base_ptr = mapped.pData as *const u8;
                for y in 0..h {
                    let row = std::slice::from_raw_parts(base_ptr.add(y * row_pitch), w * 4);
                    for px in row.as_chunks::<4>().0 {
                        bgr.push(px[0]);
                        bgr.push(px[1]);
                        bgr.push(px[2]);
                    }
                }
                self.d3d_context.Unmap(&staging, 0);
                BgrImage {
                    width: w,
                    height: h,
                    data: bgr,
                }
            };

            self.last_roi = Some((roi_key, bgr_img.clone()));
            Ok(bgr_img)
        }
    }

    pub fn release_capture_session() {
        WGC_SESSION.with(|cell| {
            *cell.borrow_mut() = None;
        });
    }

    pub fn grab_window_roi_wgc(
        win: &WindowInfo,
        rx1: usize,
        ry1: usize,
        roi_w: usize,
        roi_h: usize,
    ) -> Result<BgrImage, String> {
        let hwnd_val = win.hwnd as isize;
        if hwnd_val <= 0 {
            return Err("invalid window handle for WGC".to_string());
        }
        WGC_SESSION.with(|cell| {
            let mut slot = cell.borrow_mut();
            let need_new = match slot.as_ref() {
                Some(s) => s.hwnd != hwnd_val,
                None => true,
            };
            if need_new {
                *slot = None;
                *slot = Some(WgcWindowSession::new(hwnd_val)?);
            }
            match slot.as_mut().unwrap().grab_roi(win, rx1, ry1, roi_w, roi_h) {
                Ok(img) => Ok(img),
                Err(err) => {
                    // Reset session on hard error so next tick can cleanly recreate or fall back.
                    *slot = None;
                    Err(err)
                }
            }
        })
    }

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
    pub fn release_capture_session() {}
    pub fn grab_window_roi_wgc(
        _win: &WindowInfo,
        _rx1: usize,
        _ry1: usize,
        _roi_w: usize,
        _roi_h: usize,
    ) -> Result<BgrImage, String> {
        Err("WGC is only supported on Windows".to_string())
    }
}

pub use imp::{ensure_dpi_awareness, list_candidate_windows, list_monitors, release_capture_session};

pub fn find_game_window() -> Option<WindowInfo> {
    list_candidate_windows().into_iter().find(|w| w.is_game)
}

fn err_result(state: &'static str, message: String, window: Option<WindowInfo>) -> RoiCaptureResult {
    RoiCaptureResult {
        ok: false,
        state,
        backend: "none",
        message,
        frame_bgr: None,
        geom: None,
        window,
    }
}

pub fn grab_minimap_roi(target: &str, anchor: MinimapAnchorConfig) -> RoiCaptureResult {
    ensure_dpi_awareness();
    let win_info = if let Some(mon_str) = target.strip_prefix("monitor:") {
        imp::release_capture_session();
        let mon_idx: usize = match mon_str.parse() {
            Ok(v) if v >= 1 => v,
            _ => return err_result("window_not_found", format!("未找到指定显示器: {target}"), None),
        };
        let mons = list_monitors();
        let Some(mon) = mons.get(mon_idx - 1) else {
            return err_result("window_not_found", format!("未找到指定显示器: {target}"), None);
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
                imp::release_capture_session();
                return err_result(
                    "window_not_found",
                    "未检测到《绝区零》窗口（请启动游戏并保持无边框全屏或窗口模式）".to_string(),
                    None,
                );
            }
        }
    } else {
        let hwnd_val: isize = match target.parse() {
            Ok(v) => v,
            Err(_) => {
                imp::release_capture_session();
                return err_result("window_not_found", format!("无效的窗口句柄: {target}"), None);
            }
        };
        if !imp::is_window_valid(hwnd_val) {
            imp::release_capture_session();
            return err_result("window_not_found", "目标窗口已关闭".to_string(), None);
        }
        if imp::is_window_minimized(hwnd_val) {
            imp::release_capture_session();
            return err_result("window_minimized", "目标窗口已最小化，暂停抓帧".to_string(), None);
        }
        match imp::get_window_info(hwnd_val) {
            Some(w) => w,
            None => {
                imp::release_capture_session();
                return err_result("window_too_small", "目标窗口尺寸过小或不可见".to_string(), None);
            }
        }
    };

    let cw = win_info.client_width;
    let ch = win_info.client_height;
    if cw < 640 || ch < 360 {
        return err_result("window_too_small", format!("客户区过小 ({cw}×{ch})"), Some(win_info));
    }

    let client_geom = estimate_circle_from_client(cw, ch, anchor);
    let r = client_geom.r_outer;

    let rx1 = ((client_geom.cx - r * 1.32).floor() as isize).max(0) as usize;
    let ry1 = ((client_geom.cy - r * 1.28).floor() as isize).max(0) as usize;
    let rx2 = ((client_geom.cx + r * 1.28).ceil() as isize).min(cw as isize) as usize;
    let ry2 = ((client_geom.cy + r * 1.66).ceil() as isize).min(ch as isize) as usize;

    if rx2 <= rx1 || ry2 <= ry1 || (rx2 - rx1) < 80 || (ry2 - ry1) < 80 {
        return err_result("out_of_bounds", "小地图区域超出客户区范围".to_string(), Some(win_info));
    }

    let roi_w = rx2 - rx1;
    let roi_h = ry2 - ry1;

    // Prefer WGC per-window capture (occlusion-proof, GPU-side ROI crop); fall back to GDI BitBlt.
    let (mut bgr, backend) = if win_info.hwnd > 0 {
        match imp::grab_window_roi_wgc(&win_info, rx1, ry1, roi_w, roi_h) {
            Ok(img) => (img, "wgc"),
            Err(_wgc_err) => match imp::grab_screen_rect_bgr(
                win_info.client_left + rx1 as i32,
                win_info.client_top + ry1 as i32,
                roi_w,
                roi_h,
            ) {
                Ok(img) => (img, "gdi"),
                Err(err) => {
                    return err_result("capture_error", format!("截屏失败: {err}"), Some(win_info));
                }
            },
        }
    } else {
        match imp::grab_screen_rect_bgr(
            win_info.client_left + rx1 as i32,
            win_info.client_top + ry1 as i32,
            roi_w,
            roi_h,
        ) {
            Ok(img) => (img, "gdi"),
            Err(err) => {
                return err_result("capture_error", format!("截屏失败: {err}"), Some(win_info));
            }
        }
    };

    let (mean_val, max_val) = bgr.mean_and_max();
    if mean_val < 1.5 && max_val < 6 {
        return err_result(
            "black_frame",
            "画面全黑：请将《绝区零》切换为「无边框全屏」或「窗口模式」".to_string(),
            Some(win_info),
        );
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
        backend,
        message: "ok".to_string(),
        frame_bgr: Some(bgr),
        geom: Some(local_geom),
        window: Some(win_info),
    }
}

pub fn grab_minimap_roi_default(target: &str) -> RoiCaptureResult {
    grab_minimap_roi(target, DEFAULT_ANCHOR)
}
