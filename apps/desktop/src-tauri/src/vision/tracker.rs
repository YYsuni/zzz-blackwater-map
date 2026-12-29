//! 2D constant-velocity Kalman filter and PlayerPose v1 tracking state machine.
//! Direct pure-Rust port of `vision-lab/tracker.py`.

use serde::Serialize;

use super::calibration::PresenceResult;
use super::features::MinimapFeatures;
use super::matcher::{match_frame, MapWorldIndex, MatchCandidate, SurfaceHit};

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PosePayload {
    pub floor: i32,
    pub sublayer_id: String,
    pub surface_id: String,
    pub x: f64,
    pub y: f64,
    pub z: f64,
    pub yaw_deg: Option<f64>,
    pub view_yaw_deg: Option<f64>,
    pub view_fov_deg: Option<f64>,
}

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PlayerPoseEvent {
    pub v: u32,
    pub map_id: &'static str,
    pub map_version: String,
    pub session_id: String,
    pub source: &'static str,
    pub seq: u64,
    pub t_capture_ms: u64,
    pub status: &'static str,
    pub confidence: f64,
    pub pose: Option<PosePayload>,
    pub link_id: Option<String>,
}

#[inline]
fn round_to(v: f64, decimals: i32) -> f64 {
    let f = 10f64.powi(decimals);
    (v * f).round() / f
}

fn mat4_mul(a: &[[f64; 4]; 4], b: &[[f64; 4]; 4]) -> [[f64; 4]; 4] {
    let mut out = [[0.0f64; 4]; 4];
    for i in 0..4 {
        for j in 0..4 {
            let mut s = 0.0;
            for k in 0..4 {
                s += a[i][k] * b[k][j];
            }
            out[i][j] = s;
        }
    }
    out
}

fn mat4_transpose(a: &[[f64; 4]; 4]) -> [[f64; 4]; 4] {
    let mut out = [[0.0f64; 4]; 4];
    for i in 0..4 {
        for j in 0..4 {
            out[i][j] = a[j][i];
        }
    }
    out
}

/// Lightweight Kalman filter over `[x, z, vx, vz]` in map units / seconds.
pub struct ConstantVelocityKalman2D {
    process_accel_std: f64,
    meas_std: f64,
    state: Option<[f64; 4]>,
    cov: Option<[[f64; 4]; 4]>,
    last_t_ms: Option<i64>,
}

impl ConstantVelocityKalman2D {
    pub fn new(process_accel_std: f64, meas_std: f64) -> Self {
        Self {
            process_accel_std,
            meas_std,
            state: None,
            cov: None,
            last_t_ms: None,
        }
    }

    pub fn reset(&mut self) {
        self.state = None;
        self.cov = None;
        self.last_t_ms = None;
    }

    pub fn predict(&mut self, t_ms: i64) -> Option<(f64, f64)> {
        let state = self.state?;
        let cov = self.cov?;
        let last_t = self.last_t_ms?;

        let dt = ((t_ms - last_t) as f64 / 1000.0).clamp(0.0, 0.5);
        if dt <= 1e-6 {
            return Some((state[0], state[1]));
        }

        let f = [
            [1.0, 0.0, dt, 0.0],
            [0.0, 1.0, 0.0, dt],
            [0.0, 0.0, 0.92, 0.0],
            [0.0, 0.0, 0.0, 0.92],
        ];
        let qa = self.process_accel_std * self.process_accel_std;
        let dt2 = dt * dt;
        let dt3 = dt2 * dt;
        let dt4 = dt2 * dt2;
        let q = [
            [qa * 0.25 * dt4, 0.0, qa * 0.5 * dt3, 0.0],
            [0.0, qa * 0.25 * dt4, 0.0, qa * 0.5 * dt3],
            [qa * 0.5 * dt3, 0.0, qa * dt2, 0.0],
            [0.0, qa * 0.5 * dt3, 0.0, qa * dt2],
        ];

        let mut new_state = [0.0f64; 4];
        for i in 0..4 {
            new_state[i] = f[i][0] * state[0]
                + f[i][1] * state[1]
                + f[i][2] * state[2]
                + f[i][3] * state[3];
        }
        let fp = mat4_mul(&f, &cov);
        let ft = mat4_transpose(&f);
        let mut new_cov = mat4_mul(&fp, &ft);
        for i in 0..4 {
            for j in 0..4 {
                new_cov[i][j] += q[i][j];
            }
        }

        self.state = Some(new_state);
        self.cov = Some(new_cov);
        self.last_t_ms = Some(t_ms);
        Some((new_state[0], new_state[1]))
    }

