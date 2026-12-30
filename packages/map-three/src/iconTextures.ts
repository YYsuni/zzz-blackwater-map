import * as THREE from "three";

export type MarkerIconKey =
  | "boss"
  | "boss_lower"
  | "boss_nofrag"
  | "keycard"
  | "power_switch"
  | "event_pillar"
  | "extraction"
  | "laser"
  | "elevator"
  | "loot_0"
  | "loot_1"
  | "loot_2"
  | "loot_3";

export interface SpriteTextureAsset {
  tex: THREE.CanvasTexture;
  pxWidth: number;
  pxHeight: number;
}

function roundRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

function finishTexture(canvas: HTMLCanvasElement, scale: number): SpriteTextureAsset {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  return {
    tex,
    pxWidth: canvas.width / scale,
    pxHeight: canvas.height / scale,
  };
}

/**
 * High-DPI rounded-stroke zone label texture (zero jagged CSS stroke artifacts).
 */
export function createZoneLabelTexture(text: string): SpriteTextureAsset {
  const scale = 3;
  const fontSize = 15.5;
  const fontSpec = `900 ${fontSize * scale}px "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`;

  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = fontSpec;
  const textW = Math.ceil(measure.measureText(text).width);

  const padX = 12 * scale;
  const padY = 8 * scale;
  const cw = Math.max(32, textW + padX * 2);
  const ch = Math.ceil(fontSize * scale * 1.45) + padY * 2;

  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d")!;

  ctx.font = fontSpec;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.miterLimit = 2;

  const cx = cw / 2;
  const cy = ch / 2;

  ctx.save();
  ctx.shadowColor = "rgba(10, 11, 14, 0.42)";
  ctx.shadowBlur = 4.5 * scale;
  ctx.shadowOffsetY = 1.6 * scale;
  ctx.strokeStyle = "#16171a";
  ctx.lineWidth = 4.2 * scale;
  ctx.strokeText(text, cx, cy);
  ctx.restore();

  ctx.strokeStyle = "#16171a";
  ctx.lineWidth = 3.8 * scale;
  ctx.strokeText(text, cx, cy);

  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, cx, cy);

  return finishTexture(canvas, scale);
}

/**
 * Official ZZZ cross-floor elevator portal label ("实验层 ▼" / "能源层 ▼" / "阿塔庄园 ▼").
 */
export function createPortalBadgeTexture(text: string): SpriteTextureAsset {
  const scale = 3;
  const fontSize = 15.5;
  const fontSpec = `900 ${fontSize * scale}px "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`;

  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = fontSpec;
  const textW = Math.ceil(measure.measureText(text).width);

  const padX = 12 * scale;
  const padTop = 8 * scale;
  const textH = Math.ceil(fontSize * scale * 1.25);
  const arrowGap = 4 * scale;
  const arrowH = 9 * scale;
  const padBot = 6 * scale;
  const cw = Math.max(48 * scale, textW + padX * 2);
  const ch = padTop + textH + arrowGap + arrowH + padBot;

  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d")!;

  const cx = cw / 2;
  const textY = padTop + textH * 0.5;

  ctx.font = fontSpec;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.34)";
  ctx.shadowBlur = 4 * scale;
  ctx.shadowOffsetY = 1.5 * scale;
  ctx.strokeStyle = "#141518";
  ctx.lineWidth = 4.2 * scale;
  ctx.strokeText(text, cx, textY);
  ctx.restore();

  ctx.fillStyle = "#ffffff";
  ctx.fillText(text, cx, textY);

  // Crisp white downward triangle with thick ZZZ black outline
  const ay = padTop + textH + arrowGap;
  const aw = 7.5 * scale;
  ctx.beginPath();
  ctx.moveTo(cx - aw, ay);
  ctx.lineTo(cx + aw, ay);
  ctx.lineTo(cx, ay + arrowH);
  ctx.closePath();
  ctx.lineJoin = "round";
  ctx.lineWidth = 2.6 * scale;
  ctx.strokeStyle = "#141518";
  ctx.stroke();
  ctx.fillStyle = "#f4f5f8";
  ctx.fill();

  return finishTexture(canvas, scale);
}

/**
 * High-DPI ZZZ black-yellow callout pill shown ONLY above the currently clicked icon.
 */
