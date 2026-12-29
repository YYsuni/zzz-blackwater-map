pub mod vision;

use std::path::PathBuf;
use std::sync::Arc;

use serde::Serialize;
use serde_json::Value;
use tauri::ipc::Channel;
use tauri::{Manager, RunEvent, State};

use vision::live_engine::{LiveLocalizationEngine, WindowsListResponse};

struct DesktopAppState {
    engine: Arc<LiveLocalizationEngine>,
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
            app.manage(DesktopAppState { engine });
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
            delete_route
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
