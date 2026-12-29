pub mod calibration;
pub mod features;
pub mod live_engine;
pub mod matcher;
pub mod route_optimizer;
pub mod tracker;
pub mod win_capture;

/// Compact row-major BGR8 image matching OpenCV channel layout (`[b, g, r]`).
#[derive(Clone)]
pub struct BgrImage {
    pub width: usize,
    pub height: usize,
    pub data: Vec<u8>, // len == width * height * 3
}

impl BgrImage {
    pub fn new(width: usize, height: usize) -> Self {
        Self {
            width,
            height,
            data: vec![0u8; width * height * 3],
        }
    }

    #[inline]
    pub fn pixel(&self, x: usize, y: usize) -> [u8; 3] {
        let i = (y * self.width + x) * 3;
        [self.data[i], self.data[i + 1], self.data[i + 2]]
    }

    #[inline]
    pub fn set_pixel(&mut self, x: usize, y: usize, bgr: [u8; 3]) {
        let i = (y * self.width + x) * 3;
        self.data[i] = bgr[0];
        self.data[i + 1] = bgr[1];
        self.data[i + 2] = bgr[2];
    }

    pub fn mean_and_max(&self) -> (f64, u8) {
        if self.data.is_empty() {
            return (0.0, 0);
        }
        let mut sum: u64 = 0;
        let mut mx: u8 = 0;
        for &v in &self.data {
            sum += v as u64;
            if v > mx {
                mx = v;
            }
        }
        (sum as f64 / self.data.len() as f64, mx)
    }

    pub fn crop_with_zero_pad(&self, x1: isize, y1: isize, out_w: usize, out_h: usize) -> BgrImage {
        let mut out = BgrImage::new(out_w, out_h);
        let w = self.width as isize;
        let h = self.height as isize;
        for oy in 0..out_h {
            let sy = y1 + oy as isize;
            if sy < 0 || sy >= h {
                continue;
            }
            let src_x_start = x1.max(0);
            let src_x_end = (x1 + out_w as isize).min(w);
            if src_x_end <= src_x_start {
                continue;
            }
            let dst_x_start = (src_x_start - x1) as usize;
            let count = (src_x_end - src_x_start) as usize;
            let src_off = ((sy as usize) * self.width + (src_x_start as usize)) * 3;
            let dst_off = (oy * out_w + dst_x_start) * 3;
            out.data[dst_off..dst_off + count * 3]
                .copy_from_slice(&self.data[src_off..src_off + count * 3]);
        }
        out
    }

    pub fn to_rgb_vec(&self) -> Vec<u8> {
        let mut rgb = vec![0u8; self.data.len()];
        let (src_chunks, _) = self.data.as_chunks::<3>();
        let (dst_chunks, _) = rgb.as_chunks_mut::<3>();
        for (src, dst) in src_chunks.iter().zip(dst_chunks.iter_mut()) {
            dst[0] = src[2];
            dst[1] = src[1];
            dst[2] = src[0];
        }
        rgb
    }
}

/// Convert BGR pixel to OpenCV HSV (`H in [0, 179]`, `S in [0, 255]`, `V in [0, 255]`).
#[inline]
pub fn bgr_to_hsv_pixel(b: u8, g: u8, r: u8) -> [u8; 3] {
    let rf = r as f32;
    let gf = g as f32;
    let bf = b as f32;
    let max_v = rf.max(gf).max(bf);
    let min_v = rf.min(gf).min(bf);
    let delta = max_v - min_v;

    let v = max_v as u8;
    let s = if max_v > 0.0 {
        ((delta * 255.0) / max_v).round().clamp(0.0, 255.0) as u8
    } else {
        0
    };
    let h = if delta <= 0.0 {
        0
    } else {
        let mut hue_deg = if (max_v - rf).abs() < 1e-6 {
            60.0 * ((gf - bf) / delta)
        } else if (max_v - gf).abs() < 1e-6 {
            120.0 + 60.0 * ((bf - rf) / delta)
        } else {
            240.0 + 60.0 * ((rf - gf) / delta)
        };
        if hue_deg < 0.0 {
            hue_deg += 360.0;
        }
        let h_cv = (hue_deg * 0.5).round() as i32;
        ((h_cv % 180) + 180) as u8 % 180
    };
    [h, s, v]
}

