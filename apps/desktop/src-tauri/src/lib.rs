use serde::Serialize;
use tauri::ipc::Channel;

#[derive(Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DesktopRuntimeInfo {
    pub platform: &'static str,
    pub client_version: &'static str,
    pub capture_enabled: bool,
    pub safety_mode: &'static str,
}

/// Phase 1 runtime metadata command (read-only; capture strictly disabled in Phase 1).
#[tauri::command]
fn get_runtime_info() -> DesktopRuntimeInfo {
    DesktopRuntimeInfo {
        platform: "windows-tauri-2",
        client_version: "1.0.0",
        capture_enabled: false,
        safety_mode: "external-visual-readonly-only",
    }
}

/// Phase 2 PlayerPose v1 Tauri Channel placeholder.
/// In Phase 1, no screen capture or OS window hooks are invoked.
#[tauri::command]
fn register_pose_channel(_on_event: Channel<serde_json::Value>) -> Result<&'static str, String> {
    Ok("phase1_standby_no_capture")
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .invoke_handler(tauri::generate_handler![
            get_runtime_info,
            register_pose_channel
        ])
        .run(tauri::generate_context!())
        .expect("error while running Blackwater Tactical Map desktop application");
}