export function createCalloutPillTexture(text: string): SpriteTextureAsset {
  const scale = 3;
  const fontSize = 12.5;
  const fontSpec = `900 ${fontSize * scale}px "Noto Sans SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif`;

  const measure = document.createElement("canvas").getContext("2d")!;
  measure.font = fontSpec;
  const textW = Math.ceil(measure.measureText(text).width);

  const padX = 12 * scale;
  const pillH = 26 * scale;
  const tailH = 6 * scale;
  const margin = 6 * scale;
  const pillW = Math.max(48 * scale, textW + padX * 2);
  const cw = pillW + margin * 2;
  const ch = pillH + tailH + margin * 2;

  const canvas = document.createElement("canvas");
  canvas.width = cw;
  canvas.height = ch;
  const ctx = canvas.getContext("2d")!;

  const px = margin;
  const py = margin;

  ctx.save();
  ctx.shadowColor = "rgba(0, 0, 0, 0.38)";
  ctx.shadowBlur = 5 * scale;
  ctx.shadowOffsetY = 2 * scale;

  roundRectPath(ctx, px, py, pillW, pillH, pillH / 2);
  ctx.fillStyle = "#17171a";
  ctx.fill();
  ctx.lineWidth = 2.4 * scale;
  ctx.strokeStyle = "#b4f000";
  ctx.stroke();
  ctx.restore();

  const cx = cw / 2;
  const ty = py + pillH - 1 * scale;
  ctx.beginPath();
  ctx.moveTo(cx - 5 * scale, ty);
  ctx.lineTo(cx + 5 * scale, ty);
  ctx.lineTo(cx, ty + tailH);
  ctx.closePath();
  ctx.fillStyle = "#b4f000";
  ctx.fill();

  ctx.font = fontSpec;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = "#f7f6f2";
  ctx.fillText(text, cx, py + pillH / 2 + 0.5 * scale);

  return finishTexture(canvas, scale);
}

