import * as THREE from "three";
import type { MapBundle, Vec3 } from "@blackwater/map-core";

export interface LootModelSharedAssets {
  bodyGeo: THREE.BoxGeometry;
  lidGeo: THREE.BoxGeometry;
  frameSideGeo: THREE.BoxGeometry;
  frameBarXGeo: THREE.BoxGeometry;
  frameBarZGeo: THREE.BoxGeometry;
  framePillarGeo: THREE.BoxGeometry;
  latchGeo: THREE.BoxGeometry;
  lockHousingGeo: THREE.BoxGeometry;
  lockScreenGeo: THREE.BoxGeometry;
  lockSubBarGeo: THREE.BoxGeometry;
  frontStripGeo: THREE.BoxGeometry;
  topStripGeo: THREE.BoxGeometry;
  selectRingGeo: THREE.RingGeometry;
  pickGeo: THREE.BoxGeometry;

  // Mechanical Safe (loot_1) geometries
  mechBodyGeo: THREE.BoxGeometry;
  mechTopGeo: THREE.BoxGeometry;
  mechFootGeo: THREE.BoxGeometry;
  mechDoorGeo: THREE.BoxGeometry;
  mechHingeGeo: THREE.BoxGeometry;
  mechPanelGeo: THREE.BoxGeometry;
  mechKeypadGeo: THREE.BoxGeometry;
  mechSlotGeo: THREE.BoxGeometry;
  mechDialOuterGeo: THREE.CylinderGeometry;
  mechDialInnerGeo: THREE.CylinderGeometry;
  mechSelectRingGeo: THREE.RingGeometry;
  mechPickGeo: THREE.BoxGeometry;

  // Data Case (loot_2) geometries
  dataBodyGeo: THREE.BoxGeometry;
  dataLegGeo: THREE.BoxGeometry;
  dataTopGeo: THREE.BoxGeometry;
  dataVentGeo: THREE.BoxGeometry;
  dataModuleGeo: THREE.BoxGeometry;
  dataLedGeo: THREE.BoxGeometry;
  dataBotPanelGeo: THREE.BoxGeometry;
  dataSlotGeo: THREE.BoxGeometry;
  dataDotGeo: THREE.CylinderGeometry;
  dataSelectRingGeo: THREE.RingGeometry;
  dataPickGeo: THREE.BoxGeometry;

  // Event Pillar / Beacon (event_pillar) geometries
  epLegGeo: THREE.BoxGeometry;
  epBaseCylGeo: THREE.CylinderGeometry;
  epCollarGeo: THREE.CylinderGeometry;
  epPoleGeo: THREE.CylinderGeometry;
  epNeckGeo: THREE.CylinderGeometry;
  epHeadCoreGeo: THREE.CylinderGeometry;
  epEarCupGeo: THREE.CylinderGeometry;
  epEarCapGeo: THREE.SphereGeometry;
  epRoofGeo: THREE.CylinderGeometry;
  epHandleGeo: THREE.BoxGeometry;
  epSelectRingGeo: THREE.RingGeometry;
  epPickGeo: THREE.CylinderGeometry;

  // Storage Rack (loot_3) geometries
  rackShellGeo: THREE.BoxGeometry;
  rackTopGeo: THREE.BoxGeometry;
  rackBayGeo: THREE.BoxGeometry;
  rackSideVentGeo: THREE.BoxGeometry;
  rackDrawerGeo: THREE.BoxGeometry;
  rackHandleGeo: THREE.BoxGeometry;
  rackBtnGeo: THREE.BoxGeometry;
  rackDotGeo: THREE.BoxGeometry;
  rackStatusBarGeo: THREE.BoxGeometry;
  rackDangerRedGeo: THREE.BoxGeometry;
  rackDangerWhiteGeo: THREE.BoxGeometry;
  rackGlowBarGeo: THREE.BoxGeometry;
  rackSelectRingGeo: THREE.RingGeometry;
  rackPickGeo: THREE.BoxGeometry;

  bodyMat: THREE.MeshLambertMaterial;
  bodyCheckedMat: THREE.MeshLambertMaterial;
  lidMat: THREE.MeshLambertMaterial;
  frameMat: THREE.MeshLambertMaterial;
  frameCheckedMat: THREE.MeshLambertMaterial;
  latchMat: THREE.MeshLambertMaterial;
  glowNormalMat: THREE.MeshBasicMaterial;
  glowSelectedMat: THREE.MeshBasicMaterial;
  glowCheckedMat: THREE.MeshBasicMaterial;

  // Mechanical Safe (loot_1) matte materials (zero specular glare)
  mechCaseMat: THREE.MeshLambertMaterial;
  mechCaseTopMat: THREE.MeshLambertMaterial;
  mechCaseCheckedMat: THREE.MeshLambertMaterial;
  mechDoorMat: THREE.MeshLambertMaterial;
  mechDoorCheckedMat: THREE.MeshLambertMaterial;
  mechPanelMat: THREE.MeshLambertMaterial;
  mechDarkMat: THREE.MeshLambertMaterial;
  mechDarkCheckedMat: THREE.MeshLambertMaterial;

  // Data Case (loot_2) matte materials
  dataFrameMat: THREE.MeshLambertMaterial;
  dataFrameCheckedMat: THREE.MeshLambertMaterial;
  dataTopMat: THREE.MeshLambertMaterial;
  dataWhiteMat: THREE.MeshLambertMaterial;
  dataWhiteCheckedMat: THREE.MeshLambertMaterial;
  dataBotMat: THREE.MeshLambertMaterial;
  dataVentMat: THREE.MeshLambertMaterial;
  dataDotAmberMat: THREE.MeshLambertMaterial;
  dataDotRoseMat: THREE.MeshLambertMaterial;

  // Event Pillar / Beacon (event_pillar) matte materials
  epOrangeMat: THREE.MeshLambertMaterial;
  epOrangeCheckedMat: THREE.MeshLambertMaterial;
  epDarkMat: THREE.MeshLambertMaterial;
  epDarkCheckedMat: THREE.MeshLambertMaterial;
  epWhiteMat: THREE.MeshLambertMaterial;
  epWhiteSelectedMat: THREE.MeshLambertMaterial;
  epWhiteCheckedMat: THREE.MeshLambertMaterial;

  // Storage Rack (loot_3) matte materials
  rackShellMat: THREE.MeshLambertMaterial;
  rackTopMat: THREE.MeshLambertMaterial;
  rackShellCheckedMat: THREE.MeshLambertMaterial;
  rackBayMat: THREE.MeshLambertMaterial;
  rackBayCheckedMat: THREE.MeshLambertMaterial;
  rackDrawerMat: THREE.MeshLambertMaterial;
  rackDrawerCheckedMat: THREE.MeshLambertMaterial;
  rackDangerRedMat: THREE.MeshLambertMaterial;
  rackStatusWhiteMat: THREE.MeshBasicMaterial;
  rackStatusCheckedMat: THREE.MeshBasicMaterial;

  selectRingMat: THREE.MeshBasicMaterial;
  pickMat: THREE.MeshBasicMaterial;
}

// Electronic Safe dimensions (world units): long tactical crate, +Z is front (lock face), X is length along wall
const SAFE_L = 4.6;
const SAFE_H = 1.95;
const SAFE_W = 2.15;

// Mechanical Safe dimensions (world units): sturdy upright square safe, +Z is front door
const MECH_W = 2.65;
const MECH_H = 2.75;
const MECH_D = 2.35;
const MECH_FOOT_H = 0.2;

// Data Case dimensions (world units): upright slim server cabinet, +Z is front module bays
const DATA_W = 2.85;
const DATA_H = 3.15;
const DATA_D = 1.65;
const DATA_LEG_H = 0.26;

// Storage Rack dimensions (world units): wide dual-column upright server rack, +Z is front bays
const RACK_W = 3.7;
const RACK_H = 3.35;
const RACK_D = 1.85;

