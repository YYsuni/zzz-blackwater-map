import * as THREE from "three";
import type {
  MapBundle,
  MapLabel,
  MapLink,
  PolishedTrailPayload,
  PoseSessionState,
  RouteResult,
  RouteStopMarker,
  SavedRouteDoc,
  SurfaceDef,
  Vec3,
} from "@blackwater/map-core";
import {
  createCalloutPillTexture,
  createMarkerIconTexture,
  createPortalBadgeTexture,
  createZoneLabelTexture,
  type MarkerIconKey,
  type SpriteTextureAsset,
} from "./iconTextures.js";
import {
  computeWallAlignedYaw,
  createDataCaseModel,
  createElectronicSafeModel,
  createEventPillarModel,
  createLootModelSharedAssets,
  createMechanicalSafeModel,
  createStorageRackModel,
  disposeLootModelSharedAssets,
  updateLootModelVisual,
  type LootModelSharedAssets,
} from "./lootModels.js";

export type { MarkerIconKey };

export interface MapMarkerItem {
  id: string;
  iconKey: MarkerIconKey;
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId?: string;
  pos: Vec3;
  yawDeg?: number;
  label: string;
  checked?: boolean;
}

export type CameraMode = "diorama" | "tactical" | "free";

export interface ViewOptions {
  showBase: boolean;
  showLinks: boolean;
  showUnverifiedArcs: boolean;
  showRedRooms: boolean;
  showLasers: boolean;
  showGrid: boolean;
  showGateLights: boolean;
  showZoneLabels: boolean;
  xrayMode: boolean;
  explodedFactor: number; // 0..1 vertical explosion purely in render space
  stackOverview: boolean;
}

export interface CameraSnapshot {
  x: number;
  y: number;
  z: number;
  azimuth: number; // radians, 0 = North up
  elevation: number; // radians, PI/2 = strict top-down
  zoom: number;
  mode: CameraMode;
}

export interface ProjectedPoint {
  x: number;
  y: number;
  visible: boolean;
}

export interface SurfacePickEvent {
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string;
  /** Exact raw world coordinates with any visual exploded/overview offset removed. */
  worldPos: Vec3;
}

export interface LinkPickEvent {
  link: MapLink;
}

export interface PerfStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  geometries: number;
  mode: CameraMode;
}

export interface SelectedTargetVisual {
  id?: string;
  floor: number;
  sublayerId: string;
  pos: Vec3;
  color?: number;
  /** Optional concise name callout rendered natively above the clicked icon. */
  label?: string;
}

export interface GateLightPickEvent {
  id: string;
  floor: 1 | 2 | 3;
  sublayerId: string;
  pos: Vec3;
}

export interface ThreeMapCallbacks {
  onCameraChange?: (cam: CameraSnapshot) => void;
  onSurfacePick?: (pick: SurfacePickEvent) => void;
  onLinkPick?: (pick: LinkPickEvent) => void;
  onLabelPick?: (label: MapLabel) => void;
  onMarkerPick?: (markerId: string) => void;
  onGateLightPick?: (gate: GateLightPickEvent) => void;
  onEmptyClick?: () => void;
  onFollowYielded?: () => void;
  onFrameRender?: () => void;
  onPerfUpdate?: (stats: PerfStats) => void;
}

export interface FollowCameraConfig {
  /** Exponential spring damping speed (higher = tighter camera lock). */
  damping: number;
  /** Subtle forward look-ahead distance in map units along heading direction. */
  lookAheadUnits: number;
  /** Desired half-height world span in map units for auto tactical follow framing. */
  halfSpanUnits: number;
  /** Default 3D follow elevation in radians (~1.08 rad = 62 deg). */
  followElevationRad: number;
}

const DEFAULT_OPTIONS: ViewOptions = {
  showBase: true,
  showLinks: true,
  showUnverifiedArcs: true,
  showRedRooms: true,
  showLasers: true,
  showGrid: true,
  showGateLights: false,
  showZoneLabels: true,
  xrayMode: false,
  explodedFactor: 0,
  stackOverview: false,
};

// Refined medium-dark architectural slate hierarchy (matches close-up ZZZ 2F/1F screenshots)
const SUBLAYER_FLOOR_COLORS: Record<string, number> = {
  "1f-lower": 0x45474b,
  "1f-main": 0x4d4f53,
  "1f-hub-mid": 0x525459,
  "1f-hub-upper": 0x57595e,
  "2f-lower": 0x46484c,
  "2f-upper": 0x505257,
  "2f-vip": 0x56585d,
  "3f-memory": 0x47494d,
  "3f-manor": 0x515358,
  "demo-1f": 0x4b4d52,
  "demo-2f": 0x53555a,
};

function createExtrudedShape(outer: number[], holes: number[][]): THREE.Shape {
  const toPath = (flat: number[], isHole: boolean) => {
    const p = isHole ? new THREE.Path() : new THREE.Shape();
    for (let i = 0; i < flat.length; i += 2) {
      const x = flat[i];
      const y = -flat[i + 1];
      if (i === 0) p.moveTo(x, y);
      else p.lineTo(x, y);
    }
    p.closePath();
    return p;
  };
  const shape = toPath(outer, false) as THREE.Shape;
  for (const h of holes) shape.holes.push(toPath(h, true));
  return shape;
}

function pointInRing(px: number, pz: number, ring: number[]): boolean {
  let inside = false;
  const n = ring.length / 2;
  for (let i = 0, j = n - 1; i < n; j = i++) {
    const xi = ring[i * 2];
    const zi = ring[i * 2 + 1];
    const xj = ring[j * 2];
    const zj = ring[j * 2 + 1];
    const intersect = zi > pz !== zj > pz && px < ((xj - xi) * (pz - zi)) / (zj - zi + 1e-9) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function pointToSegDist(px: number, pz: number, x1: number, z1: number, x2: number, z2: number): number {
  const dx = x2 - x1;
  const dz = z2 - z1;
  const len2 = dx * dx + dz * dz;
  if (len2 < 1e-8) return Math.hypot(px - x1, pz - z1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (pz - z1) * dz) / len2));
  return Math.hypot(px - (x1 + t * dx), pz - (z1 + t * dz));
}

function createDraftingGridTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  // Warm architectural drafting paper base (#E2E0DD)
  ctx.fillStyle = "#e2e0dd";
  ctx.fillRect(0, 0, size, size);

  // Subtle fine plaster grain
  ctx.fillStyle = "rgba(115, 112, 106, 0.028)";
  for (let i = 0; i < 3600; i++) {
    const x = (i * 97) % size;
    const y = (i * 223 + Math.floor(i / 11) * 17) % size;
    ctx.fillRect(x, y, 2, 2);
  }

  // Crisp minor grid (4 subdivisions per major square, thick enough to stay sharp under oblique mipmaps)
  ctx.strokeStyle = "rgba(146, 143, 137, 0.42)";
  ctx.lineWidth = 2.6;
  const step = size / 4;
  for (let i = 1; i < 4; i++) {
    const p = Math.round(i * step) + 0.5;
    ctx.beginPath();
    ctx.moveTo(p, 0);
    ctx.lineTo(p, size);
    ctx.moveTo(0, p);
    ctx.lineTo(size, p);
    ctx.stroke();
  }

  // Crisp major engineering grid border
  ctx.strokeStyle = "rgba(116, 113, 107, 0.62)";
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(1.5, 0);
  ctx.lineTo(1.5, size);
  ctx.moveTo(0, 1.5);
  ctx.lineTo(size, 1.5);
  ctx.stroke();

  // Drafting intersection crosshairs
  ctx.strokeStyle = "rgba(92, 90, 86, 0.65)";
  ctx.lineWidth = 4.6;
  ctx.beginPath();
  ctx.moveTo(0, 1.5);
  ctx.lineTo(22, 1.5);
  ctx.moveTo(size - 22, 1.5);
  ctx.lineTo(size, 1.5);
  ctx.moveTo(1.5, 0);
  ctx.lineTo(1.5, 22);
  ctx.moveTo(1.5, size - 22);
  ctx.lineTo(1.5, size);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(62, 62);
  tex.anisotropy = 16;
  return tex;
}

function createWalkableFloorTexture(): THREE.CanvasTexture {
  const size = 256;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, size, size);

  // Subtle parallel architectural fine-line micro-hatching (matches ZZZ close-up floor sheen)
  ctx.strokeStyle = "rgba(0, 0, 0, 0.065)";
  ctx.lineWidth = 1;
  for (let y = 0; y < size; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(size, y + 0.5);
    ctx.stroke();
  }

  // Ultra-fine matte micro-grain
  for (let i = 0; i < 1800; i++) {
    const x = (i * 53 + Math.floor(i / 17) * 7) % size;
    const y = (i * 131 + Math.floor(i / 5) * 19) % size;
    ctx.fillStyle = i % 2 === 0 ? "rgba(0, 0, 0, 0.022)" : "rgba(255, 255, 255, 0.02)";
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.08, 0.08);
  tex.anisotropy = 8;
  return tex;
}

function createStairTreadTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  // Smooth architectural slate matching walkable decks
  ctx.fillStyle = "#525459";
  ctx.fillRect(0, 0, w, h);

  // Fine, dense, delicate parallel step lines (matching ZZZ close-up staircase treads)
  const steps = 12;
  const stepH = h / steps;
  for (let i = 0; i < steps; i++) {
    const y = i * stepH;
    ctx.fillStyle = "rgba(24, 25, 28, 0.24)";
    ctx.fillRect(0, y, w, stepH * 0.28);
    ctx.fillStyle = "rgba(218, 220, 224, 0.36)";
    ctx.fillRect(0, y + stepH * 0.28, w, 1.4);
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  return tex;
}

function createRedRoomTexture(): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;

  // Soft matte dusty terracotta-rose matching sampled game 1F/2F red rooms (#a64647 top)
  ctx.fillStyle = "#bc6062";
  ctx.fillRect(0, 0, size, size);

  ctx.strokeStyle = "rgba(48, 16, 18, 0.065)";
  ctx.lineWidth = 1;
  for (let y = 0; y < size; y += 6) {
    ctx.beginPath();
    ctx.moveTo(0, y + 0.5);
    ctx.lineTo(size, y + 0.5);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(0.08, 0.08);
  tex.anisotropy = 8;
  return tex;
}

