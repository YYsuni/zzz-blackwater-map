"""Pure external visual read-only Windows client-area minimap ROI capturer.

Strict safety & privacy guarantees:
- NEVER opens game process handles, NEVER reads/writes process memory, NEVER injects DLLs.
- NEVER captures or reads the bottom-right UID region: computes the top-right minimap ROI
  directly from Win32 GetClientRect + ClientToScreen and grabs ONLY that small patch in RAM.
- Enables Per-Monitor DPI Awareness V2 so Windows display scaling (125%/150%/200%) yields
  exact physical client pixels matching mss screen coordinates.
"""

from __future__ import annotations

import ctypes
import math
from dataclasses import dataclass
from typing import Any

import cv2
import mss
import numpy as np
import win32gui

from calibration import DEFAULT_ANCHOR, CircleGeom, MinimapAnchorConfig, estimate_circle_from_client

GAME_TITLE_KEYWORDS = (
    "绝区零",
    "zenlesszonezero",
    "zenless zone zero",
)

_DPI_INITIALIZED = False


def ensure_dpi_awareness() -> None:
    """Enable Per-Monitor DPI Awareness V2 once per process for exact physical pixel coordinates."""
    global _DPI_INITIALIZED
    if _DPI_INITIALIZED:
        return
    _DPI_INITIALIZED = True
    try:
        # DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = (HANDLE)-4
        ctypes.windll.user32.SetProcessDpiAwarenessContext(ctypes.c_void_p(-4))
        return
    except Exception:
        pass
    try:
        # Fallback: PROCESS_PER_MONITOR_DPI_AWARE = 2
        ctypes.windll.shcore.SetProcessDpiAwareness(2)
    except Exception:
        pass


@dataclass(frozen=True)
class WindowInfo:
    hwnd: int
    title: str
    client_left: int
    client_top: int
    client_width: int
    client_height: int
    is_game: bool

    def to_dict(self) -> dict[str, Any]:
        return {
            "hwnd": self.hwnd,
            "title": self.title,
            "clientWidth": self.client_width,
            "clientHeight": self.client_height,
            "isGame": self.is_game,
        }


@dataclass(frozen=True)
class RoiCaptureResult:
    ok: bool
    state: str  # ok | window_not_found | window_minimized | window_too_small | out_of_bounds | black_frame | capture_error
    message: str
    frame_bgr: np.ndarray | None = None
    geom: CircleGeom | None = None
    window: WindowInfo | None = None


def _is_game_title(title: str) -> bool:
    low = title.strip().lower()
    if not low:
        return False
    # Avoid matching our own map browser tab or folder names that happen to include "绝区零"
    if "黑水基地" in title or "战术地图" in title or "blackwater" in low:
        return False
    return any(k in low for k in GAME_TITLE_KEYWORDS)


def get_window_info(hwnd: int) -> WindowInfo | None:
    """Query read-only Win32 client rect & title for a single window handle."""
    ensure_dpi_awareness()
    if not hwnd or not win32gui.IsWindow(hwnd) or not win32gui.IsWindowVisible(hwnd):
        return None
    if win32gui.IsIconic(hwnd):
        return None
    title = win32gui.GetWindowText(hwnd) or ""
    try:
        l, t, r, b = win32gui.GetClientRect(hwnd)
        w, h = r - l, b - t
        if w < 320 or h < 200:
            return None
        left, top = win32gui.ClientToScreen(hwnd, (0, 0))
    except Exception:
        return None
    return WindowInfo(
        hwnd=int(hwnd),
        title=title,
        client_left=int(left),
        client_top=int(top),
        client_width=int(w),
        client_height=int(h),
        is_game=_is_game_title(title),
    )


def list_candidate_windows(min_width: int = 640, min_height: int = 360) -> list[WindowInfo]:
    """Enumerate visible top-level windows large enough to hold a game/video client area."""
    ensure_dpi_awareness()
    found: list[WindowInfo] = []

    def _enum_cb(hwnd: int, _extra: Any) -> bool:
        info = get_window_info(hwnd)
        if info is not None and info.title.strip() and info.client_width >= min_width and info.client_height >= min_height:
            found.append(info)
        return True

    try:
        win32gui.EnumWindows(_enum_cb, None)
    except Exception:
        pass

    # Rank game windows first, then larger client areas
    found.sort(key=lambda w: (0 if w.is_game else 1, -(w.client_width * w.client_height)))
    return found


def find_game_window() -> WindowInfo | None:
    """Locate the active Zenless Zone Zero window automatically."""
    for win in list_candidate_windows():
        if win.is_game:
            return win
    return None


