"""2D constant-velocity Kalman filter and PlayerPose v1 tracking state machine."""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np

from calibration import PresenceResult
from features import MinimapFeatures
from matcher import MapWorldIndex, MatchCandidate, match_frame


class ConstantVelocityKalman2D:
    """Lightweight Kalman filter over [x, z, vx, vz] in map units / seconds."""

    def __init__(self, process_accel_std: float = 16.0, meas_std: float = 0.65):
        self.process_accel_std = process_accel_std
        self.meas_std = meas_std
        self.state: np.ndarray | None = None
        self.cov: np.ndarray | None = None
        self.last_t_ms: int | None = None

    def reset(self) -> None:
        self.state = None
        self.cov = None
        self.last_t_ms = None

    def predict(self, t_ms: int) -> tuple[float, float] | None:
        if self.state is None or self.cov is None or self.last_t_ms is None:
            return None
        dt = max(0.0, min(0.5, (t_ms - self.last_t_ms) / 1000.0))
        if dt <= 1e-6:
            return float(self.state[0]), float(self.state[1])
        mat_f = np.array(
            [
                [1.0, 0.0, dt, 0.0],
                [0.0, 1.0, 0.0, dt],
                [0.0, 0.0, 0.92, 0.0],
                [0.0, 0.0, 0.0, 0.92],
            ],
            dtype=np.float64,
        )
        q_a = self.process_accel_std ** 2
        dt2 = dt * dt
        dt3 = dt2 * dt
        dt4 = dt2 * dt2
        mat_q = q_a * np.array(
            [
                [0.25 * dt4, 0.0, 0.5 * dt3, 0.0],
                [0.0, 0.25 * dt4, 0.0, 0.5 * dt3],
                [0.5 * dt3, 0.0, dt2, 0.0],
                [0.0, 0.5 * dt3, 0.0, dt2],
            ],
            dtype=np.float64,
        )
        self.state = mat_f @ self.state
        self.cov = mat_f @ self.cov @ mat_f.T + mat_q
        self.last_t_ms = t_ms
        return float(self.state[0]), float(self.state[1])

    def update(self, x: float, z: float, t_ms: int, meas_scale: float = 1.0) -> tuple[float, float]:
        if self.state is None or self.cov is None:
            self.state = np.array([x, z, 0.0, 0.0], dtype=np.float64)
            self.cov = np.diag([1.0, 1.0, 25.0, 25.0]).astype(np.float64)
            self.last_t_ms = t_ms
            return x, z

        # Gate against teleport spikes if prediction is active
        mat_h = np.array([[1.0, 0.0, 0.0, 0.0], [0.0, 1.0, 0.0, 0.0]], dtype=np.float64)
        z_vec = np.array([x, z], dtype=np.float64)
        y_res = z_vec - mat_h @ self.state
        r_var = (self.meas_std * meas_scale) ** 2
        mat_r = np.diag([r_var, r_var]).astype(np.float64)
        mat_s = mat_h @ self.cov @ mat_h.T + mat_r
        mat_k = self.cov @ mat_h.T @ np.linalg.inv(mat_s)
        self.state = self.state + mat_k @ y_res
        self.cov = (np.eye(4) - mat_k @ mat_h) @ self.cov
        self.last_t_ms = t_ms
        return float(self.state[0]), float(self.state[1])


@dataclass
class FrameDiagnostics:
    event: dict[str, Any]
    match: MatchCandidate | None
    presence: PresenceResult
    latency_ms: float


