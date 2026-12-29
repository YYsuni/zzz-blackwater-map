"""Minimap geometry normalization, outer-ring subpixel fitting, and presence detection.

All anchor parameters are normalized against the game *client area* (W x H, stripped of
Windows title bar and borders via GetClientRect + ClientToScreen in the Rust desktop app),
anchored to the right edge in units of client height H so 16:9 / 16:10 / 21:9 share the
exact same formula.
"""

from __future__ import annotations

from dataclasses import dataclass

import cv2
import numpy as np


@dataclass(frozen=True)
class MinimapAnchorConfig:
    # Measured from 2000x1125 client screenshot via iterative Kasa outer-ring fit (err 0.42 px)
    right_margin_over_h: float = 0.26872
    center_y_over_h: float = 0.28044
    outer_radius_over_h: float = 0.08945
    # Ratio of inner visible map radius to outer bezel ring peak radius
    inner_radius_ratio: float = 0.94
    # Resolution-independent map scale: game_pixels_per_map_unit = ppu_over_outer_r * r_outer
    # Calibrated across 1F full-window screenshot (0.0252) and MKV walk clip (0.0250..0.0256)
    ppu_over_outer_r: float = 0.0254
    # Normalized offset of the 6 o'clock 'M' key badge center below minimap center
    # Measured empirically across WEBP (0.023, 1.378) and MKV (0.026, 1.372)
    m_badge_dx_over_r: float = 0.025
    m_badge_dy_over_r: float = 1.374
    m_badge_radius_over_r: float = 0.21


DEFAULT_ANCHOR = MinimapAnchorConfig()


@dataclass(frozen=True)
class CircleGeom:
    cx: float
    cy: float
    r_outer: float

    @property
    def r_inner(self) -> float:
        return self.r_outer * DEFAULT_ANCHOR.inner_radius_ratio

    @property
    def ppu(self) -> float:
        return self.r_outer * DEFAULT_ANCHOR.ppu_over_outer_r


@dataclass(frozen=True)
class PresenceResult:
    present: bool
    score: float
    arrow_area: int
    ring_fit_err: float
    m_badge_score: float


def estimate_circle_from_client(
    client_width: int,
    client_height: int,
    anchor: MinimapAnchorConfig = DEFAULT_ANCHOR,
) -> CircleGeom:
    """Project normalized anchor parameters onto a client frame of size W x H.

    Unity CanvasScaler uses height H for >=16:9 (16:9 / 21:9), and scales by width
    (ref_h = W * 9/16) for narrower aspect ratios such as 16:10 (e.g. 1920x1200, 1152x720).
    """
    h = float(client_height)
    w = float(client_width)
    ref_h = min(h, w * 9.0 / 16.0)
    # In narrower-than-16:9 layouts, the top-right HUD shifts slightly down proportionally to extra vertical space
    extra_y = max(0.0, h - ref_h) * 0.10
    return CircleGeom(
        cx=w - anchor.right_margin_over_h * ref_h,
        cy=anchor.center_y_over_h * ref_h + extra_y,
        r_outer=anchor.outer_radius_over_h * ref_h,
    )


def detect_active_content_box(frame_bgr: np.ndarray, luma_thresh: int = 8) -> tuple[int, int, int, int]:
    """Detect non-black active content rectangle (x0, y0, x1, y1) for pillarboxed/letterboxed videos.

    Ignores isolated bright corner watermarks by requiring >= 15% of a column/row to be non-black.
    """
    h, w = frame_bgr.shape[:2]
    gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
    col_frac = (gray > luma_thresh).mean(axis=0)
    row_frac = (gray > luma_thresh).mean(axis=1)
    xs = np.where(col_frac >= 0.15)[0]
    ys = np.where(row_frac >= 0.15)[0]
    if len(xs) < w // 2 or len(ys) < h // 2:
        return 0, 0, w, h
    x0, x1 = int(xs[0]), int(xs[-1]) + 1
    y0, y1 = int(ys[0]), int(ys[-1]) + 1
    # Snap tiny 1-2px margins back to full frame
    if x0 <= 2:
        x0 = 0
    if w - x1 <= 2:
        x1 = w
    if y0 <= 2:
        y0 = 0
    if h - y1 <= 2:
        y1 = h
    return x0, y0, x1, y1


