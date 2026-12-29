//! Minimap geometry normalization, outer-ring subpixel fitting, and presence detection.
//! Direct pure-Rust port of `vision-lab/calibration.py`.

use super::{bgr_to_gray, bgr_to_hsv_pixel, sample_gray_bilinear, BgrImage};

#[derive(Clone, Copy, Debug)]
pub struct MinimapAnchorConfig {
    pub right_margin_over_h: f64,
    pub center_y_over_h: f64,
    pub outer_radius_over_h: f64,
    pub inner_radius_ratio: f64,
    pub ppu_over_outer_r: f64,
    pub m_badge_dx_over_r: f64,
    pub m_badge_dy_over_r: f64,
    pub m_badge_radius_over_r: f64,
}

pub const DEFAULT_ANCHOR: MinimapAnchorConfig = MinimapAnchorConfig {
    right_margin_over_h: 0.26872,
    center_y_over_h: 0.28044,
    outer_radius_over_h: 0.08945,
    inner_radius_ratio: 0.94,
    ppu_over_outer_r: 0.0254,
    m_badge_dx_over_r: 0.025,
    m_badge_dy_over_r: 1.374,
    m_badge_radius_over_r: 0.21,
};

#[derive(Clone, Copy, Debug)]
pub struct CircleGeom {
    pub cx: f64,
    pub cy: f64,
    pub r_outer: f64,
}

impl CircleGeom {
    #[inline]
    pub fn r_inner(&self) -> f64 {
        self.r_outer * DEFAULT_ANCHOR.inner_radius_ratio
    }

    #[inline]
    pub fn ppu(&self) -> f64 {
        self.r_outer * DEFAULT_ANCHOR.ppu_over_outer_r
    }
}

#[derive(Clone, Copy, Debug)]
pub struct PresenceResult {
    pub present: bool,
    pub score: f64,
    pub arrow_area: usize,
    pub ring_fit_err: f64,
    pub m_badge_score: f64,
}

/// Project normalized anchor parameters onto a client frame of size W x H.
pub fn estimate_circle_from_client(
    client_width: usize,
    client_height: usize,
    anchor: MinimapAnchorConfig,
) -> CircleGeom {
    let h = client_height as f64;
    let w = client_width as f64;
    let ref_h = h.min(w * 9.0 / 16.0);
    let extra_y = (h - ref_h).max(0.0) * 0.10;
    CircleGeom {
        cx: w - anchor.right_margin_over_h * ref_h,
        cy: anchor.center_y_over_h * ref_h + extra_y,
        r_outer: anchor.outer_radius_over_h * ref_h,
    }
}

/// Detect non-black active content rectangle (x0, y0, x1, y1) for pillarboxed/letterboxed frames.
pub fn detect_active_content_box(frame: &BgrImage, luma_thresh: u8) -> (usize, usize, usize, usize) {
    let w = frame.width;
    let h = frame.height;
    let gray = bgr_to_gray(frame);

    let mut col_counts = vec![0usize; w];
    let mut row_counts = vec![0usize; h];
    for y in 0..h {
        let row = &gray[y * w..(y + 1) * w];
        let mut rc = 0usize;
        for (x, &v) in row.iter().enumerate() {
            if v > luma_thresh {
                col_counts[x] += 1;
                rc += 1;
            }
        }
        row_counts[y] = rc;
    }

    let col_min = (0.15 * h as f64).ceil() as usize;
    let row_min = (0.15 * w as f64).ceil() as usize;
    let xs: Vec<usize> = (0..w).filter(|&x| col_counts[x] >= col_min).collect();
    let ys: Vec<usize> = (0..h).filter(|&y| row_counts[y] >= row_min).collect();
    if xs.len() < w / 2 || ys.len() < h / 2 {
        return (0, 0, w, h);
    }

    let mut x0 = xs[0];
    let mut x1 = xs[xs.len() - 1] + 1;
    let mut y0 = ys[0];
    let mut y1 = ys[ys.len() - 1] + 1;
    if x0 <= 2 {
        x0 = 0;
    }
    if w - x1 <= 2 {
        x1 = w;
    }
    if y0 <= 2 {
        y0 = 0;
    }
    if h - y1 <= 2 {
        y1 = h;
    }
    (x0, y0, x1, y1)
}

