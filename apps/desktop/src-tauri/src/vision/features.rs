//! Structural minimap feature extraction and dual heading estimation (yaw + viewYaw).
//! Direct pure-Rust port of `vision-lab/features.py`.

use super::calibration::CircleGeom;
use super::{
    bgr_to_gray, bgr_to_hsv, connected_components_8, dilate_box_bool, distance_transform_l2,
    gaussian_blur_f32, resize_bgr, BgrImage,
};

pub struct MinimapFeatures {
    pub crop_bgr: BgrImage,
    pub lcx: f64,
    pub lcy: f64,
    pub wall_edges: Vec<bool>,
    pub valid_mask: Vec<bool>,
    pub obs_dt: Vec<f32>,
    pub red_border_count: usize,
    pub edge_count: usize,
    pub yaw_deg: Option<f64>,
    pub view_yaw_deg: Option<f64>,
    pub view_fov_deg: Option<f64>,
    pub scale_factor: f64,
}

#[inline]
fn normalize_deg(deg: f64) -> f64 {
    let m = deg.rem_euclid(360.0);
    if m >= 360.0 {
        0.0
    } else {
        m
    }
}

#[inline]
fn vec_to_compass_deg(dx: f64, dy: f64) -> f64 {
    normalize_deg(dx.atan2(-dy).to_degrees())
}

#[inline]
fn round_to(val: f64, decimals: i32) -> f64 {
    let factor = 10f64.powi(decimals);
    (val * factor).round() / factor
}

fn estimate_arrow_yaw(crop: &BgrImage, lcx: f64, lcy: f64, r_outer: f64) -> Option<f64> {
    let w = crop.width as isize;
    let h = crop.height as isize;
    let rad = (r_outer * 0.19).round().max(14.0) as isize;
    let x1 = (lcx.round() as isize - rad).max(0) as usize;
    let y1 = (lcy.round() as isize - rad).max(0) as usize;
    let x2 = (lcx.round() as isize + rad).min(w) as usize;
    let y2 = (lcy.round() as isize + rad).min(h) as usize;
    if x2 <= x1 || y2 <= y1 {
        return None;
    }

    let pw = x2 - x1;
    let ph = y2 - y1;
    let mut interior = vec![false; pw * ph];
    for py in 0..ph {
        for px in 0..pw {
            let bgr = crop.pixel(x1 + px, y1 + py);
            let hsv = super::bgr_to_hsv_pixel(bgr[0], bgr[1], bgr[2]);
            if (8..=38).contains(&hsv[0]) && hsv[1] >= 110 && hsv[2] >= 145 {
                interior[py * pw + px] = true;
            }
        }
    }

    let (labels, comps) = connected_components_8(&interior, pw, ph);
    if comps.is_empty() {
        return None;
    }

    let rel_cx = lcx - x1 as f64;
    let rel_cy = lcy - y1 as f64;
    let min_area = 0.015 * r_outer * r_outer;
    let max_area = 0.085 * r_outer * r_outer;
    let max_dist = r_outer * 0.09;

    let mut best_label: Option<u32> = None;
    let mut best_dist = f64::INFINITY;
    for c in &comps {
        let area = c.area as f64;
        if area < min_area || area > max_area {
            continue;
        }
        let d = (c.cx - rel_cx).hypot(c.cy - rel_cy);
        if d < best_dist && d < max_dist {
            best_dist = d;
            best_label = Some(c.label);
        }
    }
    let best_lbl = best_label?;

    let mut xs = Vec::new();
    let mut ys = Vec::new();
    let mut tip = Vec::new();
    for py in 0..ph {
        for px in 0..pw {
            if labels[py * pw + px] == best_lbl {
                let bgr = crop.pixel(x1 + px, y1 + py);
                let b = bgr[0] as f64;
                let g = bgr[1] as f64;
                let r = (bgr[2] as f64).max(1.0);
                xs.push(px as f64);
                ys.push(py as f64);
                tip.push((g + 0.5 * b) / r);
            }
        }
    }
    if xs.is_empty() {
        return None;
    }
    let n = xs.len() as f64;
    let mx = xs.iter().sum::<f64>() / n;
    let my = ys.iter().sum::<f64>() / n;
    let mt = tip.iter().sum::<f64>() / n;

    let mut gx = 0.0f64;
    let mut gy = 0.0f64;
    for i in 0..xs.len() {
        let dt = tip[i] - mt;
        gx += (xs[i] - mx) * dt;
        gy += (ys[i] - my) * dt;
    }
    let strength = gx.hypot(gy) / n.max(1.0);
    if strength < 0.25 {
        return None;
    }
    let deg = normalize_deg(round_to(vec_to_compass_deg(gx, gy), 2));
    Some(deg)
}