def estimate_circle_from_frame(
    frame_bgr: np.ndarray,
    anchor: MinimapAnchorConfig = DEFAULT_ANCHOR,
) -> CircleGeom:
    """Estimate minimap circle from a raw video frame, automatically accounting for pillarbox black bars."""
    x0, y0, x1, y1 = detect_active_content_box(frame_bgr)
    g = estimate_circle_from_client(x1 - x0, y1 - y0, anchor)
    return CircleGeom(cx=g.cx + x0, cy=g.cy + y0, r_outer=g.r_outer)


def fit_outer_ring(
    frame_bgr: np.ndarray,
    guess: CircleGeom,
    min_inliers: int = 24,
) -> tuple[CircleGeom, float, int]:
    """Refine minimap outer circular bezel center & radius via iterative Kasa fit.

    Samples only the clean right/top/bottom arc (-95 deg .. +95 deg), skipping the
    top-right objective badge window (-80 deg .. -30 deg) and the left notched handle.
    """
    h, w = frame_bgr.shape[:2]
    gray = cv2.cvtColor(frame_bgr, cv2.COLOR_BGR2GRAY)
    r0 = guess.r_outer
    pts = []
    rs = np.linspace(r0 - r0 * 0.08, r0 + r0 * 0.16, 85, dtype=np.float32)

    for ang_deg in range(-95, 96, 2):
        if -80 <= ang_deg <= -30:
            continue
        ang = np.deg2rad(float(ang_deg))
        xs = (guess.cx + rs * np.cos(ang)).astype(np.float32)
        ys = (guess.cy + rs * np.sin(ang)).astype(np.float32)
        if xs.min() < 1 or xs.max() >= w - 1 or ys.min() < 1 or ys.max() >= h - 1:
            continue
        vals = cv2.remap(
            gray,
            xs.reshape(1, -1),
            ys.reshape(1, -1),
            interpolation=cv2.INTER_LINEAR,
        )[0]
        sub_mask = (rs >= r0 - r0 * 0.04) & (rs <= r0 + r0 * 0.10)
        # Prefer dark->bright inner-to-outer bezel transition (more robust than raw max against bright backgrounds)
        grad = np.zeros_like(vals)
        grad[1:] = vals[1:] - vals[:-1]
        # Score combines bright ridge and positive gradient, clamped so ultra-bright blue columns don't dominate
        score = np.minimum(vals, 175.0) * 0.55 + np.clip(grad, 0.0, 90.0) * 0.85
        idx = int(np.argmax(score * sub_mask))
        pts.append([float(xs[idx]), float(ys[idx])])

    if len(pts) < min_inliers:
        return guess, 99.0, len(pts)

    arr = np.asarray(pts, dtype=np.float64)
    cx, cy, r = guess.cx, guess.cy, guess.r_outer
    med_err = 99.0
    for _ in range(3):
        if len(arr) < min_inliers:
            return guess, 99.0, len(arr)
        mat_a = np.column_stack([2.0 * arr[:, 0], 2.0 * arr[:, 1], np.ones(len(arr))])
        vec_b = arr[:, 0] ** 2 + arr[:, 1] ** 2
        sol, _, _, _ = np.linalg.lstsq(mat_a, vec_b, rcond=None)
        cx, cy = float(sol[0]), float(sol[1])
        disc = sol[2] + cx * cx + cy * cy
        if disc <= 1.0:
            return guess, 99.0, len(arr)
        r = float(np.sqrt(disc))
        res = np.abs(np.hypot(arr[:, 0] - cx, arr[:, 1] - cy) - r)
        med_err = float(np.median(res))
        keep = res <= max(1.5, 2.5 * med_err)
        if int(keep.sum()) >= min_inliers:
            arr = arr[keep]

    # Reject absurd drifts relative to the anchor guess
    if abs(cx - guess.cx) > r0 * 0.25 or abs(cy - guess.cy) > r0 * 0.25 or abs(r - r0) > r0 * 0.15:
        return guess, med_err, len(arr)

    return CircleGeom(cx=cx, cy=cy, r_outer=r), med_err, len(arr)