pub fn estimate_circle_from_frame(frame: &BgrImage, anchor: MinimapAnchorConfig) -> CircleGeom {
    let (x0, y0, x1, y1) = detect_active_content_box(frame, 8);
    let g = estimate_circle_from_client(x1 - x0, y1 - y0, anchor);
    CircleGeom {
        cx: g.cx + x0 as f64,
        cy: g.cy + y0 as f64,
        r_outer: g.r_outer,
    }
}

/// Solve 3x3 linear system `M * x = rhs` via Gaussian elimination with partial pivoting.
fn solve_3x3(mut m: [[f64; 3]; 3], mut rhs: [f64; 3]) -> Option<[f64; 3]> {
    for col in 0..3 {
        let mut pivot = col;
        let mut max_abs = m[col][col].abs();
        for (row, row_vals) in m.iter().enumerate().skip(col + 1) {
            let a = row_vals[col].abs();
            if a > max_abs {
                max_abs = a;
                pivot = row;
            }
        }
        if max_abs < 1e-12 {
            return None;
        }
        if pivot != col {
            m.swap(col, pivot);
            rhs.swap(col, pivot);
        }
        let diag = m[col][col];
        for row in (col + 1)..3 {
            let factor = m[row][col] / diag;
            for c in col..3 {
                m[row][c] -= factor * m[col][c];
            }
            rhs[row] -= factor * rhs[col];
        }
    }
    let mut x = [0.0f64; 3];
    for i in (0..3).rev() {
        let mut s = rhs[i];
        for j in (i + 1)..3 {
            s -= m[i][j] * x[j];
        }
        x[i] = s / m[i][i];
    }
    Some(x)
}

fn median_f64(vals: &mut [f64]) -> f64 {
    vals.sort_by(|a, b| a.total_cmp(b));
    let n = vals.len();
    if n == 0 {
        return 0.0;
    }
    if n % 2 == 1 {
        vals[n / 2]
    } else {
        0.5 * (vals[n / 2 - 1] + vals[n / 2])
    }
}