fn percentile_f32(vals: &[f32], q: f64) -> f64 {
    let mut sorted = vals.to_vec();
    sorted.sort_by(|a, b| a.total_cmp(b));
    if sorted.is_empty() {
        return 0.0;
    }
    let pos = q * (sorted.len() - 1) as f64;
    let lo = pos.floor() as usize;
    let hi = pos.ceil() as usize;
    let frac = pos - lo as f64;
    sorted[lo] as f64 * (1.0 - frac) + sorted[hi] as f64 * frac
}

fn estimate_view_cone(
    crop: &BgrImage,
    hsv: &[u8],
    lcx: f64,
    lcy: f64,
    r_outer: f64,
) -> (Option<f64>, Option<f64>) {
    let w = crop.width;
    let h = crop.height;
    let r_lo = r_outer * 0.24;
    let r_hi = r_outer * 0.56;

    const N_BINS: usize = 72;
    let mut scores = [0.0f32; N_BINS];
    let mut counts = [0.0f32; N_BINS];

    for y in 0..h {
        let dy = y as f64 - lcy;
        for x in 0..w {
            let dx = x as f64 - lcx;
            let rr = dx.hypot(dy);
            if rr < r_lo || rr > r_hi {
                continue;
            }
            let idx = (y * w + x) * 3;
            let s = hsv[idx + 1];
            let v = hsv[idx + 2];
            let warm = if v >= 225 && s >= 175 {
                0.0f32
            } else {
                let b = crop.data[idx] as f32;
                let g = crop.data[idx + 1] as f32;
                let r = crop.data[idx + 2] as f32;
                (0.5 * (r + g) - b).max(0.0)
            };
            let ang_deg = normalize_deg(dx.atan2(-dy).to_degrees());
            let bin = ((ang_deg / 5.0) as usize).min(N_BINS - 1);
            scores[bin] += warm;
            counts[bin] += 1.0;
        }
    }

    let mut profile = [0.0f32; N_BINS];
    for i in 0..N_BINS {
        profile[i] = scores[i] / counts[i].max(1.0);
    }

    let kernel = [0.1f32, 0.2, 0.4, 0.2, 0.1];
    let mut smooth = [0.0f32; N_BINS];
    for (i, slot) in smooth.iter_mut().enumerate() {
        let mut acc = 0.0f32;
        for (k, &kv) in kernel.iter().enumerate() {
            let src = (i + N_BINS + k - 2) % N_BINS;
            acc += profile[src] * kv;
        }
        *slot = acc;
    }

    let baseline = percentile_f32(&smooth, 0.25);
    let peak = smooth.iter().copied().fold(f32::NEG_INFINITY, f32::max) as f64;
    let contrast = peak - baseline;
    if contrast < 16.0 || peak < 22.0 {
        return (None, None);
    }

    let thresh = baseline + 0.40 * contrast;
    let mut above = [false; N_BINS];
    let mut above_cnt = 0usize;
    for i in 0..N_BINS {
        if smooth[i] as f64 >= thresh {
            above[i] = true;
            above_cnt += 1;
        }
    }
    if (above_cnt as f64 / N_BINS as f64) > 0.50 {
        return (None, None);
    }

    let mut best_len = 0usize;
    let mut best_start = 0usize;
    let mut cur = 0usize;
    for i in 0..(2 * N_BINS) {
        if above[i % N_BINS] {
            cur += 1;
            if cur > best_len && cur <= N_BINS {
                best_len = cur;
                best_start = i + 1 - cur;
            }
        } else {
            cur = 0;
        }
    }
    if best_len < 6 {
        return (None, None);
    }

    let mut sx = 0.0f64;
    let mut sy = 0.0f64;
    for step in 0..best_len {
        let idx = (best_start + step) % N_BINS;
        let wt = (smooth[idx] as f64 - baseline).max(0.0);
        let ang = (idx as f64 * 5.0 + 2.5).to_radians();
        sx += wt * ang.sin();
        sy += wt * -ang.cos();
    }
    if sx.hypot(sy) < 1e-4 {
        return (None, None);
    }
    let view_yaw = normalize_deg(round_to(vec_to_compass_deg(sx, sy), 2));
    let fov = round_to((best_len as f64 * 5.0).clamp(35.0, 120.0), 1);
    (Some(view_yaw), Some(fov))
}