function renderMarkerIconCanvas(key: MarkerIconKey, selected = false): { canvas: HTMLCanvasElement; scale: number } {
  const scale = 3;
  const isPower = key === "power_switch";
  const isKeycard = key === "keycard";
  const isEvent = key === "event_pillar";
  const isLoot = key.startsWith("loot_");
  const isElevator = key === "elevator";

  const isElecSafe = key === "loot_0";
  const wPx = isPower ? 36 : isKeycard ? 36 : isEvent ? 32 : isElecSafe ? 32 : isLoot ? 26 : isElevator ? 28 : 34;
  const hPx = isPower ? 32 : isKeycard ? 28 : isEvent ? 36 : isElecSafe ? 24 : isLoot ? 26 : isElevator ? 32 : 34;

  const canvas = document.createElement("canvas");
  canvas.width = wPx * scale;
  canvas.height = hPx * scale;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(scale, scale);
  ctx.lineJoin = "round";
  ctx.lineCap = "round";

  const cx = wPx / 2;
  const cy = hPx / 2;

  const drawSelectedHalo = (tracePath: () => void) => {
    if (!selected) return;
    ctx.save();
    ctx.shadowColor = "rgba(180, 240, 0, 0.58)";
    ctx.shadowBlur = 4;
    tracePath();
    ctx.lineWidth = 6.2;
    ctx.strokeStyle = "#b4f000";
    ctx.stroke();
    ctx.restore();
  };

  const setDropShadow = () => {
    ctx.shadowColor = "rgba(0, 0, 0, 0.36)";
    ctx.shadowBlur = 3.2;
    ctx.shadowOffsetY = 1.4;
  };
  const clearShadow = () => {
    ctx.shadowColor = "transparent";
    ctx.shadowBlur = 0;
    ctx.shadowOffsetY = 0;
  };

  // 1. 总控电闸 — 1:1 ZZZ warm-gold dual-terminal battery box + bold twin bolts + bottom bar
  if (key === "power_switch") {
    const bx = 5.5;
    const by = 8.2;
    const bw = wPx - 11;
    const bh = hPx - 12.2;
    const traceBox = () => roundRectPath(ctx, bx, by, bw, bh, 3.4);

    drawSelectedHalo(traceBox);

    setDropShadow();
    ctx.fillStyle = "#ffe856";
    ctx.strokeStyle = "#090a0c";
    ctx.lineWidth = 2.6;
    roundRectPath(ctx, cx - 8.2, by - 4.0, 5.2, 4.8, 1.1);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, cx + 3.0, by - 4.0, 5.2, 4.8, 1.1);
    ctx.fill();
    ctx.stroke();

    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, "#ffea5a");
    g.addColorStop(0.55, "#fcc926");
    g.addColorStop(1, "#f09c12");
    traceBox();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = "#090a0c";
    ctx.stroke();
    clearShadow();

    // Bold twin lightning bolts in upper-middle area
    ctx.fillStyle = "#090a0c";
    const boltTop = by + 2.3;
    const boltBot = by + bh - 5.4;
    const boltMid = (boltTop + boltBot) * 0.5;
    for (const lx of [cx - 4.4, cx + 4.4]) {
      ctx.beginPath();
      ctx.moveTo(lx + 1.0, boltTop);
      ctx.lineTo(lx - 3.6, boltMid + 1.1);
      ctx.lineTo(lx - 0.4, boltMid + 1.1);
      ctx.lineTo(lx - 1.3, boltBot);
      ctx.lineTo(lx + 3.8, boltMid - 1.0);
      ctx.lineTo(lx + 0.5, boltMid - 1.0);
      ctx.closePath();
      ctx.fill();
    }

    // Crisp horizontal black bar beneath the twin bolts
    roundRectPath(ctx, bx + 4.2, by + bh - 4.2, bw - 8.4, 2.1, 1.0);
    ctx.fill();
    return { canvas, scale };
  }

  // 2. 门禁 / 房卡 — 1:1 ZZZ warm-gold horizontal card + bold upward-toothed key
  if (key === "keycard") {
    const bx = 4.6;
    const by = 4.4;
    const bw = wPx - 9.2;
    const bh = hPx - 8.8;
    const traceCard = () => roundRectPath(ctx, bx, by, bw, bh, 3.8);

    drawSelectedHalo(traceCard);

    setDropShadow();
    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, "#ffea5a");
    g.addColorStop(0.55, "#fcc926");
    g.addColorStop(1, "#f09c12");
    traceCard();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.8;
    ctx.strokeStyle = "#090a0c";
    ctx.stroke();
    clearShadow();

    // Bold black key: left ring + lower horizontal shaft + two upward rectangular teeth
    const ringCx = cx - 5.0;
    const ringCy = cy + 0.3;
    const shaftY = cy + 0.6;

    ctx.strokeStyle = "#090a0c";
    ctx.lineWidth = 2.9;
    ctx.beginPath();
    ctx.arc(ringCx, ringCy, 3.7, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = "#090a0c";
    // Horizontal shaft
    roundRectPath(ctx, ringCx + 3.0, shaftY, 12.1, 2.9, 0.8);
    ctx.fill();
    // Inner upward tooth
    roundRectPath(ctx, cx + 3.1, shaftY - 3.6, 2.5, 4.2, 0.6);
    ctx.fill();
    // Outer upward tooth (flush with shaft end)
    roundRectPath(ctx, cx + 7.6, shaftY - 4.0, 2.5, 4.6, 0.6);
    ctx.fill();
    return { canvas, scale };
  }

  // 3. 事件信标 — Official off-white teardrop pin with bold black '!'
  if (key === "event_pillar") {
    const pinR = 9.2;
    const pinCy = 14.5;
    const footY = 29.8;
    const tracePin = () => {
      ctx.beginPath();
      ctx.arc(cx, pinCy, pinR, Math.PI * 0.78, Math.PI * 2.22, false);
      ctx.quadraticCurveTo(cx + 4.5, pinCy + 10.5, cx + 3.4, footY - 1.5);
      ctx.quadraticCurveTo(cx, footY + 1.2, cx - 3.4, footY - 1.5);
      ctx.quadraticCurveTo(cx - 4.5, pinCy + 10.5, cx + Math.cos(Math.PI * 0.78) * pinR, pinCy + Math.sin(Math.PI * 0.78) * pinR);
      ctx.closePath();
    };

    drawSelectedHalo(tracePin);

    setDropShadow();
    const g = ctx.createLinearGradient(0, pinCy - pinR, 0, footY);
    g.addColorStop(0, "#f2f3f5");
    g.addColorStop(1, "#cfd2d8");
    tracePin();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#101114";
    ctx.stroke();
    clearShadow();

    ctx.fillStyle = "#101114";
    ctx.beginPath();
    ctx.moveTo(cx - 2.3, pinCy - 5.2);
    ctx.lineTo(cx + 2.3, pinCy - 5.2);
    ctx.lineTo(cx + 1.4, pinCy + 2.6);
    ctx.lineTo(cx - 1.4, pinCy + 2.6);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.arc(cx, pinCy + 6.4, 1.9, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "#101114";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(cx - 3.2, footY - 2.6);
    ctx.lineTo(cx + 3.2, footY - 2.6);
    ctx.stroke();
    return { canvas, scale };
  }

  // 4. 撤离锚点 — Official ZZZ bright lime-green open door portal (exact match to 撤离锚点·提交/歼敌/终结之役!)
  if (key === "extraction") {
    const dx = 6.5;
    const dy = 5.5;
    const dw = 18.5;
    const dh = 22.5;

    const traceFrame = () => {
      ctx.beginPath();
      ctx.moveTo(dx, dy + dh);
      ctx.lineTo(dx, dy + 2.2);
      ctx.quadraticCurveTo(dx, dy, dx + 2.2, dy);
      ctx.lineTo(dx + dw - 2.2, dy);
      ctx.quadraticCurveTo(dx + dw, dy, dx + dw, dy + 2.2);
      ctx.lineTo(dx + dw, dy + dh);
      ctx.closePath();
    };

    drawSelectedHalo(traceFrame);

    setDropShadow();
    const g = ctx.createLinearGradient(0, dy, 0, dy + dh);
    g.addColorStop(0, "#96ff4a");
    g.addColorStop(1, "#35db38");

    // Outer open door frame (thick lime-green arch)
    traceFrame();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = "#101114";
    ctx.stroke();
    clearShadow();

    // Inner dark doorway void
    roundRectPath(ctx, dx + 4.2, dy + 4.2, dw - 8.4, dh - 4.2, 1.4);
    ctx.fillStyle = "#101114";
    ctx.fill();

    // Swinging perspective green door leaf inside
    ctx.beginPath();
    ctx.moveTo(dx + 4.8, dy + 4.8);
    ctx.lineTo(dx + dw - 6.8, dy + 6.8);
    ctx.lineTo(dx + dw - 6.8, dy + dh + 1.2);
    ctx.lineTo(dx + 4.8, dy + dh - 0.5);
    ctx.closePath();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 1.9;
    ctx.strokeStyle = "#101114";
    ctx.stroke();

    // Door knob dot
    ctx.fillStyle = "#101114";
    ctx.beginPath();
    ctx.arc(dx + dw - 9.4, dy + dh * 0.58, 1.35, 0, Math.PI * 2);
    ctx.fill();

    // Small badge accent in lower right corner (matching official extraction icons)
    ctx.beginPath();
    ctx.arc(dx + dw - 0.8, dy + dh - 2.2, 4.4, 0, Math.PI * 2);
    ctx.fillStyle = "#5ef254";
    ctx.fill();
    ctx.lineWidth = 1.9;
    ctx.strokeStyle = "#101114";
    ctx.stroke();
    ctx.strokeStyle = "#101114";
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    ctx.moveTo(dx + dw - 2.6, dy + dh - 2.2);
    ctx.lineTo(dx + dw - 1.0, dy + dh - 0.6);
    ctx.lineTo(dx + dw + 1.3, dy + dh - 3.6);
    ctx.stroke();
    return { canvas, scale };
  }

  // 5. 电梯 — Official off-white vertical Z-spool
  if (key === "elevator") {
    const bx = 6.5;
    const by = 5.5;
    const bw = wPx - 13;
    const bh = hPx - 11;
    const traceLift = () => roundRectPath(ctx, bx, by, bw, bh, 2.8);

    drawSelectedHalo(traceLift);

    setDropShadow();
    ctx.fillStyle = "#eceef0";
    ctx.strokeStyle = "#101114";
    ctx.lineWidth = 2.3;
    roundRectPath(ctx, bx - 1.5, by, bw + 3, 4.2, 1.5);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, bx - 1.5, by + bh - 4.2, bw + 3, 4.2, 1.5);
    ctx.fill();
    ctx.stroke();

    roundRectPath(ctx, bx, by + 3.2, bw, bh - 6.4, 1.4);
    ctx.fillStyle = "#e4e6ea";
    ctx.fill();
    ctx.stroke();
    clearShadow();

    ctx.strokeStyle = "#101114";
    ctx.lineWidth = 2.6;
    ctx.beginPath();
    ctx.moveTo(cx - 4.6, cy - 4.4);
    ctx.lineTo(cx + 4.6, cy - 4.4);
    ctx.lineTo(cx - 4.6, cy + 4.4);
    ctx.lineTo(cx + 4.6, cy + 4.4);
    ctx.stroke();
    return { canvas, scale };
  }

  // 6. Boss — Official ZZZ 终结之役·拟态单质 (crimson-magenta demon mask) & 单质目标·X (cyan beast silhouette)
  if (key === "boss" || key === "boss_lower" || key === "boss_nofrag") {
    const isNoFrag = key === "boss_nofrag";
    const isLower = key === "boss_lower";

    if (isNoFrag) {
      // Official 单质目标·X (vibrant cyan glowing rounded beast-head emblem)
      const traceBlob = () => {
        ctx.beginPath();
        ctx.arc(cx - 0.5, cy + 0.5, 10.2, 0, Math.PI * 2);
        ctx.closePath();
      };
      drawSelectedHalo(traceBlob);

      setDropShadow();
      const g = ctx.createLinearGradient(0, cy - 10, 0, cy + 11);
      g.addColorStop(0, "#50f2ff");
      g.addColorStop(1, "#18a8e8");
      traceBlob();
      ctx.fillStyle = g;
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#101114";
      ctx.stroke();
      clearShadow();

      // Stylized dark inner crescent/silhouette (matching 单质目标·X/Y/Z)
      ctx.fillStyle = "#101114";
      ctx.beginPath();
      ctx.arc(cx + 1.5, cy + 1.4, 5.4, -0.3, Math.PI * 1.15);
      ctx.lineTo(cx - 2.6, cy - 2.8);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = "#50f2ff";
      ctx.beginPath();
      ctx.arc(cx + 1.2, cy + 0.6, 1.7, 0, Math.PI * 2);
      ctx.fill();
      return { canvas, scale };
    }

    // Official 终结之役·拟态单质 (fierce crimson-magenta demon mask with sharp horns & jagged mouth)
    const traceMask = () => {
      ctx.beginPath();
      ctx.moveTo(cx - 10, 7.5);
      ctx.lineTo(cx - 5.2, 10.6);
      ctx.lineTo(cx, 7.2);
      ctx.lineTo(cx + 5.2, 10.6);
      ctx.lineTo(cx + 10, 7.5);
      ctx.lineTo(cx + 10.5, 18.8);
      ctx.lineTo(cx + 6.4, 26.8);
      ctx.lineTo(cx - 6.4, 26.8);
      ctx.lineTo(cx - 10.5, 18.8);
      ctx.closePath();
    };

    drawSelectedHalo(traceMask);

    setDropShadow();
    const g = ctx.createLinearGradient(0, 7, 0, 27);
    g.addColorStop(0, "#ff2658");
    g.addColorStop(1, "#b8127a");
    traceMask();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#101114";
    ctx.stroke();
    clearShadow();

    // Fierce angled black eyes
    ctx.fillStyle = "#101114";
    ctx.beginPath();
    ctx.moveTo(cx - 6.8, 14.5);
    ctx.lineTo(cx - 1.8, 16.8);
    ctx.lineTo(cx - 5.6, 18.2);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(cx + 6.8, 14.5);
    ctx.lineTo(cx + 1.8, 16.8);
    ctx.lineTo(cx + 5.6, 18.2);
    ctx.closePath();
    ctx.fill();

    // Jagged dark mouth
    ctx.strokeStyle = "#101114";
    ctx.lineWidth = 2.1;
    ctx.beginPath();
    ctx.moveTo(cx - 5.2, 22.4);
    ctx.lineTo(cx - 2.6, 20.6);
    ctx.lineTo(cx, 22.8);
    ctx.lineTo(cx + 2.6, 20.6);
    ctx.lineTo(cx + 5.2, 22.4);
    ctx.stroke();

    if (isLower) {
      ctx.fillStyle = "#ffe23b";
      ctx.strokeStyle = "#101114";
      ctx.lineWidth = 1.7;
      ctx.beginPath();
      ctx.moveTo(cx - 4.6, hPx - 7.0);
      ctx.lineTo(cx + 4.6, hPx - 7.0);
      ctx.lineTo(cx, hPx - 1.4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
    }
    return { canvas, scale };
  }

  // 7. 四类物资 — Matched directly against official 保险箱 / 危境秘藏 / 罐材 / 零件 industrial hardware palette
  const bx = 4.2;
  const by = 4.2;
  const bw = wPx - 8.4;
  const bh = hPx - 9.2;

  if (key === "loot_0") {
    // Real in-game 电子保险箱 (daylight palette): matte slate-blue long tactical crate,
    // warm titanium-grey end bumper rails & big latches, top twin red bars, center lock screen + twin bottom LEDs
    const sx = 2.6;
    const sy = 4.0;
    const sw = wPx - 5.2;
    const sh = hPx - 8.0;
    const traceChest = () => roundRectPath(ctx, sx, sy, sw, sh, 2.2);
    drawSelectedHalo(traceChest);

    // Main matte slate-blue chassis (matching daylight in-game screenshot & 3D model)
    setDropShadow();
    const bodyGrad = ctx.createLinearGradient(0, sy, 0, sy + sh);
    bodyGrad.addColorStop(0, "#6f7d94");
    bodyGrad.addColorStop(0.24, "#5c687c");
    bodyGrad.addColorStop(1, "#495466");
    traceChest();
    ctx.fillStyle = bodyGrad;
    ctx.fill();
    clearShadow();

    // Lighter top lid bevel & crisp seam
    ctx.fillStyle = "#7988a0";
    ctx.fillRect(sx + 2.6, sy + 0.7, sw - 5.2, 3.0);
    ctx.strokeStyle = "#313846";
    ctx.lineWidth = 0.9;
    ctx.beginPath();
    ctx.moveTo(sx + 2.6, sy + 3.8);
    ctx.lineTo(sx + sw - 2.6, sy + 3.8);
    ctx.stroke();

    // Warm titanium-grey armored end bumper frames (left, right, and bottom edge)
    ctx.fillStyle = "#c9c4bc";
    roundRectPath(ctx, sx + 0.5, sy + 0.6, 2.4, sh - 1.2, 0.8);
    ctx.fill();
    roundRectPath(ctx, sx + sw - 2.9, sy + 0.6, 2.4, sh - 1.2, 0.8);
    ctx.fill();
    ctx.fillStyle = "#b5b0a8";
    ctx.fillRect(sx + 1.0, sy + sh - 1.6, sw - 2.0, 1.1);

    // Top twin short red indicator bars on lid
    ctx.fillStyle = "#ff5468";
    roundRectPath(ctx, cx - 5.8, sy + 1.4, 2.6, 1.2, 0.4);
    ctx.fill();
    roundRectPath(ctx, cx + 3.2, sy + 1.4, 2.6, 1.2, 0.4);
    ctx.fill();

    // Center metallic lock housing frame (warm light-grey surround)
    ctx.fillStyle = "#3a4252";
    ctx.fillRect(cx - 3.6, sy + 3.9, 7.2, sh - 5.4);
    ctx.fillStyle = "#bdb7ae";
    roundRectPath(ctx, cx - 3.3, sy + 4.2, 6.6, 7.2, 0.8);
    ctx.fill();

    // Two wide warm-grey latches along lid seam
    ctx.fillStyle = "#c9c4bc";
    roundRectPath(ctx, cx - 8.4, sy + 2.4, 2.8, 3.8, 0.6);
    ctx.fill();
    roundRectPath(ctx, cx + 5.6, sy + 2.4, 2.8, 3.8, 0.6);
    ctx.fill();

    // Glowing coral-red center electronic lock screen + sub-bar + twin bottom LED strips
    ctx.save();
    ctx.shadowColor = "rgba(255, 68, 92, 0.92)";
    ctx.shadowBlur = 3.8;
    ctx.fillStyle = "#ff475d";
    roundRectPath(ctx, cx - 2.4, sy + 5.0, 4.8, 4.1, 0.7);
    ctx.fill();
    roundRectPath(ctx, cx - 1.8, sy + 9.8, 3.6, 1.0, 0.4);
    ctx.fill();
    roundRectPath(ctx, sx + 3.8, sy + sh - 3.8, 5.6, 1.6, 0.6);
    ctx.fill();
    roundRectPath(ctx, sx + sw - 9.4, sy + sh - 3.8, 5.6, 1.6, 0.6);
    ctx.fill();

    // Bright pink-white hot core inside LEDs & screen
    ctx.shadowBlur = 0;
    ctx.fillStyle = "#fff2f4";
    roundRectPath(ctx, cx - 1.7, sy + 5.6, 3.4, 2.9, 0.5);
    ctx.fill();
    roundRectPath(ctx, sx + 4.4, sy + sh - 3.45, 4.4, 0.9, 0.4);
    ctx.fill();
    roundRectPath(ctx, sx + sw - 8.8, sy + sh - 3.45, 4.4, 0.9, 0.4);
    ctx.fill();
    ctx.restore();

    // Crisp outer border
    traceChest();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = "#161922";
    ctx.stroke();
  } else if (key === "loot_1") {
    // Real in-game 机械保险箱: matte rust-brown square casing with corner feet, cool steel-grey door,
    // upper light-grey keypad plate + dark keypad + twin slots + lower-right cylindrical rotary dial
    const fx = 3.8;
    const fy = 3.2;
    const fw = wPx - 7.6;
    const fh = hPx - 7.8;
    const traceSafe = () => roundRectPath(ctx, fx, fy, fw, fh, 1.8);
    drawSelectedHalo(traceSafe);

    // Bottom feet + matte rust-brown outer safe casing
    setDropShadow();
    ctx.fillStyle = "#5c2914";
    ctx.fillRect(fx + 1.0, fy + fh - 0.5, 3.8, 2.5);
    ctx.fillRect(fx + fw - 4.8, fy + fh - 0.5, 3.8, 2.5);

    const caseGrad = ctx.createLinearGradient(0, fy, 0, fy + fh);
    caseGrad.addColorStop(0, "#b15934");
    caseGrad.addColorStop(1, "#873e1f");
    traceSafe();
    ctx.fillStyle = caseGrad;
    ctx.fill();
    clearShadow();

    // Recessed cool steel-grey inner door
    const dx = fx + 2.4;
    const dy = fy + 2.3;
    const dw = fw - 4.8;
    const dh = fh - 4.6;
    const doorGrad = ctx.createLinearGradient(0, dy, 0, dy + dh);
    doorGrad.addColorStop(0, "#97a1ae");
    doorGrad.addColorStop(1, "#798391");
    ctx.fillStyle = doorGrad;
    ctx.fillRect(dx, dy, dw, dh);
    ctx.strokeStyle = "#472213";
    ctx.lineWidth = 0.9;
    ctx.strokeRect(dx, dy, dw, dh);

    // Upper horizontal light-grey lock plate with dark center keypad & twin side slots
    const px = dx + 1.4;
    const py = dy + 2.0;
    const pw = dw - 2.8;
    const ph = 4.6;
    ctx.fillStyle = "#b9c1cc";
    ctx.fillRect(px, py, pw, ph);
    ctx.fillStyle = "#2b313c";
    ctx.fillRect(cx - 2.0, py + 0.6, 4.0, ph - 1.2);
    ctx.fillRect(px + 0.8, py + 1.7, 1.8, 1.1);
    ctx.fillRect(px + pw - 2.6, py + 1.7, 1.8, 1.1);

    // Lower-right circular mechanical dial
    const dialX = dx + dw - 3.1;
    const dialY = dy + dh - 3.1;
    ctx.fillStyle = "#2b313c";
    ctx.beginPath();
    ctx.arc(dialX, dialY, 2.1, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#c8cfd8";
    ctx.lineWidth = 1.2;
    ctx.stroke();

    // Crisp ZZZ dark outer border
    traceSafe();
    ctx.lineWidth = 2.1;
    ctx.strokeStyle = "#090a0c";
    ctx.stroke();
  } else if (key === "laser") {
    // Horizontal crimson laser barrier icon: two dark emitter posts + 3 glowing horizontal red beams
    const postW = 4.2;
    const postH = 17.6;
    const leftX = cx - 9.8;
    const rightX = cx + 5.6;
    const topY = cy - postH / 2;

    const tracePosts = () => {
      roundRectPath(ctx, leftX, topY, postW, postH, 1.5);
      ctx.moveTo(rightX + 1.5, topY);
      ctx.arcTo(rightX + postW, topY, rightX + postW, topY + postH, 1.5);
      ctx.arcTo(rightX + postW, topY + postH, rightX, topY + postH, 1.5);
      ctx.arcTo(rightX, topY + postH, rightX, topY, 1.5);
      ctx.arcTo(rightX, topY, rightX + postW, topY, 1.5);
      ctx.closePath();
    };
    drawSelectedHalo(tracePosts);

    const beamYs = [cy - 3.6, cy + 3.6];
    ctx.save();
    ctx.shadowColor = "rgba(255, 64, 36, 0.85)";
    ctx.shadowBlur = 4.2;
    ctx.strokeStyle = "#ff4428";
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    for (const ly of beamYs) {
      ctx.beginPath();
      ctx.moveTo(leftX + postW - 0.4, ly);
      ctx.lineTo(rightX + 0.4, ly);
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "#ffe0d6";
    ctx.lineWidth = 1.15;
    for (const ly of beamYs) {
      ctx.beginPath();
      ctx.moveTo(leftX + postW - 0.4, ly);
      ctx.lineTo(rightX + 0.4, ly);
      ctx.stroke();
    }
    ctx.restore();

    setDropShadow();
    ctx.fillStyle = "#323640";
    ctx.strokeStyle = "#0b0c0e";
    ctx.lineWidth = 1.8;
    for (const px of [leftX, rightX]) {
      roundRectPath(ctx, px, topY, postW, postH, 1.5);
      ctx.fill();
      ctx.stroke();
    }
    clearShadow();

    ctx.fillStyle = "#ff5436";
    for (const ly of beamYs) {
      ctx.beginPath();
      ctx.arc(leftX + postW / 2, ly, 1.15, 0, Math.PI * 2);
      ctx.arc(rightX + postW / 2, ly, 1.15, 0, Math.PI * 2);
      ctx.fill();
    }
  } else if (key === "loot_2") {
    // Real in-game 数据机箱: dark slate-blue steel cabinet with 2 bottom legs,
    // left dark vent louver, right 2x2 white server modules with glowing crimson vertical LEDs,
    // and lower light-grey control bay
    const fx = 3.8;
    const fy = 3.0;
    const fw = wPx - 7.6;
    const fh = hPx - 7.4;
    const traceCab = () => roundRectPath(ctx, fx, fy, fw, fh, 1.8);
    drawSelectedHalo(traceCab);

    // Bottom cabinet legs + main dark slate-blue steel frame
    setDropShadow();
    ctx.fillStyle = "#2b323e";
    ctx.fillRect(fx + 0.4, fy + fh - 0.6, 4.0, 2.7);
    ctx.fillRect(fx + fw - 4.4, fy + fh - 0.6, 4.0, 2.7);

    const frameGrad = ctx.createLinearGradient(0, fy, 0, fy + fh);
    frameGrad.addColorStop(0, "#505d73");
    frameGrad.addColorStop(1, "#394457");
    traceCab();
    ctx.fillStyle = frameGrad;
    ctx.fill();
    clearShadow();

    // Upper-left dark vertical vent louver
    const innerX = fx + 1.8;
    const modY = fy + 2.0;
    const modW = 5.3;
    const modH = 5.1;
    const gap = 0.7;
    const ventW = 3.2;
    ctx.fillStyle = "#232a36";
    ctx.fillRect(innerX, modY, ventW, modH * 2 + gap);

    // Upper-right 2x2 white server modules with glowing vertical red status lights
    const modX = innerX + ventW + 0.8;
    for (let r = 0; r < 2; r++) {
      for (let c = 0; c < 2; c++) {
        const mx = modX + c * (modW + gap);
        const my = modY + r * (modH + gap);
        ctx.fillStyle = "#dce2ea";
        ctx.fillRect(mx, my, modW, modH);
        ctx.save();
        ctx.shadowColor = "rgba(255, 58, 82, 0.9)";
        ctx.shadowBlur = 2.4;
        ctx.fillStyle = "#ff445c";
        ctx.fillRect(mx + 1.8, my + 1.6, 1.7, 2.9);
        ctx.shadowBlur = 0;
        ctx.fillStyle = "#fff2f4";
        ctx.fillRect(mx + 2.25, my + 2.0, 0.8, 2.0);
        ctx.restore();
      }
    }

    // Lower light-grey control panel
    const botY = modY + 2 * modH + gap + 1.0;
    const botH = fy + fh - 1.9 - botY;
    ctx.fillStyle = "#cbd3de";
    ctx.fillRect(innerX, botY, fw - 3.6, botH);

    // Dark slots + tiny amber & rose indicator dials on lower panel
    ctx.fillStyle = "#2b323d";
    ctx.fillRect(innerX + 1.0, botY + 0.9, 3.0, 1.1);
    ctx.fillStyle = "#cfa93a";
    ctx.beginPath();
    ctx.arc(innerX + 6.8, botY + 1.5, 1.0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#c84f69";
    ctx.beginPath();
    ctx.arc(innerX + 9.2, botY + 1.5, 1.0, 0, Math.PI * 2);
    ctx.fill();

    // Crisp dark outer outline
    traceCab();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = "#161922";
    ctx.stroke();
  } else {
    // 存盘机柜: Warm off-white dual-column server cabinet with dark rack bays,
    // left red power button + status LEDs, right DANGER badge + glowing coral-red bar & lower drawers
    const rw = 21.5;
    const rh = 19.5;
    const rx = cx - rw / 2;
    const ry = cy - rh / 2 + 0.4;
    const traceRack = () => roundRectPath(ctx, rx, ry, rw, rh, 2.2);
    drawSelectedHalo(traceRack);

    setDropShadow();
    const g = ctx.createLinearGradient(0, ry, 0, ry + rh);
    g.addColorStop(0, "#e2ded8");
    g.addColorStop(1, "#c8c3bc");
    traceRack();
    ctx.fillStyle = g;
    ctx.fill();
    clearShadow();

    // Left & right dark charcoal rack bays separated by center off-white pillar
    const bayW = 8.0;
    const bayH = rh - 3.2;
    const bayY = ry + 1.6;
    const leftBayX = rx + 1.8;
    const rightBayX = rx + rw - 1.8 - bayW;

    ctx.fillStyle = "#2b3038";
    ctx.fillRect(leftBayX, bayY, bayW, bayH);
    ctx.fillRect(rightBayX, bayY, bayW, bayH);

    // Left bay: upper-left glowing red button + mid white status LEDs + lower drawers
    ctx.fillStyle = "#ff4c62";
    ctx.fillRect(leftBayX + 1.0, bayY + 1.0, 2.0, 1.8);
    ctx.fillStyle = "#fff0f2";
    ctx.fillRect(leftBayX + 1.8, bayY + 6.4, 4.4, 1.1);
    ctx.fillStyle = "#6e737d";
    ctx.fillRect(leftBayX + 0.6, bayY + 10.0, bayW - 1.2, 2.2);
    ctx.fillRect(leftBayX + 0.6, bayY + 12.9, bayW - 1.2, 2.2);
    ctx.fillStyle = "#d8d4ce";
    ctx.fillRect(leftBayX + 2.4, bayY + 10.8, 3.2, 0.7);
    ctx.fillRect(leftBayX + 2.4, bayY + 13.7, 3.2, 0.7);

    // Right bay: middle DANGER red/white label + glowing coral-red horizontal bar + lower drawer
    ctx.fillStyle = "#cc3840";
    ctx.fillRect(rightBayX + 1.8, bayY + 4.4, 4.4, 1.3);
    ctx.fillStyle = "#e0dcd6";
    ctx.fillRect(rightBayX + 1.8, bayY + 5.7, 4.4, 1.3);

    ctx.save();
    ctx.shadowColor = "rgba(255, 68, 92, 0.9)";
    ctx.shadowBlur = 2.2;
    ctx.fillStyle = "#ff4c62";
    ctx.fillRect(rightBayX + 2.0, bayY + 8.3, 4.0, 1.2);
    ctx.restore();

    ctx.fillStyle = "#6e737d";
    ctx.fillRect(rightBayX + 0.6, bayY + 11.2, bayW - 1.2, 3.4);
    ctx.fillStyle = "#d8d4ce";
    ctx.fillRect(rightBayX + 2.4, bayY + 12.5, 3.2, 0.8);

    // Crisp dark outer outline
    traceRack();
    ctx.lineWidth = 2.0;
    ctx.strokeStyle = "#161922";
    ctx.stroke();
  }

  return { canvas, scale };
}

export function createMarkerIconTexture(key: MarkerIconKey, selected = false): SpriteTextureAsset {
  const { canvas, scale } = renderMarkerIconCanvas(key, selected);
  return finishTexture(canvas, scale);
}

const dataUrlCache = new Map<MarkerIconKey, string>();

/**
 * Returns a cached PNG DataURL of the exact 3D map icon so Legend rows and Detail Cards stay 100% pixel-identical.
 */
export function getMarkerIconDataUrl(key: MarkerIconKey): string {
  let url = dataUrlCache.get(key);
  if (!url) {
    const { canvas } = renderMarkerIconCanvas(key, false);
    url = canvas.toDataURL("image/png");
    dataUrlCache.set(key, url);
  }
  return url;
}