/// Refine minimap outer circular bezel center & radius via iterative Kasa fit.
pub fn fit_outer_ring(frame: &BgrImage, guess: CircleGeom, min_inliers: usize) -> (CircleGeom, f64, usize) {
    let w = frame.width;
    let h = frame.height;
    let gray = bgr_to_gray(frame);
    let r0 = guess.r_outer;

    let n_rs = 85usize;
    let r_start = r0 - r0 * 0.08;
    let r_end = r0 + r0 * 0.16;
    let rs: Vec<f64> = (0..n_rs)
        .map(|i| r_start + (r_end - r_start) * (i as f64 / (n_rs - 1) as f64))
        .collect();
    let sub_lo = r0 - r0 * 0.04;
    let sub_hi = r0 + r0 * 0.10;

    let mut pts: Vec<[f64; 2]> = Vec::with_capacity(96);
    let mut vals = vec![0.0f32; n_rs];

    let mut ang_deg = -95i32;
    while ang_deg <= 95 {
        if !(-80..=-30).contains(&ang_deg) {
            let ang = (ang_deg as f64).to_radians();
            let ca = ang.cos();
            let sa = ang.sin();
            let x_min = guess.cx + rs[0].min(rs[n_rs - 1]) * ca;
            let x_max = guess.cx + rs[0].max(rs[n_rs - 1]) * ca;
            let y_min = guess.cy + (rs[0] * sa).min(rs[n_rs - 1] * sa);
            let y_max = guess.cy + (rs[0] * sa).max(rs[n_rs - 1] * sa);
            let (xs_lo, xs_hi) = if x_min <= x_max { (x_min, x_max) } else { (x_max, x_min) };
            let (ys_lo, ys_hi) = if y_min <= y_max { (y_min, y_max) } else { (y_max, y_min) };

            if xs_lo >= 1.0 && xs_hi < (w as f64 - 1.0) && ys_lo >= 1.0 && ys_hi < (h as f64 - 1.0) {
                for i in 0..n_rs {
                    let sx = (guess.cx + rs[i] * ca) as f32;
                    let sy = (guess.cy + rs[i] * sa) as f32;
                    vals[i] = sample_gray_bilinear(&gray, w, h, sx, sy);
                }
                let mut best_idx = 0usize;
                let mut best_score = f32::NEG_INFINITY;
                for i in 0..n_rs {
                    let in_sub = rs[i] >= sub_lo && rs[i] <= sub_hi;
                    let score = if in_sub {
                        let grad = if i > 0 { vals[i] - vals[i - 1] } else { 0.0 };
                        vals[i].min(175.0) * 0.55 + grad.clamp(0.0, 90.0) * 0.85
                    } else {
                        0.0
                    };
                    if score > best_score {
                        best_score = score;
                        best_idx = i;
                    }
                }
                pts.push([guess.cx + rs[best_idx] * ca, guess.cy + rs[best_idx] * sa]);
            }
        }
        ang_deg += 2;
    }

    if pts.len() < min_inliers {
        return (guess, 99.0, pts.len());
    }

    let mut arr = pts;
    let mut cx = guess.cx;
    let mut cy = guess.cy;
    let mut r = guess.r_outer;
    let mut med_err = 99.0;

    for _ in 0..3 {
        if arr.len() < min_inliers {
            return (guess, 99.0, arr.len());
        }
        // Normal equations for A * [cx, cy, c]^T = b where A_i = [2*x, 2*y, 1], b_i = x^2 + y^2
        let mut ata = [[0.0f64; 3]; 3];
        let mut atb = [0.0f64; 3];
        for p in &arr {
            let a = [2.0 * p[0], 2.0 * p[1], 1.0];
            let b = p[0] * p[0] + p[1] * p[1];
            for r_i in 0..3 {
                atb[r_i] += a[r_i] * b;
                for c_i in 0..3 {
                    ata[r_i][c_i] += a[r_i] * a[c_i];
                }
            }
        }
        let Some(sol) = solve_3x3(ata, atb) else {
            return (guess, 99.0, arr.len());
        };
        cx = sol[0];
        cy = sol[1];
        let disc = sol[2] + cx * cx + cy * cy;
        if disc <= 1.0 {
            return (guess, 99.0, arr.len());
        }
        r = disc.sqrt();
        let res: Vec<f64> = arr
            .iter()
            .map(|p| ((p[0] - cx).hypot(p[1] - cy) - r).abs())
            .collect();
        let mut res_sorted = res.clone();
        med_err = median_f64(&mut res_sorted);
        let thresh = 1.5f64.max(2.5 * med_err);
        let kept: Vec<[f64; 2]> = arr
            .iter()
            .zip(res.iter())
            .filter(|(_, &e)| e <= thresh)
            .map(|(&p, _)| p)
            .collect();
        if kept.len() >= min_inliers {
            arr = kept;
        }
    }

    if (cx - guess.cx).abs() > r0 * 0.25
        || (cy - guess.cy).abs() > r0 * 0.25
        || (r - r0).abs() > r0 * 0.15
    {
        return (guess, med_err, arr.len());
    }

    (CircleGeom { cx, cy, r_outer: r }, med_err, arr.len())
}