/// Exact OpenCV BGR2GRAY (`0.114*B + 0.587*G + 0.299*R`).
pub fn bgr_to_gray(img: &BgrImage) -> Vec<u8> {
    let mut out = Vec::with_capacity(img.width * img.height);
    for px in img.data.as_chunks::<3>().0 {
        let y = (0.114 * px[0] as f32 + 0.587 * px[1] as f32 + 0.299 * px[2] as f32)
            .round()
            .clamp(0.0, 255.0) as u8;
        out.push(y);
    }
    out
}

/// Exact OpenCV BGR2HSV buffer (`len == width * height * 3`).
pub fn bgr_to_hsv(img: &BgrImage) -> Vec<u8> {
    let mut out = Vec::with_capacity(img.data.len());
    for px in img.data.as_chunks::<3>().0 {
        let hsv = bgr_to_hsv_pixel(px[0], px[1], px[2]);
        out.extend_from_slice(&hsv);
    }
    out
}

/// Bilinear sample of grayscale image (matching `cv2.remap(..., INTER_LINEAR)`).
#[inline]
pub fn sample_gray_bilinear(gray: &[u8], w: usize, h: usize, x: f32, y: f32) -> f32 {
    let x0 = x.floor() as isize;
    let y0 = y.floor() as isize;
    let fx = x - x0 as f32;
    let fy = y - y0 as f32;
    let x0c = x0.clamp(0, w as isize - 1) as usize;
    let x1c = (x0 + 1).clamp(0, w as isize - 1) as usize;
    let y0c = y0.clamp(0, h as isize - 1) as usize;
    let y1c = (y0 + 1).clamp(0, h as isize - 1) as usize;

    let v00 = gray[y0c * w + x0c] as f32;
    let v10 = gray[y0c * w + x1c] as f32;
    let v01 = gray[y1c * w + x0c] as f32;
    let v11 = gray[y1c * w + x1c] as f32;

    let top = v00 + (v10 - v00) * fx;
    let bot = v01 + (v11 - v01) * fx;
    top + (bot - top) * fy
}

