//! Background native Rust localization worker pushing `PlayerPose v1` over Tauri IPC `Channel`.
//! Zero HTTP/WebSocket ports, strict read-only minimap ROI capture.

use std::fs::{self, OpenOptions};
use std::io::{Cursor, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use base64::Engine as _;
use chrono::Local;
use image::codecs::jpeg::JpegEncoder;
use image::ColorType;
use serde::Serialize;
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager};

use super::calibration::{detect_minimap_presence, fit_outer_ring, CircleGeom, DEFAULT_ANCHOR};
use super::features::{extract_minimap_features, MinimapFeatures};
use super::matcher::{MapWorldIndex, MatchCandidate};
use super::route_optimizer::{PolishedTrail, RouteOptimizer, SavedRouteDoc};
use super::tracker::{PlayerPoseEvent, PoseTracker};
use super::win_capture::{
    ensure_dpi_awareness, find_game_window, grab_minimap_roi_default, list_candidate_windows,
    list_monitors, release_capture_session, MonitorInfo, WindowInfo,
};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct LiveStatusSnapshot {
    pub session_id: String,
    pub map_version: String,
    pub running: bool,
    pub run_active: bool,
    pub locate_only: bool,
    pub run_finished: bool,
    pub run_point_count: usize,
    pub run_stop_count: usize,
    pub run_elapsed_sec: f64,
    pub target: String,
    pub fps: f64,
    pub preview_enabled: bool,
    pub capture_state: String,
    pub capture_message: String,
    pub window_title: String,
    pub client_width: usize,
    pub client_height: usize,
    pub calibrated: bool,
    pub ring_err_px: f64,
    pub latency_ms: f64,
    pub effective_fps: f64,
    pub sym_chamfer: Option<f64>,
    pub desktop_window: bool,
    pub always_on_top: bool,
    pub safety_mode: &'static str,
}

#[derive(Clone, Debug, Serialize)]
pub struct WindowsListResponse {
    pub windows: Vec<WindowInfo>,
    pub monitors: Vec<MonitorInfo>,
}

struct LiveRuntimeState {
    session_counter: u64,
    session_id: String,
    running: bool,
    run_active: bool,
    locate_only: bool,
    run_finished: bool,
    run_point_count: usize,
    run_stop_count: usize,
    run_elapsed_sec: f64,
    target: String,
    fps: f64,
    preview_enabled: bool,
    capture_state: String,
    capture_message: String,
    window_title: String,
    client_size: (usize, usize),
    calibrated: bool,
    ring_offset: (f64, f64, f64),
    ring_err_px: f64,
    last_latency_ms: f64,
    effective_fps: f64,
    last_sym_chamfer: Option<f64>,
    last_event: Option<PlayerPoseEvent>,
    last_preview_jpeg: Option<Vec<u8>>,
    calib_samples: Vec<(f64, f64, f64)>,
    always_on_top: bool,
    recalibrate_flag: bool,
    relocalize_flag: bool,
    reset_session_flag: bool,
    run_events: Vec<PlayerPoseEvent>,
    last_polished: Option<PolishedTrail>,
    last_draft_route: Option<SavedRouteDoc>,
    monitors_cache: Vec<MonitorInfo>,
    channel: Option<Channel<Value>>,
}

#[inline]
fn round_to(v: f64, decimals: i32) -> f64 {
    let f = 10f64.powi(decimals);
    (v * f).round() / f
}

fn unix_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn median_3(vals: &mut [f64]) -> f64 {
    vals.sort_by(|a, b| a.total_cmp(b));
    let n = vals.len();
    if n == 0 {
        0.0
    } else if n % 2 == 1 {
        vals[n / 2]
    } else {
        0.5 * (vals[n / 2 - 1] + vals[n / 2])
    }
}

fn draw_line_bgr(
    img: &mut super::BgrImage,
    x0: i32,
    y0: i32,
    x1: i32,
    y1: i32,
    color: [u8; 3],
    thick: i32,
) {
    let steps = (x1 - x0).abs().max((y1 - y0).abs()).max(1);
    let w = img.width as i32;
    let h = img.height as i32;
    let r = (thick - 1).max(0);
    for i in 0..=steps {
        let t = i as f64 / steps as f64;
        let x = (x0 as f64 + (x1 - x0) as f64 * t).round() as i32;
        let y = (y0 as f64 + (y1 - y0) as f64 * t).round() as i32;
        for dy in -r..=r {
            for dx in -r..=r {
                let px = x + dx;
                let py = y + dy;
                if px >= 0 && px < w && py >= 0 && py < h {
                    img.set_pixel(px as usize, py as usize, color);
                }
            }
        }
    }
}

