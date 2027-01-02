export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface BBox2D {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface SublayerDef {
  id: string;
  name: string;
  order: number;
  rawSublayerNum?: number;
}

export interface FloorDef {
  floor: 1 | 2 | 3;
  id: string;
  name: string;
  enName: string;
  localTransform: { offset: [number, number, number]; rotationYDeg: number };
  overviewOffset?: [number, number, number];
  sublayers: SublayerDef[];
}

export interface SurfaceDef {
  id: string;
  rawIndex?: number;
  floor: 1 | 2 | 3;
  sublayerId: string;
  topY: number;
  depth: number;
  isBase: boolean;
  outer: number[];
  holes: number[][];
  bbox: BBox2D;
}

export interface SlopeDef {
  id: string;
  rawIndex?: number;
  floor: 1 | 2 | 3;
  sublayerId: string;
  isBase: boolean;
  vertices: [[number, number, number], [number, number, number], [number, number, number]];
}

export interface GeometryDoc {
  schemaVersion: string;
  mapVersion: string;
  floors: FloorDef[];
  surfaces: SurfaceDef[];
  slopes: SlopeDef[];
}

export interface LootTypeMeta {
  key: string;
  name: string;
  color: string;
}

export interface LootItem {
  id: string;
  gameId: string;
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string | null;
  position: Vec3;
  lootType: number;
  lootTypeKey: string;
  lootTypeName: string;
  roomName: string;
  attachment: string;
  source: string;
  verification: string;
  spawnCondition: string;
}

export type TacticalCategory =
  | "boss"
  | "keycard"
  | "red_room"
  | "event_pillar"
  | "power_switch"
  | "extraction"
  | "laser";

export interface TacticalFeature {
  id: string;
  geometryType: "point" | "line" | "polygon";
  category: TacticalCategory;
  name: string;
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string | null;
  position: Vec3;
  line?: [Vec3, Vec3];
  polygon?: number[];
  attachment: string;
  snapDistance?: number;
  source: string;
  verification: string;
  spawnCondition: string;
  meta: Record<string, unknown>;
}

export interface MapLabel {
  id: string;
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string | null;
  position: Vec3;
  name: string;
  kind: "zone" | "power_switch";
  source: string;
  verification: string;
}

export interface FeaturesDoc {
  schemaVersion: string;
  lootTypes?: Record<string, LootTypeMeta>;
  lootItems: LootItem[];
  tacticalFeatures: TacticalFeature[];
  labels: MapLabel[];
}

export interface LinkEndpoint {
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string | null;
  position: Vec3;
  attachment: string;
  walkableAnchor: Vec3;
}

export interface MapLink {
  id: string;
  name: string;
  kind: "cross_floor_elevator" | "in_floor_elevator" | "moving_platform" | "unverified_arc";
  direction: "bidirectional" | "one_way" | "unknown";
  navigable: boolean;
  verification: string;
  source: string;
  condition: { type: string; requiredFeatureId?: string; label: string } | null;
  note: string;
  from: LinkEndpoint;
  to: LinkEndpoint;
}

export interface LinksDoc {
  schemaVersion: string;
  links: MapLink[];
}

export interface RoomAnchor {
  id: string;
  name: string;
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string | null;
  anchor: Vec3;
  surfaceIds?: string[];
  lootCount?: number;
}

export interface RoomsDoc {
  schemaVersion: string;
  rooms: RoomAnchor[];
}

export interface NavNode {
  id: string;
  kind: "room" | "link_station";
  label: string;
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string | null;
  position: Vec3;
  verified: boolean;
}

export interface NavEdge {
  id: string;
  from: string;
  to: string;
  kind: "walk" | "slope" | "elevator" | "cross_floor_elevator";
  linkId: string | null;
  bidirectional: boolean;
  cost: number;
  costType: "geometry_units" | "estimated";
  gate: { type: string; requiredFeatureId?: string; label: string } | null;
  verified: boolean;
  polyline: Vec3[];
}

export interface NavGraphDoc {
  schemaVersion: string;
  coverageNote: string;
  nodes: NavNode[];
  edges: NavEdge[];
}

export interface ManifestFileEntry {
  file: string;
  size: number;
  sha256: string;
}

export interface MapManifest {
  schemaVersion: string;
  mapId: "blackwater";
  mapVersion: string;
  minClientVersion: string;
  gameBuild: string;
  units: string;
  axes: {
    east: "+X";
    north: "-Z";
    up: "+Y";
    yawZero: "north";
    yawDirection: "clockwise";
  };
  sourceHash: string;
  buildVersion: string;
  isDemo?: boolean;
  signature?: string;
  counts?: Record<string, unknown>;
  files: Record<string, ManifestFileEntry>;
}

export interface LatestPointer {
  schemaVersion: string;
  mapId: "blackwater";
  latestVersion: string;
  availableVersions: string[];
  manifestUrl: string;
  updatedAt: string;
}

export interface MapBundle {
  manifest: MapManifest;
  geometry: GeometryDoc;
  features: FeaturesDoc;
  links: LinksDoc;
  rooms: RoomsDoc;
  navgraph: NavGraphDoc;
}

export interface SliceMeta {
  schemaVersion: string;
  mapVersion: string;
  floor: 1 | 2 | 3;
  sublayerId: string;
  sublayerName: string;
  provisional: boolean;
  surfaceIds: string[];
  slopeIds: string[];
  origin: { x0: number; z0: number };
  width: number;
  height: number;
  pixelsPerUnit: number;
}

export type PoseStatus = "tracking" | "uncertain" | "transition" | "lost";
export type PoseSource = "sim" | "vision" | "replay";

export interface PosePayload {
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string;
  x: number;
  y: number;
  z: number;
  yawDeg: number | null;
  viewYawDeg: number | null;
  viewFovDeg: number | null;
}

export interface PlayerPoseEvent {
  v: 1;
  mapId: "blackwater";
  mapVersion: string;
  sessionId: string;
  source: PoseSource;
  seq: number;
  tCaptureMs: number;
  status: PoseStatus;
  confidence: number;
  pose: PosePayload | null;
  linkId: string | null;
}

export interface ShareViewState {
  mapId: "blackwater";
  mapVersion?: string;
  floor?: 1 | 2 | 3;
  layer?: string;
  poi?: string;
  from?: string;
  to?: string;
  filters?: string[];
}

export interface RouteTrackPoint {
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string;
  x: number;
  y: number;
  z: number;
  tMs: number;
}

export interface RouteStopMarker {
  id: string;
  kind: "loot" | "interact" | "stay" | "combat";
  label: string;
  detail?: string;
  floor: 1 | 2 | 3;
  sublayerId: string;
  surfaceId: string;
  x: number;
  y: number;
  z: number;
  startMs: number;
  endMs: number;
  durationSec: number;
  pathLength: number;
  radius: number;
}

export interface RouteTransitionStep {
  linkId: string;
  name: string;
  kind: string;
  fromFloor: 1 | 2 | 3;
  fromSublayerId: string;
  fromPos: Vec3;
  toFloor: 1 | 2 | 3;
  toSublayerId: string;
  toPos: Vec3;
  tMs: number;
}

export interface RouteTimelineEntry {
  kind: "start" | "end" | "loot" | "interact" | "stay" | "combat" | "transition";
  id?: string;
  linkId?: string;
  label: string;
  detail?: string;
  floor: 1 | 2 | 3;
  sublayerId: string;
  toFloor?: 1 | 2 | 3;
  toSublayerId?: string;
  x: number;
  y: number;
  z: number;
  tMs: number;
  durationSec?: number;
}

export interface RouteStats {
  rawPoints: number;
  settledPoints: number;
  durationSec: number;
  floors: number[];
  stopCount: number;
  transitionCount: number;
}

export interface PolishedTrailPayload {
  sessionId?: string;
  mode: "rolling" | "final";
  settledSegments: RouteTrackPoint[][];
  liveSegments: RouteTrackPoint[][];
  stops: RouteStopMarker[];
  transitions: RouteTransitionStep[];
  stats: RouteStats;
}

export interface SavedRouteSummary {
  id: string;
  title: string;
  description: string;
  source: string;
  createdAt: string;
  stats: RouteStats;
}

export interface SavedRouteDoc extends SavedRouteSummary {
  schemaVersion: string;
  mapId: "blackwater";
  mapVersion: string;
  segments: RouteTrackPoint[][];
  stops: RouteStopMarker[];
  transitions: RouteTransitionStep[];
  timeline: RouteTimelineEntry[];
}