fn measure_m_badge(frame: &BgrImage, geom: CircleGeom, anchor: MinimapAnchorConfig) -> (f64, bool) {
    let w = frame.width as isize;
    let h = frame.height as isize;
    let r = geom.r_outer;
    let br = (r * anchor.m_badge_radius_over_r).round().max(8.0) as isize;
    let bx = (geom.cx + r * anchor.m_badge_dx_over_r).round() as isize;
    let by = (geom.cy + r * anchor.m_badge_dy_over_r).round() as isize;
    let x1 = bx - br;
    let y1 = by - br;
    let x2 = bx + br;
    let y2 = by + br;
    if x1 < 0 || y1 < 0 || x2 > w || y2 > h {
        return (0.0, false);
    }

    let pw = (x2 - x1) as usize;
    let ph = (y2 - y1) as usize;
    let cx_p = pw as f64 * 0.5;
    let cy_p = ph as f64 * 0.5;
    let br_f = br as f64;
    let r_inner = br_f * 0.85;
    let r_glyph = br_f * 0.62;
    let r_glyph_denom = br_f * 0.60;

    let mut inner_cnt = 0usize;
    let mut dark_cnt = 0usize;
    let mut glyph_cnt = 0usize;
    let mut glyph_denom_cnt = 0usize;

    for py in 0..ph {
        let dy = py as f64 - cy_p;
        for px in 0..pw {
            let dx = px as f64 - cx_p;
            let rr = dx.hypot(dy);
            if rr > r_inner {
                continue;
            }
            inner_cnt += 1;
            if rr <= r_glyph_denom {
                glyph_denom_cnt += 1;
            }
            let bgr = frame.pixel((x1 as usize) + px, (y1 as usize) + py);
            let hsv = bgr_to_hsv_pixel(bgr[0], bgr[1], bgr[2]);
            if hsv[2] <= 72 && hsv[1] <= 95 {
                dark_cnt += 1;
            }
            if rr <= r_glyph && hsv[2] >= 185 && hsv[1] <= 60 {
                glyph_cnt += 1;
            }
        }
    }

    let dark_ratio = dark_cnt as f64 / (inner_cnt.max(1) as f64);
    let glyph_ratio = glyph_cnt as f64 / (glyph_denom_cnt.max(1) as f64);
    let dark_ok = ((dark_ratio - 0.25) / 0.30).clamp(0.0, 1.0);
    let glyph_ok = if (0.10..=0.60).contains(&glyph_ratio) {
        1.0
    } else {
        0.0
    };
    (0.6 * dark_ok + 0.4 * glyph_ok, true)
}

/// Fuse orange player arrow, bezel outer-ring fit, and 6 o'clock 'M' badge cues.
pub fn detect_minimap_presence(
    frame: &BgrImage,
    geom: CircleGeom,
    anchor: MinimapAnchorConfig,
) -> PresenceResult {
    let w = frame.width as isize;
    let h = frame.height as isize;
    let r = geom.r_outer;
    let box_r = (r * 0.20).round().max(16.0) as isize;
    let x1 = (geom.cx.round() as isize - box_r).max(0);
    let y1 = (geom.cy.round() as isize - box_r).max(0);
    let x2 = (geom.cx.round() as isize + box_r).min(w);
    let y2 = (geom.cy.round() as isize + box_r).min(h);
    if x2 <= x1 || y2 <= y1 {
        return PresenceResult {
            present: false,
            score: 0.0,
            arrow_area: 0,
            ring_fit_err: 99.0,
            m_badge_score: 0.0,
        };
    }

    let mut arrow_area = 0usize;
    for y in (y1 as usize)..(y2 as usize) {
        for x in (x1 as usize)..(x2 as usize) {
            let bgr = frame.pixel(x, y);
            let hsv = bgr_to_hsv_pixel(bgr[0], bgr[1], bgr[2]);
            if (10..=30).contains(&hsv[0]) && hsv[1] >= 150 && hsv[2] >= 175 {
                arrow_area += 1;
            }
        }
    }

    let expected_area = (0.022 * r * r).max(30.0);
    let arrow_score = (arrow_area as f64 / (0.65 * expected_area)).clamp(0.0, 1.0);

    let (m_score, m_in_bounds) = measure_m_badge(frame, geom, anchor);
    if arrow_score < 0.20 && m_score < 0.50 {
        return PresenceResult {
            present: false,
            score: 0.1 * m_score,
            arrow_area,
            ring_fit_err: 99.0,
            m_badge_score: m_score,
        };
    }

    let (_, fit_err, inliers) = fit_outer_ring(frame, geom, 24);
    let ring_score = if inliers >= 24 {
        (1.0 - (fit_err - 0.6) / 2.2).clamp(0.0, 1.0)
    } else {
        0.0
    };

    let score = 0.50 * arrow_score + 0.30 * m_score + 0.20 * ring_score;
    let present = if m_in_bounds && m_score < 0.35 {
        false
    } else {
        (arrow_score >= 0.45 && (m_score >= 0.45 || ring_score >= 0.45))
            || (score >= 0.68 && arrow_score >= 0.30)
    };

    PresenceResult {
        present,
        score,
        arrow_area,
        ring_fit_err: fit_err,
        m_badge_score: m_score,
    }
}