export function createLootModelSharedAssets(): LootModelSharedAssets {
  const frameThick = 0.24;
  const frameInset = 0.06;
  const innerL = SAFE_L - frameThick * 2;

  return {
    bodyGeo: new THREE.BoxGeometry(innerL + 0.08, SAFE_H - 0.12, SAFE_W - 0.12),
    lidGeo: new THREE.BoxGeometry(innerL + 0.02, 0.16, SAFE_W - 0.16),
    frameSideGeo: new THREE.BoxGeometry(frameThick, SAFE_H - 0.22, SAFE_W - 0.24),
    frameBarXGeo: new THREE.BoxGeometry(frameThick + 0.04, 0.18, SAFE_W + frameInset),
    frameBarZGeo: new THREE.BoxGeometry(frameThick + 0.04, SAFE_H + frameInset, 0.18),
    framePillarGeo: new THREE.BoxGeometry(0.14, 0.36, 0.56),
    latchGeo: new THREE.BoxGeometry(0.42, 0.42, 0.14),
    lockHousingGeo: new THREE.BoxGeometry(0.86, 0.96, 0.1),
    lockScreenGeo: new THREE.BoxGeometry(0.52, 0.44, 0.06),
    lockSubBarGeo: new THREE.BoxGeometry(0.44, 0.08, 0.06),
    frontStripGeo: new THREE.BoxGeometry(1.12, 0.12, 0.06),
    topStripGeo: new THREE.BoxGeometry(0.12, 0.06, 0.78),
    selectRingGeo: new THREE.RingGeometry(2.75, 3.25, 32),
    pickGeo: new THREE.BoxGeometry(SAFE_L * 1.18, SAFE_H * 1.32, SAFE_W * 1.32),

    mechBodyGeo: new THREE.BoxGeometry(MECH_W, MECH_H - MECH_FOOT_H, MECH_D),
    mechTopGeo: new THREE.BoxGeometry(MECH_W - 0.06, 0.1, MECH_D - 0.06),
    mechFootGeo: new THREE.BoxGeometry(0.42, MECH_FOOT_H, 0.42),
    mechDoorGeo: new THREE.BoxGeometry(MECH_W - 0.52, MECH_H - MECH_FOOT_H - 0.46, 0.1),
    mechHingeGeo: new THREE.BoxGeometry(0.14, 0.34, 0.14),
    mechPanelGeo: new THREE.BoxGeometry(1.36, 0.64, 0.08),
    mechKeypadGeo: new THREE.BoxGeometry(0.5, 0.48, 0.08),
    mechSlotGeo: new THREE.BoxGeometry(0.26, 0.12, 0.08),
    mechDialOuterGeo: new THREE.CylinderGeometry(0.22, 0.22, 0.16, 18),
    mechDialInnerGeo: new THREE.CylinderGeometry(0.12, 0.12, 0.19, 14),
    mechSelectRingGeo: new THREE.RingGeometry(1.95, 2.4, 32),
    mechPickGeo: new THREE.BoxGeometry(MECH_W * 1.24, MECH_H * 1.22, MECH_D * 1.24),

    dataBodyGeo: new THREE.BoxGeometry(DATA_W, DATA_H - DATA_LEG_H, DATA_D),
    dataLegGeo: new THREE.BoxGeometry(0.46, DATA_LEG_H, DATA_D - 0.08),
    dataTopGeo: new THREE.BoxGeometry(DATA_W - 0.24, 0.1, DATA_D - 0.24),
    dataVentGeo: new THREE.BoxGeometry(0.56, 1.56, 0.08),
    dataModuleGeo: new THREE.BoxGeometry(0.74, 0.74, 0.1),
    dataLedGeo: new THREE.BoxGeometry(0.16, 0.34, 0.06),
    dataBotPanelGeo: new THREE.BoxGeometry(DATA_W - 0.54, 0.76, 0.1),
    dataSlotGeo: new THREE.BoxGeometry(0.32, 0.12, 0.06),
    dataDotGeo: new THREE.CylinderGeometry(0.08, 0.08, 0.08, 12),
    dataSelectRingGeo: new THREE.RingGeometry(1.95, 2.4, 32),
    dataPickGeo: new THREE.BoxGeometry(DATA_W * 1.22, DATA_H * 1.18, DATA_D * 1.45),

    epLegGeo: new THREE.BoxGeometry(0.15, 0.14, 0.96),
    epBaseCylGeo: new THREE.CylinderGeometry(0.42, 0.46, 2.25, 16),
    epCollarGeo: new THREE.CylinderGeometry(0.48, 0.48, 0.24, 16),
    epPoleGeo: new THREE.CylinderGeometry(0.2, 0.24, 1.75, 14),
    epNeckGeo: new THREE.CylinderGeometry(0.28, 0.28, 0.18, 14),
    epHeadCoreGeo: new THREE.CylinderGeometry(0.32, 0.32, 0.72, 14),
    epEarCupGeo: new THREE.CylinderGeometry(0.48, 0.48, 0.24, 18),
    epEarCapGeo: new THREE.SphereGeometry(0.46, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
    epRoofGeo: new THREE.CylinderGeometry(0.36, 0.54, 0.22, 16),
    epHandleGeo: new THREE.BoxGeometry(0.28, 0.18, 0.09),
    epSelectRingGeo: new THREE.RingGeometry(1.25, 1.65, 28),
    epPickGeo: new THREE.CylinderGeometry(1.15, 1.15, 5.6, 12),

    rackShellGeo: new THREE.BoxGeometry(RACK_W, RACK_H, RACK_D),
    rackTopGeo: new THREE.BoxGeometry(RACK_W - 0.14, 0.08, RACK_D - 0.14),
    rackBayGeo: new THREE.BoxGeometry(1.52, RACK_H - 0.34, 0.08),
    rackSideVentGeo: new THREE.BoxGeometry(0.06, 0.92, 0.56),
    rackDrawerGeo: new THREE.BoxGeometry(1.42, 0.3, 0.08),
    rackHandleGeo: new THREE.BoxGeometry(0.46, 0.06, 0.06),
    rackBtnGeo: new THREE.BoxGeometry(0.24, 0.2, 0.06),
    rackDotGeo: new THREE.BoxGeometry(0.11, 0.07, 0.06),
    rackStatusBarGeo: new THREE.BoxGeometry(0.56, 0.1, 0.06),
    rackDangerRedGeo: new THREE.BoxGeometry(0.62, 0.14, 0.06),
    rackDangerWhiteGeo: new THREE.BoxGeometry(0.62, 0.18, 0.06),
    rackGlowBarGeo: new THREE.BoxGeometry(0.56, 0.09, 0.06),
    rackSelectRingGeo: new THREE.RingGeometry(2.35, 2.8, 32),
    rackPickGeo: new THREE.BoxGeometry(RACK_W * 1.18, RACK_H * 1.16, RACK_D * 1.38),

    bodyMat: new THREE.MeshLambertMaterial({
      color: 0x5c687c,
      emissive: 0x161b24,
    }),
    bodyCheckedMat: new THREE.MeshLambertMaterial({
      color: 0x5c687c,
      transparent: true,
      opacity: 0.4,
    }),
    lidMat: new THREE.MeshLambertMaterial({
      color: 0x6c798f,
      emissive: 0x1a202b,
    }),
    frameMat: new THREE.MeshLambertMaterial({
      color: 0xc6c1b9,
      emissive: 0x24221e,
    }),
    frameCheckedMat: new THREE.MeshLambertMaterial({
      color: 0x9b9791,
      transparent: true,
      opacity: 0.42,
    }),
    latchMat: new THREE.MeshLambertMaterial({
      color: 0xbcb6ad,
      emissive: 0x1e1c19,
    }),
    glowNormalMat: new THREE.MeshBasicMaterial({ color: 0xff5468 }),
    glowSelectedMat: new THREE.MeshBasicMaterial({ color: 0xffe44d }),
    glowCheckedMat: new THREE.MeshBasicMaterial({
      color: 0x7a343b,
      transparent: true,
      opacity: 0.55,
    }),

    mechCaseMat: new THREE.MeshLambertMaterial({
      color: 0x9c4c2b,
      emissive: 0x1e0d06,
    }),
    mechCaseTopMat: new THREE.MeshLambertMaterial({
      color: 0xad5733,
      emissive: 0x221008,
    }),
    mechCaseCheckedMat: new THREE.MeshLambertMaterial({
      color: 0x8e4a2d,
      transparent: true,
      opacity: 0.42,
    }),
    mechDoorMat: new THREE.MeshLambertMaterial({
      color: 0x858e9b,
      emissive: 0x191d24,
    }),
    mechDoorCheckedMat: new THREE.MeshLambertMaterial({
      color: 0x7a828f,
      transparent: true,
      opacity: 0.42,
    }),
    mechPanelMat: new THREE.MeshLambertMaterial({
      color: 0xa2aab7,
      emissive: 0x1f232b,
    }),
    mechDarkMat: new THREE.MeshLambertMaterial({
      color: 0x2b313c,
      emissive: 0x0b0d12,
    }),
    mechDarkCheckedMat: new THREE.MeshLambertMaterial({
      color: 0x2b313c,
      transparent: true,
      opacity: 0.45,
    }),

    dataFrameMat: new THREE.MeshLambertMaterial({
      color: 0x485366,
      emissive: 0x11151d,
    }),
    dataFrameCheckedMat: new THREE.MeshLambertMaterial({
      color: 0x485366,
      transparent: true,
      opacity: 0.42,
    }),
    dataTopMat: new THREE.MeshLambertMaterial({
      color: 0x5c687d,
      emissive: 0x151a23,
    }),
    dataWhiteMat: new THREE.MeshLambertMaterial({
      color: 0xd4dae3,
      emissive: 0x242830,
    }),
    dataWhiteCheckedMat: new THREE.MeshLambertMaterial({
      color: 0xb2b8c2,
      transparent: true,
      opacity: 0.42,
    }),
    dataBotMat: new THREE.MeshLambertMaterial({
      color: 0xc2c9d4,
      emissive: 0x1f232b,
    }),
    dataVentMat: new THREE.MeshLambertMaterial({
      color: 0x252b36,
      emissive: 0x090b0f,
    }),
    dataDotAmberMat: new THREE.MeshLambertMaterial({ color: 0xc4a135 }),
    dataDotRoseMat: new THREE.MeshLambertMaterial({ color: 0xb84a62 }),

    epOrangeMat: new THREE.MeshLambertMaterial({
      color: 0xd96b34,
      emissive: 0x261006,
    }),
    epOrangeCheckedMat: new THREE.MeshLambertMaterial({
      color: 0xb86238,
      transparent: true,
      opacity: 0.42,
    }),
    epDarkMat: new THREE.MeshLambertMaterial({
      color: 0x2d3440,
      emissive: 0x0b0d12,
    }),
    epDarkCheckedMat: new THREE.MeshLambertMaterial({
      color: 0x2d3440,
      transparent: true,
      opacity: 0.42,
    }),
    epWhiteMat: new THREE.MeshLambertMaterial({
      color: 0xdde2ea,
      emissive: 0x262a32,
    }),
    epWhiteSelectedMat: new THREE.MeshLambertMaterial({
      color: 0xfff08a,
      emissive: 0x4a4212,
    }),
    epWhiteCheckedMat: new THREE.MeshLambertMaterial({
      color: 0xb6bcc7,
      transparent: true,
      opacity: 0.42,
    }),

    rackShellMat: new THREE.MeshLambertMaterial({
      color: 0xd6d2cc,
      emissive: 0x24221e,
    }),
    rackTopMat: new THREE.MeshLambertMaterial({
      color: 0xe0dcd6,
      emissive: 0x282622,
    }),
    rackShellCheckedMat: new THREE.MeshLambertMaterial({
      color: 0xb2aea8,
      transparent: true,
      opacity: 0.42,
    }),
    rackBayMat: new THREE.MeshLambertMaterial({
      color: 0x2c3038,
      emissive: 0x0b0d11,
    }),
    rackBayCheckedMat: new THREE.MeshLambertMaterial({
      color: 0x2c3038,
      transparent: true,
      opacity: 0.44,
    }),
    rackDrawerMat: new THREE.MeshLambertMaterial({
      color: 0x6c717a,
      emissive: 0x15171c,
    }),
    rackDrawerCheckedMat: new THREE.MeshLambertMaterial({
      color: 0x636770,
      transparent: true,
      opacity: 0.42,
    }),
    rackDangerRedMat: new THREE.MeshLambertMaterial({
      color: 0xc8373e,
      emissive: 0x2a090b,
    }),
    rackStatusWhiteMat: new THREE.MeshBasicMaterial({ color: 0xfff0f2 }),
    rackStatusCheckedMat: new THREE.MeshBasicMaterial({
      color: 0x8e8688,
      transparent: true,
      opacity: 0.5,
    }),

    selectRingMat: new THREE.MeshBasicMaterial({
      color: 0xe4ec00,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.92,
      depthWrite: false,
    }),
    pickMat: new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
    }),
  };
}