class MinimapRoiCapturer:
    """Thread-affine mss capturer that grabs ONLY the top-right minimap ROI from RAM."""

    def __init__(self, anchor: MinimapAnchorConfig = DEFAULT_ANCHOR):
        ensure_dpi_awareness()
        self.anchor = anchor
        self._sct: mss.mss | None = None

    def _ensure_sct(self) -> mss.mss:
        if self._sct is None:
            self._sct = mss.mss()
        return self._sct

    def close(self) -> None:
        if self._sct is not None:
            try:
                self._sct.close()
            except Exception:
                pass
            self._sct = None

    def list_monitors(self) -> list[dict[str, Any]]:
        sct = self._ensure_sct()
        out = []
        for idx, mon in enumerate(sct.monitors[1:], start=1):
            out.append(
                {
                    "id": f"monitor:{idx}",
                    "label": f"显示器 {idx} ({mon['width']}×{mon['height']})",
                    "width": int(mon["width"]),
                    "height": int(mon["height"]),
                }
            )
        return out

    def grab_minimap_roi(self, target: str | int = "auto") -> RoiCaptureResult:
        """Grab ONLY the top-right minimap bounding box (+ 6 o'clock M badge) in memory."""
        sct = self._ensure_sct()

        win_info: WindowInfo | None = None
        if isinstance(target, str) and target.startswith("monitor:"):
            try:
                mon_idx = int(target.split(":", 1)[1])
                mon = sct.monitors[mon_idx]
            except Exception:
                return RoiCaptureResult(False, "window_not_found", f"未找到指定显示器: {target}")
            win_info = WindowInfo(
                hwnd=-mon_idx,
                title=f"显示器 {mon_idx}",
                client_left=int(mon["left"]),
                client_top=int(mon["top"]),
                client_width=int(mon["width"]),
                client_height=int(mon["height"]),
                is_game=False,
            )
        elif target == "auto" or target == "" or target is None:
            win_info = find_game_window()
            if win_info is None:
                return RoiCaptureResult(
                    False,
                    "window_not_found",
                    "未检测到《绝区零》窗口（请启动游戏并保持无边框全屏或窗口模式）",
                )
        else:
            try:
                hwnd = int(target)
            except Exception:
                return RoiCaptureResult(False, "window_not_found", f"无效的窗口句柄: {target}")
            if not win32gui.IsWindow(hwnd):
                return RoiCaptureResult(False, "window_not_found", "目标窗口已关闭")
            if win32gui.IsIconic(hwnd):
                return RoiCaptureResult(False, "window_minimized", "目标窗口已最小化，暂停抓帧")
            win_info = get_window_info(hwnd)
            if win_info is None:
                return RoiCaptureResult(False, "window_too_small", "目标窗口尺寸过小或不可见")

        cw, ch = win_info.client_width, win_info.client_height
        if cw < 640 or ch < 360:
            return RoiCaptureResult(False, "window_too_small", f"客户区过小 ({cw}×{ch})", window=win_info)

        # Estimate minimap circle in client coordinates (right-edge anchored by H)
        client_geom = estimate_circle_from_client(cw, ch, self.anchor)
        r = client_geom.r_outer

        # Minimal ROI enclosing outer bezel + left crescent + 6 o'clock 'M' badge (never approaches bottom-right UID)
        rx1 = max(0, int(math.floor(client_geom.cx - r * 1.32)))
        ry1 = max(0, int(math.floor(client_geom.cy - r * 1.28)))
        rx2 = min(cw, int(math.ceil(client_geom.cx + r * 1.28)))
        ry2 = min(ch, int(math.ceil(client_geom.cy + r * 1.66)))

        roi_w = rx2 - rx1
        roi_h = ry2 - ry1
        if roi_w < 80 or roi_h < 80:
            return RoiCaptureResult(False, "out_of_bounds", "小地图区域超出客户区范围", window=win_info)

        monitor_box = {
            "left": win_info.client_left + rx1,
            "top": win_info.client_top + ry1,
            "width": roi_w,
            "height": roi_h,
        }
        try:
            raw = sct.grab(monitor_box)
        except Exception as exc:
            return RoiCaptureResult(False, "capture_error", f"截屏失败: {exc}", window=win_info)

        bgra = np.asarray(raw, dtype=np.uint8)
        bgr = cv2.cvtColor(bgra, cv2.COLOR_BGRA2BGR)

        # Detect exclusive-fullscreen / protected black capture cleanly
        if float(bgr.mean()) < 1.5 and int(bgr.max()) < 6:
            return RoiCaptureResult(
                False,
                "black_frame",
                "画面全黑：请将《绝区零》切换为「无边框全屏」或「窗口模式」",
                window=win_info,
            )

        local_geom = CircleGeom(
            cx=client_geom.cx - rx1,
            cy=client_geom.cy - ry1,
            r_outer=r,
        )

        # Canonicalize high-DPI (1440p / 4K) ROIs down to r_outer ~= 100px so all morphological
        # thresholds and latency (~7ms/frame) stay identical from 1080p through 4K (3840x2160).
        if r > 112.0:
            scale = 100.0 / r
            new_w = max(80, int(round(bgr.shape[1] * scale)))
            new_h = max(80, int(round(bgr.shape[0] * scale)))
            sx = new_w / float(bgr.shape[1])
            sy = new_h / float(bgr.shape[0])
            bgr = cv2.resize(bgr, (new_w, new_h), interpolation=cv2.INTER_AREA)
            local_geom = CircleGeom(
                cx=local_geom.cx * sx,
                cy=local_geom.cy * sy,
                r_outer=r * 0.5 * (sx + sy),
            )

        return RoiCaptureResult(
            ok=True,
            state="ok",
            message="ok",
            frame_bgr=bgr,
            geom=local_geom,
            window=win_info,
        )
