#!/usr/bin/env python3
"""Local real-time Blackwater tactical map localization server (127.0.0.1 loopback only).

Serves:
  - Built 3D Tactical Map frontend (`apps/web/dist/`) at `http://127.0.0.1:17420/`
  - Live `PlayerPose v1` WebSocket stream at `ws://127.0.0.1:17420/ws`
  - REST control & window discovery APIs (`/api/status`, `/api/windows`, `/api/control`, `/api/debug-roi.jpg`)

Compliance:
  - Strictly binds to `127.0.0.1` only.
  - Pure external visual read-only capture of ONLY the top-right minimap ROI in RAM.
  - Zero process memory access, zero DLL injection, zero input automation, zero UID access.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import math
import os
import re
import shutil
import socket
import subprocess
import sys
import tempfile
import threading
import time
import webbrowser
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable

import cv2
import numpy as np
from aiohttp import WSMsgType, web

from calibration import DEFAULT_ANCHOR, CircleGeom, detect_minimap_presence, estimate_circle_from_frame, fit_outer_ring
from features import MinimapFeatures, extract_minimap_features
from matcher import MapWorldIndex, MatchCandidate
from route_optimizer import RouteOptimizer
from tracker import PoseTracker
from win_capture import MinimapRoiCapturer, ensure_dpi_awareness, list_candidate_windows

IS_FROZEN = bool(getattr(sys, "frozen", False))
REPO_ROOT = Path(getattr(sys, "_MEIPASS", Path(__file__).resolve().parents[1]))
APP_BASE_DIR = Path(sys.executable).resolve().parent if IS_FROZEN else Path(__file__).resolve().parents[1]
WEB_DIST_DIR = REPO_ROOT / "apps" / "web" / "dist"
ROUTES_PUBLIC_DIR = (APP_BASE_DIR / "routes") if IS_FROZEN else (REPO_ROOT / "apps" / "web" / "public" / "routes")


def _seed_frozen_routes(dist_dir: Path) -> None:
    """In frozen exe mode, copy built-in curated routes into writable <exe>/routes/ on first run."""
    if not IS_FROZEN:
        return
    ROUTES_PUBLIC_DIR.mkdir(parents=True, exist_ok=True)
    builtin_dir = dist_dir / "routes"
    if not builtin_dir.exists():
        return
    for src in builtin_dir.glob("*.json"):
        if src.name == "index.json":
            continue
        dst = ROUTES_PUBLIC_DIR / src.name
        if not dst.exists():
            try:
                shutil.copy2(src, dst)
            except Exception:
                pass


def _pick_available_port(preferred: int, host: str = "127.0.0.1") -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        try:
            s.bind((host, preferred))
            return preferred
        except OSError:
            pass
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
        s.bind((host, 0))
        return int(s.getsockname()[1])


@dataclass
class LiveConfig:
    target: str = "auto"  # "auto" | "<hwnd>" | "monitor:<idx>"
    fps: float = 12.0
    running: bool = False  # Explicit user start required by default
    preview_enabled: bool = False
    video_path: Path | None = None
    video_loop: bool = False  # Single-pass playback by default
    video_cx: float | None = None
    video_cy: float | None = None
    video_r: float | None = None
    log_dir: Path | None = None


@dataclass
class LiveRuntimeState:
    session_id: str
    running: bool = False
    run_active: bool = False
    run_finished: bool = False
    run_point_count: int = 0
    run_stop_count: int = 0
    run_elapsed_sec: float = 0.0
    target: str = "auto"
    fps: float = 12.0
    preview_enabled: bool = False
    capture_state: str = "idle"
    capture_message: str = "待机中（点击「开始记录」启动本局定位）"
    window_title: str = ""
    client_size: tuple[int, int] = (0, 0)
    calibrated: bool = False
    ring_offset: tuple[float, float, float] = (0.0, 0.0, 0.0)  # (dx, dy, dr)
    ring_err_px: float = 0.0
    last_latency_ms: float = 0.0
    effective_fps: float = 0.0
    last_sym_chamfer: float | None = None
    last_event: dict[str, Any] | None = None
    last_preview_jpeg: bytes | None = None
    calib_samples: list[tuple[float, float, float]] = field(default_factory=list)
    desktop_window: bool = False
    always_on_top: bool = False
    mini_mode: bool = False


def _render_minimap_preview_jpeg(
    index: MapWorldIndex,
    feats: MinimapFeatures,
    cand: MatchCandidate | None,
    ev: dict[str, Any],
) -> bytes | None:
    """Render compact minimap-only alignment overlay JPEG in RAM (never full screen / UID)."""
    vis = feats.crop_bgr.copy()
    vis[feats.wall_edges] = (0, 235, 0)
    if cand is not None and cand.sublayer_id in index.slices:
        sl = index.slices[cand.sublayer_id]
        ey = sl.edge_yx[:, 0]
        ex = sl.edge_yx[:, 1]
        px = np.rint((ex - cand.u0) / cand.scale_crop_to_slice).astype(np.int32)
        py = np.rint((ey - cand.v0) / cand.scale_crop_to_slice).astype(np.int32)
        ok = (px >= 0) & (px < vis.shape[1]) & (py >= 0) & (py < vis.shape[0])
        vis[py[ok], px[ok]] = (255, 45, 255)

    cx_i, cy_i = int(round(feats.lcx)), int(round(feats.lcy))
    cv2.drawMarker(vis, (cx_i, cy_i), (0, 255, 255), cv2.MARKER_CROSS, 10, 1)
    if feats.yaw_deg is not None:
        ang = math.radians(feats.yaw_deg)
        cv2.line(
            vis,
            (cx_i, cy_i),
            (int(round(cx_i + 24 * math.sin(ang))), int(round(cy_i - 24 * math.cos(ang)))),
            (0, 145, 255),
            2,
        )
    if feats.view_yaw_deg is not None:
        ang = math.radians(feats.view_yaw_deg)
        cv2.line(
            vis,
            (cx_i, cy_i),
            (int(round(cx_i + 34 * math.sin(ang))), int(round(cy_i - 34 * math.cos(ang)))),
            (0, 255, 255),
            1,
        )

    st = ev["status"]
    conf = ev["confidence"]
    cv2.putText(vis, f"{st} c={conf:.2f}", (6, 15), cv2.FONT_HERSHEY_SIMPLEX, 0.40, (255, 255, 255), 1, cv2.LINE_AA)
    ok_enc, buf = cv2.imencode(".jpg", vis, [int(cv2.IMWRITE_JPEG_QUALITY), 80])
    return buf.tobytes() if ok_enc else None


class LiveLocalizationEngine:
    """Background vision worker pushing real-time PlayerPose v1 events to asyncio WebSockets."""

    def __init__(self, map_version: str, cfg: LiveConfig):
        self.map_version = map_version
        self.cfg = cfg
        self.index = MapWorldIndex(REPO_ROOT, map_version=map_version)
        self.optimizer = RouteOptimizer(self.index)
        self._lock = threading.Lock()
        self._stop_event = threading.Event()
        self._thread: threading.Thread | None = None
        self._loop: asyncio.AbstractEventLoop | None = None
        self._clients: set[web.WebSocketResponse] = set()

        self._session_counter = 1
        session_id = self._new_session_id()
        self.tracker = PoseTracker(
            self.index,
            session_id=session_id,
            source="replay" if cfg.video_path else "vision",
        )
        init_msg = (
            f"视频就绪（{cfg.video_path.name}），点击「开始记录」单次播放并生成路线"
            if cfg.video_path
            else "待机中（点击「开始记录」启动本局定位）"
        )
        self.state = LiveRuntimeState(
            session_id=session_id,
            running=cfg.running,
            run_active=cfg.running,
            target=cfg.target,
            fps=cfg.fps,
            preview_enabled=cfg.preview_enabled,
            capture_state="starting" if cfg.running else "idle",
            capture_message="初始化中..." if cfg.running else init_msg,
            window_title=cfg.video_path.name if cfg.video_path else "",
        )
        self._last_client_key: tuple[int, int, int] | None = None
        self._video_locked_geom: CircleGeom | None = None
        self._recalibrate_flag = False
        self._relocalize_flag = False
        self._reset_session_flag = False
        self._rewind_video_flag = False
        self._run_events: list[dict[str, Any]] = []
        self._last_polished: dict[str, Any] | None = None
        self._last_draft_route: dict[str, Any] | None = None
        self._monitors_cache: list[dict[str, Any]] = []
        self._topmost_callback: Callable[[bool], None] | None = None
        self._mini_mode_callback: Callable[[bool, int, int], None] | None = None
        self._log_file = None
        self._snap_dir: Path | None = None
        self._snap_count = 0
        self._last_snap_ts = 0.0
        self._last_hb_snap_ts = 0.0
        self._last_logged_sub: str | None = None
        self._last_logged_xz: tuple[float, float] | None = None
        self._init_flight_recorder(session_id)

    def _init_flight_recorder(self, session_id: str) -> None:
        if self._log_file is not None:
            try:
                self._log_file.close()
            except Exception:
                pass
            self._log_file = None
        if self.cfg.log_dir is None:
            return
        sess_dir = self.cfg.log_dir / session_id
        sess_dir.mkdir(parents=True, exist_ok=True)
        self._snap_dir = sess_dir / "snapshots"
        self._snap_dir.mkdir(parents=True, exist_ok=True)
        self._log_file = open(sess_dir / "telemetry.jsonl", "a", encoding="utf-8")
        self._snap_count = 0
        self._last_snap_ts = 0.0
        self._last_hb_snap_ts = 0.0
        self._last_logged_sub = None
        self._last_logged_xz = None
        print(f"[recorder] telemetry -> {sess_dir / 'telemetry.jsonl'}", flush=True)

    def _record_telemetry(
        self,
        now: float,
        ev: dict[str, Any],
        presence: Any,
        feats: MinimapFeatures | None,
        cand: MatchCandidate | None,
        latency_ms: float,
    ) -> None:
        if self._log_file is None:
            return
        with self._lock:
            st = self.state
            cap_state = st.capture_state
            win_title = st.window_title
            csize = st.client_size
            calibrated = st.calibrated
            ring_err = st.ring_err_px
            ring_off = st.ring_offset

        rec: dict[str, Any] = {
            "wallTs": round(time.time(), 3),
            "event": ev,
            "rejectReason": self.tracker.last_reject_reason,
            "latencyMs": round(latency_ms, 2),
            "capture": {
                "state": cap_state,
                "window": win_title,
                "clientSize": list(csize),
                "calibrated": calibrated,
                "ringErrPx": round(ring_err, 2),
                "ringOffset": [round(v, 2) for v in ring_off],
            },
            "presence": {
                "present": bool(presence.present),
                "score": round(float(presence.score), 3),
                "arrowArea": int(presence.arrow_area),
                "ringFitErr": round(float(presence.ring_fit_err), 2),
                "mBadgeScore": round(float(presence.m_badge_score), 3),
            },
        }
        if feats is not None:
            rec["features"] = {
                "edgeCount": feats.edge_count,
                "redBorderCount": feats.red_border_count,
                "yawDeg": feats.yaw_deg,
                "viewYawDeg": feats.view_yaw_deg,
                "viewFovDeg": feats.view_fov_deg,
            }
        if cand is not None:
            rec["match"] = {
                "floor": cand.floor,
                "sublayerId": cand.sublayer_id,
                "rawX": round(cand.x, 2),
                "rawZ": round(cand.z, 2),
                "sym": round(cand.sym_chamfer, 3),
                "fwd": round(cand.fwd_chamfer, 3),
                "rev": round(cand.rev_chamfer, 3),
                "inlier": round(cand.inlier_ratio, 3),
                "margin": round(cand.margin_vs_runner_up, 3),
                "local": cand.used_local_window,
            }

        snap_file: str | None = None
        if feats is not None and self._snap_dir is not None and self._snap_count < 160:
            pose = ev.get("pose")
            cur_sub = pose["sublayerId"] if pose else None
            cur_xz = (float(pose["x"]), float(pose["z"])) if pose else None
            jumped = (
                cur_xz is not None
                and self._last_logged_xz is not None
                and cur_sub == self._last_logged_sub
                and math.hypot(cur_xz[0] - self._last_logged_xz[0], cur_xz[1] - self._last_logged_xz[1]) > 10.0
            )
            sub_changed = cur_sub is not None and cur_sub != self._last_logged_sub
            is_anomaly = ev["status"] == "uncertain" or jumped
            is_heartbeat = ev["status"] == "tracking" and (now - self._last_hb_snap_ts >= 12.0)

            reason_tag = None
            if sub_changed:
                reason_tag = f"sub_{cur_sub}"
            elif jumped:
                reason_tag = "jump"
            elif is_anomaly and (now - self._last_snap_ts >= 1.5):
                reason_tag = "uncertain"
            elif is_heartbeat:
                reason_tag = f"hb_{cur_sub}"
                self._last_hb_snap_ts = now

            if reason_tag is not None:
                jpg = _render_minimap_preview_jpeg(self.index, feats, cand, ev)
                if jpg:
                    fname = f"{ev['seq']:05d}_{ev['tCaptureMs']:06d}ms_{reason_tag}.jpg"
                    (self._snap_dir / fname).write_bytes(jpg)
                    snap_file = fname
                    self._snap_count += 1
                    self._last_snap_ts = now

            if cur_sub is not None:
                self._last_logged_sub = cur_sub
                self._last_logged_xz = cur_xz

        if snap_file is not None:
            rec["snapshot"] = snap_file

        try:
            self._log_file.write(json.dumps(rec, ensure_ascii=False) + "\n")
            self._log_file.flush()
        except Exception:
            pass

    def set_desktop_window_hooks(
        self,
        topmost_cb: Callable[[bool], None] | None,
        mini_mode_cb: Callable[[bool, int, int], None] | None = None,
        initial_topmost: bool = False,
        initial_mini: bool = False,
    ) -> None:
        with self._lock:
            self.state.desktop_window = topmost_cb is not None
            self.state.always_on_top = initial_topmost
            self.state.mini_mode = initial_mini
            self._topmost_callback = topmost_cb
            self._mini_mode_callback = mini_mode_cb

    def _new_session_id(self) -> str:
        sid = f"live-{int(time.time())}-{self._session_counter}"
        self._session_counter += 1
        return sid

    def start(self, loop: asyncio.AbstractEventLoop) -> None:
        self._loop = loop
        self._stop_event.clear()
        self._thread = threading.Thread(target=self._worker_loop, name="blackwater-vision", daemon=True)
        self._thread.start()

    def stop(self) -> None:
        self._stop_event.set()
        if self._thread is not None:
            self._thread.join(timeout=2.5)
            self._thread = None
        if self._log_file is not None:
            try:
                self._log_file.close()
            except Exception:
                pass
            self._log_file = None

    def register_ws(self, ws: web.WebSocketResponse) -> None:
        self._clients.add(ws)

    def unregister_ws(self, ws: web.WebSocketResponse) -> None:
        self._clients.discard(ws)

    def get_status_dict(self) -> dict[str, Any]:
        with self._lock:
            st = self.state
            return {
                "sessionId": st.session_id,
                "mapVersion": self.map_version,
                "running": st.running,
                "runActive": st.run_active,
                "runFinished": st.run_finished,
                "runPointCount": st.run_point_count,
                "runStopCount": st.run_stop_count,
                "runElapsedSec": round(st.run_elapsed_sec, 1),
                "target": st.target,
                "fps": st.fps,
                "previewEnabled": st.preview_enabled,
                "videoMode": self.cfg.video_path is not None,
                "videoName": self.cfg.video_path.name if self.cfg.video_path else "",
                "captureState": st.capture_state,
                "captureMessage": st.capture_message,
                "windowTitle": st.window_title,
                "clientWidth": st.client_size[0],
                "clientHeight": st.client_size[1],
                "calibrated": st.calibrated,
                "ringErrPx": round(st.ring_err_px, 2),
                "latencyMs": round(st.last_latency_ms, 1),
                "effectiveFps": round(st.effective_fps, 1),
                "symChamfer": None if st.last_sym_chamfer is None else round(st.last_sym_chamfer, 3),
                "desktopWindow": st.desktop_window,
                "alwaysOnTop": st.always_on_top,
                "miniMode": st.mini_mode,
                "safetyMode": "external-visual-readonly-minimap-roi-only",
            }

    def get_preview_jpeg(self) -> bytes | None:
        with self._lock:
            return self.state.last_preview_jpeg

    def get_last_event(self) -> dict[str, Any] | None:
        with self._lock:
            return self.state.last_event

    def get_windows_list(self) -> dict[str, Any]:
        wins = [w.to_dict() for w in list_candidate_windows()]
        with self._lock:
            mons = list(self._monitors_cache)
        return {"windows": wins, "monitors": mons}

    def get_last_polished(self) -> dict[str, Any] | None:
        with self._lock:
            return self._last_polished

    def get_last_draft_route(self) -> dict[str, Any] | None:
        with self._lock:
            return self._last_draft_route

    def _build_draft_route(self, title_hint: str = "", desc_hint: str = "") -> dict[str, Any] | None:
        with self._lock:
            evs = list(self._run_events)
            vpath = self.cfg.video_path
        if not any(e.get("status") == "tracking" for e in evs):
            return None
        default_title = (
            vpath.stem if vpath is not None else time.strftime("黑水基地跑图路线 %m-%d %H:%M", time.localtime())
        )
        title = title_hint.strip() or default_title
        draft = self.optimizer.build_saved_route_doc(
            evs,
            title=title,
            description=desc_hint,
            source_label=f"video:{vpath.name}" if vpath is not None else "live",
        )
        if not draft["description"]:
            st = draft["stats"]
            floors_str = " / ".join(f"{f}F" for f in st.get("floors", [])) or "1F"
            draft["description"] = f"{floors_str} 路线"
        with self._lock:
            self._last_draft_route = draft
        return draft

    def apply_control(self, action: str, payload: dict[str, Any]) -> dict[str, Any]:
        finish_reason: str | None = None
        with self._lock:
            if action in ("start", "start_run"):
                is_new_run = (action == "start_run") or (not self.state.run_active) or self.state.run_finished
                if is_new_run:
                    self._reset_session_flag = True
                    self._rewind_video_flag = True
                    self._run_events.clear()
                    self._last_polished = None
                    self._last_draft_route = None
                    self.state.run_point_count = 0
                    self.state.run_stop_count = 0
                    self.state.run_elapsed_sec = 0.0
                    self.state.run_finished = False
                self.state.running = True
                self.state.run_active = True
                self.state.capture_state = "starting"
                self.state.capture_message = "正在记录本局路线..."
            elif action == "pause":
                self.state.running = False
                self.state.capture_state = "paused"
                self.state.capture_message = "已暂停（当前路线进度已保留）"
            elif action in ("stop", "finish_run"):
                self.state.running = False
                self.state.run_active = False
                self.state.run_finished = True
                self.state.capture_state = "finished"
                self.state.capture_message = "本局记录已结束，可保存为可回顾路线"
                finish_reason = "user_stop"
            elif action == "discard_run":
                self.state.running = False
                self.state.run_active = False
                self.state.run_finished = False
                self._run_events.clear()
                self._last_polished = None
                self._last_draft_route = None
                self.state.run_point_count = 0
                self.state.run_stop_count = 0
                self.state.run_elapsed_sec = 0.0
                self._reset_session_flag = True
                self._rewind_video_flag = True
                self.state.capture_state = "idle"
                self.state.capture_message = "已清空本次路线，待机中"
            elif action == "select_window":
                target = str(payload.get("target", "auto"))
                self.state.target = target
                self._recalibrate_flag = True
                self._reset_session_flag = True
            elif action == "recalibrate":
                self._recalibrate_flag = True
            elif action == "relocalize":
                self._relocalize_flag = True
            elif action == "set_fps":
                fps = float(payload.get("fps", 12.0))
                self.state.fps = float(max(4.0, min(20.0, fps)))
            elif action == "set_preview":
                self.state.preview_enabled = bool(payload.get("enabled", False))
                if not self.state.preview_enabled:
                    self.state.last_preview_jpeg = None
            elif action == "set_topmost":
                enabled = bool(payload.get("enabled", False))
                self.state.always_on_top = enabled
                cb = self._topmost_callback
                if cb is not None:
                    try:
                        cb(enabled)
                    except Exception:
                        pass
            elif action == "set_mini_mode":
                enabled = bool(payload.get("enabled", False))
                w_req = int(payload.get("width", 420))
                h_req = int(payload.get("height", 420))
                self.state.mini_mode = enabled
                if enabled:
                    self.state.always_on_top = True
                mcb = self._mini_mode_callback
                if mcb is not None:
                    try:
                        mcb(enabled, w_req, h_req)
                    except Exception:
                        pass
            elif action == "new_session":
                self._reset_session_flag = True
                self._run_events.clear()
                self._last_polished = None
                self._last_draft_route = None
        status = self.get_status_dict()
        if finish_reason is not None:
            draft = self._build_draft_route()
            self._broadcast_json(
                {
                    "type": "run_finished",
                    "reason": finish_reason,
                    "draftRoute": draft,
                    "status": status,
                }
            )
            return {**status, "draftRoute": draft}
        self._broadcast_json({"type": "status", "status": status})
        return status

    def _broadcast_json(self, msg: dict[str, Any]) -> None:
        if self._loop is None or not self._clients:
            return
        text = json.dumps(msg, ensure_ascii=False)

        async def _send_all() -> None:
            dead: list[web.WebSocketResponse] = []
            for ws in list(self._clients):
                if ws.closed:
                    dead.append(ws)
                    continue
                try:
                    await ws.send_str(text)
                except Exception:
                    dead.append(ws)
            for ws in dead:
                self._clients.discard(ws)

        try:
            asyncio.run_coroutine_threadsafe(_send_all(), self._loop)
        except Exception:
            pass

    def _reset_tracker_locked(self) -> str:
        sid = self._new_session_id()
        self.tracker = PoseTracker(
            self.index,
            session_id=sid,
            source="replay" if self.cfg.video_path else "vision",
        )
        self.state.session_id = sid
        self.state.last_event = None
        self._init_flight_recorder(sid)
        return sid

    def _worker_loop(self) -> None:
        capturer: MinimapRoiCapturer | None = None
        video_cap: cv2.VideoCapture | None = None
        if self.cfg.video_path is not None:
            video_cap = cv2.VideoCapture(str(self.cfg.video_path))
            if not video_cap.isOpened():
                with self._lock:
                    self.state.capture_state = "capture_error"
                    self.state.capture_message = f"无法打开测试视频: {self.cfg.video_path}"
                return
        else:
            capturer = MinimapRoiCapturer()
            try:
                mons = capturer.list_monitors()
                with self._lock:
                    self._monitors_cache = mons
            except Exception:
                pass

        session_start = time.perf_counter()
        last_tick = time.perf_counter()
        last_status_push = 0.0
        last_preview_ts = 0.0
        last_polish_ts = 0.0
        ema_fps = 0.0
        video_next_t_ms = 0.0

        try:
            while not self._stop_event.is_set():
                loop_t0 = time.perf_counter()
                with self._lock:
                    running = self.state.running
                    target = self.state.target
                    target_fps = self.state.fps
                    preview_on = self.state.preview_enabled
                    do_recalib = self._recalibrate_flag
                    do_reloc = self._relocalize_flag
                    do_reset = self._reset_session_flag
                    do_rewind = self._rewind_video_flag
                    self._recalibrate_flag = False
                    self._relocalize_flag = False
                    self._reset_session_flag = False
                    self._rewind_video_flag = False

                    if do_reset:
                        self._reset_tracker_locked()
                        session_start = time.perf_counter()
                        last_polish_ts = 0.0
                        self.state.calibrated = False
                        self.state.ring_offset = (0.0, 0.0, 0.0)
                        self.state.calib_samples.clear()
                    elif do_reloc:
                        self.tracker.kf.reset()
                        self.tracker.last_sublayer = None
                        self.tracker.active_link_id = None
                        self.tracker.expected_sublayer_after_link = None
                        self.tracker.tracking_frames_since_global = 999
                    if do_recalib:
                        self.state.calibrated = False
                        self.state.ring_offset = (0.0, 0.0, 0.0)
                        self.state.calib_samples.clear()
                        self._video_locked_geom = None
                if do_rewind and video_cap is not None:
                    video_cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                    video_next_t_ms = 0.0

                period = 1.0 / max(4.0, target_fps)
                if not running:
                    if loop_t0 - last_status_push >= 0.8:
                        self._broadcast_json({"type": "status", "status": self.get_status_dict()})
                        last_status_push = loop_t0
                    time.sleep(0.08)
                    continue

                frame_bgr: np.ndarray | None = None
                geom: CircleGeom | None = None
                t_capture_ms = int(round((time.perf_counter() - session_start) * 1000.0))

                if video_cap is not None:
                    ok_v, raw_v = video_cap.read()
                    if not ok_v:
                        if self.cfg.video_loop:
                            video_cap.set(cv2.CAP_PROP_POS_FRAMES, 0)
                            video_next_t_ms = 0.0
                            with self._lock:
                                self._reset_tracker_locked()
                                self._run_events.clear()
                            session_start = time.perf_counter()
                            self._broadcast_json({"type": "status", "status": self.get_status_dict()})
                            continue
                        # Single-pass playback finished: finalize route and prompt user to save
                        with self._lock:
                            self.state.running = False
                            self.state.run_active = False
                            self.state.run_finished = True
                            self.state.capture_state = "finished"
                            self.state.capture_message = "视频播放完成，已生成路线草稿，请确认是否保存"
                        draft = self._build_draft_route()
                        self._broadcast_json(
                            {
                                "type": "run_finished",
                                "reason": "video_eof",
                                "draftRoute": draft,
                                "status": self.get_status_dict(),
                            }
                        )
                        continue
                    v_ms = float(video_cap.get(cv2.CAP_PROP_POS_MSEC))
                    if v_ms + 1e-3 < video_next_t_ms:
                        continue
                    video_next_t_ms = v_ms + period * 1000.0
                    frame_bgr = raw_v
                    manual_video_geom = bool(self.cfg.video_cx and self.cfg.video_cy and self.cfg.video_r)
                    if manual_video_geom:
                        geom = CircleGeom(self.cfg.video_cx, self.cfg.video_cy, self.cfg.video_r)
                    elif self._video_locked_geom is not None:
                        geom = self._video_locked_geom
                    else:
                        base_v = estimate_circle_from_frame(raw_v, DEFAULT_ANCHOR)
                        geom = base_v
                    t_capture_ms = int(round(v_ms))
                    with self._lock:
                        self.state.capture_state = "ok"
                        self.state.capture_message = f"离线录屏演示 ({self.cfg.video_path.name})"
                        self.state.window_title = self.cfg.video_path.name
                        self.state.client_size = (raw_v.shape[1], raw_v.shape[0])
                        if manual_video_geom:
                            self.state.calibrated = True
                else:
                    assert capturer is not None
                    cap_res = capturer.grab_minimap_roi(target)
                    if not cap_res.ok or cap_res.frame_bgr is None or cap_res.geom is None or cap_res.window is None:
                        with self._lock:
                            self.state.capture_state = cap_res.state
                            self.state.capture_message = cap_res.message
                            if cap_res.window is not None:
                                self.state.window_title = cap_res.window.title
                                self.state.client_size = (cap_res.window.client_width, cap_res.window.client_height)
                        if loop_t0 - last_status_push >= 0.5:
                            self._broadcast_json({"type": "status", "status": self.get_status_dict()})
                            last_status_push = loop_t0
                        time.sleep(0.25)
                        continue

                    frame_bgr = cap_res.frame_bgr
                    geom = cap_res.geom
                    win = cap_res.window
                    ckey = (win.hwnd, win.client_width, win.client_height)
                    if ckey != self._last_client_key:
                        self._last_client_key = ckey
                        with self._lock:
                            self.state.calibrated = False
                            self.state.ring_offset = (0.0, 0.0, 0.0)
                            self.state.calib_samples.clear()
                    with self._lock:
                        self.state.capture_state = "ok"
                        self.state.capture_message = "画面采集正常"
                        self.state.window_title = win.title
                        self.state.client_size = (win.client_width, win.client_height)
                        dx, dy, dr = self.state.ring_offset
                        geom = CircleGeom(geom.cx + dx, geom.cy + dy, max(30.0, geom.r_outer + dr))

                # Vision pipeline
                proc_t0 = time.perf_counter()
                presence = detect_minimap_presence(frame_bgr, geom)
                feats: MinimapFeatures | None = None

                if presence.present:
                    # One-time subpixel outer-ring lock per window/video size (averages 3 clean fits)
                    need_cal = False
                    with self._lock:
                        need_cal = not self.state.calibrated
                    if need_cal:
                        refined, fit_err, inliers = fit_outer_ring(frame_bgr, geom)
                        if inliers >= 24 and fit_err <= 1.1:
                            with self._lock:
                                if video_cap is not None:
                                    self.state.calib_samples.append((refined.cx, refined.cy, refined.r_outer))
                                    self.state.ring_err_px = fit_err
                                    if len(self.state.calib_samples) >= 3:
                                        arr = np.asarray(self.state.calib_samples, dtype=np.float64)
                                        med = np.median(arr, axis=0)
                                        self._video_locked_geom = CircleGeom(float(med[0]), float(med[1]), float(med[2]))
                                        self.state.calibrated = True
                                else:
                                    cur_dx, cur_dy, cur_dr = self.state.ring_offset
                                    ndx = cur_dx + (refined.cx - geom.cx)
                                    ndy = cur_dy + (refined.cy - geom.cy)
                                    ndr = cur_dr + (refined.r_outer - geom.r_outer)
                                    self.state.calib_samples.append((ndx, ndy, ndr))
                                    self.state.ring_err_px = fit_err
                                    if len(self.state.calib_samples) >= 3:
                                        arr = np.asarray(self.state.calib_samples, dtype=np.float64)
                                        med = np.median(arr, axis=0)
                                        self.state.ring_offset = (float(med[0]), float(med[1]), float(med[2]))
                                        self.state.calibrated = True
                            geom = refined

                    feats = extract_minimap_features(frame_bgr, geom, include_headings=True)

                ev, cand = self.tracker.step(t_capture_ms, presence, feats, ppu=geom.ppu)
                latency_ms = (time.perf_counter() - proc_t0) * 1000.0

                now = time.perf_counter()
                dt_frame = max(1e-3, now - last_tick)
                last_tick = now
                inst_fps = 1.0 / dt_frame
                ema_fps = inst_fps if ema_fps == 0.0 else (0.8 * ema_fps + 0.2 * inst_fps)

                preview_bytes: bytes | None = None
                if preview_on and feats is not None and (now - last_preview_ts >= 0.45):
                    preview_bytes = _render_minimap_preview_jpeg(self.index, feats, cand, ev)
                    last_preview_ts = now

                with self._lock:
                    self.state.last_latency_ms = latency_ms
                    self.state.effective_fps = ema_fps
                    self.state.last_sym_chamfer = None if cand is None else cand.sym_chamfer
                    self.state.last_event = ev
                    self._run_events.append(ev)
                    if ev["status"] == "tracking":
                        self.state.run_point_count += 1
                    self.state.run_elapsed_sec = t_capture_ms / 1000.0
                    if preview_bytes is not None:
                        self.state.last_preview_jpeg = preview_bytes
                    elif not presence.present and preview_on:
                        self.state.last_preview_jpeg = None

                self._record_telemetry(now, ev, presence, feats, cand, latency_ms)

                self._broadcast_json(
                    {
                        "type": "pose",
                        "event": ev,
                        "status": self.get_status_dict(),
                    }
                )
                last_status_push = now

                # Periodically polish ONLY the settled history (>5s ago, or >14u away if stationary)
                if now - last_polish_ts >= 1.5:
                    with self._lock:
                        ev_snap = list(self._run_events)
                        sid_snap = self.state.session_id
                    if len(ev_snap) >= 8:
                        polished = self.optimizer.optimize_events(
                            ev_snap,
                            mode="rolling",
                            settle_sec=5.0,
                            settle_dist=14.0,
                        )
                        polished["sessionId"] = sid_snap
                        with self._lock:
                            self._last_polished = polished
                            self.state.run_stop_count = len(polished["stops"])
                        self._broadcast_json({"type": "trail_polished", "polished": polished})
                    last_polish_ts = now

                elapsed = time.perf_counter() - loop_t0
                sleep_s = period - elapsed
                if sleep_s > 0.002:
                    time.sleep(sleep_s)
        finally:
            if capturer is not None:
                capturer.close()
            if video_cap is not None:
                video_cap.release()


def create_app(engine: LiveLocalizationEngine, dist_dir: Path) -> web.Application:
    app = web.Application()

    async def on_startup(_app: web.Application) -> None:
        engine.start(asyncio.get_running_loop())

    async def on_cleanup(_app: web.Application) -> None:
        engine.stop()

    app.on_startup.append(on_startup)
    app.on_cleanup.append(on_cleanup)

    async def handle_ws(request: web.Request) -> web.WebSocketResponse:
        ws = web.WebSocketResponse(heartbeat=20.0)
        await ws.prepare(request)
        engine.register_ws(ws)
        try:
            await ws.send_str(
                json.dumps(
                    {
                        "type": "hello",
                        "status": engine.get_status_dict(),
                        "lastEvent": engine.get_last_event(),
                        "polished": engine.get_last_polished(),
                        "draftRoute": engine.get_last_draft_route(),
                    },
                    ensure_ascii=False,
                )
            )
            async for msg in ws:
                if msg.type == WSMsgType.TEXT:
                    try:
                        data = json.loads(msg.data)
                        action = str(data.get("action", ""))
                        if action:
                            engine.apply_control(action, data)
                    except Exception:
                        pass
                elif msg.type == WSMsgType.ERROR:
                    break
        finally:
            engine.unregister_ws(ws)
        return ws

    async def handle_status(_request: web.Request) -> web.Response:
        return web.json_response(engine.get_status_dict())

    async def handle_windows(_request: web.Request) -> web.Response:
        return web.json_response(engine.get_windows_list())

    async def handle_control(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "invalid json"}, status=400)
        action = str(body.get("action", ""))
        if not action:
            return web.json_response({"error": "missing action"}, status=400)
        st = engine.apply_control(action, body)
        return web.json_response(st)

    async def handle_preview(_request: web.Request) -> web.Response:
        jpg = engine.get_preview_jpeg()
        if not jpg:
            return web.Response(status=204)
        return web.Response(
            body=jpg,
            content_type="image/jpeg",
            headers={"Cache-Control": "no-store, max-age=0"},
        )

    async def handle_index(_request: web.Request) -> web.StreamResponse:
        index_html = dist_dir / "index.html"
        if not index_html.exists():
            return web.Response(
                text="Frontend dist not built yet. Run: pnpm.cmd --filter @blackwater/web build",
                status=503,
            )
        return web.FileResponse(index_html, headers={"Cache-Control": "no-cache"})

    def _route_dirs() -> list[Path]:
        dirs = [ROUTES_PUBLIC_DIR]
        if not IS_FROZEN:
            dist_routes = dist_dir / "routes"
            if dist_dir.exists() and dist_routes != ROUTES_PUBLIC_DIR:
                dirs.append(dist_routes)
        return dirs

    def _safe_route_id(raw_id: str) -> str:
        clean = re.sub(r"[^a-zA-Z0-9_-]", "", raw_id)[:64]
        return clean or f"route-{int(time.time())}"

    def _rebuild_routes_index(base_dir: Path) -> list[dict[str, Any]]:
        base_dir.mkdir(parents=True, exist_ok=True)
        items: list[dict[str, Any]] = []
        for f in sorted(base_dir.glob("*.json"), key=lambda p: p.stat().st_mtime, reverse=True):
            if f.name == "index.json":
                continue
            try:
                doc = json.loads(f.read_text(encoding="utf-8"))
                items.append(
                    {
                        "id": doc.get("id", f.stem),
                        "title": doc.get("title", f.stem),
                        "description": doc.get("description", ""),
                        "source": doc.get("source", "live"),
                        "createdAt": doc.get("createdAt", ""),
                        "stats": doc.get("stats", {}),
                    }
                )
            except Exception:
                continue
        (base_dir / "index.json").write_text(
            json.dumps({"schemaVersion": "1.0.0", "routes": items}, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )
        return items

    async def handle_list_routes(_request: web.Request) -> web.Response:
        items = _rebuild_routes_index(ROUTES_PUBLIC_DIR)
        return web.json_response({"routes": items})

    async def handle_get_route(request: web.Request) -> web.Response:
        rid = _safe_route_id(request.match_info["route_id"])
        p = ROUTES_PUBLIC_DIR / f"{rid}.json"
        if not p.exists():
            return web.json_response({"error": "route_not_found"}, status=404)
        return web.json_response(json.loads(p.read_text(encoding="utf-8")))

    async def handle_save_route(request: web.Request) -> web.Response:
        try:
            body = await request.json()
        except Exception:
            return web.json_response({"error": "invalid json"}, status=400)
        route_doc = body.get("route")
        title = str(body.get("title", "")).strip()
        description = str(body.get("description", "")).strip()
        if route_doc is None:
            route_doc = engine.get_last_draft_route() or engine._build_draft_route(title, description)
        if not route_doc:
            return web.json_response({"error": "no_route_data"}, status=400)
        rid = _safe_route_id(str(body.get("id") or route_doc.get("id") or f"route-{int(time.time())}"))
        route_doc = dict(route_doc)
        route_doc["id"] = rid
        if title:
            route_doc["title"] = title
        if description or "description" not in route_doc:
            route_doc["description"] = description
        payload_text = json.dumps(route_doc, ensure_ascii=False, indent=2) + "\n"
        for d in _route_dirs():
            d.mkdir(parents=True, exist_ok=True)
            (d / f"{rid}.json").write_text(payload_text, encoding="utf-8")
            _rebuild_routes_index(d)
        return web.json_response({"ok": True, "route": route_doc})

    async def handle_delete_route(request: web.Request) -> web.Response:
        rid = _safe_route_id(request.match_info["route_id"])
        deleted = False
        for d in _route_dirs():
            p = d / f"{rid}.json"
            if p.exists():
                p.unlink()
                deleted = True
            if d.exists():
                _rebuild_routes_index(d)
        return web.json_response({"ok": deleted, "id": rid})

    app.router.add_get("/ws", handle_ws)
    app.router.add_get("/api/status", handle_status)
    app.router.add_get("/api/windows", handle_windows)
    app.router.add_post("/api/control", handle_control)
    app.router.add_get("/api/debug-roi.jpg", handle_preview)
    app.router.add_get("/api/routes", handle_list_routes)
    app.router.add_get("/api/routes/{route_id}", handle_get_route)
    app.router.add_post("/api/routes", handle_save_route)
    app.router.add_delete("/api/routes/{route_id}", handle_delete_route)
    app.router.add_get("/", handle_index)
    if dist_dir.exists():
        app.router.add_static("/", dist_dir, show_index=False)
    return app


def _launch_chromium_app_window(url: str, width: int, height: int) -> bool:
    """Fallback standalone app-mode window via Edge/Chrome --app (no tabs/address bar)."""
    candidates = [
        Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Microsoft" / "Edge" / "Application" / "msedge.exe",
        Path(os.environ.get("ProgramFiles", r"C:\Program Files")) / "Google" / "Chrome" / "Application" / "chrome.exe",
        Path(os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")) / "Google" / "Chrome" / "Application" / "chrome.exe",
    ]
    profile_dir = Path(tempfile.gettempdir()) / "blackwater-tactical-map-app"
    for exe in candidates:
        if exe.exists():
            try:
                subprocess.Popen(
                    [
                        str(exe),
                        f"--app={url}",
                        f"--window-size={width},{height}",
                        f"--user-data-dir={profile_dir}",
                        "--no-first-run",
                        "--disable-features=msEdgeSidebarV2",
                    ],
                    stdout=subprocess.DEVNULL,
                    stderr=subprocess.DEVNULL,
                )
                return True
            except Exception:
                continue
    return False


def _run_aiohttp_in_background(app: web.Application, host: str, port: int) -> tuple[asyncio.AbstractEventLoop, threading.Thread, threading.Event]:
    """Start aiohttp server in a dedicated daemon thread so pywebview can own the main GUI thread."""
    ready = threading.Event()
    holder: dict[str, Any] = {}

    def _runner() -> None:
        loop = asyncio.new_event_loop()
        asyncio.set_event_loop(loop)
        holder["loop"] = loop

        async def _serve() -> None:
            runner = web.AppRunner(app)
            await runner.setup()
            site = web.TCPSite(runner, host, port)
            await site.start()
            holder["runner"] = runner
            ready.set()

        loop.run_until_complete(_serve())
        try:
            loop.run_forever()
        finally:
            runner = holder.get("runner")
            if runner is not None:
                loop.run_until_complete(runner.cleanup())
            loop.close()

    t = threading.Thread(target=_runner, name="blackwater-http", daemon=True)
    t.start()
    ready.wait(timeout=10.0)
    return holder["loop"], t, ready


def main() -> None:
    if sys.stdout is None:
        sys.stdout = open(os.devnull, "w", encoding="utf-8")
    if sys.stderr is None:
        sys.stderr = open(os.devnull, "w", encoding="utf-8")
    ensure_dpi_awareness()
    parser = argparse.ArgumentParser(description="Blackwater local real-time tactical map server")
    parser.add_argument("--port", type=int, default=17420)
    parser.add_argument("--map-version", default="v1.0.0")
    parser.add_argument("--fps", type=float, default=12.0)
    parser.add_argument("--target", default="auto", help="'auto', window hwnd, or 'monitor:1'")
    parser.add_argument("--paused", action="store_true", help="(Default) Start paused until user clicks Start in UI")
    parser.add_argument("--autostart", action="store_true", help="Start tracking immediately on launch without waiting for Start click")
    parser.add_argument(
        "--window-mode",
        choices=("app", "browser", "none"),
        default="app" if IS_FROZEN else "none",
        help="'app' opens a standalone chromeless WebView2 window; 'browser' opens default tab; 'none' server only",
    )
    parser.add_argument("--width", type=int, default=1160)
    parser.add_argument("--height", type=int, default=760)
    parser.add_argument("--mini", action="store_true", help="Start directly in compact mini radar window (420x420 on-top)")
    parser.add_argument("--on-top", action="store_true", help="Keep standalone app window always on top")
    parser.add_argument("--open-browser", action="store_true", help="Legacy alias for --window-mode browser")
    parser.add_argument("--dist-dir", type=Path, default=WEB_DIST_DIR)
    parser.add_argument("--dev-url", default=None, help="Optional Vite dev server URL for instant HMR (e.g. http://127.0.0.1:5173/)")
    parser.add_argument("--log-dir", type=Path, default=None, help="Optional local telemetry & minimap-ROI-only snapshot log directory")
    # Optional offline demo video replay over live WebSocket
    parser.add_argument("--video", type=Path, default=None, help="Play a local video file once over live WebSocket when started")
    parser.add_argument("--loop", action="store_true", help="Loop --video playback continuously instead of stopping once at EOF")
    parser.add_argument("--video-cx", type=float, default=None)
    parser.add_argument("--video-cy", type=float, default=None)
    parser.add_argument("--video-r", type=float, default=None)
    args = parser.parse_args()

    window_mode = args.window_mode
    if args.open_browser and window_mode == "none":
        window_mode = "browser"

    cfg = LiveConfig(
        target=args.target,
        fps=args.fps,
        running=bool(args.autostart and not args.paused),
        preview_enabled=False,
        video_path=args.video,
        video_loop=bool(args.loop),
        video_cx=args.video_cx,
        video_cy=args.video_cy,
        video_r=args.video_r,
        log_dir=args.log_dir,
    )
    _seed_frozen_routes(args.dist_dir)
    port = _pick_available_port(args.port) if IS_FROZEN else args.port
    engine = LiveLocalizationEngine(map_version=args.map_version, cfg=cfg)
    app = create_app(engine, args.dist_dir)

    url = f"http://127.0.0.1:{port}/"
    ui_url = args.dev_url or url
    print("============================================================", flush=True)
    print("  黑水基地 3D 战术地图 · 阶段二本地实时视觉定位引擎", flush=True)
    print(f"  后端接口: {url} | 界面入口: {ui_url} (模式: {window_mode})", flush=True)
    print("  安全模式: 纯外部只读 · 仅内存裁剪右上角小地图 ROI · 仅本机 127.0.0.1", flush=True)
    print("  游戏提示: 请将《绝区零》设为「无边框全屏」或「窗口模式」", flush=True)
    print("============================================================", flush=True)

    if window_mode == "app":
        try:
            import webview  # type: ignore

            init_mini = bool(args.mini)
            init_topmost = bool(args.on_top or init_mini)
            init_w = 420 if init_mini else args.width
            init_h = 420 if init_mini else args.height
            saved_full_size = [args.width, args.height]
            saved_full_topmost = [bool(args.on_top)]

            loop, http_thread, _ = _run_aiohttp_in_background(app, "127.0.0.1", port)
            win = webview.create_window(
                title="黑水基地 · 3D 实时战术地图",
                url=ui_url,
                width=init_w,
                height=init_h,
                min_size=(280, 280),
                resizable=True,
                on_top=init_topmost,
                background_color="#171717",
            )

            def _set_topmost(flag: bool) -> None:
                if win is not None:
                    win.on_top = bool(flag)

            def _set_mini_mode(enabled: bool, mini_w: int, mini_h: int) -> None:
                if win is None:
                    return
                if enabled:
                    try:
                        if win.width >= 600 and win.height >= 460:
                            saved_full_size[0] = int(win.width)
                            saved_full_size[1] = int(win.height)
                    except Exception:
                        pass
                    saved_full_topmost[0] = bool(win.on_top)
                    win.resize(max(280, mini_w), max(280, mini_h))
                    win.on_top = True
                else:
                    win.resize(max(720, saved_full_size[0]), max(500, saved_full_size[1]))
                    win.on_top = saved_full_topmost[0]
                    with engine._lock:
                        engine.state.always_on_top = saved_full_topmost[0]

            engine.set_desktop_window_hooks(
                _set_topmost,
                _set_mini_mode,
                initial_topmost=init_topmost,
                initial_mini=init_mini,
            )
            try:
                webview.start(gui="edgechromium")
            finally:
                engine.stop()
                loop.call_soon_threadsafe(loop.stop)
                http_thread.join(timeout=2.5)
            return
        except Exception as exc:
            print(f"[warn] WebView2 独立窗口初始化失败 ({exc})，自动回退到 Edge/Chrome 无框应用窗口...", flush=True)
            threading.Timer(0.8, lambda: _launch_chromium_app_window(ui_url, args.width, args.height)).start()
            web.run_app(app, host="127.0.0.1", port=port, print=None)
            return

    if window_mode == "browser":
        threading.Timer(0.8, lambda: webbrowser.open(ui_url)).start()

    web.run_app(app, host="127.0.0.1", port=port, print=None)


if __name__ == "__main__":
    main()