fn render_minimap_preview_jpeg(
    index: &MapWorldIndex,
    feats: &MinimapFeatures,
    cand: Option<&MatchCandidate>,
) -> Option<Vec<u8>> {
    let mut vis = feats.crop_bgr.clone();
    let w = vis.width;
    let h = vis.height;

    for y in 0..h {
        let row = y * w;
        for x in 0..w {
            if feats.wall_edges[row + x] {
                vis.set_pixel(x, y, [0, 235, 0]);
            }
        }
    }

    if let Some(c) = cand {
        if let Some(sl) = index.slices.get(&c.sublayer_id) {
            let inv_s = 1.0 / c.scale_crop_to_slice;
            for &(ey, ex) in &sl.edge_yx {
                let px = ((ex as f64 - c.u0) * inv_s).round() as isize;
                let py = ((ey as f64 - c.v0) * inv_s).round() as isize;
                if px >= 0 && (px as usize) < w && py >= 0 && (py as usize) < h {
                    vis.set_pixel(px as usize, py as usize, [255, 45, 255]);
                }
            }
        }
    }

    let cx_i = feats.lcx.round() as i32;
    let cy_i = feats.lcy.round() as i32;
    draw_line_bgr(&mut vis, cx_i - 5, cy_i, cx_i + 5, cy_i, [0, 255, 255], 1);
    draw_line_bgr(&mut vis, cx_i, cy_i - 5, cx_i, cy_i + 5, [0, 255, 255], 1);

    if let Some(yaw) = feats.yaw_deg {
        let ang = yaw.to_radians();
        draw_line_bgr(
            &mut vis,
            cx_i,
            cy_i,
            (cx_i as f64 + 24.0 * ang.sin()).round() as i32,
            (cy_i as f64 - 24.0 * ang.cos()).round() as i32,
            [0, 145, 255],
            2,
        );
    }
    if let Some(vyaw) = feats.view_yaw_deg {
        let ang = vyaw.to_radians();
        draw_line_bgr(
            &mut vis,
            cx_i,
            cy_i,
            (cx_i as f64 + 34.0 * ang.sin()).round() as i32,
            (cy_i as f64 - 34.0 * ang.cos()).round() as i32,
            [0, 255, 255],
            1,
        );
    }

    let rgb = vis.to_rgb_vec();
    let mut out = Cursor::new(Vec::new());
    let mut enc = JpegEncoder::new_with_quality(&mut out, 80);
    enc.encode(&rgb, w as u32, h as u32, ColorType::Rgb8.into())
        .ok()?;
    Some(out.into_inner())
}

pub struct LiveLocalizationEngine {
    pub map_version: String,
    index: Arc<MapWorldIndex>,
    optimizer: Arc<RouteOptimizer>,
    state: Arc<Mutex<LiveRuntimeState>>,
    stop_flag: Arc<AtomicBool>,
    worker: Mutex<Option<JoinHandle<()>>>,
    routes_dir: PathBuf,
    app_handle: AppHandle,
}

impl LiveLocalizationEngine {
    pub fn new(
        app_handle: AppHandle,
        data_root: &Path,
        routes_dir: PathBuf,
        builtin_routes_dir: Option<&Path>,
        map_version: &str,
    ) -> Result<Arc<Self>, String> {
        ensure_dpi_awareness();
        let index = Arc::new(MapWorldIndex::load(data_root, map_version, 8.0)?);
        let optimizer = Arc::new(RouteOptimizer::new(&index));

        // Seed built-in curated routes into writable app_data_dir()/routes on first run
        let _ = fs::create_dir_all(&routes_dir);
        if let Some(bdir) = builtin_routes_dir {
            if bdir.is_dir() {
                if let Ok(rd) = fs::read_dir(bdir) {
                    for entry in rd.flatten() {
                        let path = entry.path();
                        if path.extension().and_then(|s| s.to_str()) == Some("json")
                            && path.file_name().and_then(|s| s.to_str()) != Some("index.json")
                        {
                            if let Some(fname) = path.file_name() {
                                let dst = routes_dir.join(fname);
                                if !dst.exists() {
                                    let _ = fs::copy(&path, &dst);
                                }
                            }
                        }
                    }
                }
            }
        }

        let sid = format!("live-{}-1", unix_secs());
        let monitors_cache = list_monitors();
        let detected_game = find_game_window();
        let auto_start_locate = detected_game.is_some();
        let rt_state = LiveRuntimeState {
            session_counter: 2,
            session_id: sid,
            running: auto_start_locate,
            run_active: false,
            locate_only: auto_start_locate,
            run_finished: false,
            run_point_count: 0,
            run_stop_count: 0,
            run_elapsed_sec: 0.0,
            target: "auto".to_string(),
            fps: 12.0,
            preview_enabled: false,
            capture_state: if auto_start_locate {
                "starting".to_string()
            } else {
                "idle".to_string()
            },
            capture_message: if auto_start_locate {
                "检测到《绝区零》窗口，已自动启动实时定位（不记录路线）".to_string()
            } else {
                "待机中（点击「实时定位」检查位置，或「开始记录」录路线）".to_string()
            },
            window_title: detected_game
                .as_ref()
                .map(|w| w.title.clone())
                .unwrap_or_default(),
            client_size: detected_game
                .as_ref()
                .map(|w| (w.client_width, w.client_height))
                .unwrap_or((0, 0)),
            calibrated: false,
            ring_offset: (0.0, 0.0, 0.0),
            ring_err_px: 0.0,
            last_latency_ms: 0.0,
            effective_fps: 0.0,
            last_sym_chamfer: None,
            last_event: None,
            last_preview_jpeg: None,
            calib_samples: Vec::new(),
            always_on_top: false,
            recalibrate_flag: false,
            relocalize_flag: false,
            reset_session_flag: false,
            run_events: Vec::new(),
            last_polished: None,
            last_draft_route: None,
            monitors_cache,
            channel: None,
        };

        let engine = Arc::new(Self {
            map_version: map_version.to_string(),
            index,
            optimizer,
            state: Arc::new(Mutex::new(rt_state)),
            stop_flag: Arc::new(AtomicBool::new(false)),
            worker: Mutex::new(None),
            routes_dir,
            app_handle,
        });

        engine.start_worker();
        Ok(engine)
    }