    pub fn update(&mut self, x: f64, z: f64, t_ms: i64, meas_scale: f64) -> (f64, f64) {
        let (mut state, cov) = match (self.state, self.cov) {
            (Some(s), Some(c)) => (s, c),
            _ => {
                self.state = Some([x, z, 0.0, 0.0]);
                self.cov = Some([
                    [1.0, 0.0, 0.0, 0.0],
                    [0.0, 1.0, 0.0, 0.0],
                    [0.0, 0.0, 25.0, 0.0],
                    [0.0, 0.0, 0.0, 25.0],
                ]);
                self.last_t_ms = Some(t_ms);
                return (x, z);
            }
        };

        // H = [[1,0,0,0], [0,1,0,0]]
        let y0 = x - state[0];
        let y1 = z - state[1];
        let r_var = (self.meas_std * meas_scale).powi(2);

        // S = H * P * H^T + R (2x2)
        let s00 = cov[0][0] + r_var;
        let s01 = cov[0][1];
        let s10 = cov[1][0];
        let s11 = cov[1][1] + r_var;
        let det = s00 * s11 - s01 * s10;
        let inv_det = if det.abs() > 1e-12 { 1.0 / det } else { 0.0 };
        let si00 = s11 * inv_det;
        let si01 = -s01 * inv_det;
        let si10 = -s10 * inv_det;
        let si11 = s00 * inv_det;

        // K = P * H^T * S^-1 (4x2)
        let mut k = [[0.0f64; 2]; 4];
        for i in 0..4 {
            k[i][0] = cov[i][0] * si00 + cov[i][1] * si10;
            k[i][1] = cov[i][0] * si01 + cov[i][1] * si11;
        }

        for i in 0..4 {
            state[i] += k[i][0] * y0 + k[i][1] * y1;
        }

        // (I - K * H) * P
        let mut ikh = [
            [1.0, 0.0, 0.0, 0.0],
            [0.0, 1.0, 0.0, 0.0],
            [0.0, 0.0, 1.0, 0.0],
            [0.0, 0.0, 0.0, 1.0],
        ];
        for i in 0..4 {
            ikh[i][0] -= k[i][0];
            ikh[i][1] -= k[i][1];
        }
        let new_cov = mat4_mul(&ikh, &cov);

        self.state = Some(state);
        self.cov = Some(new_cov);
        self.last_t_ms = Some(t_ms);
        (state[0], state[1])
    }
}

pub struct PoseTracker {
    pub session_id: String,
    pub source: &'static str,
    pub map_version: String,
    pub min_track_confidence: f64,
    pub max_track_sym: f64,
    pub link_entry_radius: f64,

    pub kf: ConstantVelocityKalman2D,
    pub seq: u64,
    pub last_floor: Option<i32>,
    pub last_sublayer: Option<String>,
    pub last_x: Option<f64>,
    pub last_y: Option<f64>,
    pub last_z: Option<f64>,
    pub active_link_id: Option<String>,
    pub expected_sublayer_after_link: Option<String>,
    pub absent_streak: usize,
    pub tracking_frames_since_global: usize,
    pub last_reject_reason: Option<String>,
}

impl PoseTracker {
    pub fn new(map_version: &str, session_id: String, source: &'static str) -> Self {
        Self {
            session_id,
            source,
            map_version: map_version.to_string(),
            min_track_confidence: 0.42,
            max_track_sym: 1.85,
            link_entry_radius: 10.0,
            kf: ConstantVelocityKalman2D::new(16.0, 0.65),
            seq: 0,
            last_floor: None,
            last_sublayer: None,
            last_x: None,
            last_y: None,
            last_z: None,
            active_link_id: None,
            expected_sublayer_after_link: None,
            absent_streak: 0,
            tracking_frames_since_global: 0,
            last_reject_reason: None,
        }
    }

    pub fn trigger_relocalize(&mut self) {
        self.kf.reset();
        self.last_sublayer = None;
        self.active_link_id = None;
        self.expected_sublayer_after_link = None;
        self.tracking_frames_since_global = 999;
    }

