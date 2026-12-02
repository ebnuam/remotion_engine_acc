import * as THREE from "three";
import { DocWorldAdapter } from "../shared/doc3d/StageDoc3D";
import {
  applyCameraSightlineGuard,
  applyCinematicRig,
  CameraPose,
  createPbrMaterial,
  frameHeroSafe9x16,
  interpolateCameraPose,
  LightingMood,
  smootherstep,
} from "../shared/doc3d/cinematicRealism";
import {
  animateExpressivePerson,
  animateWorkerAction,
  ArticulatedPersonRig,
  createArticulatedPerson,
  createArticulatedTowerCrane,
  createDetailedTruck,
  createLayeredEngineeringBackdrop,
  createReactionBubble,
  createScaffoldingTower,
  PersonExpression,
  snapToGround,
} from "../shared/doc3d/realWorldAssets";

export interface V7ShotSpec {
  id: string;
  name: string;
  start: number;
  end: number;
  mood: LightingMood;
  cameraType: "wide" | "medium" | "closeup" | "low_angle";
  onScreenLabel: string;
}

export const EP_V7_TOTAL_FRAMES = 1239;

// 1:1 synced to exact measured sentence pauses in vo_trim.wav (41.04s @ 30fps = 1239 frames)
export const EP_V7_SHOTS: V7ShotSpec[] = [
  { id: "S01", name: "Hook Ujung Jembatan Menggantung", start: 0, end: 96, mood: "day_outdoor", cameraType: "low_angle", onScreenLabel: "JEMBATAN LAYANG TANPA TIANG?!" },
  { id: "S02", name: "Ruang Kosong Tanpa Tiang Di Bawah", start: 96, end: 186, mood: "day_outdoor", cameraType: "low_angle", onScreenLabel: "TANPA TIANG DI BAWAHNYA!" },
  { id: "S03a", name: "Mobil & Truk Melintas Di Bawah", start: 186, end: 242, mood: "day_outdoor", cameraType: "wide", onScreenLabel: "MOBIL & TRUK MELINTAS" },
  { id: "S03b", name: "Lalu Lintas Padat Di Bawah Ujung Beton", start: 242, end: 295, mood: "day_outdoor", cameraType: "low_angle", onScreenLabel: "MELINTAS SETIAP DETIK" },
  { id: "S04", name: "Insinyur Penasaran & Beban Gravitasi", start: 295, end: 380, mood: "day_outdoor", cameraType: "medium", onScreenLabel: "KOK NGGAK PATAH?" },
  { id: "S05", name: "Establishing Proyek Balanced Cantilever", start: 380, end: 470, mood: "day_outdoor", cameraType: "wide", onScreenLabel: "BALANCED CANTILEVER" },
  { id: "S06", name: "Pasang Segmen Kiri & Kanan Serentak", start: 470, end: 540, mood: "day_outdoor", cameraType: "wide", onScreenLabel: "PASANG KIRI & KANAN" },
  { id: "S07", name: "Insinyur Mengarahkan Di Kedua Sisi", start: 540, end: 609, mood: "day_outdoor", cameraType: "medium", onScreenLabel: "SEIMBANG DI KEDUA SISI" },
  { id: "S08", name: "Analogi Jungkat-Jungkit Rata", start: 609, end: 703, mood: "golden_hour", cameraType: "wide", onScreenLabel: "PRINSIP JUNGKAT-JUNGKIT" },
  { id: "S09", name: "Celah Sambungan Beton Renggang", start: 703, end: 776, mood: "day_outdoor", cameraType: "closeup", onScreenLabel: "BELUM CUKUP KUAT!" },
  { id: "S10", name: "Cutaway Rongga & Kabel Baja Meluncur", start: 776, end: 854, mood: "day_outdoor", cameraType: "closeup", onScreenLabel: "PULUHAN KABEL BAJA" },
  { id: "S11", name: "Dongkrak Hidrolik Menarik Kabel Tegang", start: 854, end: 930, mood: "golden_hour", cameraType: "closeup", onScreenLabel: "DITARIK DONGKRAK HIDROLIK" },
  { id: "S12a", name: "Balok Beton Terjepit Rapat", start: 930, end: 988, mood: "day_outdoor", cameraType: "medium", onScreenLabel: "TERJEPIT MENYATU RAPAT" },
  { id: "S12b", name: "Menyatu Bagaikan Satu Tulang Baja", start: 988, end: 1044, mood: "day_outdoor", cameraType: "wide", onScreenLabel: "SATU TULANG BAJA" },
  { id: "S13", name: "Tekanan Mengunci Beban Ke Pilar Utama", start: 1044, end: 1149, mood: "golden_hour", cameraType: "low_angle", onScreenLabel: "TERKUNCI KE PILAR UTAMA" },
  { id: "S14", name: "Crane Mengangkat Segmen Baru Dari Truk", start: 1149, end: 1239, mood: "day_outdoor", cameraType: "low_angle", onScreenLabel: "CRANE ANGKAT SEGMEN BARU..." },
];

export function getV7ShotAt(frame: number): V7ShotSpec {
  return EP_V7_SHOTS.find((s) => frame >= s.start && frame < s.end) ?? EP_V7_SHOTS[EP_V7_SHOTS.length - 1];
}