/// Area-averaging resize for BGR downsampling (and bilinear for upsampling).
pub fn resize_bgr(img: &BgrImage, new_w: usize, new_h: usize) -> BgrImage {
    if new_w == img.width && new_h == img.height {
        return img.clone();
    }
    let mut out = BgrImage::new(new_w, new_h);
    let sw = img.width;
    let sh = img.height;

    if new_w <= sw && new_h <= sh {
        // Exact box-area integration (matches OpenCV INTER_AREA)
        let scale_x = sw as f32 / new_w as f32;
        let scale_y = sh as f32 / new_h as f32;
        for oy in 0..new_h {
            let sy0 = oy as f32 * scale_y;
            let sy1 = ((oy + 1) as f32 * scale_y).min(sh as f32);
            let iy0 = sy0.floor() as usize;
            let iy1 = (sy1.ceil() as usize).min(sh);
            for ox in 0..new_w {
                let sx0 = ox as f32 * scale_x;
                let sx1 = ((ox + 1) as f32 * scale_x).min(sw as f32);
                let ix0 = sx0.floor() as usize;
                let ix1 = (sx1.ceil() as usize).min(sw);
                let mut acc = [0.0f32; 3];
                let mut wsum = 0.0f32;
                for sy in iy0..iy1 {
                    let wy = ((sy as f32 + 1.0).min(sy1) - (sy as f32).max(sy0)).max(0.0);
                    if wy <= 0.0 {
                        continue;
                    }
                    let row_off = sy * sw;
                    for sx in ix0..ix1 {
                        let wx = ((sx as f32 + 1.0).min(sx1) - (sx as f32).max(sx0)).max(0.0);
                        let wt = wx * wy;
                        if wt <= 0.0 {
                            continue;
                        }
                        let idx = (row_off + sx) * 3;
                        acc[0] += img.data[idx] as f32 * wt;
                        acc[1] += img.data[idx + 1] as f32 * wt;
                        acc[2] += img.data[idx + 2] as f32 * wt;
                        wsum += wt;
                    }
                }
                let inv = if wsum > 0.0 { 1.0 / wsum } else { 0.0 };
                let dst = (oy * new_w + ox) * 3;
                out.data[dst] = (acc[0] * inv).round().clamp(0.0, 255.0) as u8;
                out.data[dst + 1] = (acc[1] * inv).round().clamp(0.0, 255.0) as u8;
                out.data[dst + 2] = (acc[2] * inv).round().clamp(0.0, 255.0) as u8;
            }
        }
    } else {
        // Bilinear upsampling (pixel-center aligned like OpenCV)
        let scale_x = sw as f32 / new_w as f32;
        let scale_y = sh as f32 / new_h as f32;
        for oy in 0..new_h {
            let fy = (oy as f32 + 0.5) * scale_y - 0.5;
            let y0 = fy.floor() as isize;
            let wy = fy - y0 as f32;
            let y0c = y0.clamp(0, sh as isize - 1) as usize;
            let y1c = (y0 + 1).clamp(0, sh as isize - 1) as usize;
            for ox in 0..new_w {
                let fx = (ox as f32 + 0.5) * scale_x - 0.5;
                let x0 = fx.floor() as isize;
                let wx = fx - x0 as f32;
                let x0c = x0.clamp(0, sw as isize - 1) as usize;
                let x1c = (x0 + 1).clamp(0, sw as isize - 1) as usize;

                let p00 = (y0c * sw + x0c) * 3;
                let p10 = (y0c * sw + x1c) * 3;
                let p01 = (y1c * sw + x0c) * 3;
                let p11 = (y1c * sw + x1c) * 3;
                let dst = (oy * new_w + ox) * 3;
                for c in 0..3 {
                    let top = img.data[p00 + c] as f32 * (1.0 - wx) + img.data[p10 + c] as f32 * wx;
                    let bot = img.data[p01 + c] as f32 * (1.0 - wx) + img.data[p11 + c] as f32 * wx;
                    out.data[dst + c] = (top * (1.0 - wy) + bot * wy).round().clamp(0.0, 255.0) as u8;
                }
            }
        }
    }
    out
}

/// Area-averaging resize for single-channel f32 mask (matches `cv2.resize(..., INTER_AREA)`).
pub fn resize_area_f32(src: &[f32], sw: usize, sh: usize, nw: usize, nh: usize) -> Vec<f32> {
    let mut out = vec![0.0f32; nw * nh];
    if nw == 0 || nh == 0 || sw == 0 || sh == 0 {
        return out;
    }
    let scale_x = sw as f32 / nw as f32;
    let scale_y = sh as f32 / nh as f32;
    for oy in 0..nh {
        let sy0 = oy as f32 * scale_y;
        let sy1 = ((oy + 1) as f32 * scale_y).min(sh as f32);
        let iy0 = sy0.floor() as usize;
        let iy1 = (sy1.ceil() as usize).min(sh);
        for ox in 0..nw {
            let sx0 = ox as f32 * scale_x;
            let sx1 = ((ox + 1) as f32 * scale_x).min(sw as f32);
            let ix0 = sx0.floor() as usize;
            let ix1 = (sx1.ceil() as usize).min(sw);
            let mut acc = 0.0f32;
            let mut wsum = 0.0f32;
            for sy in iy0..iy1 {
                let wy = ((sy as f32 + 1.0).min(sy1) - (sy as f32).max(sy0)).max(0.0);
                if wy <= 0.0 {
                    continue;
                }
                let row_off = sy * sw;
                for sx in ix0..ix1 {
                    let wx = ((sx as f32 + 1.0).min(sx1) - (sx as f32).max(sx0)).max(0.0);
                    let wt = wx * wy;
                    if wt <= 0.0 {
                        continue;
                    }
                    acc += src[row_off + sx] * wt;
                    wsum += wt;
                }
            }
            out[oy * nw + ox] = if wsum > 0.0 { acc / wsum } else { 0.0 };
        }
    }
    out
}