def _measure_m_badge(frame_bgr: np.ndarray, geom: CircleGeom, anchor: MinimapAnchorConfig) -> tuple[float, bool]:
    """Return ([0, 1] confidence, in_bounds) for the dark circular 6 o'clock 'M' key badge."""
    h, w = frame_bgr.shape[:2]
    r = geom.r_outer
    br = max(8, int(round(r * anchor.m_badge_radius_over_r)))
    bx = int(round(geom.cx + r * anchor.m_badge_dx_over_r))
    by = int(round(geom.cy + r * anchor.m_badge_dy_over_r))
    x1, y1 = bx - br, by - br
    x2, y2 = bx + br, by + br
    if x1 < 0 or y1 < 0 or x2 > w or y2 > h:
        return 0.0, False

    patch = frame_bgr[y1:y2, x1:x2]
    hsv = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV)
    ph, pw = patch.shape[:2]
    yy, xx = np.ogrid[:ph, :pw]
    rr = np.hypot(xx - pw / 2.0, yy - ph / 2.0)

    inner = rr <= br * 0.85
    dark_bg = (hsv[:, :, 2] <= 72) & (hsv[:, :, 1] <= 95) & inner
    white_glyph = (hsv[:, :, 2] >= 185) & (hsv[:, :, 1] <= 60) & (rr <= br * 0.62)

    dark_ratio = float(dark_bg.sum()) / max(1.0, float(inner.sum()))
    glyph_ratio = float(white_glyph.sum()) / max(1.0, float((rr <= br * 0.60).sum()))
    # Expected M glyph fills roughly 15%..55% of inner badge disc, dark background ~40%..85%
    dark_ok = np.clip((dark_ratio - 0.25) / 0.30, 0.0, 1.0)
    glyph_ok = 1.0 if 0.10 <= glyph_ratio <= 0.60 else 0.0
    return float(0.6 * dark_ok + 0.4 * glyph_ok), True


def detect_minimap_presence(
    frame_bgr: np.ndarray,
    geom: CircleGeom,
    anchor: MinimapAnchorConfig = DEFAULT_ANCHOR,
) -> PresenceResult:
    """Fuse orange player arrow, bezel outer-ring fit, and 6 o'clock 'M' badge cues.

    Robust against elevator cutscenes, pause menus, bright combat flashes, and UI hides.
    """
    h, w = frame_bgr.shape[:2]
    r = geom.r_outer
    box = max(16, int(round(r * 0.20)))
    x1, y1 = max(0, int(round(geom.cx)) - box), max(0, int(round(geom.cy)) - box)
    x2, y2 = min(w, int(round(geom.cx)) + box), min(h, int(round(geom.cy)) + box)
    if x2 <= x1 or y2 <= y1:
        return PresenceResult(False, 0.0, 0, 99.0, 0.0)

    center_patch = frame_bgr[y1:y2, x1:x2]
    hsv = cv2.cvtColor(center_patch, cv2.COLOR_BGR2HSV)
    # Orange-yellow player arrow core (rescaled area check relative to r^2)
    orange_mask = (
        (hsv[:, :, 0] >= 10)
        & (hsv[:, :, 0] <= 30)
        & (hsv[:, :, 1] >= 150)
        & (hsv[:, :, 2] >= 175)
    )
    arrow_area = int(orange_mask.sum())
    expected_area = max(30.0, 0.022 * r * r)
    arrow_score = float(np.clip(arrow_area / (0.65 * expected_area), 0.0, 1.0))

    # Avoid running full circle fit when arrow is completely gone unless badge says maybe
    m_score, m_in_bounds = _measure_m_badge(frame_bgr, geom, anchor)
    if arrow_score < 0.20 and m_score < 0.50:
        return PresenceResult(False, 0.1 * m_score, arrow_area, 99.0, m_score)

    _, fit_err, inliers = fit_outer_ring(frame_bgr, geom)
    ring_score = float(np.clip(1.0 - (fit_err - 0.6) / 2.2, 0.0, 1.0)) if inliers >= 24 else 0.0

    # Presence combines arrow (primary), bezel ring, and M badge.
    # When the 6 o'clock 'M' badge region is inside the frame, require at least minimal dark-badge
    # evidence so full-screen tactical M-map icons cannot trigger false positives.
    score = 0.50 * arrow_score + 0.30 * m_score + 0.20 * ring_score
    if m_in_bounds and m_score < 0.35:
        present = False
    else:
        present = (arrow_score >= 0.45 and (m_score >= 0.45 or ring_score >= 0.45)) or (
            score >= 0.68 and arrow_score >= 0.30
        )
    return PresenceResult(
        present=bool(present),
        score=float(score),
        arrow_area=arrow_area,
        ring_fit_err=float(fit_err),
        m_badge_score=float(m_score),
    )
