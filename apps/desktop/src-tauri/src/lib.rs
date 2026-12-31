pub mod vision;

use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tauri::{Manager, RunEvent, State, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder, WindowEvent};

use vision::live_engine::{LiveLocalizationEngine, WindowsListResponse};

const VIDEO_BVID_WHITELIST: &[&str] = &[
    "BV1xdk9zXEwd",
    "BV1YUSxzuE4T",
    "BV1c9m2zzExu",
    "BV19eCAzZEUD",
    "BV12vC4zLExh",
    "BV1UUCqzjEHL",
];

fn ensure_main_window(window: &WebviewWindow) -> Result<(), String> {
    if window.label() == "main" {
        Ok(())
    } else {
        Err("unauthorized window".to_string())
    }
}

fn is_whitelisted_bvid(bvid: &str) -> bool {
    VIDEO_BVID_WHITELIST.iter().any(|allowed| allowed.eq_ignore_ascii_case(bvid))
}

fn is_whitelisted_bilibili_video_url(url: &Url, bvid: &str) -> bool {
    if url.scheme() != "https" || url.host_str() != Some("www.bilibili.com") {
        return false;
    }
    let path = url.path().to_ascii_lowercase();
    let expected = format!("/video/{}", bvid.to_ascii_lowercase());
    path == expected || path.starts_with(&format!("{expected}/"))
}

fn is_allowed_bilibili_url(url: &str) -> bool {
    if !(url.starts_with("https://www.bilibili.com/video/") || url.starts_with("https://space.bilibili.com/")) {
        return false;
    }
    url.chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '/' | '.' | '-' | '_' | '?' | '=' | '&' | '#' | '%'))
}

fn is_allowed_external_url(url: &str) -> bool {
    if is_allowed_bilibili_url(url) {
        return true;
    }
    if !(url.starts_with("https://zzz-blackwater.yysuni.com/")
        || url == "https://zzz-blackwater.yysuni.com"
        || url.starts_with("https://github.com/YYsuni/zzz-blackwater-map"))
    {
        return false;
    }
    url.chars()
        .all(|c| c.is_ascii_alphanumeric() || matches!(c, ':' | '/' | '.' | '-' | '_' | '?' | '=' | '&' | '#' | '%'))
}

/// Strictly read-only JS expression evaluated by the native WebView2 host to inspect playback time.
/// Never mutates DOM, never invokes play/pause/seek, never reads cookies or account data.
const READONLY_VIDEO_POLL_JS: &str = r#"(() => {
  try {
    const m = /\/video\/(BV[0-9A-Za-z]+)/i.exec(location.pathname || "");
    if (!m) return null;
    const bvid = m[1];

    function collectMedia(root, out) {
      if (!root || !root.querySelectorAll) return;
      const nodes = root.querySelectorAll("bwp-video, video");
      for (let i = 0; i < nodes.length; i++) out.push(nodes[i]);
      const all = root.querySelectorAll("*");
      for (let i = 0; i < all.length; i++) {
        if (all[i].shadowRoot) collectMedia(all[i].shadowRoot, out);
      }
    }

    const media = [];
    collectMedia(document, media);
    const picked =
      media.find((el) => typeof el.duration === "number" && Number.isFinite(el.duration) && el.duration > 5) ||
      media.find((el) => typeof el.currentTime === "number" && Number.isFinite(el.currentTime)) ||
      null;

    if (picked && typeof picked.currentTime === "number" && Number.isFinite(picked.currentTime)) {
      const dur = typeof picked.duration === "number" && Number.isFinite(picked.duration) ? picked.duration : 0;
      const rate = typeof picked.playbackRate === "number" && Number.isFinite(picked.playbackRate) ? picked.playbackRate : 1;
      return {
        bvid,
        currentTimeMs: Math.max(0, Math.round(picked.currentTime * 1000)),
        durationMs: Math.max(0, Math.round(dur * 1000)),
        paused: Boolean(picked.paused),
        playbackRate: rate
      };
    }

    const pl = window.player;
    if (pl && typeof pl.getCurrentTime === "function") {
      const ct = Number(pl.getCurrentTime());
      if (Number.isFinite(ct)) {
        const dur = typeof pl.getDuration === "function" ? Number(pl.getDuration()) : 0;
        const paused = typeof pl.isPaused === "function" ? Boolean(pl.isPaused()) : false;
        return {
          bvid,
          currentTimeMs: Math.max(0, Math.round(ct * 1000)),
          durationMs: Number.isFinite(dur) ? Math.max(0, Math.round(dur * 1000)) : 0,
          paused,
          playbackRate: 1
        };
      }
    }

    const curEl = document.querySelector(".bpx-player-ctrl-time-current");
    if (curEl && curEl.textContent) {
      const parseClock = (s) => {
        const parts = s.trim().split(":").map((x) => Number(x));
        if (parts.some((n) => !Number.isFinite(n))) return NaN;
        if (parts.length === 2) return parts[0] * 60 + parts[1];
        if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
        return NaN;
      };
      const sec = parseClock(curEl.textContent);
      if (Number.isFinite(sec)) {
        const durEl = document.querySelector(".bpx-player-ctrl-time-duration");
        const durSec = durEl && durEl.textContent ? parseClock(durEl.textContent) : 0;
        const paused = Boolean(document.querySelector(".bpx-state-paused"));
        return {
          bvid,
          currentTimeMs: Math.max(0, Math.round(sec * 1000)),
          durationMs: Number.isFinite(durSec) ? Math.max(0, Math.round(durSec * 1000)) : 0,
          paused,
          playbackRate: 1
        };
      }
    }
    return null;
  } catch (_) {
    return null;
  }
})()"#;