function buildBoxGirderSegment(
  widthX: number,
  heightY: number,
  deckWidthZ: number,
  concreteMat: THREE.Material,
  darkConcreteMat: THREE.Material,
  isCutawayCap = false
): THREE.Group {
  const g = new THREE.Group();
  const topSlab = new THREE.Mesh(new THREE.BoxGeometry(widthX, 0.42, deckWidthZ), concreteMat);
  topSlab.position.y = heightY * 0.5 - 0.21;
  topSlab.castShadow = true;
  topSlab.receiveShadow = true;
  g.add(topSlab);

  const botSlab = new THREE.Mesh(new THREE.BoxGeometry(widthX, 0.36, deckWidthZ * 0.54), darkConcreteMat);
  botSlab.position.y = -heightY * 0.5 + 0.18;
  botSlab.castShadow = true;
  botSlab.receiveShadow = true;
  g.add(botSlab);

  const backWeb = new THREE.Mesh(new THREE.BoxGeometry(widthX, heightY - 0.55, 0.32), darkConcreteMat);
  backWeb.position.set(0, 0, -deckWidthZ * 0.24);
  backWeb.castShadow = true;
  g.add(backWeb);

  const frontWeb = new THREE.Mesh(new THREE.BoxGeometry(widthX, heightY - 0.55, 0.32), concreteMat);
  frontWeb.position.set(0, 0, deckWidthZ * 0.24);
  frontWeb.name = isCutawayCap ? "cutaway_front_wall" : "solid_front_wall";
  frontWeb.castShadow = true;
  g.add(frontWeb);

  for (const sz of [-deckWidthZ * 0.47, deckWidthZ * 0.47]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(widthX, 0.55, 0.22), concreteMat);
    rail.position.set(0, heightY * 0.5 + 0.27, sz);
    rail.castShadow = true;
    g.add(rail);
  }
  return g;
}

/** Builds a crisp 3D force arrow (shaft + prism head via CylinderGeometry). */
function createForceArrow(length: number, colorHex: number): THREE.Group {
  const g = new THREE.Group();
  const mat = new THREE.MeshStandardMaterial({
    color: colorHex,
    emissive: colorHex,
    emissiveIntensity: 0.78,
    roughness: 0.25,
  });
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, length * 0.68, 10), mat);
  shaft.position.y = length * 0.16;
  const head = new THREE.Mesh(new THREE.CylinderGeometry(0.01, 0.34, length * 0.36, 4), mat);
  head.position.y = -length * 0.32;
  g.add(shaft, head);
  return g;
}