export function disposeLootModelSharedAssets(assets: LootModelSharedAssets): void {
  assets.bodyGeo.dispose();
  assets.lidGeo.dispose();
  assets.frameSideGeo.dispose();
  assets.frameBarXGeo.dispose();
  assets.frameBarZGeo.dispose();
  assets.framePillarGeo.dispose();
  assets.latchGeo.dispose();
  assets.lockHousingGeo.dispose();
  assets.lockScreenGeo.dispose();
  assets.lockSubBarGeo.dispose();
  assets.frontStripGeo.dispose();
  assets.topStripGeo.dispose();
  assets.selectRingGeo.dispose();
  assets.pickGeo.dispose();
  assets.mechBodyGeo.dispose();
  assets.mechTopGeo.dispose();
  assets.mechFootGeo.dispose();
  assets.mechDoorGeo.dispose();
  assets.mechHingeGeo.dispose();
  assets.mechPanelGeo.dispose();
  assets.mechKeypadGeo.dispose();
  assets.mechSlotGeo.dispose();
  assets.mechDialOuterGeo.dispose();
  assets.mechDialInnerGeo.dispose();
  assets.mechSelectRingGeo.dispose();
  assets.mechPickGeo.dispose();
  assets.dataBodyGeo.dispose();
  assets.dataLegGeo.dispose();
  assets.dataTopGeo.dispose();
  assets.dataVentGeo.dispose();
  assets.dataModuleGeo.dispose();
  assets.dataLedGeo.dispose();
  assets.dataBotPanelGeo.dispose();
  assets.dataSlotGeo.dispose();
  assets.dataDotGeo.dispose();
  assets.dataSelectRingGeo.dispose();
  assets.dataPickGeo.dispose();
  assets.epLegGeo.dispose();
  assets.epBaseCylGeo.dispose();
  assets.epCollarGeo.dispose();
  assets.epPoleGeo.dispose();
  assets.epNeckGeo.dispose();
  assets.epHeadCoreGeo.dispose();
  assets.epEarCupGeo.dispose();
  assets.epEarCapGeo.dispose();
  assets.epRoofGeo.dispose();
  assets.epHandleGeo.dispose();
  assets.epSelectRingGeo.dispose();
  assets.epPickGeo.dispose();
  assets.rackShellGeo.dispose();
  assets.rackTopGeo.dispose();
  assets.rackBayGeo.dispose();
  assets.rackSideVentGeo.dispose();
  assets.rackDrawerGeo.dispose();
  assets.rackHandleGeo.dispose();
  assets.rackBtnGeo.dispose();
  assets.rackDotGeo.dispose();
  assets.rackStatusBarGeo.dispose();
  assets.rackDangerRedGeo.dispose();
  assets.rackDangerWhiteGeo.dispose();
  assets.rackGlowBarGeo.dispose();
  assets.rackSelectRingGeo.dispose();
  assets.rackPickGeo.dispose();

  assets.bodyMat.dispose();
  assets.bodyCheckedMat.dispose();
  assets.lidMat.dispose();
  assets.frameMat.dispose();
  assets.frameCheckedMat.dispose();
  assets.latchMat.dispose();
  assets.glowNormalMat.dispose();
  assets.glowSelectedMat.dispose();
  assets.glowCheckedMat.dispose();
  assets.mechCaseMat.dispose();
  assets.mechCaseTopMat.dispose();
  assets.mechCaseCheckedMat.dispose();
  assets.mechDoorMat.dispose();
  assets.mechDoorCheckedMat.dispose();
  assets.mechPanelMat.dispose();
  assets.mechDarkMat.dispose();
  assets.mechDarkCheckedMat.dispose();
  assets.dataFrameMat.dispose();
  assets.dataFrameCheckedMat.dispose();
  assets.dataTopMat.dispose();
  assets.dataWhiteMat.dispose();
  assets.dataWhiteCheckedMat.dispose();
  assets.dataBotMat.dispose();
  assets.dataVentMat.dispose();
  assets.dataDotAmberMat.dispose();
  assets.dataDotRoseMat.dispose();
  assets.epOrangeMat.dispose();
  assets.epOrangeCheckedMat.dispose();
  assets.epDarkMat.dispose();
  assets.epDarkCheckedMat.dispose();
  assets.epWhiteMat.dispose();
  assets.epWhiteSelectedMat.dispose();
  assets.epWhiteCheckedMat.dispose();
  assets.rackShellMat.dispose();
  assets.rackTopMat.dispose();
  assets.rackShellCheckedMat.dispose();
  assets.rackBayMat.dispose();
  assets.rackBayCheckedMat.dispose();
  assets.rackDrawerMat.dispose();
  assets.rackDrawerCheckedMat.dispose();
  assets.rackDangerRedMat.dispose();
  assets.rackStatusWhiteMat.dispose();
  assets.rackStatusCheckedMat.dispose();
  assets.selectRingMat.dispose();
  assets.pickMat.dispose();
}

