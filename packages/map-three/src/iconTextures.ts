import * as THREE from "three";

export type MarkerIconKey =
  | "boss"
  | "boss_lower"
  | "boss_nofrag"
  | "keycard"
  | "power_switch"
  | "event_pillar"
  | "extraction"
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

  const wPx = isPower ? 36 : isKeycard ? 36 : isEvent ? 32 : isLoot ? 26 : isElevator ? 28 : 34;
  const hPx = isPower ? 32 : isKeycard ? 28 : isEvent ? 36 : isLoot ? 26 : isElevator ? 32 : 34;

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

  // 1. 总控电闸 — Official warm-gold dual-terminal battery box + dual black bolts
  if (key === "power_switch") {
    const bx = 5.5;
    const by = 8.5;
    const bw = wPx - 11;
    const bh = hPx - 13.5;
    const traceBox = () => roundRectPath(ctx, bx, by, bw, bh, 3.8);

    drawSelectedHalo(traceBox);

    setDropShadow();
    ctx.fillStyle = "#ffd632";
    ctx.strokeStyle = "#101114";
    ctx.lineWidth = 2.2;
    roundRectPath(ctx, cx - 8.2, by - 3.6, 4.4, 4.4, 1);
    ctx.fill();
    ctx.stroke();
    roundRectPath(ctx, cx + 3.8, by - 3.6, 4.4, 4.4, 1);
    ctx.fill();
    ctx.stroke();

    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, "#ffe44d");
    g.addColorStop(1, "#efb518");
    traceBox();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#101114";
    ctx.stroke();
    clearShadow();

    ctx.fillStyle = "#101114";
    for (const lx of [cx - 4.5, cx + 4.5]) {
      ctx.beginPath();
      ctx.moveTo(lx + 1.5, by + 3.2);
      ctx.lineTo(lx - 2.6, by + bh * 0.54);
      ctx.lineTo(lx + 0.1, by + bh * 0.54);
      ctx.lineTo(lx - 1.4, by + bh - 2.8);
      ctx.lineTo(lx + 2.7, by + bh * 0.44);
      ctx.lineTo(lx + 0.0, by + bh * 0.44);
      ctx.closePath();
      ctx.fill();
    }
    return { canvas, scale };
  }

  // 2. 门禁 / 房卡 — Official horizontal warm-gold key card
  if (key === "keycard") {
    const bx = 5;
    const by = 5.5;
    const bw = wPx - 10;
    const bh = hPx - 11;
    const traceCard = () => roundRectPath(ctx, bx, by, bw, bh, 4.5);

    drawSelectedHalo(traceCard);

    setDropShadow();
    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, "#ffdc3c");
    g.addColorStop(1, "#eda714");
    traceCard();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = "#101114";
    ctx.stroke();
    clearShadow();

    ctx.strokeStyle = "#101114";
    ctx.lineWidth = 2.4;
    ctx.beginPath();
    ctx.arc(cx - 5.4, cy, 3.7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 1.5, cy);
    ctx.lineTo(cx + 8.8, cy);
    ctx.moveTo(cx + 4.8, cy);
    ctx.lineTo(cx + 4.8, cy + 3.6);
    ctx.moveTo(cx + 8.0, cy);
    ctx.lineTo(cx + 8.0, cy + 2.9);
    ctx.stroke();
    return { canvas, scale };
  }

  // 3. 常规事件 — Official off-white teardrop pin with bold black '!'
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
    // Official ZZZ 保险箱: Orange-gold square safe with 2 tiny bottom feet & 4-spoke safe dial!
    const traceSafe = () => roundRectPath(ctx, bx, by, bw, bh, 2.8);
    drawSelectedHalo(traceSafe);

    setDropShadow();
    ctx.fillStyle = "#101114";
    ctx.fillRect(bx + 2, by + bh - 0.5, 3.6, 2.6);
    ctx.fillRect(bx + bw - 5.6, by + bh - 0.5, 3.6, 2.6);

    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, "#ffb836");
    g.addColorStop(1, "#e87816");
    traceSafe();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.3;
    ctx.strokeStyle = "#101114";
    ctx.stroke();
    clearShadow();

    // Inner safe door recess + 4-spoke wheel dial
    roundRectPath(ctx, bx + 3.2, by + 3.2, bw - 6.4, bh - 6.4, 1.4);
    ctx.strokeStyle = "#101114";
    ctx.lineWidth = 1.6;
    ctx.stroke();

    const dialY = by + bh * 0.5;
    ctx.beginPath();
    ctx.arc(cx, dialY, 2.8, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 4.2, dialY);
    ctx.lineTo(cx + 4.2, dialY);
    ctx.moveTo(cx, dialY - 4.2);
    ctx.lineTo(cx, dialY + 4.2);
    ctx.stroke();
  } else if (key === "loot_1") {
    // Official ZZZ 危境秘藏 vermilion-red chest with black lid band & crossed swords
    const traceChest = () => roundRectPath(ctx, bx, by, bw, bh, 2.8);
    drawSelectedHalo(traceChest);

    setDropShadow();
    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, "#f54927");
    g.addColorStop(1, "#d92d16");
    traceChest();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.3;
    ctx.strokeStyle = "#101114";
    ctx.stroke();
    clearShadow();

    ctx.strokeStyle = "#101114";
    ctx.lineWidth = 2.0;
    ctx.beginPath();
    ctx.moveTo(bx + 0.5, by + 5.2);
    ctx.lineTo(bx + bw - 0.5, by + 5.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(cx - 3.6, by + 8.4);
    ctx.lineTo(cx + 3.6, by + 13.8);
    ctx.moveTo(cx + 3.6, by + 8.4);
    ctx.lineTo(cx - 3.6, by + 13.8);
    ctx.stroke();
  } else if (key === "loot_2") {
    // Official ZZZ 罐材 / 数据硬件风格: Crisp off-white/silver case with black industrial bands
    const traceCase = () => roundRectPath(ctx, bx + 0.5, by, bw - 1, bh + 0.5, 3.2);
    drawSelectedHalo(traceCase);

    setDropShadow();
    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, "#f4f5f7");
    g.addColorStop(1, "#cfd3da");
    traceCase();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.3;
    ctx.strokeStyle = "#101114";
    ctx.stroke();
    clearShadow();

    ctx.fillStyle = "#101114";
    ctx.fillRect(cx - 4.5, by + 4.2, 9.0, 2.0);
    ctx.fillRect(cx - 4.5, by + 8.0, 9.0, 2.0);
    ctx.fillRect(cx - 4.5, by + 11.8, 5.2, 2.0);
    ctx.fillStyle = "#28d8ee";
    ctx.beginPath();
    ctx.arc(cx + 3.5, by + 12.8, 1.4, 0, Math.PI * 2);
    ctx.fill();
  } else {
    // Official ZZZ 零件 / 存盘硬件风格: Crisp titanium-silver dual-bay rack
    const traceRack = () => roundRectPath(ctx, bx, by, bw, bh + 0.5, 2.8);
    drawSelectedHalo(traceRack);

    setDropShadow();
    const g = ctx.createLinearGradient(0, by, 0, by + bh);
    g.addColorStop(0, "#cfd3dc");
    g.addColorStop(1, "#9aa0ac");
    traceRack();
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = 2.3;
    ctx.strokeStyle = "#101114";
    ctx.stroke();
    clearShadow();

    ctx.strokeStyle = "#101114";
    ctx.lineWidth = 1.9;
    ctx.beginPath();
    ctx.moveTo(bx + 0.5, cy);
    ctx.lineTo(bx + bw - 0.5, cy);
    ctx.stroke();
    ctx.fillStyle = "#101114";
    ctx.fillRect(cx - 4.6, by + 3.8, 5.6, 1.9);
    ctx.fillRect(cx - 4.6, cy + 2.6, 5.6, 1.9);
    ctx.fillStyle = "#ffd632";
    ctx.beginPath();
    ctx.arc(cx + 3.8, by + 4.8, 1.3, 0, Math.PI * 2);
    ctx.arc(cx + 3.8, cy + 3.6, 1.3, 0, Math.PI * 2);
    ctx.fill();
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