export function createFlyoverBridgeWorld(): DocWorldAdapter {
  const root = new THREE.Group();
  root.name = "ep_v7_flyover_world_v2";

  // 1. V7 Layered Real-World Engineering Backdrop (Buildings, Hills, Road, Cars + Cargo Trucks, Trees, Scaffolding, Active Workers)
  const backdrop = createLayeredEngineeringBackdrop({
    mood: "day_outdoor",
    includeScaffolding: true,
    includeWorkers: true,
    streetZOffset: 0,
  });
  root.add(backdrop.group);

  // Extra pier-side scaffolding grounded cleanly on the central grass median beside the bridge pillar
  const pierScaff = createScaffoldingTower({ tiers: 4, width: 3.2, depth: 1.5, tierHeight: 2.0 });
  pierScaff.position.set(-3.4, 0, 0.0);
  root.add(pierScaff);

  // 2. DEDICATED FLATBED DELIVERY TRUCK + ARTICULATED YELLOW TOWER CRANE (for S05 & Showstopper S14!)
  const flatbedTruck = createDetailedTruck("flatbed", 0xd94b2b);
  flatbedTruck.position.set(13.2, 0.08, -10.8);
  flatbedTruck.rotation.y = Math.PI; // facing -X along north construction layby (safe off traffic lane!)
  root.add(flatbedTruck);

  const towerCrane = createArticulatedTowerCrane({
    mastHeight: 20.5,
    jibLength: 18.0,
    counterJibLength: 6.4,
  });
  towerCrane.group.position.set(21.0, 0, -10.8);
  root.add(towerCrane.group);

  // 3. HERO BALANCED CANTILEVER FLYOVER BRIDGE
  const bridgeGroup = new THREE.Group();
  const concreteMat = createPbrMaterial("cast_concrete", { color: 0xd6d2c9, roughness: 0.84, metalness: 0.04, repeat: [2, 2] });
  const darkConcreteMat = createPbrMaterial("cast_concrete", { color: 0xb6b2a9, roughness: 0.88, metalness: 0.04, repeat: [2, 2] });
  const yellowSteelMat = createPbrMaterial("brushed_steel", { color: 0xebb026, roughness: 0.42, metalness: 0.45 });
  const darkSteelMat = createPbrMaterial("brushed_steel", { color: 0x3a434f, roughness: 0.38, metalness: 0.82 });
  const tendonMat = new THREE.MeshStandardMaterial({
    color: 0xffc038,
    emissive: 0xff8c1a,
    emissiveIntensity: 0.45,
    roughness: 0.22,
    metalness: 0.88,
  });
  const jackMat = createPbrMaterial("brushed_steel", { color: 0xd64532, roughness: 0.38, metalness: 0.55 });
  const forceGlowMat = new THREE.MeshStandardMaterial({
    color: 0x38d9ff,
    emissive: 0x16b8ff,
    emissiveIntensity: 0.88,
    roughness: 0.2,
  });
  const warningMat = new THREE.MeshStandardMaterial({
    color: 0xff5a26,
    emissive: 0xff3b14,
    emissiveIntensity: 0.9,
    transparent: true,
    opacity: 0.82,
    roughness: 0.3,
  });

  // Precast Concrete Box-Girder Segment actively hoisted by Tower Crane in S14!
  const cranePayloadSeg = buildBoxGirderSegment(2.38, 1.65, 4.4, concreteMat, darkConcreteMat, false);
  cranePayloadSeg.position.set(0, -2.85, 0); // hangs cleanly from the 4 steel slings below crane spreader bar!
  towerCrane.hookGroup.add(cranePayloadSeg);

  // Main Central Concrete Pier & Foundation Pile Cap
  const pileCap = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.9, 3.6), darkConcreteMat);
  pileCap.position.y = 0.45;
  pileCap.castShadow = true;
  pileCap.receiveShadow = true;
  bridgeGroup.add(pileCap);

  const mainPier = new THREE.Mesh(new THREE.BoxGeometry(2.6, 8.6, 2.4), concreteMat);
  mainPier.position.y = 4.75;
  mainPier.castShadow = true;
  mainPier.receiveShadow = true;
  bridgeGroup.add(mainPier);

  const hammerCap = new THREE.Mesh(new THREE.BoxGeometry(4.4, 1.35, 3.8), darkConcreteMat);
  hammerCap.position.y = 9.45;
  hammerCap.castShadow = true;
  hammerCap.receiveShadow = true;
  bridgeGroup.add(hammerCap);

  // Glowing Golden Fulcrum Prism on Pier Cap (highlights seesaw balance point ONLY in S08!)
  const fulcrumPrism = new THREE.Mesh(
    new THREE.CylinderGeometry(0.02, 1.55, 1.45, 3),
    new THREE.MeshStandardMaterial({
      color: 0xffd426,
      emissive: 0xffb300,
      emissiveIntensity: 0.85,
      roughness: 0.25,
    })
  );
  fulcrumPrism.position.set(0, 9.55, 2.15);
  fulcrumPrism.rotation.y = Math.PI / 6;
  fulcrumPrism.visible = false;
  bridgeGroup.add(fulcrumPrism);

  // Cantilever Arm Assembly (tilts clearly in S08 seesaw demo!)
  const cantileverArm = new THREE.Group();
  cantileverArm.position.set(0, 11.2, 0);
  bridgeGroup.add(cantileverArm);

  const cutawayWalls: THREE.Object3D[] = [];
  const segW = 2.45;
  const centerSeg = buildBoxGirderSegment(3.4, 2.35, 5.2, concreteMat, darkConcreteMat, true);
  cantileverArm.add(centerSeg);

  interface SegRef {
    group: THREE.Group;
    side: -1 | 1;
    index: number;
    baseX: number;
    baseY: number;
  }
  const armSegments: SegRef[] = [];

  for (const side of [-1, 1] as const) {
    for (let k = 1; k <= 4; k++) {
      const taperH = Math.max(1.52, 2.35 - k * 0.14);
      const seg = buildBoxGirderSegment(segW - 0.06, taperH, 5.2, concreteMat, darkConcreteMat, true);
      const bx = side * (1.7 + (k - 0.5) * segW);
      const by = (2.35 - taperH) * 0.5;
      seg.position.set(bx, by, 0);
      cantileverArm.add(seg);
      armSegments.push({ group: seg, side, index: k, baseX: bx, baseY: by });
    }
  }
  cantileverArm.traverse((o) => {
    if (o.name === "cutaway_front_wall") cutawayWalls.push(o);
  });

  // Twin Symmetrical Outer Tip Segments (k = 5 on BOTH Left -X and Right +X — synchronously lowered in S06-S07!)
  const leftTipSeg = buildBoxGirderSegment(segW - 0.06, 1.55, 5.2, concreteMat, darkConcreteMat, false);
  const rightTipSeg = buildBoxGirderSegment(segW - 0.06, 1.55, 5.2, concreteMat, darkConcreteMat, false);
  const tipBaseX = 1.7 + 4.5 * segW; // 12.725
  leftTipSeg.position.set(-tipBaseX, 0.40, 0);
  rightTipSeg.position.set(tipBaseX, 0.40, 0);
  cantileverArm.add(leftTipSeg, rightTipSeg);

  // Seam Stress Warning Glow Plane (appears between right segments k=2 & k=3 when gap opens in S09!)
  const stressPlane = new THREE.Mesh(new THREE.BoxGeometry(0.32, 1.95, 5.1), warningMat);
  stressPlane.position.set(1.7 + 2.0 * segW + 0.18, 0.2, 0);
  stressPlane.visible = false;
  cantileverArm.add(stressPlane);

  // 12 Internal Post-Tensioning Steel Tendon Cables (smoothly thread/shoot through ducts in S10!)
  const tendonGroup = new THREE.Group();
  const tendonCables: THREE.Mesh[] = [];
  for (let i = 0; i < 12; i++) {
    const row = Math.floor(i / 4);
    const col = i % 4;
    const ty = 0.62 - row * 0.34;
    const tz = -1.05 + col * 0.70;
    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.055, 25.0, 10), tendonMat);
    cable.rotation.z = Math.PI / 2;
    cable.position.set(0, ty, tz);
    tendonGroup.add(cable);
    tendonCables.push(cable);
  }
  cantileverArm.add(tendonGroup);

  // Animated Glowing Tension Pulse Beads zipping along steel cables in S11-S12!
  const tensionPulses: THREE.Mesh[] = [];
  const pulseMat = new THREE.MeshStandardMaterial({
    color: 0xfff099,
    emissive: 0xffd426,
    emissiveIntensity: 1.5,
    roughness: 0.15,
  });
  for (let i = 0; i < 6; i++) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.11, 0.9, 10), pulseMat);
    p.rotation.z = Math.PI / 2;
    p.position.set(-8 + i * 3.2, 0.28 + (i % 2) * 0.34, 0.35);
    p.visible = false;
    cantileverArm.add(p);
    tensionPulses.push(p);
  }

  // Detailed Red Hydraulic Stressing Jack + Steel Anchor Plate + Pressure Gauge at Right Anchor (S11!)
  const jackGroup = new THREE.Group();
  jackGroup.position.set(11.35, 0.32, 0.45);
  const anchorPlate = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.35, 1.45), darkSteelMat);
  anchorPlate.position.set(-0.62, 0, 0);
  const jackBody = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 1.35, 16), jackMat);
  jackBody.rotation.z = Math.PI / 2;
  const jackCollar = new THREE.Mesh(new THREE.CylinderGeometry(0.36, 0.36, 0.24, 16), yellowSteelMat);
  jackCollar.rotation.z = Math.PI / 2;
  jackCollar.position.x = 0.55;
  const jackPiston = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.25, 14), darkSteelMat);
  jackPiston.rotation.z = Math.PI / 2;
  jackPiston.position.x = 0.72;
  const jackGauge = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.08, 14), yellowSteelMat);
  jackGauge.rotation.x = Math.PI / 2;
  jackGauge.position.set(0.1, 0.44, 0.15);
  jackGroup.add(anchorPlate, jackBody, jackCollar, jackPiston, jackGauge);
  cantileverArm.add(jackGroup);

  // Visual Callout Indicators: Empty-Air-Gap Rings (S02) + Gravity Weight Arrows (S04) + Pier Force Flow (S13)
  const noPillarRings: THREE.Mesh[] = [];
  for (let i = 0; i < 3; i++) {
    const r = new THREE.Mesh(new THREE.TorusGeometry(1.45, 0.06, 8, 24), warningMat);
    r.rotation.x = Math.PI / 2;
    r.position.set(10.8, 2.2 + i * 2.5, 0);
    r.visible = false;
    bridgeGroup.add(r);
    noPillarRings.push(r);
  }

  const gravityArrows: THREE.Group[] = [];
  for (const gx of [8.6, 11.4]) {
    const arr = createForceArrow(2.6, 0xff6e26);
    arr.position.set(gx, 8.2, 0.8);
    arr.visible = false;
    bridgeGroup.add(arr);
    gravityArrows.push(arr);
  }

  // Glowing Cyan Force-Transfer Rings (down pier) + Horizontal Deck Force Arrows (inward to pier) in S13!
  const forceRings: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.78, 0.09, 10, 28), forceGlowMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 8.2 - i * 2.1, 0);
    ring.visible = false;
    bridgeGroup.add(ring);
    forceRings.push(ring);
  }
  const deckForceArrows: THREE.Group[] = [];
  for (const side of [-1, 1] as const) {
    for (let k = 0; k < 2; k++) {
      const arr = createForceArrow(2.2, 0x26d9ff);
      arr.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2; // point inward toward X=0 pier!
      arr.position.set(side * (4.8 + k * 3.6), 11.2, 2.85);
      arr.visible = false;
      bridgeGroup.add(arr);
      deckForceArrows.push(arr);
    }
  }

  // Overhead Yellow Symmetrical Launching Gantry Truss Spanning BOTH Left & Right Tips (with Twin Winches!)
  const gantry = new THREE.Group();
  gantry.position.set(0, 13.9, 0);
  for (const sz of [-1.45, 1.45]) {
    const topChord = new THREE.Mesh(new THREE.BoxGeometry(28.5, 0.35, 0.35), yellowSteelMat);
    topChord.position.set(0, 1.45, sz);
    topChord.castShadow = true;
    const botChord = new THREE.Mesh(new THREE.BoxGeometry(28.5, 0.35, 0.35), yellowSteelMat);
    botChord.position.set(0, -0.35, sz);
    botChord.castShadow = true;
    gantry.add(topChord, botChord);

    for (let x = -13.5; x <= 13.5; x += 2.7) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.22, 1.8, 0.22), yellowSteelMat);
      post.position.set(x, 0.55, sz);
      gantry.add(post);
    }
  }
  for (const lx of [-5.8, 5.8]) {
    for (const sz of [-1.45, 1.45]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.38, 2.2, 0.38), darkSteelMat);
      leg.position.set(lx, -1.25, sz);
      gantry.add(leg);
    }
  }

  // Twin Red Gantry Hoist Winches (Left & Right tips for synchronized balanced cantilever lowering in S06-S07!)
  const leftWinch = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.85, 3.2), jackMat);
  leftWinch.position.set(-tipBaseX, 0.45, 0);
  const rightWinch = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.85, 3.2), jackMat);
  rightWinch.position.set(tipBaseX, 0.45, 0);
  gantry.add(leftWinch, rightWinch);

  const leftHoistCables: THREE.Mesh[] = [];
  const rightHoistCables: THREE.Mesh[] = [];
  for (const sz of [-1.2, 1.2]) {
    const lhc = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 8), darkSteelMat);
    lhc.position.set(-tipBaseX, -1.0, sz);
    gantry.add(lhc);
    leftHoistCables.push(lhc);

    const rhc = new THREE.Mesh(new THREE.CylinderGeometry(0.04, 0.04, 1.0, 8), darkSteelMat);
    rhc.position.set(tipBaseX, -1.0, sz);
    gantry.add(rhc);
    rightHoistCables.push(rhc);
  }
  bridgeGroup.add(gantry);
  root.add(bridgeGroup);

  // 4. LEAD EXPRESSIVE ENGINEER ON FOREGROUND SIDEWALK (Safe zone z=10.6 behind orange barrier!)
  const leadEngineer: ArticulatedPersonRig = createArticulatedPerson("engineer", {
    shirtColor: 0x2c4b6e,
  });
  leadEngineer.group.position.set(-4.8, 0, 10.6);
  leadEngineer.group.rotation.y = 0.35;
  snapToGround(leadEngineer.group, 0.08);
  root.add(leadEngineer.group);

  const qBubble = createReactionBubble("?");
  qBubble.position.set(0.45, 2.08, 0.1);
  leadEngineer.group.add(qBubble);
  const exBubble = createReactionBubble("!");
  exBubble.position.set(0.45, 2.08, 0.1);
  leadEngineer.group.add(exBubble);

  // 5. DECK SIGNAL ENGINEER STANDING ON BRIDGE TOP DECK (Guides symmetrical segment docking in S06-S07!)
  const deckWorker: ArticulatedPersonRig = createArticulatedPerson("worker", {
    shirtColor: 0x2e5b82,
  });
  deckWorker.group.position.set(2.4, 0, 1.15);
  deckWorker.group.rotation.y = 0.55;
  snapToGround(deckWorker.group, 12.38);
  bridgeGroup.add(deckWorker.group);

  // Single cinematic light rig (re-tinted smoothly between day & golden hour for crisp 2x faster shadows)
  let rig: ReturnType<typeof applyCinematicRig> | null = null;
  let lightsReady = false;
  const occluders: THREE.Object3D[] = [pierScaff];

  return {
    root,
    update: (frame, fps, camera, scene) => {
      const tSec = frame / fps;
      const shot = getV7ShotAt(frame);
      const localF = Math.max(0, frame - shot.start);
      const shotDur = Math.max(1, shot.end - shot.start);
      const u = Math.min(1, localF / shotDur);
      const su = smootherstep(u);

      if (!lightsReady) {
        rig = applyCinematicRig(scene, "day_outdoor", { shadowExtent: 36 });
        lightsReady = true;
      }
      const isGolden = shot.mood === "golden_hour";
      if (rig) {
        if (isGolden) {
          rig.keyLight.color.setHex(0xffae61);
          rig.keyLight.intensity = 3.15;
          rig.keyLight.position.set(-22, 15, 20);
          rig.hemiLight.color.setHex(0xffd7ad);
          rig.hemiLight.groundColor.setHex(0x503d32);
          rig.fillLight.color.setHex(0x80a2d1);
          rig.rimLight.color.setHex(0xffcf87);
          scene.background = new THREE.Color("#e29a68");
          scene.fog = new THREE.FogExp2(0xe6a87c, 0.0028);
        } else {
          rig.keyLight.color.setHex(0xfff4e0);
          rig.keyLight.intensity = 2.95;
          rig.keyLight.position.set(20, 30, 22);
          rig.hemiLight.color.setHex(0xe4f1ff);
          rig.hemiLight.groundColor.setHex(0x5d675b);
          rig.fillLight.color.setHex(0xa8d0f5);
          rig.rimLight.color.setHex(0xffe4bd);
          scene.background = new THREE.Color("#7bb8ec");
          scene.fog = new THREE.FogExp2(0xaed5f5, 0.0024);
        }
      }

      // 1. Update layered city traffic (cars + cargo trucks!) & site workers
      backdrop.update(tSec);

      // 2. Expressive Lead Engineer + Deck Signal Worker animations
      let engExpr: PersonExpression = "explaining";
      if (shot.id === "S04") engExpr = "curious";
      else if (shot.id === "S08" || shot.id === "S09") engExpr = "thinking";
      else if (shot.id === "S13") engExpr = "happy";
      animateExpressivePerson(leadEngineer, tSec, engExpr);
      qBubble.visible = shot.id === "S04";
      exBubble.visible = shot.id === "S13";
      animateWorkerAction(deckWorker, tSec, shot.id === "S06" || shot.id === "S07" ? "pointing_explaining" : "inspecting_clipboard", 0.9);

      // 3. SHOT-SYNCED MECHANICAL ANIMATIONS (1:1 WITH NARRATOR WORDS!)

      // A) Empty-Air-Gap Rings under overhang ONLY in S02 ("tanpa satu pun tiang di bawahnya!")
      for (let i = 0; i < noPillarRings.length; i++) {
        noPillarRings[i].visible = shot.id === "S02";
        if (shot.id === "S02") {
          const pulse = 1 + Math.sin(tSec * 6.5 + i * 1.1) * 0.14;
          noPillarRings[i].scale.setScalar(pulse);
        }
      }

      // B) Gravity Weight Arrows pulsing downward ONLY in S04 ("Kok bisa beton seberat itu nggak langsung patah?")
      for (let i = 0; i < gravityArrows.length; i++) {
        gravityArrows[i].visible = shot.id === "S04";
        if (shot.id === "S04") {
          gravityArrows[i].position.y = 8.4 - ((tSec * 2.2 + i * 0.35) % 1.0) * 1.6;
        }
      }

      // C) Twin Symmetrical Segment Lowering in S06-S07 ("memasang segmen beton secara seimbang di sisi kiri dan kanan pilar")
      let leftDrop = 0;
      let rightDrop = 0;
      if (shot.id === "S06") {
        // Both Left AND Right segments visibly descend synchronously from suspended height into place!
        const drop = (1 - su) * 3.4;
        leftDrop = drop;
        rightDrop = drop;
      } else if (shot.id === "S07") {
        // Final precision seating onto both ends simultaneously
        const drop = (1 - su) * 0.85;
        leftDrop = drop;
        rightDrop = drop;
      }
      leftTipSeg.position.y = 0.40 + leftDrop;
      rightTipSeg.position.y = 0.40 + rightDrop;

      // Keep gantry drop cables connected cleanly between winches and tip segments!
      const updateCableSpan = (cables: THREE.Mesh[], segOffsetY: number) => {
        const cableLen = Math.max(0.8, 2.35 - segOffsetY * 0.55);
        for (const c of cables) {
          c.scale.y = cableLen;
          c.position.y = 0.25 - cableLen * 0.5;
        }
      };
      updateCableSpan(leftHoistCables, leftDrop);
      updateCableSpan(rightHoistCables, rightDrop);

      // D) Seesaw Balance Physics Demo ONLY in S08 ("persis seperti jungkat-jungkit yang dijaga tetap rata")
      fulcrumPrism.visible = shot.id === "S08";
      if (shot.id === "S08") {
        // Damped seesaw oscillation that visibly settles perfectly level (0 rad) at end of S08!
        const damp = Math.max(0, 1 - u * 0.92);
        cantileverArm.rotation.z = Math.sin(u * Math.PI * 2.5) * 0.068 * damp;
      } else {
        cantileverArm.rotation.z = 0;
      }

      // E) Segment Gap Separation (S09) -> Post-Tensioning Clamping Shut (S12a-S12b: "terjepit menyatu bagaikan satu tulang baja")!
      let segGap = 0;
      if (shot.id === "S09") {
        // Visibly open a dramatic 0.42m separation gap at the joints!
        segGap = su * 0.42;
      } else if (shot.id === "S10" || shot.id === "S11") {
        segGap = 0.42;
      } else if (shot.id === "S12a") {
        // Physically SQUEEZE all concrete segments tightly shut from 0.42m -> 0.0m!
        segGap = (1 - su) * 0.42;
      } else if (shot.id === "S12b") {
        segGap = 0;
      }
      for (const s of armSegments) {
        const extra = s.index >= 2 ? s.side * segGap * (s.index - 1) * 0.55 : 0;
        s.group.position.x = s.baseX + extra;
      }
      leftTipSeg.position.x = -tipBaseX - segGap * 1.9;
      rightTipSeg.position.x = tipBaseX + segGap * 1.9;
      stressPlane.visible = shot.id === "S09";
      if (shot.id === "S09") {
        warningMat.opacity = 0.45 + Math.abs(Math.sin(tSec * 9.0)) * 0.45;
      }

      // F) Animated Cutaway Wall + Threading Golden Steel Tendons (S10: "Di dalam rongga betonnya, puluhan kabel baja raksasa...")
      const isCutaway = ["S10", "S11", "S12a", "S12b"].includes(shot.id);
      for (const w of cutawayWalls) {
        if (shot.id === "S10") {
          // Smoothly slide cutaway front wall open during first 35% of S10!
          const slide = smootherstep(Math.min(1, u / 0.35));
          w.visible = slide < 0.98;
          w.position.y = -slide * 2.2;
        } else if (isCutaway) {
          w.visible = false;
          w.position.y = 0;
        } else {
          w.visible = true;
          w.position.y = 0;
        }
      }

      // Thread golden steel tendons smoothly left->right during S10!
      const tendonLenRatio = shot.id === "S10" ? 0.06 + su * 0.94 : 1.0;
      for (const tc of tendonCables) {
        tc.scale.y = tendonLenRatio; // Cylinder height is along local Y (rotated to world X)
        tc.position.x = -12.5 * (1 - tendonLenRatio);
      }
      tendonMat.emissiveIntensity = isCutaway ? 0.85 + Math.sin(tSec * 10) * 0.35 : 0.2;

      // G) Red Hydraulic Stressing Jack Piston + Racing Golden Tension Pulses (S11-S12b)
      jackPiston.position.x =
        shot.id === "S11"
          ? 0.55 + su * 0.78
          : shot.id === "S12a" || shot.id === "S12b"
            ? 1.33
            : 0.55;
      for (let i = 0; i < tensionPulses.length; i++) {
        const showPulse = shot.id === "S11" || shot.id === "S12a" || shot.id === "S12b";
        tensionPulses[i].visible = showPulse;
        if (showPulse) {
          const cyc = ((tSec * 2.4 + i * 0.18) % 1.0);
          tensionPulses[i].position.x = -11.5 + cyc * 22.0;
        }
      }

      // H) Force-Transfer Rings & Deck Arrows Flowing Down Into Main Pier (S13: "mengunci beban berat ke pilar utama")
      for (let i = 0; i < forceRings.length; i++) {
        forceRings[i].visible = shot.id === "S13";
        if (shot.id === "S13") {
          const cyc = ((tSec * 1.8 + i * 0.25) % 1.0);
          forceRings[i].position.y = 8.9 - cyc * 7.9;
          forceRings[i].scale.setScalar(0.95 + Math.sin(cyc * Math.PI) * 0.14);
        }
      }
      for (let i = 0; i < deckForceArrows.length; i++) {
        deckForceArrows[i].visible = shot.id === "S13";
        if (shot.id === "S13") {
          const side = i < 2 ? -1 : 1;
          const cyc = ((tSec * 2.0 + (i % 2) * 0.5) % 1.0);
          deckForceArrows[i].position.x = side * (11.0 - cyc * 8.5);
        }
      }

      // I) SHOWSTOPPER TOWER CRANE ANIMATION!
      // Idle gentle crane activity throughout background, then FULL HERO LIFT OFF FLATBED TRUCK in S14!
      if (shot.id === "S14") {
        // S14 ("sehingga setiap kali crane mengangkat segmen baru..."):
        // Hook hoists massive precast concrete segment UP from flatbed truck bed (hookDrop 16.4 -> 6.8)
        // AND smoothly slews the jib from over truck (3.14 rad) toward bridge right overhang (3.62 rad)!
        towerCrane.setPose({
          slewRad: Math.PI + su * 0.48,
          trolleyX: 7.8 + su * 3.0,
          hookDrop: 16.4 - su * 9.6,
        });
      } else {
        // Alive ambient construction site motion in background on S01-S13 (segment waiting near flatbed/mid-lift)
        towerCrane.setPose({
          slewRad: Math.PI + 0.12 + Math.sin(tSec * 0.35) * 0.08,
          trolleyX: 8.2,
          hookDrop: 15.6 - Math.sin(tSec * 0.6) * 0.6,
        });
      }

      // 4. VARIED SMOOTHERSTEP CINEMATIC CAMERA CHOREOGRAPHY (1:1 SYNCED TO SPOKEN WORDS!)
      const poseMap: Record<string, { from: CameraPose; to: CameraPose; impactAt?: number }> = {
        S01: {
          // Frame 0 Hook: Breathtaking low-angle view of suspended flyover + crane + traffic + skyline
          from: { pos: [17.5, 5.2, 23.5], look: [1.5, 9.6, 0], fov: 40 },
          to: { pos: [14.2, 5.8, 21.2], look: [3.5, 10.2, 0], fov: 39 },
          impactAt: 3,
        },
        S02: {
          // Sweeps directly UNDER the hanging concrete tip showing empty air gap with zero pillars below!
          from: { pos: [15.5, 3.4, 15.5], look: [9.8, 7.6, 0], fov: 40 },
          to: { pos: [9.8, 2.8, 13.8], look: [10.8, 7.4, 0], fov: 39 },
        },
        S03a: {
          // Low street-level highway shot showing detailed heavy cargo trucks & sedans passing under bridge!
          from: { pos: [-14.5, 3.2, 16.8], look: [0.5, 4.8, -1.0], fov: 39 },
          to: { pos: [-9.5, 3.6, 15.6], look: [2.5, 5.2, -1.0], fov: 38 },
        },
        S03b: {
          // Dynamic low reverse angle emphasizing traffic passing directly under unsupported overhanging bridge deck!
          from: { pos: [14.5, 2.8, 15.2], look: [-1.5, 5.5, -1.5], fov: 39 },
          to: { pos: [10.2, 3.4, 14.4], look: [-0.5, 6.2, -1.0], fov: 38 },
        },
        S04: {
          // Engineer on sidewalk looking up with "?" bubble cleanly in frame + overhanging bridge & weight arrows above!
          from: { pos: [-7.2, 2.2, 17.8], look: [-3.2, 3.4, 7.5], fov: 39 },
          to: { pos: [-6.4, 2.5, 17.2], look: [-1.5, 4.6, 5.5], fov: 40 },
        },
        S05: {
          // Grand wide establishing shot showcasing entire layered city, pier, gantry & tower crane!
          from: { pos: [-16.5, 14.2, 33.5], look: [2.5, 9.8, -1.5], fov: 41 },
          to: { pos: [-9.5, 13.4, 31.5], look: [3.0, 10.0, -1.5], fov: 40 },
        },
        S06: {
          // Symmetrical front wide showing BOTH left & right concrete segments descending simultaneously!
          from: { pos: [-1.8, 12.2, 36.5], look: [0.0, 11.2, 0], fov: 41 },
          to: { pos: [1.8, 12.5, 34.5], look: [0.0, 11.4, 0], fov: 40 },
        },
        S07: {
          // Medium action view showing deck engineer signaling while segments align symmetrically!
          from: { pos: [8.8, 14.4, 15.2], look: [2.8, 12.6, 0.5], fov: 38 },
          to: { pos: [6.4, 13.8, 13.4], look: [3.2, 12.4, 0.5], fov: 37 },
        },
        S08: {
          // Golden hour symmetrical seesaw balance demo over glowing golden fulcrum on pier cap!
          from: { pos: [4.5, 11.2, 33.5], look: [0.0, 10.5, 0], fov: 40 },
          to: { pos: [-2.0, 11.6, 31.5], look: [0.0, 10.6, 0], fov: 39 },
        },
        S09: {
          // Close-up on concrete segment seam visibly separating with red-orange stress warning!
          from: { pos: [8.6, 11.6, 12.0], look: [6.8, 11.2, 0], fov: 36 },
          to: { pos: [7.2, 11.4, 9.4], look: [6.8, 11.2, 0], fov: 35 },
          impactAt: 16,
        },
        S10: {
          // Animated cutaway opening + tracking laterally as 12 golden steel tendons shoot through hollow ducts!
          from: { pos: [-3.5, 11.4, 11.2], look: [-1.0, 11.2, 0], fov: 36 },
          to: { pos: [5.5, 11.4, 9.6], look: [3.8, 11.2, 0], fov: 35 },
        },
        S11: {
          // Golden-hour close-up of Red Hydraulic Jack pulling golden steel tendons taut!
          from: { pos: [15.4, 11.8, 8.8], look: [11.3, 11.4, 0.2], fov: 35 },
          to: { pos: [13.8, 11.5, 7.0], look: [11.4, 11.4, 0.2], fov: 34 },
          impactAt: 22,
        },
        S12a: {
          // Medium close-up as ALL separated concrete segments physically clamp shut around glowing golden tendons!
          from: { pos: [8.4, 11.5, 11.8], look: [5.5, 11.2, 0], fov: 36 },
          to: { pos: [5.2, 11.6, 14.5], look: [3.2, 11.2, 0], fov: 37 },
          impactAt: 44,
        },
        S12b: {
          // Wide pull-back reveal of the completely locked monolithic beam glowing like one steel spine!
          from: { pos: [4.2, 11.8, 18.0], look: [1.5, 11.2, 0], fov: 38 },
          to: { pos: [-1.5, 12.2, 26.5], look: [0.0, 11.2, 0], fov: 39 },
        },
        S13: {
          // Golden-hour heroic low-angle upward shot cleanly framing cyan force rings down pier (clear of foreground lamppost!)
          from: { pos: [7.6, 3.2, 14.8], look: [0.0, 7.4, 0], fov: 39 },
          to: { pos: [4.8, 4.8, 13.4], look: [0.0, 6.4, 0], fov: 38 },
        },
        S14: {
          // SHOWSTOPPER CRANE HOIST: Wide enough to show Tower Crane mast + jib + trolley + cables + spreader + concrete block rising off Flatbed Truck,
          // then sweeps smoothly back into S01's exact low-angle overhang pose for a seamless loop!
          from: { pos: [24.8, 10.2, 22.5], look: [14.2, 10.6, -6.5], fov: 42 },
          to: { pos: [17.5, 5.2, 23.5], look: [1.5, 9.6, 0], fov: 40 },
        },
      };

      const cfg = poseMap[shot.id];
      if (cfg) {
        interpolateCameraPose(camera, cfg.from, cfg.to, u, {
          impactFrame: cfg.impactAt !== undefined ? localF - cfg.impactAt : undefined,
          impactStrength: 0.10,
          minCameraY: 1.4,
        });
        if (!isCutaway) {
          applyCameraSightlineGuard(camera, cfg.to.look, occluders, 0.9, 2.0);
        }
      } else {
        frameHeroSafe9x16(camera, [0, 9, 0], { width: 18, height: 14, depth: 8 }, {
          progress: u,
          occluders,
        });
      }
    },
  };
}