class PoseTracker:
    """Wraps matching + Kalman smoothing + verified link transitions into PlayerPose v1 events."""

    def __init__(
        self,
        index: MapWorldIndex,
        session_id: str,
        source: str = "replay",
        min_track_confidence: float = 0.42,
        max_track_sym: float = 1.85,
        link_entry_radius: float = 10.0,
    ):
        self.index = index
        self.session_id = session_id
        self.source = source
        self.min_track_confidence = min_track_confidence
        self.max_track_sym = max_track_sym
        self.link_entry_radius = link_entry_radius

        self.kf = ConstantVelocityKalman2D()
        self.seq = 0
        self.last_floor: int | None = None
        self.last_sublayer: str | None = None
        self.last_x: float | None = None
        self.last_y: float | None = None
        self.last_z: float | None = None
        self.active_link_id: str | None = None
        self.expected_sublayer_after_link: str | None = None
        self.absent_streak = 0
        self.tracking_frames_since_global = 0
        self.last_reject_reason: str | None = None

    def _make_event(
        self,
        t_ms: int,
        status: str,
        confidence: float,
        pose: dict[str, Any] | None = None,
        link_id: str | None = None,
    ) -> dict[str, Any]:
        ev = {
            "v": 1,
            "mapId": "blackwater",
            "mapVersion": self.index.map_version,
            "sessionId": self.session_id,
            "source": self.source,
            "seq": self.seq,
            "tCaptureMs": int(max(0, t_ms)),
            "status": status,
            "confidence": round(float(max(0.0, min(1.0, confidence))), 4),
            "pose": pose,
            "linkId": link_id,
        }
        self.seq += 1
        return ev

    def step(
        self,
        t_ms: int,
        presence: PresenceResult,
        feats: MinimapFeatures | None,
        ppu: float,
    ) -> tuple[dict[str, Any], MatchCandidate | None]:
        # Case 1: Minimap UI is hidden (elevator cutscene / menu / black screen)
        if not presence.present or feats is None:
            self.absent_streak += 1
            if self.active_link_id is not None:
                self.last_reject_reason = "in_transition"
                return self._make_event(t_ms, "transition", 0.85, None, self.active_link_id), None

            # Debounce single-frame flashes before entering transition/lost
            if self.absent_streak <= 2 and self.last_sublayer is not None:
                self.last_reject_reason = "presence_debounce"
                return self._make_event(t_ms, "uncertain", 0.25, None, None), None

            if (
                self.last_floor is not None
                and self.last_sublayer is not None
                and self.last_x is not None
                and self.last_z is not None
            ):
                near = self.index.find_nearby_link(
                    self.last_floor,
                    self.last_sublayer,
                    self.last_x,
                    self.last_z,
                    max_dist=self.link_entry_radius,
                )
                if near is not None:
                    lk, target_sub = near
                    self.active_link_id = str(lk["id"])
                    self.expected_sublayer_after_link = target_sub
                    self.kf.reset()
                    self.last_reject_reason = "entered_link"
                    return self._make_event(t_ms, "transition", 0.85, None, self.active_link_id), None

            self.kf.reset()
            self.last_reject_reason = "minimap_absent"
            return self._make_event(t_ms, "lost", 0.0, None, None), None

        # Case 2: Minimap visible -> always try local window first when tracking so co-rendered
        # sublayers can never evict the true pose from global top-K forward peaks.
        self.absent_streak = 0
        pred_xz = self.kf.predict(t_ms)
        use_local = (
            self.active_link_id is None
            and self.last_sublayer is not None
            and pred_xz is not None
        )

        cand: MatchCandidate | None = None
        if self.active_link_id is not None and self.expected_sublayer_after_link is not None:
            # First try expected destination sublayer, then fall back to all 9 slices
            cand = match_frame(
                self.index,
                feats,
                ppu,
                candidate_sublayers=[self.expected_sublayer_after_link],
            )
            if cand is None or cand.sym_chamfer > self.max_track_sym:
                cand = match_frame(self.index, feats, ppu)
        elif use_local:
            cand = match_frame(
                self.index,
                feats,
                ppu,
                preferred_sublayer=self.last_sublayer,
                predicted_xz=pred_xz,
                local_radius_units=12.0,
                local_accept_sym=self.max_track_sym,
            )
            # Periodic global cross-check: avoid 50ms+ spikes while local tracking is rock-solid,
            # check sooner (25 frames) when quality degrades, or as a rare sanity check (240 frames) when healthy.
            if cand is not None and cand.used_local_window:
                local_healthy = cand.inlier_ratio >= 0.85 and cand.sym_chamfer <= 1.55
                check_interval = 240 if local_healthy else 25
                if self.tracking_frames_since_global >= check_interval:
                    g_cand = match_frame(self.index, feats, ppu)
                    self.tracking_frames_since_global = 0
                    if (
                        g_cand is not None
                        and g_cand.sym_chamfer <= self.max_track_sym
                        and g_cand.sym_chamfer + 0.35 < cand.sym_chamfer
                    ):
                        cand = g_cand
        else:
            cand = match_frame(self.index, feats, ppu)

        if cand is None or cand.sym_chamfer > self.max_track_sym or cand.confidence < self.min_track_confidence:
            if cand is None:
                self.last_reject_reason = f"no_match(edges={feats.edge_count})"
            elif cand.sym_chamfer > self.max_track_sym:
                self.last_reject_reason = f"high_sym({cand.sym_chamfer:.2f}>{self.max_track_sym:.2f},sub={cand.sublayer_id})"
            else:
                self.last_reject_reason = f"low_conf({cand.confidence:.2f}<{self.min_track_confidence:.2f},sub={cand.sublayer_id})"
            return self._make_event(t_ms, "uncertain", cand.confidence if cand else 0.1, None, None), cand

        # If sublayer changed unexpectedly or large jump (>18 units), reset KF and verify globally
        jumped = (
            self.last_sublayer is not None
            and (
                cand.sublayer_id != self.last_sublayer
                or (
                    self.last_x is not None
                    and self.last_z is not None
                    and math.hypot(cand.x - self.last_x, cand.z - self.last_z) > 18.0
                )
            )
        )
        if jumped or self.active_link_id is not None:
            self.kf.reset()
            self.tracking_frames_since_global = 0
        elif cand.used_local_window:
            self.tracking_frames_since_global += 1
        else:
            self.tracking_frames_since_global = 0

        meas_scale = 1.0 + max(0.0, cand.sym_chamfer - 0.8) * 1.2
        sx, sz = self.kf.update(cand.x, cand.z, t_ms, meas_scale=meas_scale)

        # Allow slightly wider snap tolerance when standing near/inside a verified shaft-adjacent link station
        near_any = self.index.find_nearby_link(cand.floor, cand.sublayer_id, sx, sz, max_dist=5.5)
        snap_tol = 3.2 if near_any is not None else 1.5
        hit = self.index.resolve_surface(
            cand.floor,
            cand.sublayer_id,
            sx,
            sz,
            prev_y=self.last_y if self.last_sublayer == cand.sublayer_id else None,
            snap_tolerance=snap_tol,
        )
        if hit is None:
            # Retry raw unsmoothed measurement if KF overshoot left surface boundary
            hit = self.index.resolve_surface(
                cand.floor,
                cand.sublayer_id,
                cand.x,
                cand.z,
                prev_y=self.last_y if self.last_sublayer == cand.sublayer_id else None,
                snap_tolerance=snap_tol,
            )
            if hit is not None:
                sx, sz = cand.x, cand.z
                self.kf.reset()
                self.kf.update(sx, sz, t_ms)
        if hit is None and near_any is not None:
            # Player stepped onto a shaft-adjacent elevator cab / moving platform just past the polygon lip
            lk, _ = near_any
            for side in ("from", "to"):
                ep = lk[side]
                if ep["floor"] == cand.floor and ep["sublayerId"] == cand.sublayer_id:
                    from matcher import SurfaceHit
                    hit = SurfaceHit(
                        str(ep["surfaceId"]),
                        cand.floor,
                        cand.sublayer_id,
                        float(ep["position"]["y"]),
                        0.0,
                    )
                    break

        if hit is None:
            self.last_reject_reason = f"no_surface_hit({cand.sublayer_id}@{cand.x:.1f},{cand.z:.1f})"
            return self._make_event(t_ms, "uncertain", min(0.45, cand.confidence), None, None), cand

        self.last_reject_reason = None

        self.active_link_id = None
        self.expected_sublayer_after_link = None
        self.last_floor = hit.floor
        self.last_sublayer = hit.sublayer_id
        self.last_x = sx
        self.last_y = hit.y
        self.last_z = sz

        # Enforce schema invariant: yawDeg/viewYawDeg in [0, 360), viewFovDeg null when viewYawDeg null
        yaw = None if feats.yaw_deg is None else round(feats.yaw_deg % 360.0, 2)
        view_yaw = None if feats.view_yaw_deg is None else round(feats.view_yaw_deg % 360.0, 2)
        view_fov = None if view_yaw is None or feats.view_fov_deg is None else round(feats.view_fov_deg, 1)

        pose = {
            "floor": hit.floor,
            "sublayerId": hit.sublayer_id,
            "surfaceId": hit.surface_id,
            "x": round(float(sx), 3),
            "y": round(float(hit.y), 3),
            "z": round(float(sz), 3),
            "yawDeg": yaw,
            "viewYawDeg": view_yaw,
            "viewFovDeg": view_fov,
        }
        return self._make_event(t_ms, "tracking", cand.confidence, pose, None), cand