    fn start_worker(self: &Arc<Self>) {
        let eng = Arc::clone(self);
        let handle = thread::Builder::new()
            .name("blackwater-vision".to_string())
            .spawn(move || eng.worker_loop())
            .expect("spawn vision worker thread");
        *self.worker.lock().unwrap() = Some(handle);
    }

    pub fn stop(&self) {
        self.stop_flag.store(true, Ordering::Relaxed);
        if let Some(h) = self.worker.lock().unwrap().take() {
            let _ = h.join();
        }
    }

    fn status_from_locked(&self, st: &LiveRuntimeState) -> LiveStatusSnapshot {
        LiveStatusSnapshot {
            session_id: st.session_id.clone(),
            map_version: self.map_version.clone(),
            running: st.running,
            run_active: st.run_active,
            locate_only: st.locate_only,
            run_finished: st.run_finished,
            run_point_count: st.run_point_count,
            run_stop_count: st.run_stop_count,
            run_elapsed_sec: round_to(st.run_elapsed_sec, 1),
            target: st.target.clone(),
            fps: st.fps,
            preview_enabled: st.preview_enabled,
            capture_state: st.capture_state.clone(),
            capture_message: st.capture_message.clone(),
            window_title: st.window_title.clone(),
            client_width: st.client_size.0,
            client_height: st.client_size.1,
            calibrated: st.calibrated,
            ring_err_px: round_to(st.ring_err_px, 2),
            latency_ms: round_to(st.last_latency_ms, 1),
            effective_fps: round_to(st.effective_fps, 1),
            sym_chamfer: st.last_sym_chamfer.map(|v| round_to(v, 3)),
            desktop_window: true,
            always_on_top: st.always_on_top,
            safety_mode: "external-visual-readonly-minimap-roi-only",
        }
    }

    pub fn get_status(&self) -> LiveStatusSnapshot {
        let st = self.state.lock().unwrap();
        self.status_from_locked(&st)
    }

    fn send_channel(&self, msg: Value) {
        let ch = self.state.lock().unwrap().channel.clone();
        if let Some(c) = ch {
            let _ = c.send(msg);
        }
    }

    pub fn register_channel(&self, on_event: Channel<Value>) {
        let hello = {
            let mut st = self.state.lock().unwrap();
            st.channel = Some(on_event.clone());
            json!({
                "type": "hello",
                "status": self.status_from_locked(&st),
                "lastEvent": st.last_event,
                "polished": st.last_polished,
                "draftRoute": st.last_draft_route,
            })
        };
        let _ = on_event.send(hello);
    }

    pub fn get_windows_list(&self) -> WindowsListResponse {
        let windows = list_candidate_windows();
        let monitors = list_monitors();
        {
            let mut st = self.state.lock().unwrap();
            st.monitors_cache = monitors.clone();
        }
        WindowsListResponse { windows, monitors }
    }

    pub fn get_preview_data_url(&self) -> Option<String> {
        let st = self.state.lock().unwrap();
        let bytes = st.last_preview_jpeg.as_ref()?;
        let b64 = base64::engine::general_purpose::STANDARD.encode(bytes);
        Some(format!("data:image/jpeg;base64,{b64}"))
    }