/// Crop minimap ROI in memory (never touching UID or rest of frame) and extract walls + headings.
pub fn extract_minimap_features(
    frame: &BgrImage,
    geom: CircleGeom,
    include_headings: bool,
) -> MinimapFeatures {
    let mut r_outer = geom.r_outer;
    let mut r_inner = geom.r_inner();
    let rad = r_outer.ceil() as isize;

    let x1 = geom.cx.round() as isize - rad;
    let y1 = geom.cy.round() as isize - rad;
    let side = (2 * rad + 1).max(1) as usize;

    let mut crop = frame.crop_with_zero_pad(x1, y1, side, side);
    let mut lcx = geom.cx - x1 as f64;
    let mut lcy = geom.cy - y1 as f64;
    let mut scale_factor = 1.0f64;

    if !(88.0..=112.0).contains(&r_outer) {
        let target_scale = 100.0 / r_outer.max(20.0);
        let nw = ((crop.width as f64 * target_scale).round() as usize).max(80);
        let nh = ((crop.height as f64 * target_scale).round() as usize).max(80);
        let sx = nw as f64 / crop.width as f64;
        let sy = nh as f64 / crop.height as f64;
        crop = resize_bgr(&crop, nw, nh);
        scale_factor = 0.5 * (sx + sy);
        lcx *= sx;
        lcy *= sy;
        r_outer *= scale_factor;
        r_inner = r_outer * 0.94;
    }

    let cw = crop.width;
    let ch = crop.height;
    let n = cw * ch;

    let gray = bgr_to_gray(&crop);
    let hsv = bgr_to_hsv(&crop);

    let mut interior = vec![false; n];
    let mut rr_arr = vec![0.0f64; n];
    let mut dark_floor = vec![false; n];
    let mut yellow = vec![false; n];
    let mut green_cyan_ui = vec![false; n];
    let mut purple_ui = vec![false; n];
    let mut white_ui = vec![false; n];
    let mut gray_f32 = vec![0.0f32; n];
    let mut redness = vec![0.0f32; n];

    let r_lim = r_inner * 0.97;
    for y in 0..ch {
        let dy = y as f64 - lcy;
        let dy_n = dy / r_outer;
        let row_off = y * cw;
        for x in 0..cw {
            let idx = row_off + x;
            let dx = x as f64 - lcx;
            let dx_n = dx / r_outer;
            let rr = dx.hypot(dy);
            rr_arr[idx] = rr;

            let left_cut = dx_n < -0.78 || (dx_n < -0.66 && dy_n.abs() < 0.72);
            let is_int = rr <= r_lim && !left_cut;
            interior[idx] = is_int;

            let gv = gray[idx];
            gray_f32[idx] = gv as f32;
            dark_floor[idx] = gv <= 88 && is_int;

            let p3 = idx * 3;
            let h_c = hsv[p3];
            let s_c = hsv[p3 + 1];
            let v_c = hsv[p3 + 2];

            yellow[idx] = ((14..=38).contains(&h_c) && s_c >= 135 && v_c >= 145)
                || ((16..=40).contains(&h_c) && s_c >= 52 && v_c >= 182);
            green_cyan_ui[idx] = (42..=108).contains(&h_c) && s_c >= 95 && v_c >= 105;
            purple_ui[idx] = (126..=162).contains(&h_c) && s_c >= 75 && v_c >= 90;
            white_ui[idx] = s_c <= 38 && v_c >= 182;

            let b_f = crop.data[p3] as f32;
            let g_f = crop.data[p3 + 1] as f32;
            let r_f = crop.data[p3 + 2] as f32;
            redness[idx] = (r_f - g_f.max(b_f)).max(0.0);
        }
    }

    let near_dark = dilate_box_bool(&dark_floor, cw, ch, 9);

    let sigma = (r_outer * 0.020).max(1.4) as f32;
    let ksize = (((sigma * 4.5).round() as usize) | 1).max(5);
    let blur = gaussian_blur_f32(&gray_f32, cw, ch, ksize, sigma);
    let blur_fine = gaussian_blur_f32(&gray_f32, cw, ch, 5, 1.2);
    let red_blur = gaussian_blur_f32(&redness, cw, ch, ksize, sigma);

    let yellow_d = dilate_box_bool(&yellow, cw, ch, 7);
    let green_d = dilate_box_bool(&green_cyan_ui, cw, ch, 5);
    let purple_d = dilate_box_bool(&purple_ui, cw, ch, 5);
    let white_d = dilate_box_bool(&white_ui, cw, ch, 7);

    let center_excl_r = r_outer * 0.16;
    let mut valid_mask = vec![false; n];
    let mut wall_edges = vec![false; n];
    let mut red_border_count = 0usize;
    let mut edge_count = 0usize;

    for idx in 0..n {
        let excl = yellow_d[idx]
            || green_d[idx]
            || purple_d[idx]
            || white_d[idx]
            || rr_arr[idx] <= center_excl_r;
        let vm = interior[idx] && !excl;
        valid_mask[idx] = vm;
        if !vm || !near_dark[idx] {
            continue;
        }

        let p3 = idx * 3;
        let h_c = hsv[p3];
        let s_c = hsv[p3 + 1];
        let v_c = hsv[p3 + 2];
        let gv = gray[idx];

        let hp = gray_f32[idx] - blur[idx];
        let hp_fine = gray_f32[idx] - blur_fine[idx];
        let red_hp = redness[idx] - red_blur[idx];

        let is_red = h_c <= 10 || h_c >= 168;
        let red_border = is_red && s_c >= 135 && v_c >= 120 && red_hp >= 18.0;

        let neutral_or_tinted_grey = s_c <= 115
            || ((h_c <= 14 || h_c >= 165) && s_c <= 155)
            || ((14..=38).contains(&h_c) && s_c <= 130 && v_c <= 178);
        let grey_border = neutral_or_tinted_grey
            && (72..=215).contains(&gv)
            && (hp >= 11.5 || (hp >= 7.5 && hp_fine >= 6.5));

        if red_border {
            red_border_count += 1;
        }
        if grey_border || red_border {
            wall_edges[idx] = true;
            edge_count += 1;
        }
    }

    let obs_dt = distance_transform_l2(&wall_edges, cw, ch);

    let (yaw_deg, view_yaw_deg, view_fov_deg) = if include_headings {
        let yaw = estimate_arrow_yaw(&crop, lcx, lcy, r_outer);
        let (vy, vf) = estimate_view_cone(&crop, &hsv, lcx, lcy, r_outer);
        (yaw, vy, if vy.is_some() { vf } else { None })
    } else {
        (None, None, None)
    };

    MinimapFeatures {
        crop_bgr: crop,
        lcx,
        lcy,
        wall_edges,
        valid_mask,
        obs_dt,
        red_border_count,
        edge_count,
        yaw_deg,
        view_yaw_deg,
        view_fov_deg,
        scale_factor,
    }
}