#[inline]
fn reflect101(idx: isize, len: usize) -> usize {
    if len <= 1 {
        return 0;
    }
    let mut i = idx;
    let max_i = (len - 1) as isize;
    while i < 0 || i > max_i {
        if i < 0 {
            i = -i;
        }
        if i > max_i {
            i = 2 * max_i - i;
        }
    }
    i as usize
}

/// Separable Gaussian blur with `BORDER_REFLECT_101` (exact match to `cv2.GaussianBlur`).
pub fn gaussian_blur_f32(src: &[f32], w: usize, h: usize, ksize: usize, sigma: f32) -> Vec<f32> {
    let k = if ksize.is_multiple_of(2) { ksize + 1 } else { ksize }.max(3);
    let r = (k / 2) as isize;
    let mut kernel = vec![0.0f32; k];
    let inv2s2 = 1.0 / (2.0 * sigma * sigma);
    let mut sum = 0.0f32;
    for (i, slot) in kernel.iter_mut().enumerate() {
        let d = i as isize - r;
        let v = (-(d * d) as f32 * inv2s2).exp();
        *slot = v;
        sum += v;
    }
    for v in &mut kernel {
        *v /= sum;
    }

    let mut tmp = vec![0.0f32; w * h];
    for y in 0..h {
        let row = &src[y * w..(y + 1) * w];
        let out_row = &mut tmp[y * w..(y + 1) * w];
        for (x, out_val) in out_row.iter_mut().enumerate() {
            let mut acc = 0.0f32;
            for (ki, &kv) in kernel.iter().enumerate() {
                let sx = reflect101(x as isize + ki as isize - r, w);
                acc += row[sx] * kv;
            }
            *out_val = acc;
        }
    }

    let mut out = vec![0.0f32; w * h];
    for y in 0..h {
        for x in 0..w {
            let mut acc = 0.0f32;
            for (ki, &kv) in kernel.iter().enumerate() {
                let sy = reflect101(y as isize + ki as isize - r, h);
                acc += tmp[sy * w + x] * kv;
            }
            out[y * w + x] = acc;
        }
    }
    out
}

/// Separable square box dilation (`ksize x ksize` all-ones structuring element) on bool mask.
pub fn dilate_box_bool(src: &[bool], w: usize, h: usize, ksize: usize) -> Vec<bool> {
    let r = (ksize / 2) as isize;
    let mut tmp = vec![false; w * h];
    for y in 0..h {
        let row_off = y * w;
        for x in 0..w {
            let x0 = (x as isize - r).max(0) as usize;
            let x1 = (x as isize + r).min(w as isize - 1) as usize;
            let mut any = false;
            for sx in x0..=x1 {
                if src[row_off + sx] {
                    any = true;
                    break;
                }
            }
            tmp[row_off + x] = any;
        }
    }
    let mut out = vec![false; w * h];
    for y in 0..h {
        let y0 = (y as isize - r).max(0) as usize;
        let y1 = (y as isize + r).min(h as isize - 1) as usize;
        for x in 0..w {
            let mut any = false;
            for sy in y0..=y1 {
                if tmp[sy * w + x] {
                    any = true;
                    break;
                }
            }
            out[y * w + x] = any;
        }
    }
    out
}

/// Felzenszwalb-Huttenlocher 1D squared Euclidean distance transform.
fn edt_1d(f: &[f32], d: &mut [f32], v: &mut [usize], z: &mut [f32]) {
    let n = f.len();
    if n == 0 {
        return;
    }
    let mut k: usize = 0;
    v[0] = 0;
    z[0] = f32::NEG_INFINITY;
    z[1] = f32::INFINITY;

    for q in 1..n {
        let fq = f[q];
        loop {
            let vk = v[k];
            let s = ((fq + (q * q) as f32) - (f[vk] + (vk * vk) as f32))
                / (2.0 * (q as f32 - vk as f32));
            if s <= z[k] {
                if k == 0 {
                    v[0] = q;
                    z[0] = f32::NEG_INFINITY;
                    z[1] = f32::INFINITY;
                    break;
                }
                k -= 1;
            } else {
                k += 1;
                v[k] = q;
                z[k] = s;
                z[k + 1] = f32::INFINITY;
                break;
            }
        }
    }

    k = 0;
    for (q, d_slot) in d.iter_mut().enumerate().take(n) {
        while z[k + 1] < q as f32 {
            k += 1;
        }
        let dq = q as f32 - v[k] as f32;
        *d_slot = dq * dq + f[v[k]];
    }
}