    fn build_draft_route(&self, title_hint: &str, desc_hint: &str) -> Option<SavedRouteDoc> {
        let evs = {
            let st = self.state.lock().unwrap();
            st.run_events.clone()
        };
        if !evs.iter().any(|e| e.status == "tracking") {
            return None;
        }
        let default_title = Local::now().format("黑水基地跑图路线 %m-%d %H:%M").to_string();
        let title = if title_hint.trim().is_empty() {
            default_title
        } else {
            title_hint.trim().to_string()
        };
        let draft = self.optimizer.build_saved_route_doc(
            &self.index,
            &evs,
            &title,
            desc_hint,
            None,
            "live",
        );
        self.state.lock().unwrap().last_draft_route = Some(draft.clone());
        Some(draft)
    }

    pub fn apply_control(&self, action: &str, payload: &Value) -> Value {
        let mut finish_reason: Option<&'static str> = None;
        let mut topmost_req: Option<bool> = None;

        {
            let mut st = self.state.lock().unwrap();
            match action {
                "start_locate" => {
                    st.reset_session_flag = true;
                    st.run_events.clear();
                    st.last_polished = None;
                    st.last_draft_route = None;
                    st.run_point_count = 0;
                    st.run_stop_count = 0;
                    st.run_elapsed_sec = 0.0;
                    st.run_finished = false;
                    st.run_active = false;
                    st.locate_only = true;
                    st.running = true;
                    st.capture_state = "starting".to_string();
                    st.capture_message = "正在实时定位（仅分析位置，不记录路线）...".to_string();
                }
                "stop_locate" => {
                    st.running = false;
                    st.run_active = false;
                    st.locate_only = false;
                    st.run_finished = false;
                    st.run_events.clear();
                    st.last_polished = None;
                    st.last_draft_route = None;
                    st.run_point_count = 0;
                    st.run_stop_count = 0;
                    st.run_elapsed_sec = 0.0;
                    st.reset_session_flag = true;
                    st.capture_state = "idle".to_string();
                    st.capture_message = "实时定位已停止，待机中".to_string();
                }
                "start" | "start_run" => {
                    if action == "start" && st.locate_only {
                        st.running = true;
                        st.capture_state = "starting".to_string();
                        st.capture_message = "正在实时定位（仅分析位置，不记录路线）...".to_string();
                    } else {
                        let is_new_run =
                            action == "start_run" || !st.run_active || st.run_finished || st.locate_only;
                        if is_new_run {
                            st.reset_session_flag = true;
                            st.run_events.clear();
                            st.last_polished = None;
                            st.last_draft_route = None;
                            st.run_point_count = 0;
                            st.run_stop_count = 0;
                            st.run_elapsed_sec = 0.0;
                            st.run_finished = false;
                        }
                        st.locate_only = false;
                        st.running = true;
                        st.run_active = true;
                        st.capture_state = "starting".to_string();
                        st.capture_message = "正在记录本局路线...".to_string();
                    }
                }
                "pause" => {
                    st.running = false;
                    st.capture_state = "paused".to_string();
                    st.capture_message = if st.locate_only {
                        "实时定位已暂停".to_string()
                    } else {
                        "已暂停（当前路线进度已保留）".to_string()
                    };
                }
                "stop" | "finish_run" => {
                    st.running = false;
                    st.run_active = false;
                    st.locate_only = false;
                    st.run_finished = true;
                    st.capture_state = "finished".to_string();
                    st.capture_message = "本局记录已结束，可保存为可回顾路线".to_string();
                    finish_reason = Some("user_stop");
                }
                "discard_run" => {
                    st.running = false;
                    st.run_active = false;
                    st.locate_only = false;
                    st.run_finished = false;
                    st.run_events.clear();
                    st.last_polished = None;
                    st.last_draft_route = None;
                    st.run_point_count = 0;
                    st.run_stop_count = 0;
                    st.run_elapsed_sec = 0.0;
                    st.reset_session_flag = true;
                    st.capture_state = "idle".to_string();
                    st.capture_message = "已清空本次路线，待机中".to_string();
                }
                "select_window" => {
                    let target = payload
                        .get("target")
                        .and_then(|v| v.as_str())
                        .unwrap_or("auto")
                        .to_string();
                    st.target = target;
                    st.recalibrate_flag = true;
                    st.reset_session_flag = true;
                }
                "recalibrate" => {
                    st.recalibrate_flag = true;
                }
                "relocalize" => {
                    st.relocalize_flag = true;
                }
                "set_fps" => {
                    let fps = payload
                        .get("fps")
                        .and_then(|v| v.as_f64())
                        .unwrap_or(12.0)
                        .clamp(4.0, 20.0);
                    st.fps = fps;
                }
                "set_preview" => {
                    let en = payload
                        .get("enabled")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    st.preview_enabled = en;
                    if !en {
                        st.last_preview_jpeg = None;
                    }
                }
                "set_topmost" => {
                    let en = payload
                        .get("enabled")
                        .and_then(|v| v.as_bool())
                        .unwrap_or(false);
                    st.always_on_top = en;
                    topmost_req = Some(en);
                }
                "new_session" => {
                    st.reset_session_flag = true;
                    st.run_events.clear();
                    st.last_polished = None;
                    st.last_draft_route = None;
                }
                _ => {}
            }
        }

        if let Some(en) = topmost_req {
            if let Some(win) = self.app_handle.get_webview_window("main") {
                let _ = win.set_always_on_top(en);
            }
        }

        let status = self.get_status();
        if let Some(reason) = finish_reason {
            let draft = self.build_draft_route("", "");
            self.send_channel(json!({
                "type": "run_finished",
                "reason": reason,
                "draftRoute": draft,
                "status": status,
            }));
            let mut val = serde_json::to_value(&status).unwrap_or_else(|_| json!({}));
            if let Some(obj) = val.as_object_mut() {
                obj.insert(
                    "draftRoute".to_string(),
                    serde_json::to_value(&draft).unwrap_or(Value::Null),
                );
            }
            return val;
        }

        self.send_channel(json!({
            "type": "status",
            "status": status,
        }));
        serde_json::to_value(&status).unwrap_or_else(|_| json!({}))
    }

