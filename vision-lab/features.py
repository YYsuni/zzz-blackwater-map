"""Structural minimap feature extraction and dual heading estimation (yaw + viewYaw).

Extracts neutral wall edges AND red-room edges while masking dynamic overlays:
- yellow player arrow, black outline, translucent vision cone (only suppressed where heavily saturated)
- yellow breadcrumb trail dots & pulsing objective badges
- pure white UI icons (e.g., elevator shaft gear icon)
- circular outer rim and left notched crescent handle
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import cv2
import numpy as np

from calibration import CircleGeom


@dataclass(frozen=True)
class MinimapFeatures:
    crop_bgr: np.ndarray
    lcx: float
    lcy: float
    wall_edges: np.ndarray  # bool (H, W)
    valid_mask: np.ndarray  # bool (H, W)
    obs_dt: np.ndarray  # float32 distance in crop px to nearest observed wall_edge
    red_border_count: int
    edge_count: int
    yaw_deg: float | None
    view_yaw_deg: float | None
    view_fov_deg: float | None
    scale_factor: float = 1.0  # crop_px / original_frame_px when canonicalized to r_outer ~= 100px


def _normalize_deg(deg: float) -> float:
    m = deg % 360.0
    return m + 360.0 if m < 0.0 else m


def _vec_to_compass_deg(dx: float, dy: float) -> float:
    """Image coordinates (+X east, +Y south) -> compass deg (North -Y = 0, CW positive)."""
    return _normalize_deg(math.degrees(math.atan2(dx, -dy)))


def _estimate_arrow_yaw(crop_bgr: np.ndarray, lcx: float, lcy: float, r_outer: float) -> float | None:
    """Estimate character facing direction (yawDeg) from the player arrow's orange->yellow gradient.

    The ZZZ player marker is a black-bordered rounded triangle shaded linearly from deep orange
    at the tail to bright pale yellow at the pointed apex. Taking the spatial covariance between
    pixel position and (G + 0.5*B)/R inside the closed warm interior eliminates both 180-degree
    PCA flips and halo bleed when pulsing objective icons sit directly behind the arrow.
    """
    h, w = crop_bgr.shape[:2]
    rad = max(14, int(round(r_outer * 0.19)))
    x1, y1 = max(0, int(round(lcx)) - rad), max(0, int(round(lcy)) - rad)
    x2, y2 = min(w, int(round(lcx)) + rad), min(h, int(round(lcy)) + rad)
    patch = crop_bgr[y1:y2, x1:x2]
    hsv = cv2.cvtColor(patch, cv2.COLOR_BGR2HSV)
    warm = (
        (hsv[:, :, 0] >= 8)
        & (hsv[:, :, 0] <= 38)
        & (hsv[:, :, 1] >= 110)
        & (hsv[:, :, 2] >= 145)
    )
    interior = (warm & (hsv[:, :, 2] > 75)).astype(np.uint8)
    num, labels, stats, centroids = cv2.connectedComponentsWithStats(interior)
    if num <= 1:
        return None

    rel_cx = lcx - x1
    rel_cy = lcy - y1
    best_i = -1
    best_dist = float("inf")
    min_area = 0.015 * r_outer * r_outer
    max_area = 0.085 * r_outer * r_outer
    for i in range(1, num):
        area = float(stats[i, cv2.CC_STAT_AREA])
        if area < min_area or area > max_area:
            continue
        d = math.hypot(float(centroids[i][0]) - rel_cx, float(centroids[i][1]) - rel_cy)
        if d < best_dist and d < r_outer * 0.09:
            best_dist = d
            best_i = i
    if best_i < 0:
        return None

    ys, xs = np.where(labels == best_i)
    b_vals = patch[ys, xs, 0].astype(np.float64)
    g_vals = patch[ys, xs, 1].astype(np.float64)
    r_vals = np.maximum(patch[ys, xs, 2].astype(np.float64), 1.0)
    tipness = (g_vals + 0.5 * b_vals) / r_vals
    dx = xs.astype(np.float64) - float(xs.mean())
    dy = ys.astype(np.float64) - float(ys.mean())
    dt = tipness - float(tipness.mean())
    gx = float(np.sum(dx * dt))
    gy = float(np.sum(dy * dt))
    strength = math.hypot(gx, gy) / max(1, len(xs))
    if strength < 0.25:
        return None
    return round(_vec_to_compass_deg(gx, gy), 2)


def _estimate_view_cone(
    crop_bgr: np.ndarray,
    lcx: float,
    lcy: float,
    r_outer: float,
) -> tuple[float | None, float | None]:
    """Estimate camera heading (viewYawDeg) & angular span (viewFovDeg) from the yellow fan cone."""
    b, g, r = cv2.split(crop_bgr)
    warm = (
        0.5 * (r.astype(np.float32) + g.astype(np.float32)) - b.astype(np.float32)
    )
    hsv = cv2.cvtColor(crop_bgr, cv2.COLOR_BGR2HSV)
    # Suppress super-bright solid objective icons/dots (V>225 & S>180) and pulsing yellow halos
    solid_ui = (hsv[:, :, 2] >= 225) & (hsv[:, :, 1] >= 175)
    warm = np.where(solid_ui, 0.0, np.maximum(0.0, warm))

    h, w = crop_bgr.shape[:2]
    yy, xx = np.indices((h, w), dtype=np.float32)
    dx = xx - lcx
    dy = yy - lcy
    rr = np.hypot(dx, dy)
    # Sample the clean mid-annulus where the translucent cone extends past the player arrow & center glow
    annulus = (rr >= r_outer * 0.24) & (rr <= r_outer * 0.56)
    ang_deg = (np.degrees(np.arctan2(dx, -dy)) + 360.0) % 360.0

    n_bins = 72  # 5 deg per bin
    bin_idx = np.clip((ang_deg / 5.0).astype(np.int32), 0, n_bins - 1)
    scores = np.zeros(n_bins, dtype=np.float32)
    counts = np.zeros(n_bins, dtype=np.float32)
    np.add.at(scores, bin_idx[annulus], warm[annulus])
    np.add.at(counts, bin_idx[annulus], 1.0)
    profile = scores / np.maximum(counts, 1.0)

    # Smooth circularly
    kernel = np.array([0.1, 0.2, 0.4, 0.2, 0.1], dtype=np.float32)
    padded = np.concatenate([profile[-2:], profile, profile[:2]])
    smooth = np.convolve(padded, kernel, mode="valid")

    baseline = float(np.percentile(smooth, 25))
    peak = float(smooth.max())
    contrast = peak - baseline
    # Require clear directional fan above background (suppresses uniform yellow glow ring centered on player)
    if contrast < 16.0 or peak < 22.0:
        return None, None

    # Keep contiguous angular lobe above 40% of contrast above baseline
    thresh = baseline + 0.40 * contrast
    above = smooth >= thresh
    # If >55% of the circle is bright, it is likely a halo/glow or yellow-lit wall rather than a cone
    if float(above.mean()) > 0.50:
        return None, None

    # Find best contiguous circular run
    best_len = 0
    best_start = 0
    doubled = np.concatenate([above, above])
    cur = 0
    for i in range(len(doubled)):
        if doubled[i]:
            cur += 1
            if cur > best_len and cur <= n_bins:
                best_len = cur
                best_start = i - cur + 1
        else:
            cur = 0

    if best_len < 6:  # < 30 deg is likely just a breadcrumb dot row
        return None, None

    idxs = np.arange(best_start, best_start + best_len) % n_bins
    weights = np.maximum(smooth[idxs] - baseline, 0.0)
    angles_rad = np.deg2rad(idxs * 5.0 + 2.5)
    sx = float(np.sum(weights * np.sin(angles_rad)))
    sy = float(np.sum(weights * -np.cos(angles_rad)))
    if math.hypot(sx, sy) < 1e-4:
        return None, None

    view_yaw = round(_vec_to_compass_deg(sx, sy), 2)
    fov = round(float(np.clip(best_len * 5.0, 35.0, 120.0)), 1)
    return view_yaw, fov


def extract_minimap_features(
    frame_bgr: np.ndarray,
    geom: CircleGeom,
    include_headings: bool = True,
) -> MinimapFeatures:
    """Crop minimap ROI in memory (never touching UID or rest of frame) and extract walls."""
    h_img, w_img = frame_bgr.shape[:2]
    r_outer = geom.r_outer
    r_inner = geom.r_inner
    rad = int(math.ceil(r_outer))

    x1 = int(round(geom.cx)) - rad
    y1 = int(round(geom.cy)) - rad
    x2 = x1 + 2 * rad + 1
    y2 = y1 + 2 * rad + 1

    # Safe bounds copy in case minimap touches edge of a tightly cropped video
    pad_l = max(0, -x1)
    pad_t = max(0, -y1)
    pad_r = max(0, x2 - w_img)
    pad_b = max(0, y2 - h_img)
    sub = frame_bgr[max(0, y1) : min(h_img, y2), max(0, x1) : min(w_img, x2)]
    if pad_l or pad_t or pad_r or pad_b:
        crop = cv2.copyMakeBorder(sub, pad_t, pad_b, pad_l, pad_r, cv2.BORDER_CONSTANT, value=(0, 0, 0))
    else:
        crop = sub.copy()

    lcx = geom.cx - x1
    lcy = geom.cy - y1
    scale_factor = 1.0

    # Canonicalize crop scale to r_outer ~= 100px so morphological kernels, high-pass ridge sigma,
    # and Chamfer inlier tolerances behave identically across 720p, 1080p, 1440p, and 4K inputs.
    if r_outer < 88.0 or r_outer > 112.0:
        target_scale = 100.0 / max(20.0, r_outer)
        nw = max(80, int(round(crop.shape[1] * target_scale)))
        nh = max(80, int(round(crop.shape[0] * target_scale)))
        sx = nw / float(crop.shape[1])
        sy = nh / float(crop.shape[0])
        interp = cv2.INTER_CUBIC if target_scale > 1.0 else cv2.INTER_AREA
        crop = cv2.resize(crop, (nw, nh), interpolation=interp)
        scale_factor = 0.5 * (sx + sy)
        lcx *= sx
        lcy *= sy
        r_outer *= scale_factor
        r_inner = r_outer * 0.94

    ch, cw = crop.shape[:2]
    yy, xx = np.ogrid[:ch, :cw]
    rr = np.hypot(xx - lcx, yy - lcy)
    dx_n = (xx - lcx) / r_outer
    dy_n = (yy - lcy) / r_outer

    # Interior aperture excluding bezel rim & left notched crescent handle
    left_cut = (dx_n < -0.78) | ((dx_n < -0.66) & (np.abs(dy_n) < 0.72))
    interior = (rr <= r_inner * 0.97) & (~left_cut)

    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY)
    hsv = cv2.cvtColor(crop, cv2.COLOR_BGR2HSV)
    h_ch, s_ch, v_ch = hsv[:, :, 0], hsv[:, :, 1], hsv[:, :, 2]

    # Dynamic overlays: yellow arrow/dots/battery/objective halos, green chest/combat icons, cyan orb/POI dots,
    # purple boss/NPC icons, and bright white UI glyphs (elevator shaft gear, direction arrows).
    # Keep translucent yellow view-cone pixels over grey walls (S~70..130, V~125..178) unmasked so walls
    # directly beneath the camera fan remain usable for matching.
    yellow = (
        ((h_ch >= 14) & (h_ch <= 38) & (s_ch >= 135) & (v_ch >= 145))
        | ((h_ch >= 16) & (h_ch <= 40) & (s_ch >= 52) & (v_ch >= 182))
    )
    green_cyan_ui = (h_ch >= 42) & (h_ch <= 108) & (s_ch >= 95) & (v_ch >= 105)
    purple_ui = (h_ch >= 126) & (h_ch <= 162) & (s_ch >= 75) & (v_ch >= 90)
    white_ui = (s_ch <= 38) & (v_ch >= 182)

    # Real minimap walls always sit directly adjacent to the dark translucent walkable interior.
    # Requiring proximity to dark floor rejects 3D scene edges and solid red-alert background walls.
    dark_floor = (gray <= 88) & interior
    near_dark = cv2.dilate(dark_floor.astype(np.uint8), np.ones((9, 9), dtype=np.uint8)).astype(bool)

    sigma = max(1.4, r_outer * 0.020)
    ksize = max(5, int(round(sigma * 4.5)) | 1)
    blur = cv2.GaussianBlur(gray, (ksize, ksize), sigma)
    highpass = gray.astype(np.float32) - blur.astype(np.float32)
    blur_fine = cv2.GaussianBlur(gray, (5, 5), 1.2)
    hp_fine = gray.astype(np.float32) - blur_fine.astype(np.float32)

    # Red rooms are real walkable geometry rendered with thin bright-red outlines.
    # Filter on high-pass redness (R - max(G, B)) + dark-floor adjacency so full-screen red alert
    # lighting bleeding through the translucent minimap or solid red icons never flood wall_edges.
    b_f = crop[:, :, 0].astype(np.float32)
    g_f = crop[:, :, 1].astype(np.float32)
    r_f = crop[:, :, 2].astype(np.float32)
    redness = np.maximum(0.0, r_f - np.maximum(g_f, b_f))
    red_hp = redness - cv2.GaussianBlur(redness, (ksize, ksize), sigma)
    is_red = (h_ch <= 10) | (h_ch >= 168)
    red_border = is_red & (s_ch >= 135) & (v_ch >= 120) & (red_hp >= 18.0) & near_dark

    # Grey walkable wall borders: thin bright luminance ridge next to dark walkable floor.
    # Tolerate warm-brown, red-alert, cool-blue, and translucent yellow-cone bleed through the minimap
    # (dynamic UI icons are already masked in `excl`).
    neutral_or_tinted_grey = (
        (s_ch <= 115)
        | (((h_ch <= 14) | (h_ch >= 165)) & (s_ch <= 155))
        | ((h_ch >= 14) & (h_ch <= 38) & (s_ch <= 130) & (v_ch <= 178))
    )
    grey_border = (
        neutral_or_tinted_grey
        & near_dark
        & (gray >= 72)
        & (gray <= 215)
        & ((highpass >= 11.5) | ((highpass >= 7.5) & (hp_fine >= 6.5)))
    )

    dil5 = np.ones((5, 5), dtype=np.uint8)
    dil7 = np.ones((7, 7), dtype=np.uint8)
    excl = (
        cv2.dilate(yellow.astype(np.uint8), dil7).astype(bool)
        | cv2.dilate(green_cyan_ui.astype(np.uint8), dil5).astype(bool)
        | cv2.dilate(purple_ui.astype(np.uint8), dil5).astype(bool)
        | cv2.dilate(white_ui.astype(np.uint8), dil7).astype(bool)
        | (rr <= r_outer * 0.16)
    )

    valid_mask = interior & (~excl)
    wall_edges = (grey_border | red_border) & valid_mask
    obs_dt = cv2.distanceTransform((~wall_edges).astype(np.uint8), cv2.DIST_L2, 5)

    yaw_deg = None
    view_yaw_deg = None
    view_fov_deg = None
    if include_headings:
        yaw_deg = _estimate_arrow_yaw(crop, lcx, lcy, r_outer)
        view_yaw_deg, view_fov_deg = _estimate_view_cone(crop, lcx, lcy, r_outer)
        if view_yaw_deg is None:
            view_fov_deg = None

    return MinimapFeatures(
        crop_bgr=crop,
        lcx=float(lcx),
        lcy=float(lcy),
        wall_edges=wall_edges,
        valid_mask=valid_mask,
        obs_dt=obs_dt,
        red_border_count=int((red_border & valid_mask).sum()),
        edge_count=int(wall_edges.sum()),
        yaw_deg=yaw_deg,
        view_yaw_deg=view_yaw_deg,
        view_fov_deg=view_fov_deg,
        scale_factor=float(scale_factor),
    )