function createGlowSpriteTexture(innerHex: string, outerRgba: string): THREE.CanvasTexture {
  const size = 128;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d")!;
  const grad = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
  grad.addColorStop(0, "#ffffff");
  grad.addColorStop(0.24, innerHex);
  grad.addColorStop(0.56, outerRgba);
  grad.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * Repeating high-contrast white & charcoal stripe texture for ZZZ animated elevator links.
 */
function createElevatorStripeTexture(): THREE.CanvasTexture {
  const w = 32;
  const h = 128;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;

  // High-contrast alternating white & dark slate bands (readable over both light walls & dark floors)
  ctx.fillStyle = "#5c6068";
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = "#f7f8fa";
  ctx.fillRect(0, 0, w, h * 0.48);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  return tex;
}

function createWatermarkTexture(): THREE.CanvasTexture {
  const w = 1024;
  const h = 256;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d")!;
  ctx.clearRect(0, 0, w, h);

  // Match ZZZ close-up architectural blueprint stamp: crisp slate-gray uppercase header + heavy bold Chinese title
  ctx.fillStyle = "rgba(96, 100, 108, 0.72)";
  ctx.font = '900 34px "Segoe UI Black", "Noto Sans SC", "Arial Black", sans-serif';
  ctx.fillText("DARKWATER RESEARCH CENTER", 18, 66);

  ctx.fillStyle = "rgba(92, 96, 104, 0.76)";
  ctx.font = '900 112px "Noto Sans SC", "Source Han Sans SC", "Microsoft YaHei", sans-serif';
  ctx.fillText("黑水基地", 14, 184);

  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 16;
  return tex;
}

/**
 * Isolated Three.js architectural diorama tactical map engine (C-002 ZZZ Visual Language).
 * Never wrapped in Vue reactive proxies to maintain 60fps performance and clean GPU resource lifecycle.
 */
export class ThreeMapEngine {
  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private orthoCamera: THREE.OrthographicCamera;
  private perspCamera: THREE.PerspectiveCamera;
  private activeCamera: THREE.Camera;
  private callbacks: ThreeMapCallbacks;

  private bundle: MapBundle | null = null;
  private floorGroups = new Map<number, THREE.Group>();
  private sublayerGroups = new Map<string, THREE.Group>();
  private sublayerOrder = new Map<string, number>();
  private pickableMeshes: THREE.Mesh[] = [];
  private allPieces: THREE.Mesh[] = [];
  private redRoomMeshes: THREE.Mesh[] = [];
  private laserGroups: THREE.Group[] = [];
  private laserPickables: THREE.Mesh[] = [];
  private gateLightGroup = new THREE.Group();
  private gateLightPickables: THREE.Mesh[] = [];
  private markerGroup = new THREE.Group();
  private markerSprites: THREE.Sprite[] = [];
  private markerModels: THREE.Group[] = [];
  private markerModelPickables: THREE.Mesh[] = [];
  private lootModelAssets: LootModelSharedAssets | null = null;
  private markerItems: MapMarkerItem[] = [];
  private markerTextureCache = new Map<string, SpriteTextureAsset>();
  private zoneLabelGroup = new THREE.Group();
  private zoneLabelSprites: THREE.Sprite[] = [];
  private zoneLabelTextures: THREE.CanvasTexture[] = [];
  private selectedCalloutSprite: THREE.Sprite | null = null;
  private selectedCalloutTex: THREE.CanvasTexture | null = null;
  private linkGroup = new THREE.Group();
  private linkPickables: THREE.Object3D[] = [];
  private portalBadgeSprites: THREE.Sprite[] = [];
  private portalBadgeTextures: THREE.CanvasTexture[] = [];
  private animatedStripeMaterials: Array<{ mat: THREE.MeshBasicMaterial; repeatY: number }> = [];
  private routeGroup = new THREE.Group();
  private activeRoute: RouteResult | null = null;
  private routeBeads: Array<{ mesh: THREE.Mesh; curve: THREE.CatmullRomCurve3; phase: number; speed: number }> = [];
  private savedRouteGroup = new THREE.Group();
  private savedRouteFullRibbonGroup = new THREE.Group();
  private savedRouteCursorGroup = new THREE.Group();
  private activeSavedRoute: SavedRouteDoc | null = null;
  private savedRouteHighlightStopId: string | null = null;
  private savedRouteShowAllStopLabels = false;
  private savedRouteTextures: THREE.CanvasTexture[] = [];
  private savedRouteLabelSprites: THREE.Sprite[] = [];
  private savedRouteRevealItems: Array<{ obj: THREE.Object3D; revealMs: number }> = [];
  private savedRouteCalloutSprite: THREE.Sprite | null = null;
  private savedRouteCalloutTex: THREE.CanvasTexture | null = null;
  private savedRouteCalloutKey: string | null = null;
  private savedRouteCursor: {
    floor: 1 | 2 | 3;
    sublayerId: string;
    x: number;
    y: number;
    z: number;
    yawDeg: number | null;
    drawSegIdx?: number;
    drawPtIdx?: number;
    drawFrac?: number;
    progressMs?: number;
    calloutText?: string | null;
  } | null = null;
  private poseGroup = new THREE.Group();
  private poseStopTextures: THREE.CanvasTexture[] = [];
  private poseStopLabelSprites: THREE.Sprite[] = [];
  private lastPolishedTrail: PolishedTrailPayload | null = null;
  private lastPoseState: PoseSessionState | null = null;
  private posePulseRing: THREE.Mesh | null = null;
  private poseShadowTex: THREE.CanvasTexture | null = null;
  private poseDartGeo: THREE.BufferGeometry | null = null;
  private selectionGroup = new THREE.Group();
  private selectionRings: THREE.Mesh[] = [];
  private selectedTarget: SelectedTargetVisual | null = null;

  private sunLight: THREE.DirectionalLight;
  private draftingPlane: THREE.Mesh;
  private blueprintMatPlane: THREE.Mesh;
  private blueprintMatBorder: THREE.LineLoop;
  private watermarkPlane: THREE.Mesh;
  private shadowGround: THREE.Mesh;

  private corners: Array<{ floor: number; sublayerId: string; x: number; y: number; z: number }> = [];
  private activeFloor: 0 | 1 | 2 | 3 = 2;
  private activeSublayer: string | null = null;
  private overviewFloorFilter: Set<number> | null = null;
  private options: ViewOptions = { ...DEFAULT_OPTIONS };
  private visualExploded = 0;

  private width = 1;
  private height = 1;
  private unit = 4;
  private cameraMode: CameraMode = "diorama";
  private cam: CameraSnapshot = {
    x: 0,
    y: 20,
    z: 0,
    azimuth: 0,
    elevation: 1.04,
    zoom: 1,
    mode: "diorama",
  };
  private animTask: { start: CameraSnapshot; end: CameraSnapshot; t0: number; dur: number } | null = null;
  private introAnim: {
    startMs: number;
    riseMs: number;
    fadeMs: number;
    landed: boolean;
    floors: Array<{ obj: THREE.Object3D; baseY: number; minY: number }>;
    hiddenOverlays: Array<{ obj: THREE.Object3D; baseVisible: boolean }>;
    fadeMats: Array<{ mat: THREE.Material; baseOpacity: number; baseTransparent: boolean }>;
  } | null = null;
  private followTarget: THREE.Vector3 | null = null;
  private followDesiredAzimuth: number | null = null;
  private followDesiredElevation: number | null = null;
  private followAngleOverriddenByUser = false;
  private floorCenter = new Map<number, { x: number; z: number }>();
  private followLastMs = 0;
  private followConfig: FollowCameraConfig = {
    damping: 6.5,
    lookAheadUnits: 8.5,
    halfSpanUnits: 72,
    followElevationRad: 0.88,
  };
  private velPanX = 0;
  private velPanY = 0;
  private velAz = 0;
  private velEl = 0;
  private rafId = 0;
  private dragMode: "orbit" | "pan" = "pan";
  private pointers = new Map<number, [number, number]>();
  private pointerDownPos: [number, number] | null = null;
  private draggingPan = false;
  private raycaster = new THREE.Raycaster();
  private ndc = new THREE.Vector2();
  private disposed = false;

  // Performance telemetry
  private fpsFrameCount = 0;
  private fpsLastTime = performance.now();
  private currentFps = 60;
  private lastFrameMs = 0;

  // Procedural textures
  private gridTex: THREE.CanvasTexture;
  private floorTex: THREE.CanvasTexture;
  private stairTex: THREE.CanvasTexture;
  private redRoomTex: THREE.CanvasTexture;
  private cyanGlowTex: THREE.CanvasTexture;
  private elevatorStripeTex: THREE.CanvasTexture;
  private watermarkTex: THREE.CanvasTexture;

  // Architectural Matte Materials (ZZZ Light Diorama Palette)
  private baseMatTop: THREE.MeshStandardMaterial;
  private baseMatSide: THREE.MeshStandardMaterial;
  private ghostLowerMat: THREE.MeshBasicMaterial;
  private ghostEdgeMat: THREE.LineBasicMaterial;
  private baseEdgeMat: THREE.LineBasicMaterial;
  private walkEdgeMat: THREE.LineBasicMaterial;
  private redRoomMat: THREE.MeshStandardMaterial;
  private redRoomSideMat: THREE.MeshStandardMaterial;
  private stairMatTop: THREE.MeshStandardMaterial;
  private stairMatSide: THREE.MeshStandardMaterial;

  constructor(container: HTMLElement, callbacks: ThreeMapCallbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xe3e1de);
    this.scene.fog = new THREE.Fog(0xe3e1de, 3000, 7200);

    this.orthoCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 1, 9000);
    this.perspCamera = new THREE.PerspectiveCamera(26, 1, 10, 9000);
    this.activeCamera = this.perspCamera;

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      alpha: false,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true,
    });
    this.renderer.setClearColor(0xe3e1de, 1);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.03;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.domElement.style.width = "100%";
    this.renderer.domElement.style.height = "100%";
    this.renderer.domElement.style.display = "block";
    this.container.appendChild(this.renderer.domElement);

    // Procedural architectural textures
    this.gridTex = createDraftingGridTexture();
    this.floorTex = createWalkableFloorTexture();
    this.stairTex = createStairTreadTexture();
    this.redRoomTex = createRedRoomTexture();
    this.cyanGlowTex = createGlowSpriteTexture("#48f2f7", "rgba(53, 232, 238, 0.34)");
    this.elevatorStripeTex = createElevatorStripeTexture();
    this.watermarkTex = createWatermarkTexture();

    // Shared Silky Matte Architectural Plaster Materials (ZZZ Close-Up Calibrated)
    this.baseMatTop = new THREE.MeshStandardMaterial({
      color: 0xefede9,
      roughness: 0.94,
      metalness: 0.01,
      side: THREE.DoubleSide,
    });
    this.baseMatSide = new THREE.MeshStandardMaterial({
      color: 0xd1cfcb,
      roughness: 0.95,
      metalness: 0.01,
      side: THREE.DoubleSide,
    });
    this.ghostLowerMat = new THREE.MeshBasicMaterial({
      color: 0x9b9994,
      transparent: true,
      opacity: 0.16,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.ghostEdgeMat = new THREE.LineBasicMaterial({
      color: 0x8d8b86,
      transparent: true,
      opacity: 0.34,
    });
    this.baseEdgeMat = new THREE.LineBasicMaterial({
      color: 0xb8b5b0,
      transparent: true,
      opacity: 0.2,
    });
    this.walkEdgeMat = new THREE.LineBasicMaterial({
      color: 0x9fa2a8,
      transparent: true,
      opacity: 0.72,
    });
    this.redRoomMat = new THREE.MeshStandardMaterial({
      map: this.redRoomTex,
      color: 0xffffff,
      roughness: 0.88,
      metalness: 0.02,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.redRoomSideMat = new THREE.MeshStandardMaterial({
      color: 0x9c4c4e,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.stairMatTop = new THREE.MeshStandardMaterial({
      map: this.stairTex,
      color: 0xffffff,
      roughness: 0.86,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });
    this.stairMatSide = new THREE.MeshStandardMaterial({
      color: 0x3b3d41,
      roughness: 0.92,
      metalness: 0.02,
      side: THREE.DoubleSide,
    });

    // Soft Diffused Studio Lighting (smooth sculptural shading + gentle SE cast shadows)
    const hemi = new THREE.HemisphereLight(0xffffff, 0xd1cdc6, 1.32);
    this.sunLight = new THREE.DirectionalLight(0xfffdf9, 1.32);
    this.sunLight.position.set(-220, 520, -250);
    this.sunLight.castShadow = true;
    this.sunLight.shadow.mapSize.set(2048, 2048);
    Object.assign(this.sunLight.shadow.camera, {
      left: -340,
      right: 340,
      top: 340,
      bottom: -340,
      near: 40,
      far: 1600,
    });
    this.sunLight.shadow.bias = -0.00025;
    this.sunLight.shadow.normalBias = 0.35;
    this.sunLight.shadow.radius = 3.8;

    const fill = new THREE.DirectionalLight(0xe2eaf4, 0.5);
    fill.position.set(280, 220, 260);

    const rim = new THREE.DirectionalLight(0xfefbf2, 0.28);
    rim.position.set(-140, 140, 320);

    this.scene.add(hemi, this.sunLight, this.sunLight.target, fill, rim);

    // Drafting table grid ground plane
    this.draftingPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(4200, 4200),
      new THREE.MeshBasicMaterial({ map: this.gridTex, depthWrite: true })
    );
    this.draftingPlane.rotation.x = -Math.PI / 2;
    this.draftingPlane.position.y = -2.4;
    this.draftingPlane.renderOrder = 0;
    this.scene.add(this.draftingPlane);

    // Subtle shaded drafting plinth rectangle under active building footprint (grid lines show cleanly through)
    this.blueprintMatPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        color: 0xc5c3be,
        transparent: true,
        opacity: 0.36,
        fog: false,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -1,
      })
    );
    this.blueprintMatPlane.rotation.x = -Math.PI / 2;
    this.blueprintMatPlane.position.y = -2.32;
    this.blueprintMatPlane.renderOrder = 1;
    this.blueprintMatPlane.frustumCulled = false;
    this.blueprintMatPlane.visible = false;
    this.scene.add(this.blueprintMatPlane);

    // Thin drafting mat perimeter border
    const borderGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(-0.5, 0, -0.5),
      new THREE.Vector3(0.5, 0, -0.5),
      new THREE.Vector3(0.5, 0, 0.5),
      new THREE.Vector3(-0.5, 0, 0.5),
    ]);
    this.blueprintMatBorder = new THREE.LineLoop(
      borderGeo,
      new THREE.LineBasicMaterial({ color: 0xaeaca7, transparent: true, opacity: 0.65, fog: false })
    );
    this.blueprintMatBorder.position.y = -2.26;
    this.blueprintMatBorder.renderOrder = 2;
    this.blueprintMatBorder.frustumCulled = false;
    this.blueprintMatBorder.visible = false;
    this.scene.add(this.blueprintMatBorder);

    // Architectural blueprint watermark stamped inside the top-left corner of the plinth mat (never disappears on tilt!)
    this.watermarkPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(132, 33),
      new THREE.MeshBasicMaterial({
        map: this.watermarkTex,
        transparent: true,
        fog: false,
        depthWrite: false,
        side: THREE.DoubleSide,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        polygonOffsetUnits: -4,
      })
    );
    this.watermarkPlane.rotation.x = -Math.PI / 2;
    this.watermarkPlane.position.set(0, -2.14, 0);
    this.watermarkPlane.renderOrder = 4;
    this.watermarkPlane.frustumCulled = false;
    this.watermarkPlane.visible = false;
    this.scene.add(this.watermarkPlane);

    // Soft directional shadow catcher on drafting table
    this.shadowGround = new THREE.Mesh(
      new THREE.PlaneGeometry(4200, 4200),
      new THREE.ShadowMaterial({
        color: 0x32302d,
        opacity: 0.19,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      })
    );
    this.shadowGround.rotation.x = -Math.PI / 2;
    this.shadowGround.position.y = -2.18;
    this.shadowGround.receiveShadow = true;
    this.shadowGround.renderOrder = 3;
    this.scene.add(this.shadowGround);

    this.scene.add(
      this.gateLightGroup,
      this.linkGroup,
      this.routeGroup,
      this.savedRouteGroup,
      this.savedRouteCursorGroup,
      this.poseGroup,
      this.selectionGroup,
      this.markerGroup,
      this.zoneLabelGroup
    );

    this.bindEvents();
    this.resize();
  }

  public static isWebGLAvailable(): boolean {
    try {
      const c = document.createElement("canvas");
      return !!(window.WebGLRenderingContext && (c.getContext("webgl2") || c.getContext("webgl")));
    } catch {
      return false;
    }
  }

  public loadBundle(bundle: MapBundle): void {
    this.bundle = bundle;
    this.clearSceneGeometry();

    for (const f of bundle.geometry.floors) {
      const fg = new THREE.Group();
      fg.name = `floor-${f.floor}`;
      this.floorGroups.set(f.floor, fg);
      this.scene.add(fg);

      for (const sub of f.sublayers) {
        const sg = new THREE.Group();
        sg.name = sub.id;
        sg.userData = { floor: f.floor, sublayerId: sub.id, order: sub.order };
        fg.add(sg);
        this.sublayerGroups.set(sub.id, sg);
        this.sublayerOrder.set(sub.id, sub.order);
      }
    }

    // Index walkable surfaces per floor for smart interior-seam suppression & smart follow X/Z center
    const walkSurfacesByFloor = new Map<number, SurfaceDef[]>();
    this.floorCenter.clear();
    const boundsByFloor = new Map<number, [number, number, number, number]>();
    for (const s of bundle.geometry.surfaces) {
      if (s.isBase || !Array.isArray(s.outer) || s.outer.length < 6) continue;
      const cur = boundsByFloor.get(s.floor) ?? [Infinity, -Infinity, Infinity, -Infinity];
      for (let i = 0; i < s.outer.length; i += 2) {
        const vx = s.outer[i];
        const vz = s.outer[i + 1];
        if (vx < cur[0]) cur[0] = vx;
        if (vx > cur[1]) cur[1] = vx;
        if (vz < cur[2]) cur[2] = vz;
        if (vz > cur[3]) cur[3] = vz;
      }
      boundsByFloor.set(s.floor, cur);
    }
    for (const [fl, [minX, maxX, minZ, maxZ]] of boundsByFloor.entries()) {
      if (Number.isFinite(minX) && Number.isFinite(maxX) && Number.isFinite(minZ) && Number.isFinite(maxZ)) {
        this.floorCenter.set(fl, { x: (minX + maxX) * 0.5, z: (minZ + maxZ) * 0.5 });
      }
    }
    for (const s of bundle.geometry.surfaces) {
      if (!s.isBase) {
        const arr = walkSurfacesByFloor.get(s.floor) ?? [];
        arr.push(s);
        walkSurfacesByFloor.set(s.floor, arr);
      }
    }

    // Collect slope & lift points for clean wall opening suppression + gate light placement
    const slopeVerts: Array<[number, string, number, number]> = [];
    for (const sl of bundle.geometry.slopes) {
      if (sl.isBase) continue;
      for (const [vx, , vz] of sl.vertices) {
        slopeVerts.push([sl.floor, sl.sublayerId, vx, vz]);
      }
    }
    const liftPts: Array<[number, string, number, number]> = [];
    for (const lk of bundle.links.links) {
      if (lk.kind === "unverified_arc") continue;
      for (const ep of [lk.from, lk.to]) {
        liftPts.push([ep.floor, ep.sublayerId, ep.position.x, ep.position.z]);
      }
    }

    const gateCandidates: Array<{ floor: number; sublayerId: string; x: number; y: number; z: number }> = [];

    // Build surfaces (beveled architectural base blocks + textured dark walkable slabs + refined walls)
    for (const s of bundle.geometry.surfaces) {
      const sg = this.sublayerGroups.get(s.sublayerId);
      if (!sg) continue;

      const shape = createExtrudedShape(s.outer, s.holes);
      const bevelOn = s.isBase && s.depth >= 1.8;
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: Math.max(0.4, bevelOn ? s.depth - 0.35 : s.depth),
        bevelEnabled: bevelOn,
        bevelThickness: bevelOn ? 0.32 : 0,
        bevelSize: bevelOn ? 0.24 : 0,
        bevelSegments: bevelOn ? 2 : 1,
        steps: 1,
        curveSegments: 1,
      });
      geo.rotateX(-Math.PI / 2);
      geo.translate(0, s.topY - s.depth, 0);

      // Planar world-space UVs for consistent walkable floor micro-texture scale
      if (!s.isBase) {
        const posAttr = geo.attributes.position;
        const uvArr = new Float32Array(posAttr.count * 2);
        for (let i = 0; i < posAttr.count; i++) {
          uvArr[i * 2] = posAttr.getX(i);
          uvArr[i * 2 + 1] = posAttr.getZ(i);
        }
        geo.setAttribute("uv", new THREE.BufferAttribute(uvArr, 2));
      }

      const topColor = SUBLAYER_FLOOR_COLORS[s.sublayerId] ?? 0x4d4f53;
      const walkMatTop = new THREE.MeshStandardMaterial({
        color: topColor,
        map: this.floorTex,
        roughness: 0.88,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });
      const walkMatSide = new THREE.MeshStandardMaterial({
        color: 0x383a3e,
        roughness: 0.92,
        metalness: 0.02,
        side: THREE.DoubleSide,
      });

      const mats = s.isBase ? [this.baseMatTop, this.baseMatSide] : [walkMatTop, walkMatSide];
      const mesh = new THREE.Mesh(geo, mats);
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mesh.userData = {
        kind: "surface",
        floor: s.floor,
        sublayerId: s.sublayerId,
        surfaceId: s.id,
        isBase: s.isBase,
        defaultMaterials: mats,
      };

      // Subtle architectural crease lines
      const linePositions: number[] = [];
      for (const loop of [s.outer, ...s.holes]) {
        for (let i = 0; i < loop.length; i += 2) {
          const x1 = loop[i];
          const z1 = loop[i + 1];
          const x2 = loop[(i + 2) % loop.length];
          const z2 = loop[(i + 3) % loop.length];
          linePositions.push(x1, s.topY + 0.07, z1, x2, s.topY + 0.07, z2);
          this.corners.push({ floor: s.floor, sublayerId: s.sublayerId, x: x1, y: s.topY, z: z1 });
        }
      }
      if (linePositions.length > 0) {
        const lg = new THREE.BufferGeometry();
        lg.setAttribute("position", new THREE.Float32BufferAttribute(linePositions, 3));
        const edges = new THREE.LineSegments(lg, s.isBase ? this.baseEdgeMat : this.walkEdgeMat);
        edges.userData = { isOutline: true, isBase: s.isBase };
        mesh.add(edges);
      }

      sg.add(mesh);
      this.allPieces.push(mesh);
      if (!s.isBase) {
        this.pickableMeshes.push(mesh);
        const peers = walkSurfacesByFloor.get(s.floor) ?? [];
        this.collectGateCandidates(s, peers, slopeVerts, liftPts, gateCandidates);
      }
    }

    // Build slopes with directional stair-tread UVs
    const slopeBatches = new Map<
      string,
      {
        floor: number;
        sublayerId: string;
        isBase: boolean;
        topPos: number[];
        topUv: number[];
        sidePos: number[];
        sideUv: number[];
      }
    >();

    for (const sl of bundle.geometry.slopes) {
      const key = `${sl.floor}:${sl.sublayerId}:${sl.isBase ? 1 : 0}`;
      let bin = slopeBatches.get(key);
      if (!bin) {
        bin = {
          floor: sl.floor,
          sublayerId: sl.sublayerId,
          isBase: sl.isBase,
          topPos: [],
          topUv: [],
          sidePos: [],
          sideUv: [],
        };
        slopeBatches.set(key, bin);
      }
      const [a, b, c] = sl.vertices;
      const thick = sl.isBase ? 1.1 : 2.15;
      const ab: [number, number, number] = [a[0], a[1] - thick, a[2]];
      const bb: [number, number, number] = [b[0], b[1] - thick, b[2]];
      const cb: [number, number, number] = [c[0], c[1] - thick, c[2]];

      // Compute slope gradient in XZ so stair treads always align perpendicular to climb direction
      const ux = b[0] - a[0];
      const uy = b[1] - a[1];
      const uz = b[2] - a[2];
      const vx = c[0] - a[0];
      const vy = c[1] - a[1];
      const vz = c[2] - a[2];
      const nx = uy * vz - uz * vy;
      const nz = ux * vy - uy * vx;
      const gLen = Math.hypot(nx, nz);
      const gx = gLen > 1e-4 ? nx / gLen : 0;
      const gz = gLen > 1e-4 ? nz / gLen : 1;
      const tx = -gz;
      const tz = gx;
      const uvOf = (p: [number, number, number]): [number, number] => [
        (p[0] * tx + p[2] * tz) * 0.14,
        (p[0] * gx + p[2] * gz) * 0.24,
      ];
      const ua = uvOf(a);
      const ub = uvOf(b);
      const uc = uvOf(c);

      bin.topPos.push(...a, ...b, ...c, ...cb, ...bb, ...ab);
      bin.topUv.push(...ua, ...ub, ...uc, ...uc, ...ub, ...ua);

      const pts = [a, b, c];
      const bts = [ab, bb, cb];
      for (let i = 0; i < 3; i++) {
        const j = (i + 1) % 3;
        bin.sidePos.push(...pts[i], ...bts[i], ...pts[j], ...bts[i], ...bts[j], ...pts[j]);
        bin.sideUv.push(0, 1, 0, 0, 1, 1, 0, 0, 1, 0, 1, 1);
      }
    }

    for (const bin of slopeBatches.values()) {
      const sg = this.sublayerGroups.get(bin.sublayerId);
      if (!sg) continue;
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.Float32BufferAttribute([...bin.topPos, ...bin.sidePos], 3));
      geo.setAttribute("uv", new THREE.Float32BufferAttribute([...bin.topUv, ...bin.sideUv], 2));
      geo.addGroup(0, bin.topPos.length / 3, 0);
      geo.addGroup(bin.topPos.length / 3, bin.sidePos.length / 3, 1);
      geo.computeVertexNormals();
      const mats = bin.isBase ? [this.baseMatTop, this.baseMatSide] : [this.stairMatTop, this.stairMatSide];
      const m = new THREE.Mesh(geo, mats);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData = {
        kind: "slope",
        floor: bin.floor,
        sublayerId: bin.sublayerId,
        surfaceId: `slope-batch-${bin.sublayerId}`,
        isBase: bin.isBase,
        defaultMaterials: mats,
      };
      sg.add(m);
      this.allPieces.push(m);
      if (!bin.isBase) this.pickableMeshes.push(m);
    }

    // Build Red Room full-thickness flush slabs (same top elevation & full depth as host floor slab, no stacked pancake)
    const surfaceById = new Map<string, SurfaceDef>(bundle.geometry.surfaces.map((s) => [s.id, s]));
    for (const feat of bundle.features.tacticalFeatures) {
      if (feat.category !== "red_room" || !feat.polygon) continue;
      const sg = this.sublayerGroups.get(feat.sublayerId);
      if (!sg) continue;
      const hostSurf = feat.surfaceId ? surfaceById.get(feat.surfaceId) : undefined;
      const topY = hostSurf?.topY ?? feat.position.y;
      const fullDepth = hostSurf?.depth ?? 3.0;

      const redHoles = Array.isArray(feat.meta?.holes) ? (feat.meta.holes as number[][]) : [];
      const shape = createExtrudedShape(feat.polygon, redHoles);
      const geo = new THREE.ExtrudeGeometry(shape, {
        depth: fullDepth + 0.08,
        bevelEnabled: false,
        steps: 1,
        curveSegments: 1,
      });
      geo.rotateX(-Math.PI / 2);
      // Flush with corridor top (+0.04) and extending cleanly all the way down through the full slab thickness
      geo.translate(0, topY - fullDepth - 0.04, 0);
      const posAttr = geo.attributes.position;
      const uvArr = new Float32Array(posAttr.count * 2);
      for (let i = 0; i < posAttr.count; i++) {
        uvArr[i * 2] = posAttr.getX(i);
        uvArr[i * 2 + 1] = posAttr.getZ(i);
      }
      geo.setAttribute("uv", new THREE.BufferAttribute(uvArr, 2));

      const m = new THREE.Mesh(geo, [this.redRoomMat, this.redRoomSideMat]);
      m.castShadow = true;
      m.receiveShadow = true;
      m.userData = { floor: feat.floor, sublayerId: feat.sublayerId, featureId: feat.id };

      // Crisp pale-red rim bevel matching adjacent walkable edges (outer + any inner courtyard holes)
      const borderPts: number[] = [];
      for (const poly of [feat.polygon, ...redHoles]) {
        for (let i = 0; i < poly.length; i += 2) {
          const x1 = poly[i];
          const z1 = poly[i + 1];
          const x2 = poly[(i + 2) % poly.length];
          const z2 = poly[(i + 3) % poly.length];
          borderPts.push(x1, topY + 0.07, z1, x2, topY + 0.07, z2);
        }
      }
      if (borderPts.length > 0) {
        const bg = new THREE.BufferGeometry();
        bg.setAttribute("position", new THREE.Float32BufferAttribute(borderPts, 3));
        const border = new THREE.LineSegments(
          bg,
          new THREE.LineBasicMaterial({ color: 0xd17376, transparent: true, opacity: 0.72 })
        );
        m.add(border);
      }

      sg.add(m);
      this.redRoomMeshes.push(m);
    }

    // Build 3D horizontal Laser Barrier entities (slim emitter posts + 2 clear warm-orange beams)
    const laserPostMat = new THREE.MeshStandardMaterial({
      color: 0x3a3f4a,
      roughness: 0.55,
      metalness: 0.42,
    });
    const laserNodeMat = new THREE.MeshBasicMaterial({ color: 0xff5436 });
    const laserCoreMat = new THREE.MeshBasicMaterial({
      color: 0xffded4,
      transparent: true,
      opacity: 0.96,
    });
    const laserGlowMat = new THREE.MeshBasicMaterial({
      color: 0xff4024,
      transparent: true,
      opacity: 0.62,
      depthWrite: false,
    });
    const laserHitMat = new THREE.MeshBasicMaterial({ visible: false });

    for (const feat of bundle.features.tacticalFeatures) {
      if (feat.category !== "laser" || !feat.line || feat.line.length < 2) continue;
      const sg = this.sublayerGroups.get(feat.sublayerId);
      if (!sg) continue;
      const hostSurf = feat.surfaceId ? surfaceById.get(feat.surfaceId) : undefined;
      const [pA, pB] = feat.line;
      const baseY = hostSurf?.topY ?? Math.min(pA.y, pB.y);
      const dx = pB.x - pA.x;
      const dz = pB.z - pA.z;
      const span = Math.hypot(dx, dz);
      if (span < 0.2) continue;

      const midX = (pA.x + pB.x) * 0.5;
      const midZ = (pA.z + pB.z) * 0.5;
      const yaw = Math.atan2(dz, dx);
      const postH = 2.6;
      const beamHeights = [0.95, 2.05];

      const lg = new THREE.Group();
      lg.userData = { floor: feat.floor, sublayerId: feat.sublayerId, featureId: feat.id };

      const postGeo = new THREE.CylinderGeometry(0.18, 0.22, postH, 10);
      const capGeo = new THREE.CylinderGeometry(0.21, 0.21, 0.12, 10);
      for (const endPt of [pA, pB]) {
        const post = new THREE.Mesh(postGeo, laserPostMat);
        post.position.set(endPt.x, baseY + postH * 0.5, endPt.z);
        post.castShadow = true;
        post.receiveShadow = true;
        lg.add(post);

        for (const h of beamHeights) {
          const cap = new THREE.Mesh(capGeo, laserNodeMat);
          cap.position.set(endPt.x, baseY + h, endPt.z);
          lg.add(cap);
        }
      }

      const beamAnchor = new THREE.Group();
      beamAnchor.position.set(midX, baseY, midZ);
      beamAnchor.rotation.y = -yaw;

      const coreGeo = new THREE.CylinderGeometry(0.068, 0.068, span, 8);
      coreGeo.rotateZ(Math.PI / 2);
      const glowGeo = new THREE.CylinderGeometry(0.17, 0.17, span, 8);
      glowGeo.rotateZ(Math.PI / 2);

      for (const h of beamHeights) {
        const core = new THREE.Mesh(coreGeo, laserCoreMat);
        core.position.y = h;
        core.renderOrder = 22;
        beamAnchor.add(core);

        const glow = new THREE.Mesh(glowGeo, laserGlowMat);
        glow.position.y = h;
        glow.renderOrder = 21;
        beamAnchor.add(glow);
      }

      const hitMesh = new THREE.Mesh(new THREE.BoxGeometry(span + 0.6, postH, 1.3), laserHitMat);
      hitMesh.position.y = postH * 0.5;
      hitMesh.userData = { floor: feat.floor, sublayerId: feat.sublayerId, featureId: feat.id };
      beamAnchor.add(hitMesh);
      this.laserPickables.push(hitMesh);

      lg.add(beamAnchor);
      sg.add(lg);
      this.laserGroups.push(lg);
    }

    // Place tasteful glowing cyan gate indicator lights (#35E8EE) at deduplicated portal thresholds
    this.buildGateIndicators(gateCandidates, bundle);

    // Build world-anchored 3D zone label sprites (zero rotation lag, always rendered above geometry)
    this.buildZoneLabels(bundle);

    this.applyVisibilityAndTransforms();
    this.rebuildLinks();
    this.fitActiveView(true);
  }

  private buildZoneLabels(bundle: MapBundle): void {
    this.clearZoneLabels();
    for (const lb of bundle.features.labels) {
      if (lb.kind !== "zone") continue;
      const { tex, pxWidth, pxHeight } = createZoneLabelTexture(lb.name);
      this.zoneLabelTextures.push(tex);
      const mat = new THREE.SpriteMaterial({
        map: tex,
        transparent: true,
        depthTest: false,
        depthWrite: false,
      });
      const sprite = new THREE.Sprite(mat);
      // Zone names always render cleanly above geometry without occlusion
      sprite.center.set(0.5, -0.32);
      sprite.renderOrder = 900;
      sprite.userData = {
        label: lb,
        pxWidth,
        pxHeight,
      };
      this.zoneLabelGroup.add(sprite);
      this.zoneLabelSprites.push(sprite);
    }
  }

  private clearZoneLabels(): void {
    this.zoneLabelGroup.clear();
    this.zoneLabelSprites = [];
    for (const t of this.zoneLabelTextures) t.dispose();
    this.zoneLabelTextures = [];
  }

  /**
   * Builds refined architectural perimeter parapet walls while suppressing interior seams,
   * Collects cyan gate indicator candidates at doorway thresholds and elevator openings.
   */
  private collectGateCandidates(
    s: SurfaceDef,
    floorPeers: SurfaceDef[],
    slopeVerts: Array<[number, string, number, number]>,
    liftPts: Array<[number, string, number, number]>,
    gateCandidates: Array<{ floor: number; sublayerId: string; x: number; y: number; z: number }>
  ): void {
    const touchesPeerSurface = (mx: number, mz: number): boolean => {
      for (const peer of floorPeers) {
        if (peer.id === s.id) continue;
        if (Math.abs(peer.topY - s.topY) > 2.6) continue;
        if (
          mx < peer.bbox.minX - 1.4 ||
          mx > peer.bbox.maxX + 1.4 ||
          mz < peer.bbox.minZ - 1.4 ||
          mz > peer.bbox.maxZ + 1.4
        ) {
          continue;
        }
        if (pointInRing(mx, mz, peer.outer)) return true;
        for (let i = 0; i < peer.outer.length; i += 2) {
          const x1 = peer.outer[i];
          const z1 = peer.outer[i + 1];
          const x2 = peer.outer[(i + 2) % peer.outer.length];
          const z2 = peer.outer[(i + 3) % peer.outer.length];
          if (pointToSegDist(mx, mz, x1, z1, x2, z2) < 1.25) return true;
        }
      }
      return false;
    };

    const checkSeg = (x1: number, z1: number, x2: number, z2: number, yBase: number) => {
      const dx = x2 - x1;
      const dz = z2 - z1;
      const len = Math.hypot(dx, dz);
      if (len < 0.35) return;

      const mx = (x1 + x2) * 0.5;
      const mz = (z1 + z2) * 0.5;

      const nearSlope = slopeVerts.some(
        ([fl, sub, sx, sz]) => fl === s.floor && sub === s.sublayerId && Math.hypot(mx - sx, mz - sz) < 2.65
      );
      if (nearSlope) return;

      const nearLift = liftPts.some(
        ([fl, sub, lx, lz]) => fl === s.floor && sub === s.sublayerId && Math.hypot(mx - lx, mz - lz) < 2.4
      );
      if (nearLift) {
        gateCandidates.push({ floor: s.floor, sublayerId: s.sublayerId, x: mx, y: yBase, z: mz });
        return;
      }

      if (touchesPeerSurface(mx, mz) && len >= 2.2 && len <= 12) {
        gateCandidates.push({ floor: s.floor, sublayerId: s.sublayerId, x: mx, y: yBase, z: mz });
      }
    };

    for (const loop of [s.outer, ...s.holes]) {
      for (let i = 0; i < loop.length; i += 2) {
        checkSeg(
          loop[i],
          loop[i + 1],
          loop[(i + 2) % loop.length],
          loop[(i + 3) % loop.length],
          s.topY
        );
      }
    }
  }

  private buildGateIndicators(
    candidates: Array<{ floor: number; sublayerId: string; x: number; y: number; z: number }>,
    bundle: MapBundle
  ): void {
    this.gateLightGroup.clear();
    this.gateLightPickables = [];
    // Keep doorway/corridor gate lights distinct from elevator terminal orbs (no double-stacking)
    const liftPts: Array<{ floor: number; x: number; z: number }> = [];
    for (const lk of bundle.links.links) {
      if (lk.kind === "unverified_arc") continue;
      for (const ep of [lk.from, lk.to]) {
        liftPts.push({ floor: ep.floor, x: ep.position.x, z: ep.position.z });
      }
    }

    // Deduplicate spatially so lights remain crisp, symmetrical, and architectural
    const kept: typeof candidates = [];
    // Screenshot-verified 1F & 2F cyan gate indicator positions (1:1 against in-game multi-angle screenshots)
    const verifiedGates: typeof candidates = [
      // 1F (screenshot-calibrated & geometry-centered doorway cyan dots)
      { floor: 1, sublayerId: "1f-main", x: 39.26, y: 11.3, z: -111.8 },
      { floor: 1, sublayerId: "1f-main", x: 66.32, y: 11.3, z: -96.3 },
      { floor: 1, sublayerId: "1f-main", x: 27.45, y: 11.3, z: -94.5 },
      { floor: 1, sublayerId: "1f-main", x: 47.95, y: 11.3, z: -65.65 },
      { floor: 1, sublayerId: "1f-main", x: 44.27, y: 11.3, z: -57.5 },
      { floor: 1, sublayerId: "1f-main", x: 8.6, y: 18.5, z: -26.96 },
      { floor: 1, sublayerId: "1f-main", x: 58.15, y: 20.8, z: -18.5 },
      { floor: 1, sublayerId: "1f-main", x: 40.32, y: 28.5, z: 9.5 },
      { floor: 1, sublayerId: "1f-main", x: 32.82, y: 28.5, z: 20.5 },
      { floor: 1, sublayerId: "1f-hub-upper", x: 34.6, y: 48.9, z: 60.22 },
      { floor: 1, sublayerId: "1f-main", x: 47.5, y: 28.5, z: 75.2 },
      { floor: 1, sublayerId: "1f-main", x: 54.75, y: 28.5, z: 82.23 },
      // 2F (geometry-centered doorway cyan dots)
      { floor: 2, sublayerId: "2f-lower", x: -10.5, y: 12.4, z: -277.0 },
      { floor: 2, sublayerId: "2f-lower", x: -35.8, y: 13.6, z: -109.45 },
      { floor: 2, sublayerId: "2f-lower", x: -35.8, y: 13.6, z: -102.1 },
      { floor: 2, sublayerId: "2f-lower", x: 14.5, y: 13.6, z: -110.8 },
      { floor: 2, sublayerId: "2f-lower", x: 14.5, y: 13.6, z: -102.75 },
      { floor: 2, sublayerId: "2f-upper", x: 76.75, y: 40.6, z: -106.15 },
      { floor: 2, sublayerId: "2f-lower", x: 19.55, y: 13.7, z: -24.5 },
      { floor: 2, sublayerId: "2f-lower", x: 19.55, y: 13.7, z: -9.25 },
      { floor: 2, sublayerId: "2f-lower", x: -28.91, y: 13.6, z: 9.72 },
      { floor: 2, sublayerId: "2f-lower", x: 96.59, y: 9.5, z: -94.78 },
      { floor: 2, sublayerId: "2f-lower", x: 77.55, y: 9.5, z: -94.65 },
      { floor: 2, sublayerId: "2f-lower", x: 78.09, y: 9.5, z: -108.27 },
      { floor: 2, sublayerId: "2f-lower", x: 96.59, y: 9.5, z: -107.28 },
      { floor: 2, sublayerId: "2f-lower", x: 23.59, y: 13.71, z: -88.78 },
    ];
    for (const v of verifiedGates) {
      if (!bundle.manifest.isDemo) kept.push(v);
    }

    for (const pt of candidates) {
      // On 1F & 2F use only the screenshot-verified doorway cyan lights so there are zero spurious seam dots
      if ((pt.floor === 1 || pt.floor === 2) && !bundle.manifest.isDemo) continue;
      const onLift = liftPts.some((lp) => lp.floor === pt.floor && Math.hypot(lp.x - pt.x, lp.z - pt.z) < 5.5);
      if (onLift) continue;
      const tooClose = kept.some(
        (k) => k.floor === pt.floor && Math.hypot(k.x - pt.x, k.z - pt.z) < 16 && Math.abs(k.y - pt.y) < 12
      );
      if (!tooClose) kept.push(pt);
    }

    // Perfectly symmetrical glowing cyan core sphere + flush horizontal floor halo (never asymmetrically clipped!)
    const coreGeo = new THREE.SphereGeometry(0.68, 16, 12);
    const coreMat = new THREE.MeshBasicMaterial({ color: 0x9afcff });
    const haloGeo = new THREE.PlaneGeometry(5.6, 5.6);
    const haloMat = new THREE.MeshBasicMaterial({
      map: this.cyanGlowTex,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });

    const pickGeo = new THREE.SphereGeometry(2.2, 10, 8);
    const pickMat = new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false });
    const floorCounters: Record<number, number> = { 1: 0, 2: 0, 3: 0 };

    for (const pt of kept) {
      const fNum = (pt.floor === 1 || pt.floor === 2 || pt.floor === 3 ? pt.floor : 1) as 1 | 2 | 3;
      floorCounters[fNum] = (floorCounters[fNum] ?? 0) + 1;
      const gateId = `gate-light-${fNum}f-${String(floorCounters[fNum]).padStart(2, "0")}`;
      const rawPos = { x: pt.x, y: pt.y, z: pt.z };

      const holder = new THREE.Group();
      holder.userData = { id: gateId, floor: fNum, sublayerId: pt.sublayerId, rawPos };

      const halo = new THREE.Mesh(haloGeo, haloMat);
      halo.rotation.x = -Math.PI / 2;
      halo.position.set(0, 0.16, 0);
      halo.renderOrder = 8;

      const core = new THREE.Mesh(coreGeo, coreMat);
      core.position.set(0, 0.72, 0);
      core.renderOrder = 9;

      const pickMesh = new THREE.Mesh(pickGeo, pickMat);
      pickMesh.position.set(0, 0.72, 0);
      pickMesh.userData = {
        gateLight: {
          id: gateId,
          floor: fNum,
          sublayerId: pt.sublayerId,
          pos: rawPos,
        } satisfies GateLightPickEvent,
      };

      holder.add(halo, core, pickMesh);
      this.gateLightGroup.add(holder);
      this.gateLightPickables.push(pickMesh);
    }
  }

  private getMarkerTexture(key: MarkerIconKey, selected = false): SpriteTextureAsset {
    const cacheKey = `${key}:${selected ? "1" : "0"}`;
    let asset = this.markerTextureCache.get(cacheKey);
    if (!asset) {
      asset = createMarkerIconTexture(key, selected);
      this.markerTextureCache.set(cacheKey, asset);
    }
    return asset;
  }

  /**
   * Sets all world-anchored 3D WebGL tactical & resource icon sprites (NO clustering, natural 3D overlap, zero rotation lag).
   */
  public setMarkers(items: MapMarkerItem[]): void {
    this.markerItems = items;
    this.rebuildMarkers();
    this.requestRender();
  }

  private getLootModelAssets(): LootModelSharedAssets {
    if (!this.lootModelAssets) {
      this.lootModelAssets = createLootModelSharedAssets();
    }
    return this.lootModelAssets;
  }

  private rebuildMarkers(): void {
    // Dispose per-sprite materials cleanly (shared textures and 3D model assets stay cached)
    for (const sp of this.markerSprites) {
      (sp.material as THREE.SpriteMaterial).dispose();
    }
    this.markerGroup.clear();
    this.markerSprites = [];
    this.markerModels = [];
    this.markerModelPickables = [];

    for (const item of this.markerItems) {
      const isSelected = this.selectedTarget?.id === item.id;

      // Real 3D procedural models for Electronic Safe (loot_0), Mechanical Safe (loot_1), Data Case (loot_2), Storage Rack (loot_3) & Event Beacon (event_pillar)
      if (
        item.iconKey === "loot_0" ||
        item.iconKey === "loot_1" ||
        item.iconKey === "loot_2" ||
        item.iconKey === "loot_3" ||
        item.iconKey === "event_pillar"
      ) {
        const assets = this.getLootModelAssets();
        const { group, pickMesh } =
          item.iconKey === "loot_0"
            ? createElectronicSafeModel(assets, isSelected, Boolean(item.checked))
            : item.iconKey === "loot_1"
              ? createMechanicalSafeModel(assets, isSelected, Boolean(item.checked))
              : item.iconKey === "loot_2"
                ? createDataCaseModel(assets, isSelected, Boolean(item.checked))
                : item.iconKey === "loot_3"
                  ? createStorageRackModel(assets, isSelected, Boolean(item.checked))
                  : createEventPillarModel(assets, isSelected, Boolean(item.checked));
        const yaw = computeWallAlignedYaw(
          this.bundle,
          item.floor,
          item.sublayerId,
          item.pos,
          item.surfaceId,
          item.yawDeg
        );
        group.rotation.y = yaw;
        group.userData.marker = item;
        pickMesh.userData.marker = item;
        pickMesh.renderOrder = isSelected ? 150 : 75;
        this.markerGroup.add(group);
        this.markerModels.push(group);
        this.markerModelPickables.push(pickMesh);
        continue;
      }

      const asset = this.getMarkerTexture(item.iconKey, isSelected);
      const isLoot = item.iconKey.startsWith("loot_");
      const isElevator = item.iconKey === "elevator";

      const mat = new THREE.SpriteMaterial({
        map: asset.tex,
        transparent: true,
        alphaTest: 0.06,
        opacity: item.checked ? 0.38 : 1.0,
        depthTest: true,
        depthWrite: false,
      });
      const sp = new THREE.Sprite(mat);
      // Bottom-anchored cleanly above its own walkable surface so it never clips into its own slab,
      // while upper decks and walls naturally occlude icons beneath/behind them.
      sp.center.set(0.5, 0.12);
      sp.renderOrder = isSelected ? 160 : isLoot ? 80 : isElevator ? 90 : 100;
      sp.userData = {
        marker: item,
        pxWidth: asset.pxWidth,
        pxHeight: asset.pxHeight,
        scaleBoost: isSelected ? 1.15 : 1.0,
        wasSelected: isSelected,
      };
      this.markerGroup.add(sp);
      this.markerSprites.push(sp);
    }

    this.syncMarkerPositions();
  }

  private syncMarkerPositions(): void {
    for (const sp of this.markerSprites) {
      const item = sp.userData.marker as MapMarkerItem;
      const vis = this.isEndpointVisible(item.floor, item.sublayerId);
      sp.visible = vis;
      if (vis) {
        const v = this.toVisualWorld(item.floor, item.sublayerId, item.pos);
        const isSelected = this.selectedTarget?.id === item.id;
        sp.position.set(v.x, v.y + (isSelected ? 1.8 : 1.1), v.z);
        sp.userData.scaleBoost = isSelected ? 1.15 : 1.0;
        if (sp.userData.wasSelected !== isSelected) {
          sp.userData.wasSelected = isSelected;
          const asset = this.getMarkerTexture(item.iconKey, isSelected);
          const mat = sp.material as THREE.SpriteMaterial;
          mat.map = asset.tex;
          mat.needsUpdate = true;
        }
        const isLoot = item.iconKey.startsWith("loot_");
        const isElevator = item.iconKey === "elevator";
        sp.renderOrder = isSelected ? 160 : isLoot ? 80 : isElevator ? 90 : 100;
      }
    }

    if (this.markerModels.length > 0 && this.lootModelAssets) {
      for (const group of this.markerModels) {
        const item = group.userData.marker as MapMarkerItem;
        const vis = this.isEndpointVisible(item.floor, item.sublayerId);
        group.visible = vis;
        if (vis) {
          const v = this.toVisualWorld(item.floor, item.sublayerId, item.pos);
          const isSelected = this.selectedTarget?.id === item.id;
          group.position.set(v.x, v.y, v.z);
          updateLootModelVisual(group, this.lootModelAssets, isSelected, Boolean(item.checked));
        }
      }
    }
  }

  public setOverviewFloorFilter(floors: number[] | null, autoFit = false): void {
    const next = floors && floors.length > 0 ? new Set(floors) : null;
    this.overviewFloorFilter = next;
    this.applyVisibilityAndTransforms();
    this.rebuildLinks();
    this.rebuildRoute();
    this.rebuildSavedRoute();
    this.rebuildSavedRouteCursor();
    if (this.lastPoseState) this.renderPoseState(this.lastPoseState);
    this.rebuildSelectionVisual();
    if (autoFit) this.fitActiveView(false);
    else this.requestRender();
  }

  public setFloorAndSublayer(
    floor: 0 | 1 | 2 | 3,
    sublayerId: string | null,
    autoFit = true,
    instant = false
  ): void {
    this.finishIntroAnimation();
    this.activeFloor = floor;
    this.activeSublayer = floor === 0 ? null : sublayerId;
    this.applyVisibilityAndTransforms();
    this.rebuildLinks();
    this.rebuildRoute();
    this.rebuildSavedRoute();
    this.rebuildSavedRouteCursor();
    if (this.lastPoseState) this.renderPoseState(this.lastPoseState);
    this.rebuildSelectionVisual();
    if (autoFit) this.fitActiveView(instant);
    else this.requestRender();
  }

  public setOptions(partial: Partial<ViewOptions>): void {
    const prevStack = this.options.stackOverview;
    this.options = { ...this.options, ...partial };
    this.applyVisibilityAndTransforms();
    this.rebuildLinks();
    this.rebuildRoute();
    this.rebuildSavedRoute();
    this.rebuildSavedRouteCursor();
    if (this.lastPoseState) this.renderPoseState(this.lastPoseState);
    this.rebuildSelectionVisual();
    if (partial.stackOverview !== undefined && partial.stackOverview !== prevStack && this.activeFloor === 0) {
      this.fitActiveView(false);
    } else {
      this.requestRender();
    }
  }

  public setDragMode(mode: "orbit" | "pan"): void {
    this.dragMode = mode;
  }

  public setCameraMode(mode: CameraMode, animate = true): void {
    this.cameraMode = mode;
    if (mode === "tactical") {
      this.dragMode = "pan";
      this.activeCamera = this.orthoCamera;
      const fit = this.computeFitCamera(0, Math.PI / 2 - 0.001);
      const target: CameraSnapshot = {
        ...this.cam,
        azimuth: 0,
        elevation: Math.PI / 2 - 0.001,
        mode: "tactical",
      };
      if (!animate) {
        this.cam = { ...fit, zoom: 1, mode: "tactical" };
        this.unit = fit.zoom;
        this.requestRender();
      } else {
        this.animateTo(target);
      }
    } else if (mode === "diorama") {
      this.dragMode = "pan";
      this.activeCamera = this.perspCamera;
      this.perspCamera.fov = 26;
      const target: CameraSnapshot = {
        ...this.cam,
        azimuth: 0,
        elevation: 1.04, // ~60° architectural diorama angle (matches ZZZ 2F/1F maps!)
        mode: "diorama",
      };
      if (!animate) {
        const fit = this.computeFitCamera(0, 1.04);
        this.unit = fit.zoom;
        this.cam = { ...fit, zoom: 1, mode: "diorama" };
        this.requestRender();
      } else {
        this.animateTo(target);
      }
    } else {
      // Free 3D inspection mode
      this.dragMode = "orbit";
      this.activeCamera = this.perspCamera;
      this.perspCamera.fov = 30;
      const target: CameraSnapshot = {
        ...this.cam,
        azimuth: Math.abs(this.cam.azimuth) < 0.08 ? -0.46 : this.cam.azimuth,
        elevation: this.cam.elevation > 1.25 ? 0.78 : this.cam.elevation,
        mode: "free",
      };
      if (!animate) {
        this.cam = target;
        this.requestRender();
      } else {
        this.animateTo(target);
      }
    }
  }

  public getCameraMode(): CameraMode {
    return this.cameraMode;
  }

  public setViewPreset(preset: "top" | "oblique" | "side" | "north"): void {
    if (preset === "north") {
      this.animateTo({ ...this.cam, azimuth: 0 });
      return;
    }
    if (preset === "top") {
      this.setCameraMode("tactical", true);
      const fit = this.computeFitCamera(0, Math.PI / 2 - 0.001);
      this.animateTo({ ...fit, zoom: fit.zoom / this.unit, mode: "tactical" });
      return;
    }
    if (preset === "oblique") {
      this.setCameraMode("diorama", true);
      const fit = this.computeFitCamera(0, 1.04);
      this.animateTo({ ...fit, zoom: fit.zoom / this.unit, mode: "diorama" });
      return;
    }
    // side
    this.cameraMode = "free";
    this.activeCamera = this.perspCamera;
    const fit = this.computeFitCamera(Math.PI / 2, 0.28);
    this.animateTo({ ...fit, zoom: fit.zoom / this.unit, mode: "free" });
  }

  public setSelectedTarget(target: SelectedTargetVisual | null): void {
    this.selectedTarget = target;
    this.rebuildSelectionVisual();
    this.requestRender();
  }

  private rebuildSelectionVisual(): void {
    this.selectionGroup.clear();
    this.selectionRings = [];
    if (this.selectedCalloutSprite) {
      (this.selectedCalloutSprite.material as THREE.SpriteMaterial).dispose();
      this.selectedCalloutSprite = null;
    }
    if (this.selectedCalloutTex) {
      this.selectedCalloutTex.dispose();
      this.selectedCalloutTex = null;
    }

    this.syncMarkerPositions();

    if (!this.selectedTarget) return;
    const { floor, sublayerId, pos, color, label } = this.selectedTarget;
    if (!this.isEndpointVisible(floor, sublayerId)) return;

    const v = this.toVisualWorld(floor, sublayerId, pos);
    const ringCol = color ?? 0xe4ec00;

    const inner = new THREE.Mesh(
      new THREE.RingGeometry(1.8, 2.7, 32),
      new THREE.MeshBasicMaterial({
        color: ringCol,
        transparent: true,
        opacity: 0.95,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    inner.rotation.x = -Math.PI / 2;
    inner.position.set(v.x, v.y + 0.55, v.z);

    const pulse = new THREE.Mesh(
      new THREE.RingGeometry(3.0, 3.9, 32),
      new THREE.MeshBasicMaterial({
        color: ringCol,
        transparent: true,
        opacity: 0.65,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    pulse.rotation.x = -Math.PI / 2;
    pulse.position.set(v.x, v.y + 0.52, v.z);

    this.selectionGroup.add(inner, pulse);
    this.selectionRings.push(pulse);

    // Show clean native 3D name callout ONLY when an icon/target is clicked
    if (label) {
      const asset = createCalloutPillTexture(label);
      this.selectedCalloutTex = asset.tex;
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: asset.tex,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        })
      );
      const is3DModel = Boolean(
        this.selectedTarget.id &&
          (this.selectedTarget.id.startsWith("gate-light-") ||
            this.markerModels.some(
              (g) => (g.userData.marker as MapMarkerItem | undefined)?.id === this.selectedTarget?.id
            ))
      );
      sp.center.set(0.5, is3DModel ? -0.15 : -0.95);
      sp.position.set(v.x, v.y + (is3DModel ? 2.4 : 1.8), v.z);
      sp.renderOrder = 980;
      sp.userData = { pxWidth: asset.pxWidth, pxHeight: asset.pxHeight, scaleBoost: 1.0 };
      this.selectionGroup.add(sp);
      this.selectedCalloutSprite = sp;
    }
  }

  public focusWorldPoint(floor: 1 | 2 | 3, sublayerId: string | null, pos: Vec3, targetZoom = 12): void {
    const world = this.toVisualWorld(floor, sublayerId ?? "", pos);
    this.animateTo({
      ...this.cam,
      x: world.x,
      y: world.y,
      z: world.z,
      zoom: Math.max(this.cam.zoom, Math.min(32, targetZoom / this.unit)),
    });
  }

  /**
   * Smoothly follow a live player world coordinate in the 60fps render loop without altering user zoom/tilt.
   * Includes subtle forward look-ahead along heading so upcoming rooms stay visible.
   */
  private computeSmartFollowAngles(
    floor: number,
    sublayerId: string | null,
    pos: Vec3
  ): { azimuth: number; elevation: number } {
    const c = this.floorCenter.get(floor) ?? { x: 0, z: 0 };
    const dx = pos.x - c.x;
    const dz = pos.z - c.z;
    const dist = Math.hypot(dx, dz);
    // Full 360° outward radial observation around the floor center:
    // South (+Z) -> 0° (look North), East (+X) -> +90° (look West),
    // North (-Z) -> 180° (look South), West (-X) -> -90° (look East).
    // Hold previous angle inside the center deadzone (dist < 16) to prevent 180° flips when crossing dead center.
    const azimuth =
      dist >= 16
        ? Math.atan2(dx, dz)
        : (this.followDesiredAzimuth ?? this.cam.azimuth);
    const isCoveredLower = sublayerId === "1f-lower" || sublayerId === "2f-lower";
    const elevation = isCoveredLower ? 1.06 : 0.84;
    return { azimuth, elevation };
  }

  public setFollowTarget(
    floor: 1 | 2 | 3,
    sublayerId: string | null,
    pos: Vec3,
    headingDeg?: number | null
  ): void {
    const world = this.toVisualWorld(floor, sublayerId ?? "", pos);
    if (headingDeg !== null && headingDeg !== undefined && this.followConfig.lookAheadUnits > 0) {
      const rad = (headingDeg * Math.PI) / 180;
      world.x += Math.sin(rad) * this.followConfig.lookAheadUnits;
      world.z -= Math.cos(rad) * this.followConfig.lookAheadUnits;
    }
    this.followTarget = world;
    if (this.cameraMode !== "tactical" && !this.followAngleOverriddenByUser) {
      const smart = this.computeSmartFollowAngles(floor, sublayerId, pos);
      this.followDesiredAzimuth = smart.azimuth;
      this.followDesiredElevation = smart.elevation;
    }
    this.requestRender();
  }

  public clearFollowTarget(): void {
    this.followTarget = null;
    this.followDesiredAzimuth = null;
    this.followDesiredElevation = null;
  }

  public isUserInteracting(): boolean {
    return this.pointers.size > 0;
  }

  public setFollowConfig(partial: Partial<FollowCameraConfig>): void {
    this.followConfig = { ...this.followConfig, ...partial };
  }

  /**
   * Frame an ideal tactical follow view centered on the player (adapts automatically to mini/full window size).
   */
  public frameFollowCamera(
    floor: 1 | 2 | 3,
    sublayerId: string | null,
    pos: Vec3,
    opts: { mode?: CameraMode; halfSpanUnits?: number; northUp?: boolean; keepZoom?: boolean } = {}
  ): void {
    const world = this.toVisualWorld(floor, sublayerId ?? "", pos);
    const mode = opts.mode ?? this.cameraMode;
    this.cameraMode = mode;
    this.activeCamera = mode === "tactical" ? this.orthoCamera : this.perspCamera;
    if (mode !== "tactical") {
      this.perspCamera.fov = 26;
    }
    const halfSpan = opts.halfSpanUnits ?? this.followConfig.halfSpanUnits;
    const minDim = Math.max(240, Math.min(this.width, this.height));
    const idealZoom = Math.max(0.8, Math.min(28, minDim / (2 * this.unit * halfSpan)));
    const nextZoom = opts.keepZoom ? this.cam.zoom : idealZoom;
    const smart = this.computeSmartFollowAngles(floor, sublayerId, pos);
    const nextElev = mode === "tactical" ? Math.PI / 2 - 0.001 : smart.elevation;
    const nextAz =
      mode === "tactical"
        ? 0
        : this.followAngleOverriddenByUser
          ? this.cam.azimuth
          : smart.azimuth;
    this.followAngleOverriddenByUser = false;
    this.followTarget = world.clone();
    this.followDesiredAzimuth = mode === "tactical" ? null : smart.azimuth;
    this.followDesiredElevation = mode === "tactical" ? null : smart.elevation;
    this.animateTo(
      {
        x: world.x,
        y: world.y,
        z: world.z,
        azimuth: nextAz,
        elevation: nextElev,
        zoom: nextZoom,
        mode,
      },
      360
    );
  }

  public panToWorldPoint(floor: 1 | 2 | 3, sublayerId: string | null, pos: Vec3, durMs = 180): void {
    if (this.pointerDownPos !== null) return;
    const world = this.toVisualWorld(floor, sublayerId ?? "", pos);
    const dist = Math.hypot(world.x - this.cam.x, world.y - this.cam.y, world.z - this.cam.z);
    if (dist < 0.25) return;
    this.animateTo(
      {
        ...this.cam,
        x: world.x,
        y: world.y,
        z: world.z,
      },
      durMs
    );
  }

  public focus2FResearchZone(view: "top" | "oblique" = "oblique"): void {
    this.setFloorAndSublayer(2, null, false);
    const target = this.toVisualWorld(2, "2f-upper", { x: 86, y: 24, z: -98 });
    const mode: CameraMode = view === "top" ? "tactical" : "free";
    this.cameraMode = mode;
    this.activeCamera = mode === "tactical" ? this.orthoCamera : this.perspCamera;
    this.animateTo({
      x: target.x,
      y: target.y,
      z: target.z,
      azimuth: view === "top" ? 0 : -0.52,
      elevation: view === "top" ? Math.PI / 2 - 0.001 : 0.84,
      zoom: Math.min(28, Math.max(2.2, 5.2 / this.unit)),
      mode,
    });
  }

  public renderRoute(route: RouteResult | null): void {
    this.activeRoute = route;
    this.rebuildRoute();
    this.requestRender();
  }

  public setPolishedTrail(polished: PolishedTrailPayload | null): void {
    this.lastPolishedTrail = polished;
    if (this.lastPoseState) {
      this.renderPoseState(this.lastPoseState);
    } else {
      this.requestRender();
    }
  }

  public renderSavedRoute(
    route: SavedRouteDoc | null,
    highlightStopId: string | null = null,
    showAllStopLabels = false
  ): void {
    this.activeSavedRoute = route;
    this.savedRouteHighlightStopId = highlightStopId;
    this.savedRouteShowAllStopLabels = showAllStopLabels;
    if (!route) {
      this.savedRouteCursor = null;
      this.savedRouteCursorGroup.clear();
    }
    this.rebuildSavedRoute();
  }

  public setSavedRoutePlaybackCursor(
    cursor: {
      floor: 1 | 2 | 3;
      sublayerId: string;
      x: number;
      y: number;
      z: number;
      yawDeg: number | null;
      drawSegIdx?: number;
      drawPtIdx?: number;
      drawFrac?: number;
      progressMs?: number;
      calloutText?: string | null;
    } | null
  ): void {
    this.savedRouteCursor = cursor;
    this.rebuildSavedRouteCursor();
  }

  private applySavedRouteRevealVisibility(): void {
    const progressMs = this.savedRouteCursor?.progressMs;
    const isProgressive = typeof progressMs === "number" && Number.isFinite(progressMs);
    this.savedRouteFullRibbonGroup.visible = !isProgressive;
    for (const item of this.savedRouteRevealItems) {
      item.obj.visible = !isProgressive || item.revealMs <= progressMs;
    }
  }

  private addSavedRibbonMesh(targetGroup: THREE.Group, pts: THREE.Vector3[]): void {
    if (pts.length < 2) return;
    const shadowCol = new THREE.Color(0x0b0e14);
    const tailCol = new THREE.Color(0xf59e0b);
    const headCol = new THREE.Color(0xffe042);
    const coreCol = new THREE.Color(0xfff9cc);
    const xrayCol = new THREE.Color(0x52b6ff);

    const xray = this.buildTaperedTrailRibbon(pts, 0.56, 0.52, 0.72, xrayCol, xrayCol, 0.45, THREE.GreaterDepth, 24);
    if (xray) targetGroup.add(xray);

    const bed = this.buildTaperedTrailRibbon(pts, 0.96, 0.92, 0.64, shadowCol, shadowCol, 0.45, THREE.LessEqualDepth, 25);
    if (bed) targetGroup.add(bed);

    const body = this.buildTaperedTrailRibbon(pts, 0.62, 0.58, 0.72, tailCol, headCol, 0.95, THREE.LessEqualDepth, 26);
    if (body) targetGroup.add(body);

    const core = this.buildTaperedTrailRibbon(pts, 0.24, 0.22, 0.76, coreCol, coreCol, 0.95, THREE.LessEqualDepth, 27);
    if (core) targetGroup.add(core);
  }

  private rebuildSavedRouteCursor(): void {
    this.savedRouteCursorGroup.clear();
    this.savedRouteCalloutSprite = null;
    this.applySavedRouteRevealVisibility();

    const c = this.savedRouteCursor;
    const route = this.activeSavedRoute;
    if (!c) {
      if (this.savedRouteCalloutTex) {
        this.savedRouteCalloutTex.dispose();
        this.savedRouteCalloutTex = null;
        this.savedRouteCalloutKey = null;
      }
      this.requestRender();
      return;
    }

    // Draw the route progressively from segment 0 up to (drawSegIdx, drawPtIdx, drawFrac)
    if (route && typeof c.drawSegIdx === "number" && typeof c.drawPtIdx === "number") {
      const segs = route.segments ?? [];
      const maxSeg = Math.min(segs.length - 1, Math.max(0, c.drawSegIdx));
      for (let sIdx = 0; sIdx <= maxSeg; sIdx++) {
        const seg = segs[sIdx];
        if (!seg || seg.length < 2) continue;
        const partialPts: THREE.Vector3[] = [];
        if (sIdx < maxSeg) {
          for (const p of seg) {
            if (this.isEndpointVisible(p.floor, p.sublayerId)) {
              partialPts.push(this.toVisualWorld(p.floor, p.sublayerId, p));
            }
          }
        } else {
          const endIdx = Math.min(seg.length - 1, Math.max(0, c.drawPtIdx));
          for (let i = 0; i <= endIdx; i++) {
            const p = seg[i];
            if (this.isEndpointVisible(p.floor, p.sublayerId)) {
              partialPts.push(this.toVisualWorld(p.floor, p.sublayerId, p));
            }
          }
          const frac = c.drawFrac ?? 0;
          if (frac > 0.001 && endIdx + 1 < seg.length) {
            const a = seg[endIdx];
            const b = seg[endIdx + 1];
            if (this.isEndpointVisible(a.floor, a.sublayerId)) {
              partialPts.push(
                this.toVisualWorld(a.floor, a.sublayerId, {
                  x: a.x + (b.x - a.x) * frac,
                  y: a.y + (b.y - a.y) * frac,
                  z: a.z + (b.z - a.z) * frac,
                })
              );
            }
          }
        }
        if (partialPts.length >= 2) {
          this.addSavedRibbonMesh(this.savedRouteCursorGroup, partialPts);
        }
      }
    }

    if (!this.isEndpointVisible(c.floor, c.sublayerId)) {
      this.requestRender();
      return;
    }
    const v = this.toVisualWorld(c.floor, c.sublayerId, c);

    const shadowPlane = new THREE.Mesh(
      new THREE.PlaneGeometry(6.8, 6.8),
      new THREE.MeshBasicMaterial({
        map: this.getPoseShadowTexture(),
        transparent: true,
        opacity: 0.92,
        depthWrite: false,
      })
    );
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.set(v.x + 0.25, v.y + 0.62, v.z + 0.35);
    shadowPlane.renderOrder = 136;
    this.savedRouteCursorGroup.add(shadowPlane);

    const beaconRing = new THREE.Mesh(
      new THREE.RingGeometry(2.2, 3.05, 32),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        transparent: true,
        opacity: 0.85,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    beaconRing.rotation.x = -Math.PI / 2;
    beaconRing.position.set(v.x, v.y + 0.72, v.z);
    beaconRing.renderOrder = 138;
    this.savedRouteCursorGroup.add(beaconRing);

    const headingDeg = c.yawDeg ?? 0;
    const dartGeo = this.getPoseDartGeometry();

    // Wall X-ray silhouette when character walks behind opaque walls
    const xrayDart = new THREE.Mesh(
      dartGeo,
      new THREE.MeshBasicMaterial({
        color: 0x58b8ff,
        transparent: true,
        opacity: 0.72,
        depthFunc: THREE.GreaterDepth,
        depthWrite: false,
      })
    );
    xrayDart.position.set(v.x, v.y + 2.35, v.z);
    xrayDart.rotation.y = -(headingDeg * Math.PI) / 180;
    xrayDart.scale.setScalar(1.18);
    xrayDart.renderOrder = 141;
    this.savedRouteCursorGroup.add(xrayDart);

    // Original golden-yellow directional arrow, rendered in transparent queue (renderOrder 142)
    // strictly after route blue X-ray (renderOrder 24) so route blue X-ray never bleeds through the character
    const mainDart = new THREE.Mesh(
      dartGeo,
      new THREE.MeshStandardMaterial({
        color: 0xffd028,
        emissive: 0x7c4a00,
        emissiveIntensity: 0.55,
        roughness: 0.26,
        metalness: 0.14,
        transparent: true,
        opacity: 1.0,
        depthWrite: false,
      })
    );
    mainDart.position.set(v.x, v.y + 2.35, v.z);
    mainDart.rotation.y = -(headingDeg * Math.PI) / 180;
    mainDart.scale.setScalar(1.18);
    mainDart.renderOrder = 142;
    this.savedRouteCursorGroup.add(mainDart);

    // Pop-up 3D text callout while dwelling at a stop / elevator transition
    if (c.calloutText) {
      if (this.savedRouteCalloutKey !== c.calloutText || !this.savedRouteCalloutTex) {
        this.savedRouteCalloutTex?.dispose();
        const asset = createCalloutPillTexture(c.calloutText);
        this.savedRouteCalloutTex = asset.tex;
        this.savedRouteCalloutKey = c.calloutText;
        this.savedRouteCalloutTex.userData = { pxWidth: asset.pxWidth, pxHeight: asset.pxHeight };
      }
      const dims = this.savedRouteCalloutTex.userData as { pxWidth: number; pxHeight: number };
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.savedRouteCalloutTex,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        })
      );
      sp.center.set(0.5, 0.0);
      sp.position.set(v.x, v.y + 4.8, v.z);
      sp.renderOrder = 990;
      sp.userData = {
        pxWidth: dims.pxWidth,
        pxHeight: dims.pxHeight,
        scaleBoost: 1.24,
      };
      this.savedRouteCalloutSprite = sp;
      this.savedRouteCursorGroup.add(sp);
    }

    this.requestRender();
  }

  private addStopMarkerVisual(
    targetGroup: THREE.Group,
    texList: THREE.CanvasTexture[],
    spriteList: THREE.Sprite[],
    stop: RouteStopMarker,
    highlighted = false,
    showLabel = true,
    revealOut?: Array<{ obj: THREE.Object3D; revealMs: number }>
  ): void {
    if (!this.isEndpointVisible(stop.floor, stop.sublayerId)) return;
    const v = this.toVisualWorld(stop.floor, stop.sublayerId, stop);
    const mainCol =
      stop.kind === "loot"
        ? 0x22c55e
        : stop.kind === "interact"
          ? 0x38bdf8
          : stop.kind === "combat"
            ? 0xff4d4f
            : 0xffc53d;
    const coreCol =
      stop.kind === "loot"
        ? 0x0a2915
        : stop.kind === "interact"
          ? 0x082233
          : stop.kind === "combat"
            ? 0x2b0a0c
            : 0x261c06;
    const outerR = highlighted ? 2.8 : 2.05;
    const innerR = highlighted ? 1.55 : 1.15;

    const ring = new THREE.Mesh(
      new THREE.RingGeometry(innerR, outerR, 28),
      new THREE.MeshBasicMaterial({
        color: mainCol,
        transparent: true,
        opacity: highlighted ? 0.98 : 0.88,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    ring.rotation.x = -Math.PI / 2;
    ring.position.set(v.x, v.y + 0.82, v.z);
    ring.renderOrder = 32;
    targetGroup.add(ring);
    if (revealOut) revealOut.push({ obj: ring, revealMs: stop.startMs });

    const core = new THREE.Mesh(
      new THREE.CircleGeometry(innerR * 0.72, 20),
      new THREE.MeshBasicMaterial({
        color: coreCol,
        transparent: true,
        opacity: 0.9,
        side: THREE.DoubleSide,
        depthWrite: false,
      })
    );
    core.rotation.x = -Math.PI / 2;
    core.position.set(v.x, v.y + 0.8, v.z);
    core.renderOrder = 31;
    targetGroup.add(core);
    if (revealOut) revealOut.push({ obj: core, revealMs: stop.startMs });

    if (showLabel) {
      const asset = createCalloutPillTexture(stop.label);
      texList.push(asset.tex);
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: asset.tex,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        })
      );
      sp.center.set(0.5, 0.0);
      sp.position.set(v.x, v.y + 2.4, v.z);
      sp.renderOrder = highlighted ? 960 : 420;
      sp.userData = {
        pxWidth: asset.pxWidth,
        pxHeight: asset.pxHeight,
        scaleBoost: highlighted ? 1.2 : 0.94,
      };
      spriteList.push(sp);
      targetGroup.add(sp);
      if (revealOut) revealOut.push({ obj: sp, revealMs: stop.startMs });
    }
  }

  private rebuildSavedRoute(): void {
    for (const t of this.savedRouteTextures) t.dispose();
    this.savedRouteTextures = [];
    this.savedRouteLabelSprites = [];
    this.savedRouteRevealItems = [];
    this.savedRouteFullRibbonGroup.clear();
    this.savedRouteGroup.clear();

    const route = this.activeSavedRoute;
    if (!route || !route.segments || route.segments.length === 0) {
      this.requestRender();
      return;
    }

    this.savedRouteGroup.add(this.savedRouteFullRibbonGroup);

    for (const seg of route.segments) {
      if (seg.length < 2) continue;
      const pts = seg
        .filter((p) => this.isEndpointVisible(p.floor, p.sublayerId))
        .map((p) => this.toVisualWorld(p.floor, p.sublayerId, p));
      this.addSavedRibbonMesh(this.savedRouteFullRibbonGroup, pts);
    }

    const firstSeg = route.segments[0];
    const lastSeg = route.segments[route.segments.length - 1];
    const startPt = firstSeg?.[0];
    const endPt = lastSeg?.[lastSeg.length - 1];

    if (startPt && this.isEndpointVisible(startPt.floor, startPt.sublayerId)) {
      const sv = this.toVisualWorld(startPt.floor, startPt.sublayerId, startPt);
      const sm = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.35, 2.2, 16),
        new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x0b3b1e, roughness: 0.3 })
      );
      sm.position.set(sv.x, sv.y + 1.5, sv.z);
      this.savedRouteGroup.add(sm);
      const asset = createCalloutPillTexture("起点");
      this.savedRouteTextures.push(asset.tex);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: asset.tex, transparent: true, depthTest: false, depthWrite: false }));
      sp.center.set(0.5, 0.0);
      sp.position.set(sv.x, sv.y + 3.2, sv.z);
      sp.renderOrder = 460;
      sp.userData = { pxWidth: asset.pxWidth, pxHeight: asset.pxHeight, scaleBoost: 1.08 };
      this.savedRouteLabelSprites.push(sp);
      this.savedRouteGroup.add(sp);
    }
    if (endPt && this.isEndpointVisible(endPt.floor, endPt.sublayerId)) {
      const ev = this.toVisualWorld(endPt.floor, endPt.sublayerId, endPt);
      const em = new THREE.Mesh(
        new THREE.CylinderGeometry(1.1, 1.35, 2.2, 16),
        new THREE.MeshStandardMaterial({ color: 0x38bdf8, emissive: 0x0c3452, roughness: 0.3 })
      );
      em.position.set(ev.x, ev.y + 1.5, ev.z);
      this.savedRouteGroup.add(em);
      this.savedRouteRevealItems.push({ obj: em, revealMs: endPt.tMs });
      const asset = createCalloutPillTexture("终点");
      this.savedRouteTextures.push(asset.tex);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: asset.tex, transparent: true, depthTest: false, depthWrite: false }));
      sp.center.set(0.5, 0.0);
      sp.position.set(ev.x, ev.y + 3.2, ev.z);
      sp.renderOrder = 460;
      sp.userData = { pxWidth: asset.pxWidth, pxHeight: asset.pxHeight, scaleBoost: 1.08 };
      this.savedRouteLabelSprites.push(sp);
      this.savedRouteGroup.add(sp);
      this.savedRouteRevealItems.push({ obj: sp, revealMs: endPt.tMs });
    }

    this.applySavedRouteRevealVisibility();
    this.requestRender();
  }

  private rebuildRoute(): void {
    this.routeGroup.clear();
    this.routeBeads = [];
    const route = this.activeRoute;
    if (!route || !route.reachable || route.segments.length === 0) {
      return;
    }

    // ZZZ vibrant golden-yellow navigation ribbon + subtle dark shadow base + marching bright beads
    const walkMat = new THREE.MeshBasicMaterial({ color: 0xffd326 });
    const shadowMat = new THREE.MeshBasicMaterial({ color: 0x171717, transparent: true, opacity: 0.55 });
    const elevMat = new THREE.MeshBasicMaterial({ color: 0x35e8ee });
    const beadGeo = new THREE.SphereGeometry(0.96, 12, 12);
    const beadMat = new THREE.MeshBasicMaterial({ color: 0xfffce0 });

    let anyVisibleSeg = false;
    for (const seg of route.segments) {
      const visFrom = this.isEndpointVisible(seg.floorFrom, seg.sublayerFrom);
      const visTo = this.isEndpointVisible(seg.floorTo, seg.sublayerTo);
      if (!visFrom && !visTo) continue;
      anyVisibleSeg = true;

      // Strictly never draw straight cross-floor lines across empty space!
      if (seg.crossFloorStage === "enter-transfer-exit") {
        if (visFrom) {
          const pFrom = this.toVisualWorld(seg.floorFrom, seg.sublayerFrom, seg.polyline[0]);
          const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.8, 28), elevMat);
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(pFrom.x, pFrom.y + 1.0, pFrom.z);
          this.routeGroup.add(ring);
        }
        if (visTo) {
          const pTo = this.toVisualWorld(seg.floorTo, seg.sublayerTo, seg.polyline[seg.polyline.length - 1]);
          const ring = new THREE.Mesh(new THREE.RingGeometry(1.6, 2.8, 28), elevMat);
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(pTo.x, pTo.y + 1.0, pTo.z);
          this.routeGroup.add(ring);
        }
        continue;
      }

      const pts = seg.polyline.map((p) => {
        const v = this.toVisualWorld(seg.floorFrom, seg.sublayerFrom, p);
        return new THREE.Vector3(v.x, v.y + 1.12, v.z);
      });
      if (pts.length >= 2) {
        const curve = new THREE.CatmullRomCurve3(pts, false, "catmullrom", 0.08);
        const segCount = Math.max(10, pts.length * 6);
        const shadowCurve = new THREE.CatmullRomCurve3(
          pts.map((p) => new THREE.Vector3(p.x, p.y - 0.36, p.z)),
          false,
          "catmullrom",
          0.08
        );
        const baseTube = new THREE.Mesh(new THREE.TubeGeometry(shadowCurve, segCount, 0.88, 8, false), shadowMat);
        const topTube = new THREE.Mesh(
          new THREE.TubeGeometry(curve, segCount, 0.68, 8, false),
          seg.kind === "elevator" ? elevMat : walkMat
        );
        this.routeGroup.add(baseTube, topTube);

        // Animated marching bright beads along golden ribbon
        const totalLen = curve.getLength();
        const beadCount = Math.max(2, Math.min(18, Math.round(totalLen / 11)));
        for (let b = 0; b < beadCount; b++) {
          const bm = new THREE.Mesh(beadGeo, beadMat);
          this.routeGroup.add(bm);
          this.routeBeads.push({
            mesh: bm,
            curve,
            phase: b / beadCount,
            speed: Math.min(0.45, Math.max(0.14, 18 / Math.max(12, totalLen))),
          });
        }
      }
    }

    if (!anyVisibleSeg) return;

    // Start & destination industrial beacons (only if their floor/sublayer is visible)
    const firstSeg = route.segments[0];
    const lastSeg = route.segments[route.segments.length - 1];
    const beaconGeo = new THREE.CylinderGeometry(1.6, 1.6, 0.75, 20);
    if (this.isEndpointVisible(firstSeg.floorFrom, firstSeg.sublayerFrom)) {
      const startV = this.toVisualWorld(firstSeg.floorFrom, firstSeg.sublayerFrom, firstSeg.polyline[0]);
      const startM = new THREE.Mesh(beaconGeo, new THREE.MeshBasicMaterial({ color: 0x42b7ff }));
      startM.position.set(startV.x, startV.y + 1.35, startV.z);
      this.routeGroup.add(startM);
    }
    if (this.isEndpointVisible(lastSeg.floorTo, lastSeg.sublayerTo)) {
      const endV = this.toVisualWorld(
        lastSeg.floorTo,
        lastSeg.sublayerTo,
        lastSeg.polyline[lastSeg.polyline.length - 1]
      );
      const endM = new THREE.Mesh(beaconGeo, new THREE.MeshBasicMaterial({ color: 0xe4ec00 }));
      endM.position.set(endV.x, endV.y + 1.35, endV.z);
      this.routeGroup.add(endM);
    }
  }

  private getPoseShadowTexture(): THREE.CanvasTexture {
    if (this.poseShadowTex) return this.poseShadowTex;
    const size = 128;
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    const ctx = c.getContext("2d")!;
    const grad = ctx.createRadialGradient(size / 2, size / 2, 6, size / 2, size / 2, size / 2);
    grad.addColorStop(0.0, "rgba(0, 0, 0, 0.56)");
    grad.addColorStop(0.45, "rgba(0, 0, 0, 0.28)");
    grad.addColorStop(1.0, "rgba(0, 0, 0, 0.0)");
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(c);
    tex.needsUpdate = true;
    this.poseShadowTex = tex;
    return tex;
  }

  /**
   * Build the official ZZZ-style 3D faceted golden-amber kite/dart player marker
   * (pointing North / -Z in local space, central raised spine ridge + beveled kite wings).
   */
  private getPoseDartGeometry(): THREE.BufferGeometry {
    if (this.poseDartGeo) return this.poseDartGeo;
    const F: [number, number, number] = [0.0, 0.28, -2.85]; // front apex (-Z north)
    const L: [number, number, number] = [-2.05, 0.26, 0.78]; // left wing
    const R: [number, number, number] = [2.05, 0.26, 0.78]; // right wing
    const B: [number, number, number] = [0.0, 0.24, 1.65]; // rear shallow tail
    const P: [number, number, number] = [0.0, 1.52, 0.12]; // central spine crest
    const U: [number, number, number] = [0.0, 0.0, 0.22]; // bottom center bevel

    // Per-facet tint reproduces the crisp sunlit golden left slope & warm amber right slope
    // seen on the in-game 3D map dart even under top-down orthographic views.
    const cTopLeft: [number, number, number] = [1.0, 0.98, 0.86];
    const cTopRight: [number, number, number] = [0.85, 0.65, 0.34];
    const cRearLeft: [number, number, number] = [0.98, 0.84, 0.56];
    const cRearRight: [number, number, number] = [0.78, 0.56, 0.26];
    const cBottom: [number, number, number] = [0.52, 0.34, 0.12];

    const tris: Array<
      [
        [number, number, number],
        [number, number, number],
        [number, number, number],
        [number, number, number],
      ]
    > = [
      // Top 4 faceted faces
      [F, L, P, cTopLeft],
      [F, P, R, cTopRight],
      [L, B, P, cRearLeft],
      [P, B, R, cRearRight],
      // Bottom 4 beveled underside faces
      [F, U, L, cBottom],
      [F, R, U, cBottom],
      [L, U, B, cBottom],
      [R, B, U, cBottom],
    ];

    const pos: number[] = [];
    const col: number[] = [];
    for (const [a, b, c, rgb] of tris) {
      pos.push(...a, ...b, ...c);
      col.push(...rgb, ...rgb, ...rgb);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    geo.computeVertexNormals();
    this.poseDartGeo = geo;
    return geo;
  }

  /**
   * Build a tapered horizontal 3D glowing ribbon along a smooth spline (tail fades thin & cool,
   * head near player glows bright & wider) — far cleaner than WebGL 1px THREE.Line.
   */
  private buildTaperedTrailRibbon(
    pts: THREE.Vector3[],
    headHalfW: number,
    tailHalfW: number,
    yOffset: number,
    tailColor: THREE.Color,
    headColor: THREE.Color,
    opacity: number,
    depthFunc: THREE.DepthModes = THREE.LessEqualDepth,
    renderOrder = 14
  ): THREE.Mesh | null {
    if (pts.length < 2) return null;
    // Decimate jittery sub-0.5-unit samples while preserving start & end
    const filtered: THREE.Vector3[] = [pts[0]];
    for (let i = 1; i < pts.length - 1; i++) {
      if (pts[i].distanceTo(filtered[filtered.length - 1]) >= 0.55) {
        filtered.push(pts[i]);
      }
    }
    const last = pts[pts.length - 1];
    if (last.distanceTo(filtered[filtered.length - 1]) > 0.05) {
      filtered.push(last);
    }
    if (filtered.length < 2) return null;

    const sampled =
      filtered.length >= 3
        ? new THREE.CatmullRomCurve3(filtered, false, "catmullrom", 0.15).getPoints(
            Math.min(1200, Math.max(12, filtered.length * 3))
          )
        : filtered;

    const n = sampled.length;
    const positions: number[] = [];
    const colors: number[] = [];
    const indices: number[] = [];
    const tmpCol = new THREE.Color();

    for (let i = 0; i < n; i++) {
      const p = sampled[i];
      const prev = sampled[Math.max(0, i - 1)];
      const next = sampled[Math.min(n - 1, i + 1)];
      let tx = next.x - prev.x;
      let tz = next.z - prev.z;
      const tlen = Math.hypot(tx, tz);
      if (tlen < 1e-5) {
        tx = 0;
        tz = 1;
      } else {
        tx /= tlen;
        tz /= tlen;
      }
      // Perpendicular in XZ plane
      const nx = -tz;
      const nz = tx;

      const prog = n <= 1 ? 1 : i / (n - 1); // 0 = oldest walked path, 1 = freshest near player
      const easeProg = Math.pow(prog, 0.85);
      const hw = tailHalfW + (headHalfW - tailHalfW) * easeProg;
      tmpCol.copy(tailColor).lerp(headColor, easeProg);

      const y = p.y + yOffset;
      positions.push(p.x - nx * hw, y, p.z - nz * hw);
      positions.push(p.x + nx * hw, y, p.z + nz * hw);
      colors.push(tmpCol.r, tmpCol.g, tmpCol.b, tmpCol.r, tmpCol.g, tmpCol.b);

      if (i < n - 1) {
        const b = i * 2;
        indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    geo.setIndex(indices);
    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      transparent: true,
      opacity,
      side: THREE.DoubleSide,
      depthTest: true,
      depthWrite: false,
      depthFunc,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.renderOrder = renderOrder;
    return mesh;
  }

  public renderPoseState(poseState: PoseSessionState | null): void {
    this.lastPoseState = poseState;
    for (const t of this.poseStopTextures) t.dispose();
    this.poseStopTextures = [];
    this.poseStopLabelSprites = [];
    this.poseGroup.clear();
    this.posePulseRing = null;
    if (!poseState || poseState.status === "idle") {
      this.requestRender();
      return;
    }

    // 1. Persistent segmented tactical ribbon trail with two-pass X-Ray occlusion:
    //    - When rolling optimizer payload matches current session, render:
    //      (a) settled history (>5s ago / >14u away): crisp bridged & smoothed cyan ribbon + stop markers
    //      (b) live tail (last 5s / within 14u): untouched raw trail right behind the player
    const shadowCol = new THREE.Color(0x0b0e14);
    const coreTailCol = new THREE.Color(0x28c7e6);
    const coreHeadCol = new THREE.Color(0x6df6ff);
    const innerTailCol = new THREE.Color(0x9beeff);
    const innerHeadCol = new THREE.Color(0xeefdff);
    const liveTailCol = new THREE.Color(0x7beeff);
    const xrayCol = new THREE.Color(0x52b6ff);

    const polished =
      this.lastPolishedTrail &&
      (!this.lastPolishedTrail.sessionId || this.lastPolishedTrail.sessionId === poseState.sessionId)
        ? this.lastPolishedTrail
        : null;

    const drawRibbonSeg = (
      rawPts: Array<{ floor: 1 | 2 | 3; sublayerId: string; x: number; y: number; z: number }>,
      segAlpha: number,
      isRawLiveTail: boolean
    ) => {
      if (rawPts.length < 2) return;
      const pts = rawPts
        .filter((p) => this.isEndpointVisible(p.floor, p.sublayerId))
        .map((p) => this.toVisualWorld(p.floor, p.sublayerId, p));
      if (pts.length < 2) return;

      const xrayTrail = this.buildTaperedTrailRibbon(
        pts,
        0.46,
        0.34,
        0.62,
        xrayCol,
        xrayCol,
        0.45 * segAlpha,
        THREE.GreaterDepth,
        24
      );
      if (xrayTrail) this.poseGroup.add(xrayTrail);

      const bed = this.buildTaperedTrailRibbon(
        pts,
        0.78,
        0.64,
        0.54,
        shadowCol,
        shadowCol,
        0.38 * segAlpha,
        THREE.LessEqualDepth,
        25
      );
      if (bed) this.poseGroup.add(bed);

      const glow = this.buildTaperedTrailRibbon(
        pts,
        isRawLiveTail ? 0.36 : 0.48,
        isRawLiveTail ? 0.28 : 0.36,
        0.62,
        isRawLiveTail ? liveTailCol : coreTailCol,
        coreHeadCol,
        (isRawLiveTail ? 0.72 : 0.90) * segAlpha,
        THREE.LessEqualDepth,
        26
      );
      if (glow) this.poseGroup.add(glow);

      const core = this.buildTaperedTrailRibbon(
        pts,
        isRawLiveTail ? 0.16 : 0.22,
        isRawLiveTail ? 0.12 : 0.16,
        0.66,
        innerTailCol,
        innerHeadCol,
        0.94 * segAlpha,
        THREE.LessEqualDepth,
        27
      );
      if (core) this.poseGroup.add(core);
    };

    if (polished && (polished.settledSegments.length > 0 || polished.liveSegments.length > 0)) {
      for (const seg of polished.settledSegments) {
        drawRibbonSeg(seg, 0.95, false);
      }
      let latestPolishedMs = -1;
      for (const seg of polished.liveSegments) {
        if (seg.length > 0) latestPolishedMs = Math.max(latestPolishedMs, seg[seg.length - 1].tMs);
      }
      for (const seg of polished.settledSegments) {
        if (seg.length > 0) latestPolishedMs = Math.max(latestPolishedMs, seg[seg.length - 1].tMs);
      }
      const liveSegs = polished.liveSegments.map((s) => [...s]);
      for (const rawSeg of poseState.trailSegments) {
        const newer = rawSeg.filter((pt) => pt.tCaptureMs > latestPolishedMs);
        if (newer.length === 0) continue;
        const mapped = newer.map((pt) => ({
          floor: pt.floor,
          sublayerId: pt.sublayerId,
          surfaceId: pt.surfaceId,
          x: pt.x,
          y: pt.y,
          z: pt.z,
          tMs: pt.tCaptureMs,
        }));
        const lastLive = liveSegs[liveSegs.length - 1];
        if (
          lastLive &&
          lastLive.length > 0 &&
          lastLive[lastLive.length - 1].sublayerId === mapped[0].sublayerId &&
          Math.hypot(
            lastLive[lastLive.length - 1].x - mapped[0].x,
            lastLive[lastLive.length - 1].z - mapped[0].z
          ) <= 18
        ) {
          lastLive.push(...mapped);
        } else {
          liveSegs.push(mapped);
        }
      }
      for (const seg of liveSegs) {
        drawRibbonSeg(seg, 1.0, true);
      }
      for (const stop of polished.stops) {
        this.addStopMarkerVisual(
          this.poseGroup,
          this.poseStopTextures,
          this.poseStopLabelSprites,
          stop,
          false,
          true
        );
      }
    } else {
      const segCount = poseState.trailSegments.length;
      for (let sIdx = 0; sIdx < segCount; sIdx++) {
        const seg = poseState.trailSegments[sIdx];
        drawRibbonSeg(seg, sIdx === segCount - 1 ? 1.0 : 0.86, true);
      }
    }

    // 2. Active elevator transition highlight
    if (poseState.status === "transition" && poseState.activeLinkId && this.bundle) {
      const lk = this.bundle.links.links.find((l) => l.id === poseState.activeLinkId);
      if (lk) {
        const ringMat = new THREE.MeshBasicMaterial({
          color: 0xffd326,
          transparent: true,
          opacity: 0.92,
          side: THREE.DoubleSide,
        });
        for (const ep of [lk.from, lk.to]) {
          const v = this.toVisualWorld(ep.floor, ep.sublayerId, ep.position);
          const ring = new THREE.Mesh(new THREE.RingGeometry(1.3, 2.3, 24), ringMat);
          ring.rotation.x = -Math.PI / 2;
          ring.position.set(v.x, v.y + 1.0, v.z);
          this.poseGroup.add(ring);
        }
      }
    }

    // 3. Official ZZZ-style 3D faceted golden-amber player dart + soft drop shadow + warm FOV cone
    const displayPose = poseState.currentPose ?? poseState.lastReliablePose;
    if (displayPose) {
      const v = this.toVisualWorld(displayPose.floor, displayPose.sublayerId, displayPose);
      const isLive = poseState.status === "tracking";

      // Soft grounded drop shadow right beneath the floating 3D dart
      const shadowPlane = new THREE.Mesh(
        new THREE.PlaneGeometry(6.6, 6.6),
        new THREE.MeshBasicMaterial({
          map: this.getPoseShadowTexture(),
          transparent: true,
          opacity: isLive ? 0.95 : 0.55,
          depthWrite: false,
        })
      );
      shadowPlane.rotation.x = -Math.PI / 2;
      shadowPlane.position.set(v.x + 0.25, v.y + 0.52, v.z + 0.35);
      shadowPlane.renderOrder = 10;
      this.poseGroup.add(shadowPlane);

      // Subtle warm golden pulse ring on floor while actively tracking
      if (isLive) {
        const pulse = new THREE.Mesh(
          new THREE.RingGeometry(2.1, 2.75, 32),
          new THREE.MeshBasicMaterial({
            color: 0xffc62e,
            transparent: true,
            opacity: 0.52,
            side: THREE.DoubleSide,
            depthWrite: false,
          })
        );
        pulse.rotation.x = -Math.PI / 2;
        pulse.position.set(v.x, v.y + 0.58, v.z);
        this.poseGroup.add(pulse);
        this.posePulseRing = pulse;
      }

      // Translucent warm golden camera FOV fan cone (matching ZZZ minimap yellow vision wedge)
      if (
        poseState.showViewCone &&
        displayPose.viewYawDeg !== null &&
        displayPose.viewFovDeg !== null
      ) {
        const fovRad = (displayPose.viewFovDeg * Math.PI) / 180;
        const radius = 8.2;
        const shape = new THREE.Shape();
        shape.moveTo(0, 0);
        const half = fovRad / 2;
        const steps = 18;
        for (let i = 0; i <= steps; i++) {
          const ang = -half + (fovRad * i) / steps;
          shape.lineTo(Math.sin(ang) * radius, Math.cos(ang) * radius);
        }
        shape.closePath();
        const coneGeo = new THREE.ShapeGeometry(shape);
        coneGeo.rotateX(-Math.PI / 2);
        const coneMesh = new THREE.Mesh(
          coneGeo,
          new THREE.MeshBasicMaterial({
            color: 0xffca2c,
            transparent: true,
            opacity: 0.26,
            depthWrite: false,
            side: THREE.DoubleSide,
          })
        );
        coneMesh.position.set(v.x, v.y + 0.62, v.z);
        coneMesh.rotation.y = -(displayPose.viewYawDeg * Math.PI) / 180;
        this.poseGroup.add(coneMesh);
      }

      // 3D faceted golden-amber kite/dart crystal with authentic ZZZ two-pass X-Ray occlusion:
      // - Pass A (renderOrder 28, GreaterDepth, depthWrite=false): pixels hidden behind upper floors
      //   render in luminous sky-blue (#58b8ff) — exact per-pixel split along overhang edges!
      // - Pass B (renderOrder 30, LessEqualDepth, depthWrite=true): unoccluded pixels render in
      //   warm sunlit golden-amber with faceted ridge shading.
      const headingDeg = displayPose.yawDeg ?? displayPose.viewYawDeg ?? 0;
      const headingRad = -(headingDeg * Math.PI) / 180;
      const dartGeo = this.getPoseDartGeometry();

      const xrayDartMat = new THREE.MeshBasicMaterial({
        color: isLive ? 0x5cbaff : 0x7c8ca3,
        transparent: true,
        opacity: isLive ? 0.9 : 0.55,
        depthTest: true,
        depthWrite: false,
        depthFunc: THREE.GreaterDepth,
        side: THREE.FrontSide,
      });
      const xrayDartMesh = new THREE.Mesh(dartGeo, xrayDartMat);
      xrayDartMesh.position.set(v.x, v.y + 0.88, v.z);
      xrayDartMesh.rotation.y = headingRad;
      xrayDartMesh.renderOrder = 28;
      this.poseGroup.add(xrayDartMesh);

      const dartMat = new THREE.MeshStandardMaterial({
        color: isLive ? 0xffb218 : 0x8e97a6,
        emissive: isLive ? 0x5c2c00 : 0x1e2229,
        emissiveIntensity: isLive ? 0.38 : 0.15,
        roughness: 0.34,
        metalness: 0.06,
        vertexColors: true,
        flatShading: true,
        depthTest: true,
        depthWrite: true,
        depthFunc: THREE.LessEqualDepth,
        side: THREE.FrontSide,
      });
      const dartMesh = new THREE.Mesh(dartGeo, dartMat);
      dartMesh.castShadow = true;
      dartMesh.position.set(v.x, v.y + 0.88, v.z);
      dartMesh.rotation.y = headingRad;
      dartMesh.renderOrder = 30;
      this.poseGroup.add(dartMesh);
    }

    this.requestRender();
  }

  public projectWorldToScreen(floor: number, sublayerId: string, pos: Vec3): ProjectedPoint {
    const v = this.toVisualWorld(floor, sublayerId, pos);
    v.y += 1.2;
    v.project(this.activeCamera);
    const sx = (v.x * 0.5 + 0.5) * this.width;
    const sy = (-v.y * 0.5 + 0.5) * this.height;
    return {
      x: Math.round(sx * 2) / 2,
      y: Math.round(sy * 2) / 2,
      visible:
        v.z >= -1 &&
        v.z <= 1 &&
        sx >= -40 &&
        sx <= this.width + 40 &&
        sy >= -40 &&
        sy <= this.height + 40,
    };
  }

  public getExplodedOffsetY(sublayerId: string): number {
    if (this.visualExploded <= 0.001) return 0;
    const order = this.sublayerOrder.get(sublayerId) ?? 0;
    return order * this.visualExploded * 44;
  }

  public toVisualWorld(floor: number, sublayerId: string, pos: Vec3): THREE.Vector3 {
    const fg = this.floorGroups.get(floor);
    const fOff = fg ? fg.position : new THREE.Vector3();
    const expY = this.getExplodedOffsetY(sublayerId);
    return new THREE.Vector3(pos.x + fOff.x, pos.y + fOff.y + expY, pos.z + fOff.z);
  }

  /**
   * Inverse-transform a raycasted 3D visual point back to canonical raw map coordinates.
   */
  public fromVisualWorld(floor: number, sublayerId: string, visualPos: THREE.Vector3): Vec3 {
    const fg = this.floorGroups.get(floor);
    const fOff = fg ? fg.position : new THREE.Vector3();
    const expY = this.getExplodedOffsetY(sublayerId);
    return {
      x: Math.round((visualPos.x - fOff.x) * 100) / 100,
      y: Math.round((visualPos.y - fOff.y - expY) * 100) / 100,
      z: Math.round((visualPos.z - fOff.z) * 100) / 100,
    };
  }

  private applyVisibilityAndTransforms(): void {
    if (!this.bundle) return;
    this.visualExploded = this.options.explodedFactor;

    for (const f of this.bundle.geometry.floors) {
      const fg = this.floorGroups.get(f.floor);
      if (!fg) continue;
      fg.visible = this.isFloorActive(f.floor);
      if (this.activeFloor === 0) {
        if (this.options.stackOverview) {
          fg.position.set(0, (f.floor - 1) * 125, 0);
        } else {
          const ov = f.overviewOffset ?? [(f.floor - 2) * 185, 0, 0];
          fg.position.set(ov[0], ov[1], ov[2]);
        }
      } else {
        fg.position.set(0, 0, 0);
      }

      for (const sub of f.sublayers) {
        const sg = this.sublayerGroups.get(sub.id);
        if (sg) {
          sg.position.set(0, this.getExplodedOffsetY(sub.id), 0);
        }
      }
    }

    const activeOrder = this.activeSublayer ? (this.sublayerOrder.get(this.activeSublayer) ?? 0) : null;

    for (const mesh of this.allPieces) {
      const { floor, sublayerId, isBase, defaultMaterials } = mesh.userData as {
        floor: number;
        sublayerId: string;
        isBase: boolean;
        defaultMaterials: THREE.Material[];
      };
      const floorOk = this.activeFloor === 0 || this.activeFloor === floor;
      if (!floorOk) {
        mesh.visible = false;
        continue;
      }

      if (this.activeFloor !== 0 && this.activeSublayer) {
        const ord = this.sublayerOrder.get(sublayerId) ?? 0;
        if (sublayerId === this.activeSublayer) {
          mesh.visible = !isBase || this.options.showBase;
          mesh.material = defaultMaterials;
          for (const m of defaultMaterials) {
            const std = m as THREE.MeshStandardMaterial;
            std.transparent = false;
            std.opacity = 1.0;
          }
          this.setOutlineMat(mesh, isBase ? this.baseEdgeMat : this.walkEdgeMat);
        } else if (ord > (activeOrder ?? 0)) {
          // Upper occluding layer: HIDDEN (never steals clicks!)
          mesh.visible = false;
        } else {
          // Lower layer: restrained drafting ghost contour
          mesh.visible = !isBase;
          mesh.material = this.ghostLowerMat;
          this.setOutlineMat(mesh, this.ghostEdgeMat);
        }
      } else {
        mesh.visible = !isBase || this.options.showBase;
        mesh.material = defaultMaterials;
        for (const m of defaultMaterials) {
          const std = m as THREE.MeshStandardMaterial;
          std.transparent = this.options.xrayMode;
          std.opacity = this.options.xrayMode ? (isBase ? 0.28 : 0.78) : 1.0;
        }
        this.setOutlineMat(mesh, isBase ? this.baseEdgeMat : this.walkEdgeMat);
      }
    }

    for (const rm of this.redRoomMeshes) {
      const { floor, sublayerId } = rm.userData as { floor: number; sublayerId: string };
      const floorOk = this.isFloorActive(floor);
      const subOk = !this.activeSublayer || this.activeSublayer === sublayerId;
      rm.visible = this.options.showRedRooms && floorOk && subOk;
    }

    for (const lg of this.laserGroups) {
      const { floor, sublayerId } = lg.userData as { floor: number; sublayerId: string };
      const floorOk = this.isFloorActive(floor);
      const subOk = !this.activeSublayer || this.activeSublayer === sublayerId;
      lg.visible = this.options.showLasers && floorOk && subOk;
    }

    // Reposition & filter cyan gate lights
    for (const child of this.gateLightGroup.children) {
      const { floor, sublayerId, rawPos } = child.userData as {
        floor: number;
        sublayerId: string;
        rawPos: Vec3;
      };
      const vis = this.options.showGateLights && this.isEndpointVisible(floor, sublayerId);
      child.visible = vis;
      if (vis) {
        const v = this.toVisualWorld(floor, sublayerId, rawPos);
        child.position.set(v.x, v.y, v.z);
      }
    }

    // Reposition & filter world-anchored 3D zone label sprites & marker sprites
    for (const sp of this.zoneLabelSprites) {
      const lb = sp.userData.label as MapLabel;
      const vis = this.options.showZoneLabels && this.isEndpointVisible(lb.floor, lb.sublayerId);
      sp.visible = vis;
      if (vis) {
        const v = this.toVisualWorld(lb.floor, lb.sublayerId, lb.position);
        sp.position.set(v.x, v.y + 2.4, v.z);
      }
    }
    this.syncMarkerPositions();

    // Center shadow frustum around visible geometry for crisp architectural shadows
    this.fitShadowCamera();
    this.renderer.shadowMap.needsUpdate = true;
  }

  private fitShadowCamera(): void {
    const box = new THREE.Box3();
    let count = 0;
    for (const c of this.corners) {
      if (!this.isEndpointVisible(c.floor, c.sublayerId)) continue;
      box.expandByPoint(this.toVisualWorld(c.floor, c.sublayerId, c));
      count++;
    }
    if (count === 0) return;
    const center = box.getCenter(new THREE.Vector3());
    const size = box.getSize(new THREE.Vector3());
    const extent = Math.max(190, Math.max(size.x, size.z) * 0.72 + 80);

    this.sunLight.target.position.copy(center);
    this.sunLight.position.set(center.x - 210, center.y + 460, center.z - 220);
    Object.assign(this.sunLight.shadow.camera, {
      left: -extent,
      right: extent,
      top: extent,
      bottom: -extent,
      near: 40,
      far: 1500,
    });
    this.sunLight.shadow.camera.updateProjectionMatrix();

    // Reposition drafting plinth mat and top-left watermark cleanly for EVERY floor
    const showSingleMat = this.options.showGrid && this.activeFloor !== 0 && !this.bundle?.manifest.isDemo;
    const matW = size.x + 120;
    const matH = size.z + 96;
    const matCenterX = center.x - 12;
    const matCenterZ = center.z;
    const matMinX = matCenterX - matW * 0.5;
    const matMinZ = matCenterZ - matH * 0.5;

    this.blueprintMatPlane.visible = showSingleMat;
    this.blueprintMatPlane.position.set(matCenterX, -2.32, matCenterZ);
    this.blueprintMatPlane.scale.set(matW, matH, 1);

    this.blueprintMatBorder.visible = showSingleMat;
    this.blueprintMatBorder.position.set(matCenterX, -2.26, matCenterZ);
    this.blueprintMatBorder.scale.set(matW, 1, matH);

    // Stamp "DARKWATER RESEARCH CENTER / 黑水基地" cleanly inside the top-left corner of the blueprint mat
    this.watermarkPlane.visible = showSingleMat;
    this.watermarkPlane.position.set(matMinX + 74, -2.14, matMinZ + 25);
  }

  private setOutlineMat(mesh: THREE.Mesh, mat: THREE.LineBasicMaterial): void {
    for (const c of mesh.children) {
      if (c.userData?.isOutline && c instanceof THREE.LineSegments) {
        c.material = mat;
      }
    }
  }

  private isFloorActive(floor: number): boolean {
    if (this.activeFloor === 0) {
      return this.overviewFloorFilter === null || this.overviewFloorFilter.has(floor);
    }
    return this.activeFloor === floor;
  }

  private isEndpointVisible(floor: number, sublayerId: string): boolean {
    if (!this.isFloorActive(floor)) return false;
    if (this.activeFloor === 0) return true;
    return !this.activeSublayer || this.activeSublayer === sublayerId;
  }

  private rebuildLinks(): void {
    for (const entry of this.animatedStripeMaterials) {
      entry.mat.map?.dispose();
      entry.mat.dispose();
    }
    this.animatedStripeMaterials = [];
    for (const tex of this.portalBadgeTextures) tex.dispose();
    this.portalBadgeTextures = [];
    this.portalBadgeSprites = [];
    this.linkGroup.clear();
    this.linkPickables = [];
    if (!this.bundle || (!this.options.showLinks && !this.options.showUnverifiedArcs)) return;

    // Exact ZZZ elevator style: sleek animated black/white striped rods + clean white terminal spheres at both ends
    const terminalBallGeo = new THREE.SphereGeometry(1.12, 18, 14);
    const terminalWhiteMat = new THREE.MeshBasicMaterial({ color: 0xf8f9fb });
    const accentCyanMat = new THREE.MeshBasicMaterial({ color: 0x35e8ee, side: THREE.DoubleSide });
    const upAxis = new THREE.Vector3(0, 1, 0);

    const createStripeMat = (lengthUnits: number): THREE.MeshBasicMaterial => {
      const repeatY = Math.max(1.5, lengthUnits / 8.5);
      const tex = this.elevatorStripeTex.clone();
      tex.needsUpdate = true;
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(1, repeatY);
      const mat = new THREE.MeshBasicMaterial({ map: tex });
      this.animatedStripeMaterials.push({ mat, repeatY });
      return mat;
    };

    const addStripedStraightRod = (from: THREE.Vector3, to: THREE.Vector3, lk: MapLink) => {
      const dir = to.clone().sub(from);
      const len = dir.length();
      if (len < 0.1) return;
      const geo = new THREE.CylinderGeometry(0.44, 0.44, len, 12, 1, true);
      const mat = createStripeMat(len);
      const m = new THREE.Mesh(geo, mat);
      m.position.copy(from).lerp(to, 0.5);
      m.quaternion.setFromUnitVectors(upAxis, dir.normalize());
      m.userData = { link: lk };
      this.linkGroup.add(m);
      this.linkPickables.push(m);
    };

    const addStripedSmoothArch = (from: THREE.Vector3, to: THREE.Vector3, lk: MapLink) => {
      const mid = from.clone().lerp(to, 0.5);
      const span = from.distanceTo(to);
      mid.y = Math.max(from.y, to.y) + Math.min(82, Math.max(28, span * 0.28));
      const curve = new THREE.QuadraticBezierCurve3(from, mid, to);
      const arcLen = curve.getLength();
      const geo = new THREE.TubeGeometry(curve, 36, 0.46, 10, false);
      // Swap UVs so V runs along the tube length (matching our vertical stripe texture!)
      const uv = geo.attributes.uv;
      for (let i = 0; i < uv.count; i++) {
        const u = uv.getX(i);
        const v = uv.getY(i);
        uv.setXY(i, v, u);
      }
      uv.needsUpdate = true;
      const mat = createStripeMat(arcLen);
      const m = new THREE.Mesh(geo, mat);
      m.userData = { link: lk };
      this.linkGroup.add(m);
      this.linkPickables.push(m);
    };

    const addTerminalOrb = (pos: THREE.Vector3, lk: MapLink) => {
      const ball = new THREE.Mesh(terminalBallGeo, terminalWhiteMat);
      ball.position.set(pos.x, pos.y + 0.45, pos.z);
      ball.userData = { link: lk };
      this.linkGroup.add(ball);
      this.linkPickables.push(ball);
    };

    for (const lk of this.bundle.links.links) {
      const isArc = lk.kind === "unverified_arc";
      if (isArc && !this.options.showUnverifiedArcs) continue;
      if (!isArc && !this.options.showLinks) continue;

      const sVis = this.isEndpointVisible(lk.from.floor, lk.from.sublayerId);
      const eVis = this.isEndpointVisible(lk.to.floor, lk.to.sublayerId);
      if (!sVis && !eVis) continue;

      const fromRaw = isArc ? lk.from.position : (lk.from.walkableAnchor ?? lk.from.position);
      const toRaw = isArc ? lk.to.position : (lk.to.walkableAnchor ?? lk.to.position);
      const p = this.toVisualWorld(lk.from.floor, lk.from.sublayerId, fromRaw);
      const q = this.toVisualWorld(lk.to.floor, lk.to.sublayerId, toRaw);
      p.y += 0.35;
      q.y += 0.35;

      if (isArc) {
        // Pure sleek architectural dark-gray curved wire matching ZZZ 2F screenshots (non-navigable, no cyan endpoint blobs)
        const isWest = lk.id.includes("west");
        const ctrl1 = p.clone().lerp(q, 0.28);
        const ctrl2 = p.clone().lerp(q, 0.72);
        if (isWest) {
          ctrl1.x -= 54;
          ctrl2.x -= 56;
          ctrl1.z += 12;
          ctrl2.z -= 10;
        } else {
          ctrl1.x += 66;
          ctrl2.x += 58;
          ctrl1.z -= 14;
          ctrl2.z -= 42;
        }
        ctrl1.y = Math.max(p.y, q.y) + 2;
        ctrl2.y = Math.max(p.y, q.y) + 2;

        const curve = new THREE.CubicBezierCurve3(p, ctrl1, ctrl2, q);
        const tubeGeo = new THREE.TubeGeometry(curve, 48, 0.34, 8, false);
        const arcMat = new THREE.MeshBasicMaterial({ color: 0x55585f, transparent: true, opacity: 0.9 });
        const arcMesh = new THREE.Mesh(tubeGeo, arcMat);
        arcMesh.userData = { link: lk };
        this.linkGroup.add(arcMesh);
        this.linkPickables.push(arcMesh);
        continue;
      }

      const cross = lk.from.floor !== lk.to.floor;

      if (sVis && eVis) {
        if (cross && !this.options.stackOverview && this.activeFloor === 0) {
          // Smooth arched tube connecting side-by-side floors (no sharp polyline kink!)
          addStripedSmoothArch(p, q, lk);
        } else {
          // Clean straight animated black/white striped elevator line (matches real ZZZ map!)
          addStripedStraightRod(p, q, lk);
        }
        addTerminalOrb(p, lk);
        addTerminalOrb(q, lk);
      } else if (cross) {
        // Official ZZZ single-floor cross-floor elevator doorway: soft glowing white doorway pad + "实验层 ▼" / "能源层 ▼" badge (NO fake vertical rod!)
        const ep = sVis ? p : q;
        const targetFloor = sVis ? lk.to.floor : lk.from.floor;
        const targetFloorName =
          this.bundle.geometry.floors.find((f) => f.floor === targetFloor)?.name ?? `${targetFloor}F`;

        // Soft glowing white elevator doorway pad & subtle rising sheen
        const padGeo = new THREE.PlaneGeometry(5.6, 5.6);
        const padMat = new THREE.MeshBasicMaterial({
          map: this.cyanGlowTex,
          color: 0xffffff,
          transparent: true,
          opacity: 0.92,
          depthWrite: false,
          polygonOffset: true,
          polygonOffsetFactor: -3,
          polygonOffsetUnits: -3,
        });
        const pad = new THREE.Mesh(padGeo, padMat);
        pad.rotation.x = -Math.PI / 2;
        pad.position.set(ep.x, ep.y + 0.12, ep.z);
        pad.renderOrder = 8;
        pad.userData = { link: lk };
        this.linkGroup.add(pad);

        const doorwayBlock = new THREE.Mesh(
          new THREE.BoxGeometry(3.4, 3.6, 3.4),
          new THREE.MeshBasicMaterial({
            color: 0xffffff,
            transparent: true,
            opacity: 0.58,
            depthWrite: false,
          })
        );
        doorwayBlock.position.set(ep.x, ep.y + 1.8, ep.z);
        doorwayBlock.renderOrder = 9;
        doorwayBlock.userData = { link: lk };
        this.linkGroup.add(doorwayBlock);
        this.linkPickables.push(doorwayBlock);

        // Crisp "实验层 ▼" / "能源层 ▼" / "阿塔庄园 ▼" floating portal badge
        const badgeAsset = createPortalBadgeTexture(targetFloorName);
        this.portalBadgeTextures.push(badgeAsset.tex);
        const badgeMat = new THREE.SpriteMaterial({
          map: badgeAsset.tex,
          transparent: true,
          depthTest: false,
          depthWrite: false,
        });
        const badgeSp = new THREE.Sprite(badgeMat);
        badgeSp.center.set(0.5, 0.15);
        badgeSp.position.set(ep.x, ep.y + 4.4, ep.z);
        badgeSp.renderOrder = 915;
        badgeSp.userData = {
          link: lk,
          pxWidth: badgeAsset.pxWidth,
          pxHeight: badgeAsset.pxHeight,
          scaleBoost: 1.0,
        };
        this.linkGroup.add(badgeSp);
        this.portalBadgeSprites.push(badgeSp);
        this.linkPickables.push(badgeSp);
      } else {
        // In-floor elevator with one sublayer filtered out: subtle terminal orb only
        if (sVis) addTerminalOrb(p, lk);
        if (eVis) addTerminalOrb(q, lk);
      }
    }
  }

  private computeFitCamera(azimuth: number, elevation: number): CameraSnapshot {
    const right = new THREE.Vector3(Math.cos(azimuth), 0, -Math.sin(azimuth));
    const up = new THREE.Vector3(
      -Math.sin(azimuth) * Math.sin(elevation),
      Math.cos(elevation),
      -Math.cos(azimuth) * Math.sin(elevation)
    );
    let minU = Infinity;
    let maxU = -Infinity;
    let minV = Infinity;
    let maxV = -Infinity;
    const box = new THREE.Box3();
    let count = 0;

    for (const c of this.corners) {
      if (!this.isEndpointVisible(c.floor, c.sublayerId)) continue;
      const p = this.toVisualWorld(c.floor, c.sublayerId, c);
      box.expandByPoint(p);
      const u = p.dot(right);
      const v = p.dot(up);
      minU = Math.min(minU, u);
      maxU = Math.max(maxU, u);
      minV = Math.min(minV, v);
      maxV = Math.max(maxV, v);
      count++;
    }

    if (count === 0) {
      return { x: 0, y: 10, z: 0, azimuth, elevation, zoom: 4, mode: this.cameraMode };
    }
    const padW = Math.max(200, this.width * 0.74);
    const padH = Math.max(200, this.height * 0.68);
    const ratio = Math.min(padW / Math.max(8, maxU - minU), padH / Math.max(8, maxV - minV));
    const center = box.getCenter(new THREE.Vector3());
    center.addScaledVector(right, (minU + maxU) / 2 - center.dot(right));
    center.addScaledVector(up, (minV + maxV) / 2 - center.dot(up));
    return { x: center.x, y: center.y, z: center.z, azimuth, elevation, zoom: ratio, mode: this.cameraMode };
  }

  /**
   * Plays a stately ground-up extrusion entrance where the whole diorama rises cleanly from the drafting mat.
   */
  public playIntroAnimation(): void {
    this.finishIntroAnimation();
    if (!this.bundle) return;
    if (
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches
    ) {
      return;
    }

    const floors: Array<{ obj: THREE.Object3D; baseY: number; minY: number }> = [];
    const box = new THREE.Box3();

    for (const [floor, fg] of this.floorGroups.entries()) {
      if (!fg.visible || !this.isFloorActive(floor)) continue;
      box.setFromObject(fg);
      if (box.isEmpty()) continue;
      const baseY = fg.position.y;
      const localMinY = box.min.y - baseY;
      floors.push({ obj: fg, baseY, minY: localMinY });
    }
    if (floors.length === 0) return;

    const hiddenOverlays: Array<{ obj: THREE.Object3D; baseVisible: boolean }> = [];
    const seenMats = new Set<THREE.Material>();
    const fadeMats: Array<{ mat: THREE.Material; baseOpacity: number; baseTransparent: boolean }> = [];

    for (const overlay of [this.gateLightGroup, this.linkGroup, this.markerGroup, this.zoneLabelGroup]) {
      hiddenOverlays.push({ obj: overlay, baseVisible: overlay.visible });
      overlay.traverse((child) => {
        const raw = (child as { material?: THREE.Material | THREE.Material[] }).material;
        if (!raw) return;
        const list = Array.isArray(raw) ? raw : [raw];
        for (const mat of list) {
          if (seenMats.has(mat)) continue;
          seenMats.add(mat);
          fadeMats.push({
            mat,
            baseOpacity: mat.opacity,
            baseTransparent: mat.transparent,
          });
          mat.transparent = true;
          mat.opacity = 0;
        }
      });
      overlay.visible = false;
    }

    const initScale = 0.02;
    for (const f of floors) {
      f.obj.scale.y = initScale;
      f.obj.position.y = f.baseY + f.minY * (1 - initScale);
    }

    this.introAnim = {
      startMs: performance.now(),
      riseMs: 820,
      fadeMs: 300,
      landed: false,
      floors,
      hiddenOverlays,
      fadeMats,
    };
    this.renderer.shadowMap.needsUpdate = true;
    this.requestRender();
  }

  private finishIntroAnimation(): void {
    if (!this.introAnim) return;
    for (const f of this.introAnim.floors) {
      f.obj.scale.y = 1;
      f.obj.position.y = f.baseY;
    }
    for (const o of this.introAnim.hiddenOverlays) {
      o.obj.visible = o.baseVisible;
    }
    for (const fm of this.introAnim.fadeMats) {
      fm.mat.opacity = fm.baseOpacity;
      fm.mat.transparent = fm.baseTransparent;
    }
    this.introAnim = null;
    this.applyVisibilityAndTransforms();
  }

  public fitActiveView(instant = false): void {
    const az = this.cameraMode === "free" ? -0.45 : 0;
    const el =
      this.cameraMode === "tactical"
        ? Math.PI / 2 - 0.001
        : this.cameraMode === "free"
        ? 0.82
        : 1.04;
    const fit = this.computeFitCamera(az, el);
    this.unit = fit.zoom;
    const target: CameraSnapshot = { ...fit, zoom: 1, mode: this.cameraMode };
    if (instant) {
      this.cam = target;
      this.animTask = null;
      this.requestRender();
    } else {
      this.animateTo(target);
    }
  }

  public zoomBy(factor: number): void {
    const nextZoom = Math.max(0.38, Math.min(35, this.cam.zoom * factor));
    this.animateTo({ ...this.cam, zoom: nextZoom }, 220);
  }

  public setZoom(zoom: number): void {
    this.animTask = null;
    this.cam.zoom = Math.max(0.38, Math.min(35, zoom));
    this.requestRender();
  }

  public getCamera(): CameraSnapshot {
    return { ...this.cam };
  }

  public getPerfStats(): PerfStats {
    return {
      fps: this.currentFps,
      frameMs: Math.round(this.lastFrameMs * 100) / 100,
      drawCalls: this.renderer.info.render.calls,
      triangles: this.renderer.info.render.triangles,
      geometries: this.renderer.info.memory.geometries,
      mode: this.cameraMode,
    };
  }

  private animateTo(target: CameraSnapshot, dur = 440): void {
    const start = { ...this.cam };
    const end = { ...target };
    end.azimuth =
      start.azimuth +
      Math.atan2(Math.sin(end.azimuth - start.azimuth), Math.cos(end.azimuth - start.azimuth));
    end.zoom = Math.max(0.38, Math.min(35, end.zoom));
    this.velPanX = 0;
    this.velPanY = 0;
    this.velAz = 0;
    this.velEl = 0;
    this.animTask = { start, end, t0: performance.now(), dur };
    this.requestRender();
  }

  public resize(): void {
    const rect = this.container.getBoundingClientRect();
    this.width = Math.max(1, Math.floor(rect.width));
    this.height = Math.max(1, Math.floor(rect.height));
    this.renderer.setSize(this.width, this.height, false);
    this.requestRender();
  }

  private orientCamera(): void {
    const { x, y, z, azimuth: a, elevation: e, zoom: q } = this.cam;
    const origin = new THREE.Vector3(x, y, z);
    const dir = new THREE.Vector3(
      Math.sin(a) * Math.cos(e),
      Math.sin(e),
      Math.cos(a) * Math.cos(e)
    );
    const upVec = new THREE.Vector3(-Math.sin(a) * Math.sin(e), Math.cos(e), -Math.cos(a) * Math.sin(e));

    const halfW = this.width / (2 * this.unit * q);
    const halfH = this.height / (2 * this.unit * q);

    // Sync orthographic camera
    this.orthoCamera.position.copy(origin).addScaledVector(dir, 2600);
    this.orthoCamera.up.copy(upVec);
    this.orthoCamera.lookAt(origin);
    this.orthoCamera.left = -halfW;
    this.orthoCamera.right = halfW;
    this.orthoCamera.top = halfH;
    this.orthoCamera.bottom = -halfH;
    this.orthoCamera.updateProjectionMatrix();
    this.orthoCamera.updateMatrixWorld();

    // Sync weak-perspective diorama camera to exact equivalent screen framing
    const fovRad = THREE.MathUtils.degToRad(this.perspCamera.fov);
    const perspDist = Math.max(45, Math.min(5400, halfH / Math.tan(fovRad / 2)));
    this.perspCamera.aspect = this.width / Math.max(1, this.height);
    this.perspCamera.position.copy(origin).addScaledVector(dir, perspDist);
    this.perspCamera.up.copy(upVec);
    this.perspCamera.lookAt(origin);
    this.perspCamera.updateProjectionMatrix();
    this.perspCamera.updateMatrixWorld();

    this.activeCamera = this.cameraMode === "tactical" ? this.orthoCamera : this.perspCamera;
    this.shadowGround.visible = e > 0.04;
    this.draftingPlane.visible = this.options.showGrid && e > 0.04;

    // Keep all 3D world-anchored sprites (zone labels, icons, clicked callout) at crisp screen pixel size
    const camFwd = new THREE.Vector3(0, 0, -1).applyQuaternion(this.perspCamera.quaternion);
    const tanHalfFov = Math.tan(fovRad / 2);
    const orthoWorldPerPx = (2 * halfH) / Math.max(1, this.height);
    const scaleScreenSprite = (sp: THREE.Sprite, zoomScaleFactor = 1.0) => {
      if (!sp.visible) return;
      const { pxWidth, pxHeight, scaleBoost = 1.0 } = sp.userData as {
        pxWidth: number;
        pxHeight: number;
        scaleBoost?: number;
      };
      let worldPerPx = orthoWorldPerPx;
      if (this.activeCamera === this.perspCamera) {
        const depth = Math.max(20, sp.position.clone().sub(this.perspCamera.position).dot(camFwd));
        worldPerPx = (2 * depth * tanHalfFov) / Math.max(1, this.height);
      }
      const mult = worldPerPx * scaleBoost * zoomScaleFactor;
      sp.scale.set(pxWidth * mult, pxHeight * mult, 1);
    };

    // Subtle zoom responsiveness for icons so zoomed-in detail feels crisp without overcrowding overview
    const iconZoomFactor = Math.max(0.84, Math.min(1.16, 0.88 + Math.log2(Math.max(1, q)) * 0.14));

    for (const sp of this.zoneLabelSprites) scaleScreenSprite(sp, 1.0);
    for (const sp of this.portalBadgeSprites) scaleScreenSprite(sp, 1.0);
    for (const sp of this.markerSprites) scaleScreenSprite(sp, iconZoomFactor);
    for (const sp of this.savedRouteLabelSprites) scaleScreenSprite(sp, 1.0);
    for (const sp of this.poseStopLabelSprites) scaleScreenSprite(sp, 1.0);
    if (this.savedRouteCalloutSprite) scaleScreenSprite(this.savedRouteCalloutSprite, 1.0);
    if (this.selectedCalloutSprite) scaleScreenSprite(this.selectedCalloutSprite, 1.0);
  }

  private panScreen(dx: number, dy: number): void {
    const rx = new THREE.Vector3();
    const uy = new THREE.Vector3();
    const dz = new THREE.Vector3();
    this.activeCamera.matrixWorld.extractBasis(rx, uy, dz);
    const scale = 1 / (this.unit * this.cam.zoom);
    const delta = rx.multiplyScalar(-dx * scale).addScaledVector(uy, dy * scale);
    this.cam.x += delta.x;
    this.cam.y += delta.y;
    this.cam.z += delta.z;
  }

  private hasActiveDynamicAnimations(): boolean {
    const followActive =
      this.followTarget !== null &&
      this.pointers.size === 0 &&
      (Math.hypot(
        this.followTarget.x - this.cam.x,
        this.followTarget.y - this.cam.y,
        this.followTarget.z - this.cam.z
      ) > 0.04 ||
        (this.followDesiredAzimuth !== null &&
          Math.abs(
            Math.atan2(
              Math.sin(this.followDesiredAzimuth - this.cam.azimuth),
              Math.cos(this.followDesiredAzimuth - this.cam.azimuth)
            )
          ) > 0.002) ||
        (this.followDesiredElevation !== null &&
          Math.abs(this.followDesiredElevation - this.cam.elevation) > 0.002));
    return (
      followActive ||
      this.animatedStripeMaterials.length > 0 ||
      this.routeBeads.length > 0 ||
      this.selectionRings.length > 0 ||
      this.posePulseRing !== null ||
      Math.abs(this.velPanX) > 0.08 ||
      Math.abs(this.velPanY) > 0.08 ||
      Math.abs(this.velAz) > 0.0002 ||
      Math.abs(this.velEl) > 0.0002
    );
  }

  public requestRender(): void {
    if (this.disposed || this.rafId) return;
    this.rafId = requestAnimationFrame((now) => this.renderFrame(now));
  }

  private renderFrame(now: number): void {
    this.rafId = 0;
    if (this.disposed) return;

    const frameStart = performance.now();
    const dtFollow =
      this.followLastMs > 0 ? Math.min(0.05, Math.max(0.001, (now - this.followLastMs) / 1000)) : 0.016;
    this.followLastMs = now;

    if (this.animTask) {
      const f = Math.max(0, Math.min(1, (now - this.animTask.t0) / this.animTask.dur));
      // Smooth easeOutCubic
      const s = 1 - Math.pow(1 - f, 3);
      const { start, end } = this.animTask;
      this.cam = {
        x: start.x + (end.x - start.x) * s,
        y: start.y + (end.y - start.y) * s,
        z: start.z + (end.z - start.z) * s,
        azimuth: start.azimuth + (end.azimuth - start.azimuth) * s,
        elevation: start.elevation + (end.elevation - start.elevation) * s,
        zoom: start.zoom + (end.zoom - start.zoom) * s,
        mode: end.mode,
      };
      if (f >= 1) this.animTask = null;
    } else if (this.pointers.size === 0) {
      // 60fps exponential spring follow toward live player position + smooth outward smart observation angle
      if (this.followTarget !== null) {
        const alpha = 1 - Math.exp(-dtFollow * this.followConfig.damping);
        const dx = this.followTarget.x - this.cam.x;
        const dy = this.followTarget.y - this.cam.y;
        const dz = this.followTarget.z - this.cam.z;
        if (Math.hypot(dx, dy, dz) > 0.03) {
          this.cam.x += dx * alpha;
          this.cam.y += dy * alpha;
          this.cam.z += dz * alpha;
        }
        if (this.cameraMode !== "tactical" && !this.followAngleOverriddenByUser) {
          const alphaAng = 1 - Math.exp(-dtFollow * 2.2);
          if (this.followDesiredAzimuth !== null) {
            const azDiff = Math.atan2(
              Math.sin(this.followDesiredAzimuth - this.cam.azimuth),
              Math.cos(this.followDesiredAzimuth - this.cam.azimuth)
            );
            if (Math.abs(azDiff) > 0.001) {
              this.cam.azimuth += azDiff * alphaAng;
            }
          }
          if (this.followDesiredElevation !== null) {
            const elDiff = this.followDesiredElevation - this.cam.elevation;
            if (Math.abs(elDiff) > 0.001) {
              this.cam.elevation += elDiff * alphaAng;
            }
          }
        }
      }
      // Gentle inertial damping after drag release
      if (Math.abs(this.velPanX) > 0.08 || Math.abs(this.velPanY) > 0.08) {
        this.panScreen(this.velPanX, this.velPanY);
        this.velPanX *= 0.86;
        this.velPanY *= 0.86;
      } else {
        this.velPanX = 0;
        this.velPanY = 0;
      }
      if (Math.abs(this.velAz) > 0.0002 || Math.abs(this.velEl) > 0.0002) {
        this.cam.azimuth += this.velAz;
        this.cam.elevation = Math.max(0.18, Math.min(Math.PI / 2 - 0.001, this.cam.elevation + this.velEl));
        this.velAz *= 0.86;
        this.velEl *= 0.86;
      } else {
        this.velAz = 0;
        this.velEl = 0;
      }
    }

    // Animate dynamic beads along active route & scrolling black/white stripes on elevator links
    const sec = now * 0.001;
    const stripePhase = -(sec * 0.36) % 1;
    for (const entry of this.animatedStripeMaterials) {
      if (entry.mat.map) entry.mat.map.offset.y = stripePhase;
    }
    for (const b of this.routeBeads) {
      const t = (b.phase + sec * b.speed) % 1;
      b.curve.getPointAt(t, b.mesh.position);
      b.mesh.position.y += 0.35;
    }

    // Animate selection focus pulse ring
    for (const r of this.selectionRings) {
      const p = (sec * 1.1) % 1;
      const sc = 0.85 + p * 0.95;
      r.scale.set(sc, sc, 1);
      (r.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.72;
    }

    // Animate player pose breathing halo
    if (this.posePulseRing) {
      const p = (sec * 0.95) % 1;
      const sc = 0.9 + p * 1.15;
      this.posePulseRing.scale.set(sc, sc, 1);
      (this.posePulseRing.material as THREE.MeshBasicMaterial).opacity = (1 - p) * 0.75;
    }

    if (this.introAnim) {
      const elapsed = now - this.introAnim.startMs;
      const totalMs = this.introAnim.riseMs + this.introAnim.fadeMs;
      if (elapsed >= totalMs) {
        this.finishIntroAnimation();
      } else if (elapsed < this.introAnim.riseMs) {
        const t = Math.min(1, Math.max(0, elapsed / this.introAnim.riseMs));
        const ease = 1 - (1 - t) ** 3;
        const sy = 0.02 + 0.98 * ease;
        for (const f of this.introAnim.floors) {
          f.obj.scale.y = sy;
          f.obj.position.y = f.baseY + f.minY * (1 - sy);
        }
        this.renderer.shadowMap.needsUpdate = true;
      } else {
        if (!this.introAnim.landed) {
          this.introAnim.landed = true;
          for (const f of this.introAnim.floors) {
            f.obj.scale.y = 1;
            f.obj.position.y = f.baseY;
          }
          for (const o of this.introAnim.hiddenOverlays) {
            o.obj.visible = o.baseVisible;
          }
          this.renderer.shadowMap.needsUpdate = true;
        }
        const ft = Math.min(1, (elapsed - this.introAnim.riseMs) / this.introAnim.fadeMs);
        const fadeEase = 1 - (1 - ft) ** 2;
        for (const fm of this.introAnim.fadeMats) {
          fm.mat.opacity = fm.baseOpacity * fadeEase;
        }
      }
    }

    if (!this.bundle) {
      this.renderer.clear();
      return;
    }

    this.orientCamera();
    this.renderer.render(this.scene, this.activeCamera);
    this.lastFrameMs = performance.now() - frameStart;

    // Sample FPS every 600ms
    this.fpsFrameCount++;
    if (now - this.fpsLastTime >= 600) {
      this.currentFps = Math.min(120, Math.round((this.fpsFrameCount * 1000) / Math.max(1, now - this.fpsLastTime)));
      this.fpsFrameCount = 0;
      this.fpsLastTime = now;
      this.callbacks.onPerfUpdate?.(this.getPerfStats());
    }

    this.callbacks.onCameraChange?.(this.getCamera());
    this.callbacks.onFrameRender?.();

    if (this.animTask || this.introAnim || this.hasActiveDynamicAnimations()) {
      this.requestRender();
    }
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener("contextmenu", (e) => e.preventDefault());

    dom.addEventListener("pointerdown", (e) => {
      this.animTask = null;
      this.velPanX = 0;
      this.velPanY = 0;
      this.velAz = 0;
      this.velEl = 0;
      dom.setPointerCapture(e.pointerId);
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);
      this.pointerDownPos = [e.clientX, e.clientY];
      // In Diorama / Tactical mode: Left drag = Pan, Right drag or Shift+drag = Orbit
      // In Free mode: Left drag = Orbit, Right drag or Shift+drag = Pan
      if (this.cameraMode === "free") {
        this.draggingPan = e.button !== 0 || e.shiftKey;
      } else {
        this.draggingPan = e.button === 0 && !e.shiftKey && this.dragMode === "pan";
      }
    });

    dom.addEventListener("pointermove", (e) => {
      if (!this.pointers.has(e.pointerId)) {
        // Lightweight pointer cursor feedback when hovering clickable 3D markers/models/gate-lights/labels
        if (
          this.pointers.size === 0 &&
          (this.markerSprites.length > 0 ||
            this.markerModelPickables.length > 0 ||
            this.gateLightPickables.length > 0 ||
            this.zoneLabelSprites.length > 0)
        ) {
          const rect = dom.getBoundingClientRect();
          this.ndc.set(
            ((e.clientX - rect.left) / this.width) * 2 - 1,
            -((e.clientY - rect.top) / this.height) * 2 + 1
          );
          this.raycaster.setFromCamera(this.ndc, this.activeCamera);
          const visMarkers = this.markerSprites.filter((sp) => sp.visible);
          const hitM = visMarkers.length > 0 && this.raycaster.intersectObjects(visMarkers, false).length > 0;
          const visModels = !hitM ? this.markerModelPickables.filter((m) => m.parent?.visible) : [];
          const hitMod = visModels.length > 0 && this.raycaster.intersectObjects(visModels, false).length > 0;
          const visGates =
            !hitM && !hitMod && this.options.showGateLights
              ? this.gateLightPickables.filter((m) => m.parent?.visible)
              : [];
          const hitG = visGates.length > 0 && this.raycaster.intersectObjects(visGates, false).length > 0;
          const hitL =
            !hitM &&
            !hitMod &&
            !hitG &&
            this.options.showZoneLabels &&
            this.raycaster.intersectObjects(this.zoneLabelSprites.filter((sp) => sp.visible), false).length > 0;
          dom.style.cursor = hitM || hitMod || hitG || hitL ? "pointer" : "grab";
        }
        return;
      }
      const [ox, oy] = this.pointers.get(e.pointerId)!;
      const dx = e.clientX - ox;
      const dy = e.clientY - oy;
      const isPinch = this.pointers.size === 2;
      const oldPinch = isPinch ? this.getPinch() : null;
      this.pointers.set(e.pointerId, [e.clientX, e.clientY]);

      if (isPinch && oldPinch) {
        const nextPinch = this.getPinch();
        this.panScreen(nextPinch[0] - oldPinch[0], nextPinch[1] - oldPinch[1]);
        this.cam.zoom = Math.max(
          0.38,
          Math.min(35, this.cam.zoom * (nextPinch[2] / Math.max(2, oldPinch[2])))
        );
      } else if (this.draggingPan) {
        // Manual pan yields live camera follow immediately once drag exceeds 4px click slop
        if (
          this.followTarget !== null &&
          this.pointerDownPos &&
          Math.hypot(this.pointerDownPos[0] - e.clientX, this.pointerDownPos[1] - e.clientY) > 4
        ) {
          this.followTarget = null;
          this.animTask = null;
          this.callbacks.onFollowYielded?.();
        }
        this.panScreen(dx, dy);
        this.velPanX = dx * 0.45;
        this.velPanY = dy * 0.45;
      } else {
        // Auto-upgrade from tactical ortho to diorama perspective if user orbits with right mouse
        if (this.cameraMode === "tactical" && (Math.abs(dx) > 2 || Math.abs(dy) > 2)) {
          this.cameraMode = "diorama";
          this.cam.mode = "diorama";
          this.activeCamera = this.perspCamera;
        }
        if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) {
          this.followAngleOverriddenByUser = true;
          this.followDesiredAzimuth = null;
          this.followDesiredElevation = null;
        }
        const daz = -dx * 0.0062;
        const del = dy * 0.0056;
        this.cam.azimuth += daz;
        this.cam.elevation = Math.max(0.18, Math.min(Math.PI / 2 - 0.001, this.cam.elevation + del));
        this.velAz = daz * 0.42;
        this.velEl = del * 0.42;
      }
      this.requestRender();
    });

    const endPtr = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.hasActiveDynamicAnimations()) this.requestRender();
    };
    dom.addEventListener("pointerup", endPtr);
    dom.addEventListener("pointercancel", endPtr);

    dom.addEventListener(
      "wheel",
      (e) => {
        e.preventDefault();
        this.animTask = null;
        const rect = dom.getBoundingClientRect();
        const prev = this.cam.zoom;
        const delta = Math.max(-150, Math.min(150, e.deltaY * (e.deltaMode ? 18 : 1)));
        this.cam.zoom = Math.max(0.38, Math.min(35, this.cam.zoom * Math.exp(-delta * 0.0015)));
        const cx = e.clientX - rect.left - this.width / 2;
        const cy = e.clientY - rect.top - this.height / 2;
        this.panScreen(cx * (1 - this.cam.zoom / prev), cy * (1 - this.cam.zoom / prev));
        this.requestRender();
      },
      { passive: false }
    );

    dom.addEventListener("click", (e) => {
      if (
        !this.pointerDownPos ||
        Math.hypot(this.pointerDownPos[0] - e.clientX, this.pointerDownPos[1] - e.clientY) > 6
      ) {
        return;
      }
      const rect = dom.getBoundingClientRect();
      this.ndc.set(
        ((e.clientX - rect.left) / this.width) * 2 - 1,
        -((e.clientY - rect.top) / this.height) * 2 + 1
      );
      this.raycaster.setFromCamera(this.ndc, this.activeCamera);

      // Compute closest solid geometry distance so occluded lower-floor icons/labels cannot be clicked through upper slabs
      const visibleSolids = this.allPieces.filter(
        (m) => m.visible && m.parent?.visible && m.parent.parent?.visible
      );
      const solidHits = visibleSolids.length > 0 ? this.raycaster.intersectObjects(visibleSolids, false) : [];
      const nearestSolidDist = solidHits.length > 0 ? solidHits[0].distance : Infinity;

      // 0. Check unoccluded world-anchored 3D tactical/resource icon sprites and 3D loot models first
      const visibleMarkers: THREE.Object3D[] = [
        ...this.markerSprites.filter((sp) => sp.visible),
        ...this.markerModelPickables.filter((m) => m.parent?.visible),
      ];
      if (visibleMarkers.length > 0) {
        const mHits = this.raycaster
          .intersectObjects(visibleMarkers, false)
          .filter((h) => h.distance <= nearestSolidDist + 2.5);
        if (mHits.length > 0) {
          mHits.sort((a, b) => (b.object.renderOrder - a.object.renderOrder) || (a.distance - b.distance));
          const mk = mHits[0].object.userData?.marker as MapMarkerItem | undefined;
          if (mk) {
            this.callbacks.onMarkerPick?.(mk.id);
            return;
          }
        }
      }

      // 0.5. Check world-anchored 3D zone labels (always rendered on top)
      if (this.options.showZoneLabels) {
        const visibleLabels = this.zoneLabelSprites.filter((sp) => sp.visible);
        const lbHits = this.raycaster.intersectObjects(visibleLabels, false);
        if (lbHits.length > 0 && lbHits[0].object.userData?.label) {
          this.callbacks.onLabelPick?.(lbHits[0].object.userData.label as MapLabel);
          return;
        }
      }

      // 1. Check 3D laser barriers
      if (this.options.showLasers && this.laserPickables.length > 0) {
        const visibleLasers = this.laserPickables.filter(
          (m) => m.parent?.parent?.visible && m.parent.parent.parent?.visible && m.parent.parent.parent.parent?.visible
        );
        if (visibleLasers.length > 0) {
          const laserHits = this.raycaster
            .intersectObjects(visibleLasers, false)
            .filter((h) => h.distance <= nearestSolidDist + 2.5);
          if (laserHits.length > 0 && laserHits[0].object.userData?.featureId) {
            this.callbacks.onMarkerPick?.(laserHits[0].object.userData.featureId as string);
            return;
          }
        }
      }

      // 1.5. Check 3D cyan gate indicator lights
      if (this.options.showGateLights && this.gateLightPickables.length > 0) {
        const visibleGates = this.gateLightPickables.filter((m) => m.parent?.visible);
        if (visibleGates.length > 0) {
          const gateHits = this.raycaster
            .intersectObjects(visibleGates, false)
            .filter((h) => h.distance <= nearestSolidDist + 2.5);
          if (gateHits.length > 0 && gateHits[0].object.userData?.gateLight) {
            this.callbacks.onGateLightPick?.(gateHits[0].object.userData.gateLight as GateLightPickEvent);
            return;
          }
        }
      }

      // 1.5. Check links & 2F tunnels next
      if (this.options.showLinks || this.options.showUnverifiedArcs) {
        const lHits = this.raycaster.intersectObjects(this.linkPickables, false);
        if (lHits.length > 0 && lHits[0].object.userData?.link) {
          this.callbacks.onLinkPick?.({ link: lHits[0].object.userData.link });
          return;
        }
      }

      // 2. Check ONLY active & visible walkable surfaces (hidden upper layers & ghost lower layers NEVER steal clicks!)
      const activePickables = this.pickableMeshes.filter((m) => {
        if (!m.visible || !m.parent?.visible || !m.parent.parent?.visible) return false;
        if (this.activeFloor !== 0 && this.activeSublayer) {
          return m.userData.sublayerId === this.activeSublayer;
        }
        return true;
      });
      const hits = this.raycaster.intersectObjects(activePickables, false);
      if (hits.length > 0) {
        const hit = hits[0];
        const { floor, sublayerId, surfaceId } = hit.object.userData as {
          floor: 1 | 2 | 3;
          sublayerId: string;
          surfaceId: string;
        };
        const worldPos = this.fromVisualWorld(floor, sublayerId, hit.point);
        this.callbacks.onSurfacePick?.({ floor, sublayerId, surfaceId, worldPos });
        return;
      }

      this.callbacks.onEmptyClick?.();
    });
  }

  private getPinch(): [number, number, number] {
    const [[a, b], [c, d]] = [...this.pointers.values()];
    return [(a + c) / 2, (b + d) / 2, Math.hypot(a - c, b - d)];
  }

  private clearSceneGeometry(): void {
    for (const fg of this.floorGroups.values()) this.scene.remove(fg);
    this.floorGroups.clear();
    this.sublayerGroups.clear();
    this.sublayerOrder.clear();
    this.pickableMeshes = [];
    this.allPieces = [];
    this.redRoomMeshes = [];
    this.laserGroups = [];
    this.laserPickables = [];
    this.corners = [];
    this.gateLightGroup.clear();
    this.gateLightPickables = [];
    for (const sp of this.markerSprites) (sp.material as THREE.SpriteMaterial).dispose();
    this.markerGroup.clear();
    this.markerSprites = [];
    this.markerModels = [];
    this.markerModelPickables = [];
    this.clearZoneLabels();
    for (const entry of this.animatedStripeMaterials) {
      entry.mat.map?.dispose();
      entry.mat.dispose();
    }
    this.animatedStripeMaterials = [];
    for (const tex of this.portalBadgeTextures) tex.dispose();
    this.portalBadgeTextures = [];
    this.portalBadgeSprites = [];
    this.linkGroup.clear();
    this.routeGroup.clear();
    this.routeBeads = [];
    for (const t of this.savedRouteTextures) t.dispose();
    this.savedRouteTextures = [];
    this.savedRouteLabelSprites = [];
    this.savedRouteGroup.clear();
    this.savedRouteCursor = null;
    this.savedRouteCursorGroup.clear();
    this.savedRouteCalloutSprite = null;
    if (this.savedRouteCalloutTex) {
      this.savedRouteCalloutTex.dispose();
      this.savedRouteCalloutTex = null;
      this.savedRouteCalloutKey = null;
    }
    for (const t of this.poseStopTextures) t.dispose();
    this.poseStopTextures = [];
    this.poseStopLabelSprites = [];
    this.poseGroup.clear();
    this.posePulseRing = null;
    this.selectionGroup.clear();
    this.selectionRings = [];
  }

  public dispose(): void {
    this.disposed = true;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    for (const sp of this.markerSprites) (sp.material as THREE.SpriteMaterial).dispose();
    if (this.lootModelAssets) {
      disposeLootModelSharedAssets(this.lootModelAssets);
      this.lootModelAssets = null;
    }
    for (const asset of this.markerTextureCache.values()) asset.tex.dispose();
    this.markerTextureCache.clear();
    if (this.selectedCalloutTex) this.selectedCalloutTex.dispose();
    this.clearZoneLabels();
    this.gridTex.dispose();
    this.floorTex.dispose();
    this.stairTex.dispose();
    this.redRoomTex.dispose();
    this.cyanGlowTex.dispose();
    this.elevatorStripeTex.dispose();
    this.watermarkTex.dispose();
    this.poseShadowTex?.dispose();
    this.poseDartGeo?.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