/// Exact O(W*H) L2 Euclidean distance transform: returns distance from each pixel to the nearest
/// `feature_mask[i] == true` pixel (equivalent to `cv2.distanceTransform(~feature_mask, DIST_L2, 5)`).
pub fn distance_transform_l2(feature_mask: &[bool], w: usize, h: usize) -> Vec<f32> {
    const INF: f32 = 1e12;
    let n = w * h;
    let mut any_feat = false;
    let mut grid = vec![INF; n];
    for (i, &is_feat) in feature_mask.iter().enumerate() {
        if is_feat {
            grid[i] = 0.0;
            any_feat = true;
        }
    }
    if !any_feat {
        return vec![(w.max(h) as f32) * 2.0; n];
    }

    let max_dim = w.max(h);
    let mut f_buf = vec![0.0f32; max_dim];
    let mut d_buf = vec![0.0f32; max_dim];
    let mut v_buf = vec![0usize; max_dim];
    let mut z_buf = vec![0.0f32; max_dim + 1];

    // Pass 1: columns
    for x in 0..w {
        for y in 0..h {
            f_buf[y] = grid[y * w + x];
        }
        edt_1d(&f_buf[..h], &mut d_buf[..h], &mut v_buf[..h], &mut z_buf[..=h]);
        for y in 0..h {
            grid[y * w + x] = d_buf[y];
        }
    }

    // Pass 2: rows
    for y in 0..h {
        let row_off = y * w;
        f_buf[..w].copy_from_slice(&grid[row_off..row_off + w]);
        edt_1d(&f_buf[..w], &mut d_buf[..w], &mut v_buf[..w], &mut z_buf[..=w]);
        for x in 0..w {
            grid[row_off + x] = d_buf[x].max(0.0).sqrt();
        }
    }
    grid
}

/// 8-connected components with area and centroid (equivalent to `cv2.connectedComponentsWithStats`).
pub struct ConnectedComponent {
    pub label: u32,
    pub area: usize,
    pub cx: f64,
    pub cy: f64,
}

pub fn connected_components_8(mask: &[bool], w: usize, h: usize) -> (Vec<u32>, Vec<ConnectedComponent>) {
    let mut labels = vec![0u32; w * h];
    let mut comps = Vec::new();
    let mut queue = Vec::new();
    let mut next_label: u32 = 1;

    for y in 0..h {
        for x in 0..w {
            let idx = y * w + x;
            if !mask[idx] || labels[idx] != 0 {
                continue;
            }
            let lbl = next_label;
            next_label += 1;
            labels[idx] = lbl;
            queue.clear();
            queue.push((x, y));

            let mut area = 0usize;
            let mut sum_x = 0.0f64;
            let mut sum_y = 0.0f64;

            while let Some((cx, cy)) = queue.pop() {
                area += 1;
                sum_x += cx as f64;
                sum_y += cy as f64;
                let y0 = cy.saturating_sub(1);
                let y1 = (cy + 1).min(h - 1);
                let x0 = cx.saturating_sub(1);
                let x1 = (cx + 1).min(w - 1);
                for ny in y0..=y1 {
                    for nx in x0..=x1 {
                        let nidx = ny * w + nx;
                        if mask[nidx] && labels[nidx] == 0 {
                            labels[nidx] = lbl;
                            queue.push((nx, ny));
                        }
                    }
                }
            }
            comps.push(ConnectedComponent {
                label: lbl,
                area,
                cx: sum_x / area as f64,
                cy: sum_y / area as f64,
            });
        }
    }
    (labels, comps)
}
