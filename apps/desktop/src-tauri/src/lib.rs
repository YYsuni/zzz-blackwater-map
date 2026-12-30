pub mod vision;

use std::path::PathBuf;
use std::sync::{Arc, Mutex};

use serde::Serialize;
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tauri::{Manager, RunEvent, State, Url, WebviewUrl, WebviewWindowBuilder, WindowEvent};

use vision::live_engine::{LiveLocalizationEngine, WindowsListResponse};

const VIDEO_BVID_WHITELIST: &[&str] = &["BV1xdk9zXEwd"];

fn is_whitelisted_bvid(bvid: &str) -> bool {
    VIDEO_BVID_WHITELIST.iter().any(|allowed| allowed.eq_ignore_ascii_case(bvid))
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

fn build_video_sync_init_script(video_id: &str, bvid: &str) -> String {
    let vid_json = serde_json::to_string(video_id).unwrap_or_else(|_| "\"\"".to_string());
    let bvid_json = serde_json::to_string(bvid).unwrap_or_else(|_| "\"\"".to_string());
    format!(
        r#"(function() {{
  if (window.__bwVideoSyncInstalled) return;
  window.__bwVideoSyncInstalled = true;
  const VIDEO_ID = {vid_json};
  const BVID = {bvid_json};
  let lastSentAt = 0;
  let lastTimeMs = -1;
  let lastPaused = null;
  let hookedVideo = null;

  function sendState(v, force) {{
    if (!v || !Number.isFinite(v.currentTime)) return;
    const tauriCore = window.__TAURI__ && window.__TAURI__.core;
    if (!tauriCore || typeof tauriCore.invoke !== "function") return;
    const now = performance.now();
    const currentTimeMs = Math.max(0, Math.round(v.currentTime * 1000));
    const durationMs = Number.isFinite(v.duration) ? Math.max(0, Math.round(v.duration * 1000)) : 0;
    const paused = Boolean(v.paused);
    const playbackRate = Number.isFinite(v.playbackRate) ? v.playbackRate : 1;
    if (!force && Math.abs(currentTimeMs - lastTimeMs) < 60 && paused === lastPaused && now - lastSentAt < 250) {{
      return;
    }}
    lastSentAt = now;
    lastTimeMs = currentTimeMs;
    lastPaused = paused;
    try {{
      tauriCore.invoke("report_video_sync", {{
        videoId: VIDEO_ID,
        bvid: BVID,
        currentTimeMs,
        durationMs,
        paused,
        playbackRate
      }}).catch(function() {{}});
    }} catch (_) {{}}
  }}

  function pickVideo() {{
    const list = Array.from(document.querySelectorAll("video"));
    if (list.length === 0) return null;
    return list.find(function(el) {{ return Number.isFinite(el.duration) && el.duration > 5; }}) || list[0];
  }}

  function bindVideo(v) {{
    if (!v || hookedVideo === v) return;
    hookedVideo = v;
    ["play", "pause", "seeked", "ratechange", "loadedmetadata"].forEach(function(evt) {{
      v.addEventListener(evt, function() {{ sendState(v, true); }}, {{ passive: true }});
    }});
    v.addEventListener("timeupdate", function() {{ sendState(v, false); }}, {{ passive: true }});
    sendState(v, true);
  }}

  setInterval(function() {{
    const v = pickVideo();
    if (v) {{
      bindVideo(v);
      sendState(v, false);
    }}
  }}, 120);
}})();"#,
    )
}

struct DesktopAppState {
    engine: Arc<LiveLocalizationEngine>,
    video_sync_channel: Arc<Mutex<Option<Channel<Value>>>>,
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
fn get_runtime_info() -> DesktopRuntimeInfo {
    DesktopRuntimeInfo {
        platform: "windows-tauri-2",
        client_version: env!("CARGO_PKG_VERSION"),
        capture_enabled: true,
        safety_mode: "external-visual-readonly-minimap-roi-only",
    }
}

#[tauri::command]
fn register_pose_channel(
    state: State<'_, DesktopAppState>,
    on_event: Channel<Value>,
) -> Result<&'static str, String> {
    state.engine.register_channel(on_event);
    Ok("connected")
}

#[tauri::command]
fn list_windows(state: State<'_, DesktopAppState>) -> WindowsListResponse {
    state.engine.get_windows_list()
}

#[tauri::command]
fn live_control(
    state: State<'_, DesktopAppState>,
    action: String,
    payload: Option<Value>,
) -> Value {
    let body = payload.unwrap_or_else(|| serde_json::json!({}));
    state.engine.apply_control(&action, &body)
}

#[tauri::command]
fn get_debug_roi(state: State<'_, DesktopAppState>) -> Option<String> {
    state.engine.get_preview_data_url()
}

#[tauri::command]
fn list_routes(state: State<'_, DesktopAppState>) -> Value {
    state.engine.list_routes()
}