export interface ElectronicSafeInstance {
  group: THREE.Group;
  pickMesh: THREE.Mesh;
}

/**
 * Builds a procedural 3D Electronic Safe crate matching the in-game long tactical chest:
 * - Matte charcoal body with light-grey armored bumper frames on both ends
 * - Front (+Z) central electronic lock panel with bright neon red screen + 2 bottom light strips
 * - Top (+Y) twin red indicator bars for clear recognition in tactical top-down views
 */
export function createElectronicSafeModel(
  assets: LootModelSharedAssets,
  selected: boolean,
  checked: boolean
): ElectronicSafeInstance {
  const group = new THREE.Group();
  const bodyMeshes: THREE.Mesh[] = [];
  const frameMeshes: THREE.Mesh[] = [];
  const glowMeshes: THREE.Mesh[] = [];

  const bodyMat = checked ? assets.bodyCheckedMat : assets.bodyMat;
  const lidMat = checked ? assets.bodyCheckedMat : assets.lidMat;
  const frameMat = checked ? assets.frameCheckedMat : assets.frameMat;
  const glowMat = selected
    ? assets.glowSelectedMat
    : checked
      ? assets.glowCheckedMat
      : assets.glowNormalMat;

  // Main slate-blue chassis
  const body = new THREE.Mesh(assets.bodyGeo, bodyMat);
  body.position.set(0, SAFE_H * 0.5, 0);
  body.renderOrder = 32;
  group.add(body);
  bodyMeshes.push(body);

  // Slightly lighter top lid cap
  const lid = new THREE.Mesh(assets.lidGeo, lidMat);
  lid.position.set(0, SAFE_H - 0.04, 0);
  lid.renderOrder = 32;
  group.add(lid);
  bodyMeshes.push(lid);

  // Left & Right armored light-grey end bumper frames (rectangular collar around both ends)
  const endX = SAFE_L * 0.5 - 0.12;
  for (const sign of [-1, 1]) {
    const x = sign * endX;

    // Recessed dark side panel
    const sideCore = new THREE.Mesh(assets.frameSideGeo, bodyMat);
    sideCore.position.set(x, SAFE_H * 0.5, 0);
    sideCore.renderOrder = 32;
    group.add(sideCore);
    bodyMeshes.push(sideCore);

    // Top & bottom horizontal grey bumper bars
    const topBar = new THREE.Mesh(assets.frameBarXGeo, frameMat);
    topBar.position.set(x, SAFE_H - 0.04, 0);
    topBar.renderOrder = 33;
    group.add(topBar);
    frameMeshes.push(topBar);

    const botBar = new THREE.Mesh(assets.frameBarXGeo, frameMat);
    botBar.position.set(x, 0.09, 0);
    botBar.renderOrder = 33;
    group.add(botBar);
    frameMeshes.push(botBar);

    // Front & back vertical grey bumper pillars
    for (const zSign of [-1, 1]) {
      const pillar = new THREE.Mesh(assets.frameBarZGeo, frameMat);
      pillar.position.set(x, SAFE_H * 0.5, zSign * (SAFE_W * 0.5 - 0.05));
      pillar.renderOrder = 33;
      group.add(pillar);
      frameMeshes.push(pillar);
    }

    // Side recessed carry handle bar
    const handle = new THREE.Mesh(assets.framePillarGeo, assets.latchMat);
    handle.position.set(x + sign * 0.08, SAFE_H * 0.7, 0);
    handle.renderOrder = 33;
    group.add(handle);
  }

  // Front (+Z) upper lid latches (left & right of center lock)
  const frontZ = SAFE_W * 0.5;
  for (const xOff of [-1.05, 1.05]) {
    const latch = new THREE.Mesh(assets.latchGeo, assets.latchMat);
    latch.position.set(xOff, SAFE_H - 0.28, frontZ - 0.02);
    latch.renderOrder = 33;
    group.add(latch);
  }

  // Front (+Z) central electronic lock housing + glowing screen + sub-bar
  const lockHousing = new THREE.Mesh(assets.lockHousingGeo, assets.latchMat);
  lockHousing.position.set(0, SAFE_H * 0.55, frontZ - 0.02);
  lockHousing.renderOrder = 33;
  group.add(lockHousing);

  const lockScreen = new THREE.Mesh(assets.lockScreenGeo, glowMat);
  lockScreen.position.set(0, SAFE_H * 0.6, frontZ + 0.03);
  lockScreen.renderOrder = 35;
  group.add(lockScreen);
  glowMeshes.push(lockScreen);

  const lockSubBar = new THREE.Mesh(assets.lockSubBarGeo, glowMat);
  lockSubBar.position.set(0, SAFE_H * 0.34, frontZ + 0.03);
  lockSubBar.renderOrder = 35;
  group.add(lockSubBar);
  glowMeshes.push(lockSubBar);

  // Front (+Z) bottom twin neon strips
  for (const xOff of [-1.18, 1.18]) {
    const strip = new THREE.Mesh(assets.frontStripGeo, glowMat);
    strip.position.set(xOff, 0.34, frontZ + 0.01);
    strip.renderOrder = 35;
    group.add(strip);
    glowMeshes.push(strip);
  }

  // Top (+Y) twin neon strips (clear silhouette from top-down tactical view)
  for (const xOff of [-0.95, 0.95]) {
    const topStrip = new THREE.Mesh(assets.topStripGeo, glowMat);
    topStrip.position.set(xOff, SAFE_H + 0.05, 0.12);
    topStrip.renderOrder = 35;
    group.add(topStrip);
    glowMeshes.push(topStrip);
  }

  // Selection ground ring (hidden unless selected)
  const selectRing = new THREE.Mesh(assets.selectRingGeo, assets.selectRingMat);
  selectRing.rotation.x = -Math.PI / 2;
  selectRing.position.set(0, 0.08, 0);
  selectRing.visible = selected;
  selectRing.renderOrder = 34;
  group.add(selectRing);

  // Generous invisible pick proxy box for effortless click/hover
  const pickMesh = new THREE.Mesh(assets.pickGeo, assets.pickMat);
  pickMesh.position.set(0, SAFE_H * 0.58, 0);
  group.add(pickMesh);

  group.userData.safeParts = {
    bodyMeshes,
    frameMeshes,
    glowMeshes,
    selectRing,
    wasSelected: selected,
    wasChecked: checked,
  };

  return { group, pickMesh };
}

export function updateElectronicSafeVisual(
  group: THREE.Group,
  assets: LootModelSharedAssets,
  selected: boolean,
  checked: boolean
): void {
  const parts = group.userData.safeParts as
    | {
        bodyMeshes: THREE.Mesh[];
        frameMeshes: THREE.Mesh[];
        glowMeshes: THREE.Mesh[];
        selectRing: THREE.Mesh;
        wasSelected: boolean;
        wasChecked: boolean;
      }
    | undefined;
  if (!parts) return;
  if (parts.wasSelected === selected && parts.wasChecked === checked) return;

  parts.wasSelected = selected;
  parts.wasChecked = checked;

  const bodyMat = checked ? assets.bodyCheckedMat : assets.bodyMat;
  const frameMat = checked ? assets.frameCheckedMat : assets.frameMat;
  const glowMat = selected
    ? assets.glowSelectedMat
    : checked
      ? assets.glowCheckedMat
      : assets.glowNormalMat;

  for (const m of parts.bodyMeshes) m.material = bodyMat;
  for (const m of parts.frameMeshes) m.material = frameMat;
  for (const m of parts.glowMeshes) m.material = glowMat;
  parts.selectRing.visible = selected;
}

/**
 * Builds a procedural 3D Mechanical Safe matching the in-game upright rust-brown square safe:
 * - Matte rust-brown outer casing on 4 short corner feet
 * - Recessed cool steel-grey front door (+Z) with left hinges
 * - Upper silver keypad bezel + dark keypad block + twin side slots
 * - Lower-right protruding cylindrical mechanical rotary dial
 */