    fn make_event(
        &mut self,
        t_ms: i64,
        status: &'static str,
        confidence: f64,
        pose: Option<PosePayload>,
        link_id: Option<String>,
    ) -> PlayerPoseEvent {
        let ev = PlayerPoseEvent {
            v: 1,
            map_id: "blackwater",
            map_version: self.map_version.clone(),
            session_id: self.session_id.clone(),
            source: self.source,
            seq: self.seq,
            t_capture_ms: t_ms.max(0) as u64,
            status,
            confidence: round_to(confidence.clamp(0.0, 1.0), 4),
            pose,
            link_id,
        };
        self.seq += 1;
        ev
    }

    pub fn step(
        &mut self,
        index: &MapWorldIndex,
        t_ms: i64,
        presence: PresenceResult,
        feats: Option<&MinimapFeatures>,
        ppu: f64,
    ) -> (PlayerPoseEvent, Option<MatchCandidate>) {
        // Case 1: Minimap UI is hidden
        let Some(feats) = feats.filter(|_| presence.present) else {
            self.absent_streak += 1;
            if let Some(lid) = self.active_link_id.clone() {
                self.last_reject_reason = Some("in_transition".to_string());
                return (self.make_event(t_ms, "transition", 0.85, None, Some(lid)), None);
            }
            if self.absent_streak <= 2 && self.last_sublayer.is_some() {
                self.last_reject_reason = Some("presence_debounce".to_string());
                return (self.make_event(t_ms, "uncertain", 0.25, None, None), None);
            }
            if let (Some(lf), Some(lsub), Some(lx), Some(lz)) = (
                self.last_floor,
                self.last_sublayer.as_deref(),
                self.last_x,
                self.last_z,
            ) {
                if let Some((lk, target_sub)) =
                    index.find_nearby_link(lf, lsub, lx, lz, self.link_entry_radius)
                {
                    let lid = lk.id.clone();
                    self.active_link_id = Some(lid.clone());
                    self.expected_sublayer_after_link = Some(target_sub.to_string());
                    self.kf.reset();
                    self.last_reject_reason = Some("entered_link".to_string());
                    return (
                        self.make_event(t_ms, "transition", 0.85, None, Some(lid)),
                        None,
                    );
                }
            }
            self.kf.reset();
            self.last_reject_reason = Some("minimap_absent".to_string());
            return (self.make_event(t_ms, "lost", 0.0, None, None), None);
        };

        // Case 2: Minimap visible
        self.absent_streak = 0;
        let pred_xz = self.kf.predict(t_ms);
        let use_local =
            self.active_link_id.is_none() && self.last_sublayer.is_some() && pred_xz.is_some();

        let mut cand = if self.active_link_id.is_some() && self.expected_sublayer_after_link.is_some()
        {
            let expected = self.expected_sublayer_after_link.clone().unwrap();
            let first = match_frame(
                index,
                feats,
                ppu,
                None,
                None,
                14.0,
                1.55,
                Some(&[expected]),
            );
            if first
                .as_ref()
                .is_none_or(|c| c.sym_chamfer > self.max_track_sym)
            {
                match_frame(index, feats, ppu, None, None, 14.0, 1.55, None)
            } else {
                first
            }
        } else if use_local {
            let mut c = match_frame(
                index,
                feats,
                ppu,
                self.last_sublayer.as_deref(),
                pred_xz,
                12.0,
                self.max_track_sym,
                None,
            );
            if let Some(ref cur) = c {
                if cur.used_local_window {
                    let local_healthy = cur.inlier_ratio >= 0.85 && cur.sym_chamfer <= 1.55;
                    let check_interval = if local_healthy { 240 } else { 25 };
                    if self.tracking_frames_since_global >= check_interval {
                        let g_cand = match_frame(index, feats, ppu, None, None, 14.0, 1.55, None);
                        self.tracking_frames_since_global = 0;
                        if let Some(gc) = g_cand {
                            if gc.sym_chamfer <= self.max_track_sym
                                && gc.sym_chamfer + 0.35 < cur.sym_chamfer
                            {
                                c = Some(gc);
                            }
                        }
                    }
                }
            }
            c
        } else {
            match_frame(index, feats, ppu, None, None, 14.0, 1.55, None)
        };

        let Some(c) = cand.take() else {
            self.last_reject_reason = Some(format!("no_match(edges={})", feats.edge_count));
            return (self.make_event(t_ms, "uncertain", 0.1, None, None), None);
        };

        if c.sym_chamfer > self.max_track_sym || c.confidence < self.min_track_confidence {
            if c.sym_chamfer > self.max_track_sym {
                self.last_reject_reason = Some(format!(
                    "high_sym({:.2}>{:.2},sub={})",
                    c.sym_chamfer, self.max_track_sym, c.sublayer_id
                ));
            } else {
                self.last_reject_reason = Some(format!(
                    "low_conf({:.2}<{:.2},sub={})",
                    c.confidence, self.min_track_confidence, c.sublayer_id
                ));
            }
            let conf = c.confidence;
            return (self.make_event(t_ms, "uncertain", conf, None, None), Some(c));
        }

        let jumped = self.last_sublayer.as_deref().is_some_and(|lsub| {
            c.sublayer_id != lsub
                || self.last_x.zip(self.last_z).is_some_and(|(lx, lz)| {
                    (c.x - lx).hypot(c.z - lz) > 18.0
                })
        });
        if jumped || self.active_link_id.is_some() {
            self.kf.reset();
            self.tracking_frames_since_global = 0;
        } else if c.used_local_window {
            self.tracking_frames_since_global += 1;
        } else {
            self.tracking_frames_since_global = 0;
        }

        let meas_scale = 1.0 + (c.sym_chamfer - 0.8).max(0.0) * 1.2;
        let (mut sx, mut sz) = self.kf.update(c.x, c.z, t_ms, meas_scale);

        let near_any = index.find_nearby_link(c.floor, &c.sublayer_id, sx, sz, 5.5);
        let snap_tol = if near_any.is_some() { 3.2 } else { 1.5 };
        let prev_y = if self.last_sublayer.as_deref() == Some(c.sublayer_id.as_str()) {
            self.last_y
        } else {
            None
        };

        let mut hit = index.resolve_surface(c.floor, &c.sublayer_id, sx, sz, prev_y, snap_tol);
        if hit.is_none() {
            hit = index.resolve_surface(c.floor, &c.sublayer_id, c.x, c.z, prev_y, snap_tol);
            if hit.is_some() {
                sx = c.x;
                sz = c.z;
                self.kf.reset();
                self.kf.update(sx, sz, t_ms, 1.0);
            }
        }
        if hit.is_none() {
            if let Some((lk, _)) = near_any {
                for ep in [&lk.from, &lk.to] {
                    if ep.floor == c.floor && ep.sublayer_id == c.sublayer_id {
                        hit = Some(SurfaceHit {
                            surface_id: ep.surface_id.clone(),
                            floor: c.floor,
                            sublayer_id: c.sublayer_id.clone(),
                            y: ep.position.y,
                            snapped_dist: 0.0,
                        });
                        break;
                    }
                }
            }
        }

        let Some(hit) = hit else {
            self.last_reject_reason = Some(format!(
                "no_surface_hit({}@{:.1},{:.1})",
                c.sublayer_id, c.x, c.z
            ));
            let conf = c.confidence.min(0.45);
            return (self.make_event(t_ms, "uncertain", conf, None, None), Some(c));
        };

        self.last_reject_reason = None;
        self.active_link_id = None;
        self.expected_sublayer_after_link = None;
        self.last_floor = Some(hit.floor);
        self.last_sublayer = Some(hit.sublayer_id.clone());
        self.last_x = Some(sx);
        self.last_y = Some(hit.y);
        self.last_z = Some(sz);

        let norm_deg = |d: f64| {
            let r = round_to(d.rem_euclid(360.0), 2);
            if r >= 360.0 {
                0.0
            } else {
                r
            }
        };
        let yaw = feats.yaw_deg.map(norm_deg);
        let view_yaw = feats.view_yaw_deg.map(norm_deg);
        let view_fov = if view_yaw.is_some() {
            feats.view_fov_deg.map(|v| round_to(v, 1))
        } else {
            None
        };

        let pose = PosePayload {
            floor: hit.floor,
            sublayer_id: hit.sublayer_id,
            surface_id: hit.surface_id,
            x: round_to(sx, 3),
            y: round_to(hit.y, 3),
            z: round_to(sz, 3),
            yaw_deg: yaw,
            view_yaw_deg: view_yaw,
            view_fov_deg: view_fov,
        };
        let conf = c.confidence;
        (self.make_event(t_ms, "tracking", conf, Some(pose), None), Some(c))
    }
}