#[tauri::command]
fn get_route(state: State<'_, DesktopAppState>, id: String) -> Option<Value> {
    state.engine.get_route(&id)
}

#[tauri::command]
fn save_route(
    state: State<'_, DesktopAppState>,
    id: Option<String>,
    title: Option<String>,
    description: Option<String>,
    route: Option<Value>,
) -> Result<Value, String> {
    state
        .engine
        .save_route(id.as_deref(), title.as_deref(), description.as_deref(), route)
}

#[tauri::command]
fn delete_route(state: State<'_, DesktopAppState>, id: String) -> Value {
    state.engine.delete_route(&id)
}

#[tauri::command]
fn register_video_sync_channel(
    state: State<'_, DesktopAppState>,
    on_event: Channel<Value>,
) -> Result<&'static str, String> {
    if let Ok(mut guard) = state.video_sync_channel.lock() {
        *guard = Some(on_event);
    }
    Ok("connected")
}

#[tauri::command]
fn report_video_sync(
    state: State<'_, DesktopAppState>,
    video_id: String,
    bvid: String,
    current_time_ms: u64,
    duration_ms: u64,
    paused: bool,
    playback_rate: f64,
) -> Result<(), String> {
    if !is_whitelisted_bvid(&bvid) {
        return Err("video bvid is not in whitelist".to_string());
    }
    if let Ok(guard) = state.video_sync_channel.lock() {
        if let Some(ch) = guard.as_ref() {
            let _ = ch.send(json!({
                "type": "sync",
                "videoId": video_id,
                "bvid": bvid,
                "currentTimeMs": current_time_ms,
                "durationMs": duration_ms,
                "paused": paused,
                "playbackRate": playback_rate,
            }));
        }
    }
    Ok(())
}

#[tauri::command]
async fn open_video_guide_window(
    app: tauri::AppHandle,
    state: State<'_, DesktopAppState>,
    video_id: String,
    bvid: String,
    url: String,
    title: String,
) -> Result<(), String> {
    if !is_whitelisted_bvid(&bvid) || !is_allowed_bilibili_url(&url) {
        return Err("仅允许打开白名单中的 B 站教学视频链接".to_string());
    }
    let parsed_url = Url::parse(&url).map_err(|e| format!("无效视频链接: {e}"))?;
    let init_js = build_video_sync_init_script(&video_id, &bvid);
    let win_title = format!("学习视频同步 · {title}");

    if let Some(existing) = app.get_webview_window("video-guide") {
        let _ = existing.set_title(&win_title);
        let _ = existing.navigate(parsed_url);
        let _ = existing.show();
        let _ = existing.set_focus();
        return Ok(());
    }

    let win = WebviewWindowBuilder::new(&app, "video-guide", WebviewUrl::External(parsed_url))
        .title(&win_title)
        .inner_size(1024.0, 680.0)
        .min_inner_size(520.0, 360.0)
        .resizable(true)
        .initialization_script(&init_js)
        .build()
        .map_err(|e| format!("无法打开内置 B 站窗口: {e}"))?;

    let ch_arc = Arc::clone(&state.video_sync_channel);
    let vid_clone = video_id.clone();
    win.on_window_event(move |event| {
        if let WindowEvent::Destroyed = event {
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

    Ok(())
}

#[tauri::command]
fn seek_video_guide_window(app: tauri::AppHandle, sec: f64) -> Result<(), String> {
    if !sec.is_finite() || sec < 0.0 {
        return Err("invalid seek time".to_string());
    }
    if let Some(win) = app.get_webview_window("video-guide") {
        let js = format!(
            "(() => {{ const v = document.querySelector('video'); if (v && Number.isFinite({sec:.3})) {{ v.currentTime = {sec:.3}; }} }})()"
        );
        win.eval(&js).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn toggle_video_guide_play(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("video-guide") {
        win.eval("(() => { const v = document.querySelector('video'); if (v) { v.paused ? v.play() : v.pause(); } })()")
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[tauri::command]
fn close_video_guide_window(app: tauri::AppHandle) -> Result<(), String> {
    if let Some(win) = app.get_webview_window("video-guide") {
        let _ = win.close();
    }
    Ok(())
}

#[tauri::command]
fn open_external_bilibili_url(url: String) -> Result<(), String> {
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

    let manifest_root = PathBuf::from(env!("CARGO_MANIFEST_DIR"));
    for anc in manifest_root.ancestors().take(5) {
        candidates.push((
            anc.to_path_buf(),
            Some(anc.join("apps").join("desktop").join("public").join("routes")),
        ));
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
            report_video_sync,
            open_video_guide_window,
            seek_video_guide_window,
            toggle_video_guide_play,
            close_video_guide_window,
            open_external_bilibili_url
        ])
        .build(tauri::generate_context!())
        .expect("error while building Blackwater Tactical Map desktop application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            if let Some(state) = app_handle.try_state::<DesktopAppState>() {
                state.engine.stop();
            }
        }
    });
}