export function createMechanicalSafeModel(
  assets: LootModelSharedAssets,
  selected: boolean,
  checked: boolean
): ElectronicSafeInstance {
  const group = new THREE.Group();
  const caseMeshes: THREE.Mesh[] = [];
  const topMeshes: THREE.Mesh[] = [];
  const doorMeshes: THREE.Mesh[] = [];
  const panelMeshes: THREE.Mesh[] = [];
  const darkMeshes: THREE.Mesh[] = [];

  const caseMat = checked ? assets.mechCaseCheckedMat : assets.mechCaseMat;
  const topMat = checked ? assets.mechCaseCheckedMat : assets.mechCaseTopMat;
  const doorMat = checked ? assets.mechDoorCheckedMat : assets.mechDoorMat;
  const panelMat = checked ? assets.mechDoorCheckedMat : assets.mechPanelMat;
  const darkMat = checked ? assets.mechDarkCheckedMat : assets.mechDarkMat;

  const bodyCenterY = MECH_FOOT_H + (MECH_H - MECH_FOOT_H) * 0.5;
  const frontZ = MECH_D * 0.5;

  // 4 short corner feet
  const footX = MECH_W * 0.5 - 0.28;
  const footZ = MECH_D * 0.5 - 0.28;
  for (const sx of [-1, 1]) {
    for (const sz of [-1, 1]) {
      const foot = new THREE.Mesh(assets.mechFootGeo, caseMat);
      foot.position.set(sx * footX, MECH_FOOT_H * 0.5, sz * footZ);
      foot.renderOrder = 32;
      group.add(foot);
      caseMeshes.push(foot);
    }
  }

  // Main rust-brown outer casing
  const body = new THREE.Mesh(assets.mechBodyGeo, caseMat);
  body.position.set(0, bodyCenterY, 0);
  body.renderOrder = 32;
  group.add(body);
  caseMeshes.push(body);

  // Subtle lighter rust-brown top cap
  const topCap = new THREE.Mesh(assets.mechTopGeo, topMat);
  topCap.position.set(0, MECH_H - 0.02, 0);
  topCap.renderOrder = 32;
  group.add(topCap);
  topMeshes.push(topCap);

  // Front (+Z) steel-grey inset door
  const door = new THREE.Mesh(assets.mechDoorGeo, doorMat);
  door.position.set(0, bodyCenterY, frontZ - 0.02);
  door.renderOrder = 33;
  group.add(door);
  doorMeshes.push(door);

  // Left-side door hinges (upper & lower)
  for (const hy of [MECH_FOOT_H + 0.58, MECH_H - 0.62]) {
    const hinge = new THREE.Mesh(assets.mechHingeGeo, caseMat);
    hinge.position.set(-(MECH_W * 0.5 - 0.28), hy, frontZ + 0.03);
    hinge.renderOrder = 34;
    group.add(hinge);
    caseMeshes.push(hinge);
  }

  // Upper horizontal keypad bezel plate
  const panelY = MECH_FOOT_H + (MECH_H - MECH_FOOT_H) * 0.66;
  const panel = new THREE.Mesh(assets.mechPanelGeo, panelMat);
  panel.position.set(0.05, panelY, frontZ + 0.04);
  panel.renderOrder = 34;
  group.add(panel);
  panelMeshes.push(panel);

  // Center dark keypad screen + buttons block
  const keypad = new THREE.Mesh(assets.mechKeypadGeo, darkMat);
  keypad.position.set(0.05, panelY, frontZ + 0.07);
  keypad.renderOrder = 35;
  group.add(keypad);
  darkMeshes.push(keypad);

  // Left & right horizontal dark slots beside keypad
  for (const sx of [-0.45, 0.45]) {
    const slot = new THREE.Mesh(assets.mechSlotGeo, darkMat);
    slot.position.set(0.05 + sx, panelY + 0.04, frontZ + 0.07);
    slot.renderOrder = 35;
    group.add(slot);
    darkMeshes.push(slot);
  }

  // Lower-right cylindrical mechanical rotary dial
  const dialX = 0.62;
  const dialY = MECH_FOOT_H + (MECH_H - MECH_FOOT_H) * 0.34;
  const dialOuter = new THREE.Mesh(assets.mechDialOuterGeo, panelMat);
  dialOuter.rotation.x = Math.PI / 2;
  dialOuter.position.set(dialX, dialY, frontZ + 0.08);
  dialOuter.renderOrder = 34;
  group.add(dialOuter);
  panelMeshes.push(dialOuter);

  const dialInner = new THREE.Mesh(assets.mechDialInnerGeo, darkMat);
  dialInner.rotation.x = Math.PI / 2;
  dialInner.position.set(dialX, dialY, frontZ + 0.1);
  dialInner.renderOrder = 35;
  group.add(dialInner);
  darkMeshes.push(dialInner);

  // Selection ground ring
  const selectRing = new THREE.Mesh(assets.mechSelectRingGeo, assets.selectRingMat);
  selectRing.rotation.x = -Math.PI / 2;
  selectRing.position.set(0, 0.08, 0);
  selectRing.visible = selected;
  selectRing.renderOrder = 34;
  group.add(selectRing);

  // Generous invisible pick proxy box
  const pickMesh = new THREE.Mesh(assets.mechPickGeo, assets.pickMat);
  pickMesh.position.set(0, MECH_H * 0.52, 0);
  group.add(pickMesh);

  group.userData.mechSafeParts = {
    caseMeshes,
    topMeshes,
    doorMeshes,
    panelMeshes,
    darkMeshes,
    selectRing,
    wasSelected: selected,
    wasChecked: checked,
  };

  return { group, pickMesh };
}

/**
 * Builds a procedural 3D Data Case matching the in-game upright server cabinet:
 * - Matte slate-blue steel frame on twin side legs
 * - Front (+Z) upper-left dark vertical vent louver + upper-right 2x2 light-grey module bays
 *   each carrying a glowing vertical neon red status light
 * - Front lower light-grey control panel with dark interface slots and amber/rose indicator dials
 */
export function createDataCaseModel(
  assets: LootModelSharedAssets,
  selected: boolean,
  checked: boolean
): ElectronicSafeInstance {
  const group = new THREE.Group();
  const frameMeshes: THREE.Mesh[] = [];
  const topMeshes: THREE.Mesh[] = [];
  const whiteMeshes: THREE.Mesh[] = [];
  const botMeshes: THREE.Mesh[] = [];
  const darkMeshes: THREE.Mesh[] = [];
  const glowMeshes: THREE.Mesh[] = [];

  const frameMat = checked ? assets.dataFrameCheckedMat : assets.dataFrameMat;
  const topMat = checked ? assets.dataFrameCheckedMat : assets.dataTopMat;
  const whiteMat = checked ? assets.dataWhiteCheckedMat : assets.dataWhiteMat;
  const botMat = checked ? assets.dataWhiteCheckedMat : assets.dataBotMat;
  const darkMat = checked ? assets.mechDarkCheckedMat : assets.dataVentMat;
  const glowMat = selected
    ? assets.glowSelectedMat
    : checked
      ? assets.glowCheckedMat
      : assets.glowNormalMat;

  const bodyCenterY = DATA_LEG_H + (DATA_H - DATA_LEG_H) * 0.5;
  const frontZ = DATA_D * 0.5;

  // Twin side feet/legs
  for (const sx of [-1, 1]) {
    const leg = new THREE.Mesh(assets.dataLegGeo, frameMat);
    leg.position.set(sx * (DATA_W * 0.5 - 0.28), DATA_LEG_H * 0.5, 0);
    leg.renderOrder = 32;
    group.add(leg);
    frameMeshes.push(leg);
  }

  // Main dark slate-blue server chassis
  const body = new THREE.Mesh(assets.dataBodyGeo, frameMat);
  body.position.set(0, bodyCenterY, 0);
  body.renderOrder = 32;
  group.add(body);
  frameMeshes.push(body);

  // Subtle top deck plate
  const topPlate = new THREE.Mesh(assets.dataTopGeo, topMat);
  topPlate.position.set(0, DATA_H - 0.01, 0);
  topPlate.renderOrder = 32;
  group.add(topPlate);
  topMeshes.push(topPlate);

  // Upper-left vertical dark vent louver
  const upperMidY = DATA_LEG_H + (DATA_H - DATA_LEG_H) * 0.65;
  const vent = new THREE.Mesh(assets.dataVentGeo, darkMat);
  vent.position.set(-0.82, upperMidY, frontZ + 0.02);
  vent.renderOrder = 33;
  group.add(vent);
  darkMeshes.push(vent);

  // Upper-right 2x2 light-grey module bays with glowing vertical red lights
  const modXs = [-0.04, 0.76];
  const modYs = [upperMidY + 0.4, upperMidY - 0.4];
  for (const mx of modXs) {
    for (const my of modYs) {
      const mod = new THREE.Mesh(assets.dataModuleGeo, whiteMat);
      mod.position.set(mx, my, frontZ + 0.03);
      mod.renderOrder = 33;
      group.add(mod);
      whiteMeshes.push(mod);

      const led = new THREE.Mesh(assets.dataLedGeo, glowMat);
      led.position.set(mx, my - 0.12, frontZ + 0.07);
      led.renderOrder = 35;
      group.add(led);
      glowMeshes.push(led);
    }
  }

  // Lower light-grey horizontal control panel
  const botY = DATA_LEG_H + 0.52;
  const botPanel = new THREE.Mesh(assets.dataBotPanelGeo, botMat);
  botPanel.position.set(0, botY, frontZ + 0.03);
  botPanel.renderOrder = 33;
  group.add(botPanel);
  botMeshes.push(botPanel);

  // Upper-left dark slots on lower control panel
  for (const sx of [-0.78, -0.36]) {
    const slot = new THREE.Mesh(assets.dataSlotGeo, darkMat);
    slot.position.set(sx, botY + 0.22, frontZ + 0.07);
    slot.renderOrder = 34;
    group.add(slot);
    darkMeshes.push(slot);
  }

  // Tiny amber & rose indicator dials on lower control panel
  const amberDot = new THREE.Mesh(assets.dataDotGeo, assets.dataDotAmberMat);
  amberDot.rotation.x = Math.PI / 2;
  amberDot.position.set(0.18, botY + 0.22, frontZ + 0.07);
  amberDot.renderOrder = 34;
  group.add(amberDot);

  const roseDot = new THREE.Mesh(assets.dataDotGeo, assets.dataDotRoseMat);
  roseDot.rotation.x = Math.PI / 2;
  roseDot.position.set(0.42, botY + 0.22, frontZ + 0.07);
  roseDot.renderOrder = 34;
  group.add(roseDot);

  // Selection ground ring
  const selectRing = new THREE.Mesh(assets.dataSelectRingGeo, assets.selectRingMat);
  selectRing.rotation.x = -Math.PI / 2;
  selectRing.position.set(0, 0.08, 0);
  selectRing.visible = selected;
  selectRing.renderOrder = 34;
  group.add(selectRing);

  // Invisible pick proxy box
  const pickMesh = new THREE.Mesh(assets.dataPickGeo, assets.pickMat);
  pickMesh.position.set(0, DATA_H * 0.52, 0);
  group.add(pickMesh);

  group.userData.dataCaseParts = {
    frameMeshes,
    topMeshes,
    whiteMeshes,
    botMeshes,
    darkMeshes,
    glowMeshes,
    selectRing,
    wasSelected: selected,
    wasChecked: checked,
  };

  return { group, pickMesh };
}