    // === Route archive CRUD in writable app_data_dir()/routes ===

    fn safe_route_id(raw: &str) -> String {
        let clean: String = raw
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-')
            .take(64)
            .collect();
        if clean.is_empty() {
            format!("route-{}", unix_secs())
        } else {
            clean
        }
    }

    pub fn list_routes(&self) -> Value {
        let _ = fs::create_dir_all(&self.routes_dir);
        let mut files: Vec<(SystemTime, PathBuf)> = fs::read_dir(&self.routes_dir)
            .ok()
            .into_iter()
            .flatten()
            .flatten()
            .filter_map(|entry| {
                let p = entry.path();
                if p.extension().and_then(|s| s.to_str()) != Some("json")
                    || p.file_name().and_then(|s| s.to_str()) == Some("index.json")
                {
                    return None;
                }
                let mtime = entry
                    .metadata()
                    .and_then(|m| m.modified())
                    .unwrap_or(UNIX_EPOCH);
                Some((mtime, p))
            })
            .collect();
        files.sort_by_key(|a| std::cmp::Reverse(a.0));

        let mut items = Vec::new();
        for (_, p) in files {
            let Ok(raw) = fs::read_to_string(&p) else {
                continue;
            };
            let Ok(doc) = serde_json::from_str::<Value>(&raw) else {
                continue;
            };
            let stem = p.file_stem().and_then(|s| s.to_str()).unwrap_or("route");
            items.push(json!({
                "id": doc.get("id").and_then(|v| v.as_str()).unwrap_or(stem),
                "title": doc.get("title").and_then(|v| v.as_str()).unwrap_or(stem),
                "description": doc.get("description").and_then(|v| v.as_str()).unwrap_or(""),
                "source": doc.get("source").and_then(|v| v.as_str()).unwrap_or("live"),
                "createdAt": doc.get("createdAt").and_then(|v| v.as_str()).unwrap_or(""),
                "stats": doc.get("stats").cloned().unwrap_or_else(|| json!({})),
            }));
        }
        json!({ "routes": items })
    }

    pub fn get_route(&self, raw_id: &str) -> Option<Value> {
        let rid = Self::safe_route_id(raw_id);
        let p = self.routes_dir.join(format!("{rid}.json"));
        let raw = fs::read_to_string(p).ok()?;
        serde_json::from_str(&raw).ok()
    }

    pub fn save_route(
        &self,
        raw_id: Option<&str>,
        title: Option<&str>,
        description: Option<&str>,
        route: Option<Value>,
    ) -> Result<Value, String> {
        let mut doc = match route {
            Some(v) if v.is_object() => v,
            _ => {
                let draft = self
                    .state
                    .lock()
                    .unwrap()
                    .last_draft_route
                    .clone()
                    .or_else(|| {
                        self.build_draft_route(
                            title.unwrap_or(""),
                            description.unwrap_or(""),
                        )
                    })
                    .ok_or_else(|| "no_route_data".to_string())?;
                serde_json::to_value(draft).map_err(|e| e.to_string())?
            }
        };

        let fallback_id = doc
            .get("id")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let rid = Self::safe_route_id(raw_id.unwrap_or(&fallback_id));
        if let Some(obj) = doc.as_object_mut() {
            obj.insert("id".to_string(), json!(rid));
            if let Some(t) = title.map(|s| s.trim()).filter(|s| !s.is_empty()) {
                obj.insert("title".to_string(), json!(t));
            }
            if let Some(d) = description {
                obj.insert("description".to_string(), json!(d.trim()));
            } else if !obj.contains_key("description") {
                obj.insert("description".to_string(), json!(""));
            }
        }

        fs::create_dir_all(&self.routes_dir).map_err(|e| e.to_string())?;
        let text = serde_json::to_string_pretty(&doc).map_err(|e| e.to_string())? + "\n";
        fs::write(self.routes_dir.join(format!("{rid}.json")), text).map_err(|e| e.to_string())?;
        Ok(json!({ "ok": true, "route": doc }))
    }