struct DesktopAppState {
    engine: Arc<LiveLocalizationEngine>,
    video_sync_channel: Arc<Mutex<Option<Channel<Value>>>>,
    video_poller_stop: Arc<Mutex<Option<Arc<AtomicBool>>>>,
}

fn stop_video_guide_poller(stop_slot: &Arc<Mutex<Option<Arc<AtomicBool>>>>) {
    if let Ok(mut guard) = stop_slot.lock() {
        if let Some(flag) = guard.take() {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

#[cfg(windows)]
fn start_video_guide_poller(
    app: tauri::AppHandle,
    channel_slot: Arc<Mutex<Option<Channel<Value>>>>,
    stop_slot: Arc<Mutex<Option<Arc<AtomicBool>>>>,
    video_id: String,
    expected_bvid: String,
) {
    stop_video_guide_poller(&stop_slot);
    let stop_flag = Arc::new(AtomicBool::new(false));
    if let Ok(mut guard) = stop_slot.lock() {
        *guard = Some(Arc::clone(&stop_flag));
    }

    let script_wide: Arc<Vec<u16>> = Arc::new(
        READONLY_VIDEO_POLL_JS
            .encode_utf16()
            .chain(std::iter::once(0))
            .collect(),
    );

    std::thread::Builder::new()
        .name("blackwater-video-sync".to_string())
        .spawn(move || {
            let last_sent: Arc<Mutex<(Option<u64>, Option<bool>, Instant)>> =
                Arc::new(Mutex::new((None, None, Instant::now() - Duration::from_secs(5))));
            let in_flight = Arc::new(AtomicBool::new(false));

            while !stop_flag.load(Ordering::Relaxed) {
                let Some(win) = app.get_webview_window("video-guide") else {
                    break;
                };

                if !in_flight.swap(true, Ordering::AcqRel) {
                    let ch_slot = Arc::clone(&channel_slot);
                    let last_sent_cb = Arc::clone(&last_sent);
                    let in_flight_cb = Arc::clone(&in_flight);
                    let script_w = Arc::clone(&script_wide);
                    let vid_id = video_id.clone();
                    let exp_bvid = expected_bvid.clone();

                    let call_res = win.with_webview(move |wv| {
                        let Ok(core) = (unsafe { wv.controller().CoreWebView2() }) else {
                            in_flight_cb.store(false, Ordering::Release);
                            return;
                        };
                        let in_flight_done = Arc::clone(&in_flight_cb);
                        let handler = webview2_com::ExecuteScriptCompletedHandler::create(Box::new(
                            move |res, result_json: String| {
                                in_flight_done.store(false, Ordering::Release);
                                if res.is_ok() {
                                    if let Ok(val) = serde_json::from_str::<Value>(&result_json) {
                                        if let Some(obj) = val.as_object() {
                                            let bvid = obj
                                                .get("bvid")
                                                .and_then(|v| v.as_str())
                                                .unwrap_or("");
                                            let cur_ms = obj
                                                .get("currentTimeMs")
                                                .and_then(|v| v.as_u64());
                                            if is_whitelisted_bvid(bvid)
                                                && bvid.eq_ignore_ascii_case(&exp_bvid)
                                            {
                                                if let Some(current_time_ms) = cur_ms {
                                                    let duration_ms = obj
                                                        .get("durationMs")
                                                        .and_then(|v| v.as_u64())
                                                        .unwrap_or(0);
                                                    let paused = obj
                                                        .get("paused")
                                                        .and_then(|v| v.as_bool())
                                                        .unwrap_or(false);
                                                    let playback_rate = obj
                                                        .get("playbackRate")
                                                        .and_then(|v| v.as_f64())
                                                        .unwrap_or(1.0);

                                                    let should_send = if let Ok(mut guard) =
                                                        last_sent_cb.lock()
                                                    {
                                                        let now = Instant::now();
                                                        let changed_time = guard
                                                            .0
                                                            .map(|prev| prev.abs_diff(current_time_ms) >= 50)
                                                            .unwrap_or(true);
                                                        let changed_pause = guard.1 != Some(paused);
                                                        let heartbeat =
                                                            now.duration_since(guard.2) >= Duration::from_millis(450);
                                                        if changed_time || changed_pause || heartbeat {
                                                            *guard = (Some(current_time_ms), Some(paused), now);
                                                            true
                                                        } else {
                                                            false
                                                        }
                                                    } else {
                                                        true
                                                    };

                                                    if should_send {
                                                        if let Ok(guard) = ch_slot.lock() {
                                                            if let Some(ch) = guard.as_ref() {
                                                                let _ = ch.send(json!({
                                                                    "type": "sync",
                                                                    "videoId": vid_id,
                                                                    "bvid": bvid,
                                                                    "currentTimeMs": current_time_ms,
                                                                    "durationMs": duration_ms,
                                                                    "paused": paused,
                                                                    "playbackRate": playback_rate,
                                                                }));
                                                            }
                                                        }
                                                    }
                                                }
                                            }
                                        }
                                    }
                                }
                                Ok(())
                            },
                        ));

                        let exec_res = unsafe {
                            core.ExecuteScript(
                                windows::core::PCWSTR::from_raw(script_w.as_ptr()),
                                &handler,
                            )
                        };
                        if exec_res.is_err() {
                            in_flight_cb.store(false, Ordering::Release);
                        }
                    });

                    if call_res.is_err() {
                        in_flight.store(false, Ordering::Release);
                    }
                }

                std::thread::sleep(Duration::from_millis(150));
            }
        })
        .ok();
}

#[cfg(not(windows))]
fn start_video_guide_poller(
    _app: tauri::AppHandle,
    _channel_slot: Arc<Mutex<Option<Channel<Value>>>>,
    _stop_slot: Arc<Mutex<Option<Arc<AtomicBool>>>>,
    _video_id: String,
    _expected_bvid: String,
) {
}

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopRuntimeInfo {
    pub platform: &'static str,
    pub client_version: &'static str,
    pub capture_enabled: bool,
    pub safety_mode: &'static str,
}

#[tauri::command]
fn get_runtime_info(window: WebviewWindow) -> Result<DesktopRuntimeInfo, String> {
    ensure_main_window(&window)?;
    Ok(DesktopRuntimeInfo {
        platform: "windows-tauri-2",
        client_version: env!("CARGO_PKG_VERSION"),
        capture_enabled: true,
        safety_mode: "external-visual-readonly-minimap-roi-only",
    })
}

#[tauri::command]
fn register_pose_channel(
    window: WebviewWindow,
    state: State<'_, DesktopAppState>,
    on_event: Channel<Value>,
) -> Result<&'static str, String> {
    ensure_main_window(&window)?;
    state.engine.register_channel(on_event);
    Ok("connected")
}

#[tauri::command]
fn list_windows(
    window: WebviewWindow,
    state: State<'_, DesktopAppState>,
) -> Result<WindowsListResponse, String> {
    ensure_main_window(&window)?;
    Ok(state.engine.get_windows_list())
}

#[tauri::command]
fn live_control(
    window: WebviewWindow,
    state: State<'_, DesktopAppState>,
    action: String,
    payload: Option<Value>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    let body = payload.unwrap_or_else(|| serde_json::json!({}));
    Ok(state.engine.apply_control(&action, &body))
}

#[tauri::command]
fn get_debug_roi(
    window: WebviewWindow,
    state: State<'_, DesktopAppState>,
) -> Result<Option<String>, String> {
    ensure_main_window(&window)?;
    Ok(state.engine.get_preview_data_url())
}

#[tauri::command]
fn list_routes(
    window: WebviewWindow,
    state: State<'_, DesktopAppState>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    Ok(state.engine.list_routes())
}

#[tauri::command]
fn get_route(
    window: WebviewWindow,
    state: State<'_, DesktopAppState>,
    id: String,
) -> Result<Option<Value>, String> {
    ensure_main_window(&window)?;
    Ok(state.engine.get_route(&id))
}

#[tauri::command]
fn save_route(
    window: WebviewWindow,
    state: State<'_, DesktopAppState>,
    id: Option<String>,
    title: Option<String>,
    description: Option<String>,
    route: Option<Value>,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    state
        .engine
        .save_route(id.as_deref(), title.as_deref(), description.as_deref(), route)
}

#[tauri::command]
fn delete_route(
    window: WebviewWindow,
    state: State<'_, DesktopAppState>,
    id: String,
) -> Result<Value, String> {
    ensure_main_window(&window)?;
    Ok(state.engine.delete_route(&id))
}

#[tauri::command]
fn register_video_sync_channel(
    window: WebviewWindow,
    state: State<'_, DesktopAppState>,
    on_event: Channel<Value>,
) -> Result<&'static str, String> {
    ensure_main_window(&window)?;
    if let Ok(mut guard) = state.video_sync_channel.lock() {
        *guard = Some(on_event);
    }
    Ok("connected")
}

#[tauri::command]
async fn open_video_guide_window(
    window: WebviewWindow,
    app: tauri::AppHandle,
    state: State<'_, DesktopAppState>,
    video_id: String,
    bvid: String,
    url: String,
    title: String,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    if !is_whitelisted_bvid(&bvid) || !is_allowed_bilibili_url(&url) {
        return Err("仅允许打开白名单中的 B 站教学视频链接".to_string());
    }
    let parsed_url = Url::parse(&url).map_err(|e| format!("无效视频链接: {e}"))?;
    if !is_whitelisted_bilibili_video_url(&parsed_url, &bvid) {
        return Err("仅允许打开白名单中的 B 站教学视频链接".to_string());
    }
    let win_title = format!("学习视频同步（只读）· {title}");

    if let Some(existing) = app.get_webview_window("video-guide") {
        let _ = existing.set_title(&win_title);
        let _ = existing.navigate(parsed_url);
        let _ = existing.show();
        let _ = existing.set_focus();
        start_video_guide_poller(
            app.clone(),
            Arc::clone(&state.video_sync_channel),
            Arc::clone(&state.video_poller_stop),
            video_id,
            bvid,
        );
        return Ok(());
    }

    let win = WebviewWindowBuilder::new(&app, "video-guide", WebviewUrl::External(parsed_url))
        .title(&win_title)
        .inner_size(1024.0, 680.0)
        .min_inner_size(520.0, 360.0)
        .resizable(true)
        .build()
        .map_err(|e| format!("无法打开内置 B 站窗口: {e}"))?;

    let ch_arc = Arc::clone(&state.video_sync_channel);
    let stop_arc = Arc::clone(&state.video_poller_stop);
    let vid_clone = video_id.clone();
    win.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
            stop_video_guide_poller(&stop_arc);
            if let Ok(guard) = ch_arc.lock() {
                if let Some(ch) = guard.as_ref() {
                    let _ = ch.send(json!({
                        "type": "closed",
                        "videoId": vid_clone,
                    }));
                }
            }
        }
    });

    start_video_guide_poller(
        app.clone(),
        Arc::clone(&state.video_sync_channel),
        Arc::clone(&state.video_poller_stop),
        video_id,
        bvid,
    );

    Ok(())
}