/**
 * Builds a procedural 3D Event Beacon / Pillar matching the in-game orange tripod beacon:
 * - 3 angled orange tripod legs on the ground
 * - Cylindrical orange lower canister with dark upper collar + slimmer telescopic pole
 * - Top head unit with dark core, twin white rounded side speaker domes, orange cap & twin handles
 */
export function createEventPillarModel(
  assets: LootModelSharedAssets,
  selected: boolean,
  checked: boolean
): ElectronicSafeInstance {
  const group = new THREE.Group();
  const orangeMeshes: THREE.Mesh[] = [];
  const darkMeshes: THREE.Mesh[] = [];
  const whiteMeshes: THREE.Mesh[] = [];

  const orangeMat = checked ? assets.epOrangeCheckedMat : assets.epOrangeMat;
  const darkMat = checked ? assets.epDarkCheckedMat : assets.epDarkMat;
  const whiteMat = selected
    ? assets.epWhiteSelectedMat
    : checked
      ? assets.epWhiteCheckedMat
      : assets.epWhiteMat;

  // 3 angled tripod legs (120 deg apart)
  for (let i = 0; i < 3; i++) {
    const ang = (i * Math.PI * 2) / 3;
    const legHolder = new THREE.Group();
    legHolder.rotation.y = ang;
    const leg = new THREE.Mesh(assets.epLegGeo, orangeMat);
    leg.position.set(0, 0.22, 0.64);
    leg.rotation.x = 0.34;
    leg.renderOrder = 32;
    legHolder.add(leg);
    group.add(legHolder);
    orangeMeshes.push(leg);
  }

  // Tall slim orange lower canister + dark upper collar
  const baseCyl = new THREE.Mesh(assets.epBaseCylGeo, orangeMat);
  baseCyl.position.set(0, 1.25, 0);
  baseCyl.renderOrder = 32;
  group.add(baseCyl);
  orangeMeshes.push(baseCyl);

  const collar = new THREE.Mesh(assets.epCollarGeo, darkMat);
  collar.position.set(0, 2.44, 0);
  collar.renderOrder = 33;
  group.add(collar);
  darkMeshes.push(collar);

  // Extended slender telescopic orange pole + dark lock ring
  const pole = new THREE.Mesh(assets.epPoleGeo, orangeMat);
  pole.position.set(0, 3.36, 0);
  pole.renderOrder = 32;
  group.add(pole);
  orangeMeshes.push(pole);

  const neck = new THREE.Mesh(assets.epNeckGeo, darkMat);
  neck.position.set(0, 3.65, 0);
  neck.renderOrder = 33;
  group.add(neck);
  darkMeshes.push(neck);

  // Top head core + twin white rounded side ear-domes
  const headY = 4.62;
  const headCore = new THREE.Mesh(assets.epHeadCoreGeo, darkMat);
  headCore.position.set(0, headY, 0);
  headCore.renderOrder = 33;
  group.add(headCore);
  darkMeshes.push(headCore);

  for (const sx of [-1, 1]) {
    const cup = new THREE.Mesh(assets.epEarCupGeo, whiteMat);
    cup.rotation.z = Math.PI / 2;
    cup.position.set(sx * 0.44, headY, 0);
    cup.renderOrder = 34;
    group.add(cup);
    whiteMeshes.push(cup);

    const dome = new THREE.Mesh(assets.epEarCapGeo, whiteMat);
    dome.rotation.z = sx > 0 ? -Math.PI / 2 : Math.PI / 2;
    dome.position.set(sx * 0.55, headY, 0);
    dome.renderOrder = 34;
    group.add(dome);
    whiteMeshes.push(dome);
  }

  // Top orange rounded cap + twin small dark handles
  const roof = new THREE.Mesh(assets.epRoofGeo, orangeMat);
  roof.position.set(0, headY + 0.42, 0);
  roof.renderOrder = 33;
  group.add(roof);
  orangeMeshes.push(roof);

  for (const sz of [-0.19, 0.19]) {
    const handle = new THREE.Mesh(assets.epHandleGeo, darkMat);
    handle.position.set(0, headY + 0.6, sz);
    handle.renderOrder = 34;
    group.add(handle);
    darkMeshes.push(handle);
  }

  // Selection ground ring
  const selectRing = new THREE.Mesh(assets.epSelectRingGeo, assets.selectRingMat);
  selectRing.rotation.x = -Math.PI / 2;
  selectRing.position.set(0, 0.08, 0);
  selectRing.visible = selected;
  selectRing.renderOrder = 34;
  group.add(selectRing);

  // Invisible pick proxy cylinder
  const pickMesh = new THREE.Mesh(assets.epPickGeo, assets.pickMat);
  pickMesh.position.set(0, 2.8, 0);
  group.add(pickMesh);

  group.userData.eventPillarParts = {
    orangeMeshes,
    darkMeshes,
    whiteMeshes,
    selectRing,
    wasSelected: selected,
    wasChecked: checked,
  };

  return { group, pickMesh };
}

/**
 * Builds a procedural 3D Storage Rack matching the in-game wide dual-column server cabinet:
 * - Warm off-white matte outer shell with center vertical divider & dark side vent louvers
 * - Left bay: dark charcoal rack panels, upper-left red illuminated button, right red LEDs,
 *   mid white/red status LED cluster, and 3 bottom grey drawers with handles
 * - Right bay: dark upper panels, middle red/white DANGER warning decal, glowing coral-red
 *   horizontal bar, and 2 bottom grey drawers
 */