    pub fn delete_route(&self, raw_id: &str) -> Value {
        let rid = Self::safe_route_id(raw_id);
        let p = self.routes_dir.join(format!("{rid}.json"));
        let deleted = if p.exists() {
            fs::remove_file(p).is_ok()
        } else {
            false
        };
        json!({ "ok": deleted, "id": rid })
    }

    // === Main 12fps Vision Worker Thread ===

    fn worker_loop(self: Arc<Self>) {
        ensure_dpi_awareness();
        let init_sid = self.state.lock().unwrap().session_id.clone();
        let mut tracker = PoseTracker::new(&self.map_version, init_sid, "vision");

        let mut session_start = Instant::now();
        let mut last_tick = Instant::now();
        let mut last_status_push = Instant::now() - Duration::from_secs(5);
        let mut last_preview_ts = Instant::now() - Duration::from_secs(5);
        let mut last_polish_ts = Instant::now();
        let mut ema_fps = 0.0f64;
        let mut last_client_key: Option<(i64, usize, usize)> = None;

        // Dev-mode diagnostic flight recorder (writes strictly to %TEMP%\blackwater-live-logs\)
        let diag_dir: Option<PathBuf> = std::env::var("BW_DIAG_LOG_DIR")
            .ok()
            .filter(|s| !s.trim().is_empty())
            .map(PathBuf::from)
            .or_else(|| {
                if cfg!(debug_assertions) {
                    Some(std::env::temp_dir().join("blackwater-live-logs"))
                } else {
                    None
                }
            });
        let (mut diag_file, diag_snap_dir) = if let Some(ref dir) = diag_dir {
            let snap_dir = dir.join("snapshots");
            let _ = fs::create_dir_all(&snap_dir);
            let ts = Local::now().format("%Y%m%d-%H%M%S").to_string();
            let log_path = dir.join(format!("diag-{ts}.jsonl"));
            let f = OpenOptions::new().create(true).append(true).open(&log_path).ok();
            (f, Some(snap_dir))
        } else {
            (None, None)
        };
        let mut last_snap_ts = Instant::now() - Duration::from_secs(10);
        let mut snap_count = 0usize;
        let mut prev_diag_pose: Option<(String, f64, f64)> = None;

        while !self.stop_flag.load(Ordering::Relaxed) {
            let loop_t0 = Instant::now();
            let (running, target, target_fps, preview_on) = {
                let mut st = self.state.lock().unwrap();
                let do_recalib = std::mem::take(&mut st.recalibrate_flag);
                let do_reloc = std::mem::take(&mut st.relocalize_flag);
                let do_reset = std::mem::take(&mut st.reset_session_flag);

                if do_reset {
                    let sid = format!("live-{}-{}", unix_secs(), st.session_counter);
                    st.session_counter += 1;
                    st.session_id = sid.clone();
                    st.last_event = None;
                    st.calibrated = false;
                    st.ring_offset = (0.0, 0.0, 0.0);
                    st.calib_samples.clear();
                    tracker = PoseTracker::new(&self.map_version, sid, "vision");
                    session_start = Instant::now();
                    last_polish_ts = Instant::now();
                } else if do_reloc {
                    tracker.trigger_relocalize();
                }
                if do_recalib {
                    st.calibrated = false;
                    st.ring_offset = (0.0, 0.0, 0.0);
                    st.calib_samples.clear();
                }
                (st.running, st.target.clone(), st.fps, st.preview_enabled)
            };

            let period = Duration::from_secs_f64(1.0 / target_fps.max(4.0));
            if !running {
                release_capture_session();
                if loop_t0.duration_since(last_status_push) >= Duration::from_millis(800) {
                    self.send_channel(json!({
                        "type": "status",
                        "status": self.get_status(),
                    }));
                    last_status_push = loop_t0;
                }
                thread::sleep(Duration::from_millis(80));
                continue;
            }

            let cap_res = grab_minimap_roi_default(&target);
            if !cap_res.ok {
                {
                    let mut st = self.state.lock().unwrap();
                    st.capture_state = cap_res.state.to_string();
                    st.capture_message = cap_res.message;
                    if let Some(ref w) = cap_res.window {
                        st.window_title = w.title.clone();
                        st.client_size = (w.client_width, w.client_height);
                    }
                }
                if loop_t0.duration_since(last_status_push) >= Duration::from_millis(500) {
                    self.send_channel(json!({
                        "type": "status",
                        "status": self.get_status(),
                    }));
                    last_status_push = loop_t0;
                }
                thread::sleep(Duration::from_millis(250));
                continue;
            }

            let frame_bgr = cap_res.frame_bgr.unwrap();
            let mut geom = cap_res.geom.unwrap();
            let win = cap_res.window.unwrap();
            let ckey = (win.hwnd, win.client_width, win.client_height);
            if last_client_key != Some(ckey) {
                last_client_key = Some(ckey);
                let mut st = self.state.lock().unwrap();
                st.calibrated = false;
                st.ring_offset = (0.0, 0.0, 0.0);
                st.calib_samples.clear();
            }

            let (dx, dy, dr, need_cal) = {
                let mut st = self.state.lock().unwrap();
                st.capture_state = "ok".to_string();
                st.capture_message = format!("画面采集正常 ({})", cap_res.backend.to_uppercase());
                st.window_title = win.title.clone();
                st.client_size = (win.client_width, win.client_height);
                (st.ring_offset.0, st.ring_offset.1, st.ring_offset.2, !st.calibrated)
            };
            geom = CircleGeom {
                cx: geom.cx + dx,
                cy: geom.cy + dy,
                r_outer: (geom.r_outer + dr).max(30.0),
            };

            let t_capture_ms = session_start.elapsed().as_millis() as i64;
            let proc_t0 = Instant::now();
            let presence = detect_minimap_presence(&frame_bgr, geom, DEFAULT_ANCHOR);
            let mut feats: Option<MinimapFeatures> = None;

            if presence.present {
                if need_cal {
                    let (refined, fit_err, inliers) = fit_outer_ring(&frame_bgr, geom, 24);
                    if inliers >= 24 && fit_err <= 1.1 {
                        let mut st = self.state.lock().unwrap();
                        let (cur_dx, cur_dy, cur_dr) = st.ring_offset;
                        let ndx = cur_dx + (refined.cx - geom.cx);
                        let ndy = cur_dy + (refined.cy - geom.cy);
                        let ndr = cur_dr + (refined.r_outer - geom.r_outer);
                        st.calib_samples.push((ndx, ndy, ndr));
                        st.ring_err_px = fit_err;
                        if st.calib_samples.len() >= 3 {
                            let mut dxs: Vec<f64> = st.calib_samples.iter().map(|v| v.0).collect();
                            let mut dys: Vec<f64> = st.calib_samples.iter().map(|v| v.1).collect();
                            let mut drs: Vec<f64> = st.calib_samples.iter().map(|v| v.2).collect();
                            st.ring_offset = (
                                median_3(&mut dxs),
                                median_3(&mut dys),
                                median_3(&mut drs),
                            );
                            st.calibrated = true;
                        }
                        geom = refined;
                    }
                }
                feats = Some(extract_minimap_features(&frame_bgr, geom, true));
            }

            let (ev, cand) = tracker.step(&self.index, t_capture_ms, presence, feats.as_ref(), geom.ppu());
            let latency_ms = proc_t0.elapsed().as_secs_f64() * 1000.0;

            let now = Instant::now();
            let dt_frame = now.duration_since(last_tick).as_secs_f64().max(1e-3);
            last_tick = now;
            let inst_fps = 1.0 / dt_frame;
            ema_fps = if ema_fps == 0.0 {
                inst_fps
            } else {
                0.8 * ema_fps + 0.2 * inst_fps
            };

            let preview_bytes = if preview_on
                && now.duration_since(last_preview_ts) >= Duration::from_millis(450)
            {
                if let Some(ref f) = feats {
                    last_preview_ts = now;
                    render_minimap_preview_jpeg(&self.index, f, cand.as_ref())
                } else {
                    None
                }
            } else {
                None
            };

            let (status, record_route) = {
                let mut st = self.state.lock().unwrap();
                let record_route = st.run_active && !st.locate_only;
                st.last_latency_ms = latency_ms;
                st.effective_fps = ema_fps;
                st.last_sym_chamfer = cand.as_ref().map(|c| c.sym_chamfer);
                st.last_event = Some(ev.clone());
                if record_route {
                    st.run_events.push(ev.clone());
                    if ev.status == "tracking" {
                        st.run_point_count += 1;
                    }
                    st.run_elapsed_sec = t_capture_ms as f64 / 1000.0;
                }
                if let Some(pb) = preview_bytes {
                    st.last_preview_jpeg = Some(pb);
                } else if !presence.present && preview_on {
                    st.last_preview_jpeg = None;
                }
                (self.status_from_locked(&st), record_route)
            };

            if let Some(ref mut f) = diag_file {
                let mut jump_dist = 0.0f64;
                let mut sublayer_changed = false;
                if let Some(ref p) = ev.pose {
                    if let Some((ref prev_sub, px, pz)) = prev_diag_pose {
                        jump_dist = (p.x - px).hypot(p.z - pz);
                        sublayer_changed = prev_sub != &p.sublayer_id;
                    }
                    prev_diag_pose = Some((p.sublayer_id.clone(), p.x, p.z));
                }

                let is_anomaly = (presence.present && ev.status != "tracking")
                    || cand.as_ref().map(|c| c.sym_chamfer > 1.8 || c.inlier_ratio < 0.65).unwrap_or(false)
                    || jump_dist > 8.0
                    || sublayer_changed
                    || snap_count == 0;

                let mut snap_rel: Option<String> = None;
                if is_anomaly
                    && snap_count < 80
                    && now.duration_since(last_snap_ts) >= Duration::from_millis(1200)
                {
                    if let (Some(ref sdir), Some(ref ft)) = (&diag_snap_dir, &feats) {
                        if let Some(jpg) = render_minimap_preview_jpeg(&self.index, ft, cand.as_ref()) {
                            let fname = format!("seq-{:05}.jpg", ev.seq);
                            if fs::write(sdir.join(&fname), &jpg).is_ok() {
                                snap_rel = Some(format!("snapshots/{fname}"));
                                last_snap_ts = now;
                                snap_count += 1;
                            }
                        }
                    }
                }

                let line = json!({
                    "seq": ev.seq,
                    "tMs": ev.t_capture_ms,
                    "backend": cap_res.backend,
                    "status": ev.status,
                    "confidence": ev.confidence,
                    "linkId": ev.link_id,
                    "pose": ev.pose,
                    "jumpDist": round_to(jump_dist, 2),
                    "sublayerChanged": sublayer_changed,
                    "client": [win.client_width, win.client_height],
                    "geom": {
                        "cx": round_to(geom.cx, 2),
                        "cy": round_to(geom.cy, 2),
                        "rOuter": round_to(geom.r_outer, 2),
                        "ppu": round_to(geom.ppu(), 4),
                        "calibrated": status.calibrated,
                        "ringErrPx": status.ring_err_px,
                    },
                    "presence": {
                        "present": presence.present,
                        "score": round_to(presence.score, 3),
                        "arrowArea": presence.arrow_area,
                        "ringFitErr": round_to(presence.ring_fit_err, 3),
                        "mBadgeScore": round_to(presence.m_badge_score, 3),
                    },
                    "features": feats.as_ref().map(|ft| json!({
                        "edgeCount": ft.edge_count,
                        "redBorderCount": ft.red_border_count,
                        "scaleFactor": round_to(ft.scale_factor, 4),
                        "yawDeg": ft.yaw_deg,
                        "viewYawDeg": ft.view_yaw_deg,
                        "viewFovDeg": ft.view_fov_deg,
                    })),
                    "match": cand.as_ref().map(|c| json!({
                        "floor": c.floor,
                        "sublayerId": c.sublayer_id,
                        "x": round_to(c.x, 2),
                        "z": round_to(c.z, 2),
                        "symChamfer": round_to(c.sym_chamfer, 3),
                        "fwdChamfer": round_to(c.fwd_chamfer, 3),
                        "revChamfer": round_to(c.rev_chamfer, 3),
                        "inlierRatio": round_to(c.inlier_ratio, 3),
                        "margin": round_to(c.margin_vs_runner_up, 3),
                        "conf": round_to(c.confidence, 3),
                        "local": c.used_local_window,
                    })),
                    "latencyMs": round_to(latency_ms, 1),
                    "snapshot": snap_rel,
                });
                let _ = writeln!(f, "{line}");
                let _ = f.flush();
            }

            self.send_channel(json!({
                "type": "pose",
                "event": ev,
                "status": status,
            }));
            last_status_push = now;

            if record_route && now.duration_since(last_polish_ts) >= Duration::from_millis(1500) {
                let (ev_snap, sid_snap) = {
                    let st = self.state.lock().unwrap();
                    (st.run_events.clone(), st.session_id.clone())
                };
                if ev_snap.len() >= 8 {
                    let mut polished =
                        self.optimizer
                            .optimize_events(&self.index, &ev_snap, "rolling", 5.0, 14.0);
                    polished.session_id = Some(sid_snap);
                    {
                        let mut st = self.state.lock().unwrap();
                        st.run_stop_count = polished.stops.len();
                        st.last_polished = Some(polished.clone());
                    }
                    self.send_channel(json!({
                        "type": "trail_polished",
                        "polished": polished,
                    }));
                }
                last_polish_ts = now;
            }

            let elapsed = loop_t0.elapsed();
            if period > elapsed + Duration::from_millis(2) {
                thread::sleep(period - elapsed);
            }
        }
        release_capture_session();
    }
}