#[tauri::command]
fn close_video_guide_window(
    window: WebviewWindow,
    app: tauri::AppHandle,
    state: State<'_, DesktopAppState>,
) -> Result<(), String> {
    ensure_main_window(&window)?;
    stop_video_guide_poller(&state.video_poller_stop);
    if let Some(win) = app.get_webview_window("video-guide") {
        let _ = win.close();
    }
    Ok(())
}

#[tauri::command]
fn open_external_bilibili_url(window: WebviewWindow, url: String) -> Result<(), String> {
    ensure_main_window(&window)?;
    if !is_allowed_external_url(&url) {
        return Err("仅允许打开官网下载或 B 站官方白名单链接".to_string());
    }
    #[cfg(windows)]
    {
        std::process::Command::new("rundll32.exe")
            .args(["url.dll,FileProtocolHandler", &url])
            .spawn()
            .map_err(|e| format!("无法打开默认浏览器: {e}"))?;
    }
    Ok(())
}

/// Locate the directory holding `maps/blackwater/<v>` and `generated/blackwater/<v>/slices`.
/// Works both in packaged NSIS builds (`resource_dir/data`) and during `tauri dev` / `cargo test`.
fn resolve_data_root(app: &tauri::AppHandle, map_version: &str) -> Result<(PathBuf, Option<PathBuf>), String> {
    let mut candidates: Vec<(PathBuf, Option<PathBuf>)> = Vec::new();

    if let Ok(res_dir) = app.path().resource_dir() {
        let data = res_dir.join("data");
        candidates.push((data.clone(), Some(data.join("routes"))));
        candidates.push((res_dir.clone(), Some(res_dir.join("routes"))));
    }

    if let Ok(exe) = std::env::current_exe() {
        for anc in exe.ancestors().take(6) {
            candidates.push((
                anc.to_path_buf(),
                Some(anc.join("apps").join("desktop").join("public").join("routes")),
            ));
        }
    }

    #[cfg(debug_assertions)]
    {
        let manifest_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
        for anc in manifest_root.ancestors().take(5) {
            candidates.push((
                anc.to_path_buf(),
                Some(anc.join("apps").join("desktop").join("public").join("routes")),
            ));
        }
    }

    for (root, routes_opt) in candidates {
        let slices = root
            .join("generated")
            .join("blackwater")
            .join(map_version)
            .join("slices");
        let geom = root
            .join("maps")
            .join("blackwater")
            .join(map_version)
            .join("geometry.json");
        if slices.is_dir() && geom.is_file() {
            return Ok((root, routes_opt.filter(|p| p.is_dir())));
        }
    }

    Err(format!(
        "Could not locate bundled map data (maps/blackwater/{map_version} & generated/blackwater/{map_version}/slices)"
    ))
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let app = tauri::Builder::default()
        .setup(|app| {
            let handle = app.handle().clone();
            let (data_root, builtin_routes) = resolve_data_root(&handle, "v1.0.0")?;
            let routes_dir = handle
                .path()
                .app_data_dir()
                .unwrap_or_else(|_| std::env::temp_dir().join("blackwater-tactical-map"))
                .join("routes");
            let engine = LiveLocalizationEngine::new(
                handle,
                &data_root,
                routes_dir,
                builtin_routes.as_deref(),
                "v1.0.0",
            )?;
            app.manage(DesktopAppState {
                engine,
                video_sync_channel: Arc::new(Mutex::new(None)),
                video_poller_stop: Arc::new(Mutex::new(None)),
            });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_runtime_info,
            register_pose_channel,
            list_windows,
            live_control,
            get_debug_roi,
            list_routes,
            get_route,
            save_route,
            delete_route,
            register_video_sync_channel,
            open_video_guide_window,
            close_video_guide_window,
            open_external_bilibili_url
        ])
        .build(tauri::generate_context!())
        .expect("error while building Blackwater Tactical Map desktop application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<DesktopAppState>() {
                stop_video_guide_poller(&state.video_poller_stop);
                state.engine.stop();
            }
        }
    });
}