export function createStorageRackModel(
  assets: LootModelSharedAssets,
  selected: boolean,
  checked: boolean
): ElectronicSafeInstance {
  const group = new THREE.Group();
  const shellMeshes: THREE.Mesh[] = [];
  const topMeshes: THREE.Mesh[] = [];
  const bayMeshes: THREE.Mesh[] = [];
  const drawerMeshes: THREE.Mesh[] = [];
  const glowMeshes: THREE.Mesh[] = [];
  const statusMeshes: THREE.Mesh[] = [];

  const shellMat = checked ? assets.rackShellCheckedMat : assets.rackShellMat;
  const topMat = checked ? assets.rackShellCheckedMat : assets.rackTopMat;
  const bayMat = checked ? assets.rackBayCheckedMat : assets.rackBayMat;
  const drawerMat = checked ? assets.rackDrawerCheckedMat : assets.rackDrawerMat;
  const glowMat = selected
    ? assets.glowSelectedMat
    : checked
      ? assets.glowCheckedMat
      : assets.glowNormalMat;
  const statusMat = selected
    ? assets.glowSelectedMat
    : checked
      ? assets.rackStatusCheckedMat
      : assets.rackStatusWhiteMat;

  const frontZ = RACK_D * 0.5;
  const leftBayX = -0.84;
  const rightBayX = 0.84;

  // Main warm off-white outer cabinet shell
  const shell = new THREE.Mesh(assets.rackShellGeo, shellMat);
  shell.position.set(0, RACK_H * 0.5, 0);
  shell.renderOrder = 32;
  group.add(shell);
  shellMeshes.push(shell);

  // Subtle top deck cap
  const topCap = new THREE.Mesh(assets.rackTopGeo, topMat);
  topCap.position.set(0, RACK_H + 0.01, 0);
  topCap.renderOrder = 32;
  group.add(topCap);
  topMeshes.push(topCap);

  // Side upper & lower dark vent louver strips
  for (const sx of [-1, 1]) {
    for (const vy of [0.85, RACK_H - 0.85]) {
      const vent = new THREE.Mesh(assets.rackSideVentGeo, bayMat);
      vent.position.set(sx * (RACK_W * 0.5 + 0.01), vy, 0.2);
      vent.renderOrder = 33;
      group.add(vent);
      bayMeshes.push(vent);
    }
  }

  // Left & right recessed dark charcoal front bays
  for (const bx of [leftBayX, rightBayX]) {
    const bay = new THREE.Mesh(assets.rackBayGeo, bayMat);
    bay.position.set(bx, RACK_H * 0.5, frontZ - 0.01);
    bay.renderOrder = 33;
    group.add(bay);
    bayMeshes.push(bay);
  }

  // --- LEFT BAY DETAILS ---
  // Upper-left glowing red square button
  const leftBtn = new THREE.Mesh(assets.rackBtnGeo, glowMat);
  leftBtn.position.set(leftBayX - 0.48, RACK_H - 0.42, frontZ + 0.03);
  leftBtn.renderOrder = 35;
  group.add(leftBtn);
  glowMeshes.push(leftBtn);

  // Upper-right 3 tiny stacked red LEDs
  for (let i = 0; i < 3; i++) {
    const dot = new THREE.Mesh(assets.rackDotGeo, glowMat);
    dot.position.set(leftBayX + 0.46, RACK_H - 0.78 - i * 0.14, frontZ + 0.03);
    dot.renderOrder = 35;
    group.add(dot);
    glowMeshes.push(dot);
  }

  // Mid bright white status LED dot cluster bar
  const statusBar = new THREE.Mesh(assets.rackStatusBarGeo, statusMat);
  statusBar.position.set(leftBayX - 0.02, RACK_H * 0.54, frontZ + 0.03);
  statusBar.renderOrder = 35;
  group.add(statusBar);
  statusMeshes.push(statusBar);

  // 3 stacked bottom grey drawers with thin light handles
  for (let i = 0; i < 3; i++) {
    const dy = 0.34 + i * 0.36;
    const drw = new THREE.Mesh(assets.rackDrawerGeo, drawerMat);
    drw.position.set(leftBayX, dy, frontZ + 0.02);
    drw.renderOrder = 34;
    group.add(drw);
    drawerMeshes.push(drw);

    const hdl = new THREE.Mesh(assets.rackHandleGeo, shellMat);
    hdl.position.set(leftBayX, dy + 0.03, frontZ + 0.05);
    hdl.renderOrder = 35;
    group.add(hdl);
    shellMeshes.push(hdl);
  }

  // --- RIGHT BAY DETAILS ---
  // Middle red-top / white-bottom DANGER warning label
  const dangerY = RACK_H * 0.56;
  const dangerRed = new THREE.Mesh(assets.rackDangerRedGeo, assets.rackDangerRedMat);
  dangerRed.position.set(rightBayX, dangerY + 0.14, frontZ + 0.03);
  dangerRed.renderOrder = 34;
  group.add(dangerRed);

  const dangerWhite = new THREE.Mesh(assets.rackDangerWhiteGeo, shellMat);
  dangerWhite.position.set(rightBayX, dangerY - 0.02, frontZ + 0.03);
  dangerWhite.renderOrder = 34;
  group.add(dangerWhite);
  shellMeshes.push(dangerWhite);

  // Glowing coral-red horizontal light bar below DANGER label
  const rightGlowBar = new THREE.Mesh(assets.rackGlowBarGeo, glowMat);
  rightGlowBar.position.set(rightBayX, RACK_H * 0.42, frontZ + 0.04);
  rightGlowBar.renderOrder = 35;
  group.add(rightGlowBar);
  glowMeshes.push(rightGlowBar);

  // 2 stacked bottom grey drawers with thin handles
  for (let i = 0; i < 2; i++) {
    const dy = 0.52 + i * 0.38;
    const drw = new THREE.Mesh(assets.rackDrawerGeo, drawerMat);
    drw.position.set(rightBayX, dy, frontZ + 0.02);
    drw.renderOrder = 34;
    group.add(drw);
    drawerMeshes.push(drw);

    const hdl = new THREE.Mesh(assets.rackHandleGeo, shellMat);
    hdl.position.set(rightBayX, dy + 0.03, frontZ + 0.05);
    hdl.renderOrder = 35;
    group.add(hdl);
    shellMeshes.push(hdl);
  }

  // Selection ground ring
  const selectRing = new THREE.Mesh(assets.rackSelectRingGeo, assets.selectRingMat);
  selectRing.rotation.x = -Math.PI / 2;
  selectRing.position.set(0, 0.08, 0);
  selectRing.visible = selected;
  selectRing.renderOrder = 34;
  group.add(selectRing);

  // Invisible pick proxy box
  const pickMesh = new THREE.Mesh(assets.rackPickGeo, assets.pickMat);
  pickMesh.position.set(0, RACK_H * 0.52, 0);
  group.add(pickMesh);

  group.userData.storageRackParts = {
    shellMeshes,
    topMeshes,
    bayMeshes,
    drawerMeshes,
    glowMeshes,
    statusMeshes,
    selectRing,
    wasSelected: selected,
    wasChecked: checked,
  };

  return { group, pickMesh };
}

