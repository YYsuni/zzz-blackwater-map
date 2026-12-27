import type { MapBundle, PoseSessionState, Vec3 } from "@blackwater/map-core";

/**
 * Lightweight 2D orthographic Canvas fallback when WebGL is unavailable on weak/restricted devices.
 * Styled in the C-002 light architectural diorama palette (#E3E1DE ground, #383838 walkable, #F4F2EF base).
 */
export class Canvas2DFallback {
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private bundle: MapBundle | null = null;
  private activeFloor: 0 | 1 | 2 | 3 = 2;
  private activeSublayer: string | null = null;
  private poseState: PoseSessionState | null = null;

  constructor(container: HTMLElement) {
    this.canvas = document.createElement("canvas");
    this.canvas.style.width = "100%";
    this.canvas.style.height = "100%";
    this.canvas.style.display = "block";
    container.appendChild(this.canvas);
    this.ctx = this.canvas.getContext("2d")!;
  }

  public loadBundle(bundle: MapBundle): void {
    this.bundle = bundle;
    this.render();
  }

  public setFloorAndSublayer(floor: 0 | 1 | 2 | 3, sublayerId: string | null): void {
    this.activeFloor = floor;
    this.activeSublayer = floor === 0 ? null : sublayerId;
    this.render();
  }

  public renderPoseState(poseState: PoseSessionState | null): void {
    this.poseState = poseState;
    this.render();
  }

  public render(): void {
    if (!this.bundle) return;
    const rect = this.canvas.getBoundingClientRect();
    const w = Math.max(1, Math.floor(rect.width));
    const h = Math.max(1, Math.floor(rect.height));
    this.canvas.width = w;
    this.canvas.height = h;
    const ctx = this.ctx;

    // Light drafting grid background
    ctx.fillStyle = "#e3e1de";
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = "rgba(130, 128, 122, 0.22)";
    ctx.lineWidth = 1;
    for (let x = 0; x < w; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
    }
    for (let y = 0; y < h; y += 32) {
      ctx.beginPath();
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(w, y + 0.5);
      ctx.stroke();
    }

    const surfs = this.bundle.geometry.surfaces.filter((s) => {
      if (this.activeFloor !== 0 && s.floor !== this.activeFloor) return false;
      if (this.activeSublayer && s.sublayerId !== this.activeSublayer) return false;
      return true;
    });
    if (surfs.length === 0) return;

    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;
    for (const s of surfs) {
      minX = Math.min(minX, s.bbox.minX);
      maxX = Math.max(maxX, s.bbox.maxX);
      minZ = Math.min(minZ, s.bbox.minZ);
      maxZ = Math.max(maxZ, s.bbox.maxZ);
    }
    const scale = Math.min((w * 0.82) / Math.max(10, maxX - minX), (h * 0.82) / Math.max(10, maxZ - minZ));
    const ox = (w - (maxX - minX) * scale) / 2 - minX * scale;
    const oz = (h - (maxZ - minZ) * scale) / 2 - minZ * scale;

    const toPx = (x: number, z: number): [number, number] => [x * scale + ox, z * scale + oz];

    // Draw base blocks first, then walkable slabs on top
    for (const passBase of [true, false]) {
      for (const s of surfs) {
        if (s.isBase !== passBase) continue;
        ctx.beginPath();
        for (let i = 0; i < s.outer.length; i += 2) {
          const [px, py] = toPx(s.outer[i], s.outer[i + 1]);
          if (i === 0) ctx.moveTo(px, py);
          else ctx.lineTo(px, py);
        }
        ctx.closePath();
        ctx.fillStyle = passBase ? "#efede9" : "#4d4f53";
        ctx.fill();
        ctx.strokeStyle = passBase ? "#c8c5bf" : "#9fa2a8";
        ctx.lineWidth = passBase ? 1.1 : 1.4;
        ctx.stroke();
      }
    }

    if (this.poseState?.currentPose) {
      const p: Vec3 = this.poseState.currentPose;
      const [px, py] = toPx(p.x, p.z);
      ctx.beginPath();
      ctx.arc(px, py, 6.5, 0, Math.PI * 2);
      ctx.fillStyle = "#42b7ff";
      ctx.fill();
      ctx.strokeStyle = "#171717";
      ctx.lineWidth = 2;
      ctx.stroke();
    }
  }

  public dispose(): void {
    this.canvas.remove();
  }
}