export function updateLootModelVisual(
  group: THREE.Group,
  assets: LootModelSharedAssets,
  selected: boolean,
  checked: boolean
): void {
  if (group.userData.safeParts) {
    updateElectronicSafeVisual(group, assets, selected, checked);
    return;
  }
  if (group.userData.storageRackParts) {
    const rParts = group.userData.storageRackParts as {
      shellMeshes: THREE.Mesh[];
      topMeshes: THREE.Mesh[];
      bayMeshes: THREE.Mesh[];
      drawerMeshes: THREE.Mesh[];
      glowMeshes: THREE.Mesh[];
      statusMeshes: THREE.Mesh[];
      selectRing: THREE.Mesh;
      wasSelected: boolean;
      wasChecked: boolean;
    };
    if (rParts.wasSelected === selected && rParts.wasChecked === checked) return;
    rParts.wasSelected = selected;
    rParts.wasChecked = checked;

    const shellMat = checked ? assets.rackShellCheckedMat : assets.rackShellMat;
    const topMat = checked ? assets.rackShellCheckedMat : assets.rackTopMat;
    const bayMat = checked ? assets.rackBayCheckedMat : assets.rackBayMat;
    const drawerMat = checked ? assets.rackDrawerCheckedMat : assets.rackDrawerMat;
    const glowMat = selected
      ? assets.glowSelectedMat
      : checked
        ? assets.glowCheckedMat
        : assets.glowNormalMat;
    const statusMat = selected
      ? assets.glowSelectedMat
      : checked
        ? assets.rackStatusCheckedMat
        : assets.rackStatusWhiteMat;

    for (const m of rParts.shellMeshes) m.material = shellMat;
    for (const m of rParts.topMeshes) m.material = topMat;
    for (const m of rParts.bayMeshes) m.material = bayMat;
    for (const m of rParts.drawerMeshes) m.material = drawerMat;
    for (const m of rParts.glowMeshes) m.material = glowMat;
    for (const m of rParts.statusMeshes) m.material = statusMat;
    rParts.selectRing.visible = selected;
    return;
  }
  if (group.userData.eventPillarParts) {
    const eParts = group.userData.eventPillarParts as {
      orangeMeshes: THREE.Mesh[];
      darkMeshes: THREE.Mesh[];
      whiteMeshes: THREE.Mesh[];
      selectRing: THREE.Mesh;
      wasSelected: boolean;
      wasChecked: boolean;
    };
    if (eParts.wasSelected === selected && eParts.wasChecked === checked) return;
    eParts.wasSelected = selected;
    eParts.wasChecked = checked;

    const orangeMat = checked ? assets.epOrangeCheckedMat : assets.epOrangeMat;
    const darkMat = checked ? assets.epDarkCheckedMat : assets.epDarkMat;
    const whiteMat = selected
      ? assets.epWhiteSelectedMat
      : checked
        ? assets.epWhiteCheckedMat
        : assets.epWhiteMat;

    for (const m of eParts.orangeMeshes) m.material = orangeMat;
    for (const m of eParts.darkMeshes) m.material = darkMat;
    for (const m of eParts.whiteMeshes) m.material = whiteMat;
    eParts.selectRing.visible = selected;
    return;
  }
  if (group.userData.dataCaseParts) {
    const dParts = group.userData.dataCaseParts as {
      frameMeshes: THREE.Mesh[];
      topMeshes: THREE.Mesh[];
      whiteMeshes: THREE.Mesh[];
      botMeshes: THREE.Mesh[];
      darkMeshes: THREE.Mesh[];
      glowMeshes: THREE.Mesh[];
      selectRing: THREE.Mesh;
      wasSelected: boolean;
      wasChecked: boolean;
    };
    if (dParts.wasSelected === selected && dParts.wasChecked === checked) return;
    dParts.wasSelected = selected;
    dParts.wasChecked = checked;

    const frameMat = checked ? assets.dataFrameCheckedMat : assets.dataFrameMat;
    const topMat = checked ? assets.dataFrameCheckedMat : assets.dataTopMat;
    const whiteMat = checked ? assets.dataWhiteCheckedMat : assets.dataWhiteMat;
    const botMat = checked ? assets.dataWhiteCheckedMat : assets.dataBotMat;
    const darkMat = checked ? assets.mechDarkCheckedMat : assets.dataVentMat;
    const glowMat = selected
      ? assets.glowSelectedMat
      : checked
        ? assets.glowCheckedMat
        : assets.glowNormalMat;

    for (const m of dParts.frameMeshes) m.material = frameMat;
    for (const m of dParts.topMeshes) m.material = topMat;
    for (const m of dParts.whiteMeshes) m.material = whiteMat;
    for (const m of dParts.botMeshes) m.material = botMat;
    for (const m of dParts.darkMeshes) m.material = darkMat;
    for (const m of dParts.glowMeshes) m.material = glowMat;
    dParts.selectRing.visible = selected;
    return;
  }
  const mParts = group.userData.mechSafeParts as
    | {
        caseMeshes: THREE.Mesh[];
        topMeshes: THREE.Mesh[];
        doorMeshes: THREE.Mesh[];
        panelMeshes: THREE.Mesh[];
        darkMeshes: THREE.Mesh[];
        selectRing: THREE.Mesh;
        wasSelected: boolean;
        wasChecked: boolean;
      }
    | undefined;
  if (!mParts) return;
  if (mParts.wasSelected === selected && mParts.wasChecked === checked) return;

  mParts.wasSelected = selected;
  mParts.wasChecked = checked;

  const caseMat = checked ? assets.mechCaseCheckedMat : assets.mechCaseMat;
  const topMat = checked ? assets.mechCaseCheckedMat : assets.mechCaseTopMat;
  const doorMat = checked ? assets.mechDoorCheckedMat : assets.mechDoorMat;
  const panelMat = checked ? assets.mechDoorCheckedMat : assets.mechPanelMat;
  const darkMat = checked ? assets.mechDarkCheckedMat : assets.mechDarkMat;

  for (const m of mParts.caseMeshes) m.material = caseMat;
  for (const m of mParts.topMeshes) m.material = topMat;
  for (const m of mParts.doorMeshes) m.material = doorMat;
  for (const m of mParts.panelMeshes) m.material = panelMat;
  for (const m of mParts.darkMeshes) m.material = darkMat;
  mParts.selectRing.visible = selected;
}

function pointToSegmentClosest(
  px: number,
  pz: number,
  ax: number,
  az: number,
  bx: number,
  bz: number
): { qx: number; qz: number; distSq: number } {
  const dx = bx - ax;
  const dz = bz - az;
  const lenSq = dx * dx + dz * dz;
  if (lenSq < 1e-6) {
    const ox = px - ax;
    const oz = pz - az;
    return { qx: ax, qz: az, distSq: ox * ox + oz * oz };
  }
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / lenSq));
  const qx = ax + t * dx;
  const qz = az + t * dz;
  const ox = px - qx;
  const oz = pz - qz;
  return { qx, qz, distSq: ox * ox + oz * oz };
}

/**
 * Automatically aligns a long crate's back against the nearest walkable-surface wall segment
 * so its long side runs parallel to the wall and its front (+Z electronic lock) faces into the room/corridor.
 */
export function computeWallAlignedYaw(
  bundle: MapBundle | null,
  floor: number,
  sublayerId: string,
  pos: Vec3,
  surfaceId?: string,
  explicitYawDeg?: number
): number {
  if (typeof explicitYawDeg === "number" && Number.isFinite(explicitYawDeg)) {
    return (explicitYawDeg * Math.PI) / 180;
  }
  if (!bundle) return 0;

  const candidates = bundle.geometry.surfaces.filter((s) => {
    if (s.isBase || s.floor !== floor) return false;
    if (surfaceId && s.id === surfaceId) return true;
    return s.sublayerId === sublayerId;
  });

  // Prefer exact surfaceId match first; fall back to all walkable surfaces on the sublayer
  const ordered = surfaceId
    ? [
        ...candidates.filter((s) => s.id === surfaceId),
        ...candidates.filter((s) => s.id !== surfaceId),
      ]
    : candidates;

  let bestDistSq = Infinity;
  let bestNx = 0;
  let bestNz = 1;
  let found = false;

  for (const surf of ordered) {
    const rings: number[][] = [];
    if (Array.isArray(surf.outer) && surf.outer.length >= 6) rings.push(surf.outer);
    if (Array.isArray(surf.holes)) {
      for (const h of surf.holes) {
        if (Array.isArray(h) && h.length >= 6) rings.push(h);
      }
    }

    for (const ring of rings) {
      const n = Math.floor(ring.length / 2);
      for (let i = 0; i < n; i++) {
        const ax = ring[i * 2];
        const az = ring[i * 2 + 1];
        const j = (i + 1) % n;
        const bx = ring[j * 2];
        const bz = ring[j * 2 + 1];

        const segLen = Math.hypot(bx - ax, bz - az);
        if (segLen < 1.6) continue;

        const { qx, qz, distSq } = pointToSegmentClosest(pos.x, pos.z, ax, az, bx, bz);
        if (distSq < bestDistSq) {
          bestDistSq = distSq;
          const vx = pos.x - qx;
          const vz = pos.z - qz;
          const vLen = Math.hypot(vx, vz);
          if (vLen > 0.08) {
            // Project perpendicular to wall segment so crate sits cleanly parallel to the wall
            const ux = (bx - ax) / segLen;
            const uz = (bz - az) / segLen;
            // Two unit normals of segment AB: (-uz, ux) and (uz, -ux)
            const n1x = -uz;
            const n1z = ux;
            const dot = n1x * vx + n1z * vz;
            bestNx = dot >= 0 ? n1x : -n1x;
            bestNz = dot >= 0 ? n1z : -n1z;
          } else {
            bestNx = -(bz - az) / segLen;
            bestNz = (bx - ax) / segLen;
          }
          found = true;
        }
      }
    }

    // If we found a very close wall on the exact surfaceId, stop searching further surfaces
    if (surfaceId && surf.id === surfaceId && found && bestDistSq <= 16 * 16) {
      break;
    }
  }

  if (!found) return 0;
  return Math.atan2(bestNx, bestNz);
}
