import * as THREE from "three";
import { DocWorldAdapter } from "../shared/doc3d/StageDoc3D";
import {
  applyCinematicRig,
  CameraPose,
  createPbrMaterial,
  interpolateCameraPose,
  LightingMood,
  smootherstep,
} from "../shared/doc3d/cinematicRealism";
import {
  animateExpressivePerson,
  ArticulatedPersonRig,
  createArticulatedPerson,
  createLayeredEngineeringBackdrop,
  createReactionBubble,
  PersonExpression,
  snapToGround,
} from "../shared/doc3d/realWorldAssets";
import { MANDOR_MOUTH_ENV, WARGA_MOUTH_ENV } from "./lipSync";

export interface RailShotSpec {
  id: string;
  name: string;
  start: number;
  end: number;
  mood: LightingMood;
  cameraType: "wide" | "medium" | "closeup" | "low_angle";
  onScreenLabel: string;
}

export const EP_RAIL_TOTAL_FRAMES = 1288;

export const EP_RAIL_SHOTS: RailShotSpec[] = [
  { id: "S01", name: "Aerial Overview Kereta & Perlintasan", start: 0, end: 84, mood: "day_outdoor", cameraType: "wide", onScreenLabel: "KENAPA REL PAKAI BATU KERIKIL?!" },
  { id: "S02", name: "Zoom-In Ke Rel & Batu Kerikil", start: 84, end: 160, mood: "day_outdoor", cameraType: "low_angle", onScreenLabel: "DITIMBUN JUTAAN BATU!" },
  { id: "S03a", name: "Dialog Warga Cewek Bertanya", start: 160, end: 232, mood: "day_outdoor", cameraType: "medium", onScreenLabel: "WARGA: KOK NGGAK DICOR?!" },
  { id: "S03b", name: "Two-Shot Dialog Warga & Mandor", start: 232, end: 308, mood: "day_outdoor", cameraType: "medium", onScreenLabel: "BIAR RATA KAYAK JALAN?" },
  { id: "S04a", name: "Dialog Pak Mandor Menjawab", start: 308, end: 388, mood: "day_outdoor", cameraType: "medium", onScreenLabel: "MANDOR: BAHAYA KALAU DICOR!" },
  { id: "S04b", name: "Rel Beton Retak & Melengkung", start: 388, end: 470, mood: "day_outdoor", cameraType: "closeup", onScreenLabel: "RETAK & MELENGKUNG!" },
  { id: "S05", name: "Batu Tajam Saling Mengunci", start: 470, end: 550, mood: "day_outdoor", cameraType: "closeup", onScreenLabel: "BATU TAJAM SALING MENGUNCI" },
  { id: "S06a", name: "Kerikil Bulat Licin Bergeser", start: 550, end: 624, mood: "day_outdoor", cameraType: "closeup", onScreenLabel: "KERIKIL BULAT MUDAH GESER" },
  { id: "S06b", name: "Batu Balas Tetap Kokoh", start: 624, end: 698, mood: "day_outdoor", cameraType: "medium", onScreenLabel: "BATU BALAS TETAP KOKOH" },
  { id: "S07a", name: "Roda Kereta Ratusan Ton", start: 698, end: 776, mood: "day_outdoor", cameraType: "low_angle", onScreenLabel: "BEBAN RATUSAN TON" },
  { id: "S07b", name: "Gelombang Getaran Diserap", start: 776, end: 858, mood: "day_outdoor", cameraType: "closeup", onScreenLabel: "SERAP GETARAN DAHSYAT" },
  { id: "S08a", name: "Tahan Pemuaian Panas", start: 858, end: 946, mood: "golden_hour", cameraType: "medium", onScreenLabel: "TAHAN PEMUAIAN PANAS" },
  { id: "S08b", name: "Beton Kaku Retak Memuai", start: 946, end: 1031, mood: "golden_hour", cameraType: "closeup", onScreenLabel: "BETON KAKU MUDAH RETAK" },
  { id: "S09a", name: "Air Hujan Mengalir Cepat", start: 1031, end: 1100, mood: "day_outdoor", cameraType: "medium", onScreenLabel: "ALIRKAN AIR HUJAN CEPAT" },
  { id: "S09b", name: "Bantalan Bebas Genangan", start: 1100, end: 1168, mood: "day_outdoor", cameraType: "closeup", onScreenLabel: "BANTALAN BEBAS GENANGAN" },
  { id: "S10a", name: "Warga & Mandor Puas", start: 1168, end: 1228, mood: "golden_hour", cameraType: "medium", onScreenLabel: "RAHASIA BATU BALAS!" },
  { id: "S10b", name: "Loop Aerial Kereta Melintas", start: 1228, end: 1288, mood: "day_outdoor", cameraType: "wide", onScreenLabel: "KENAPA REL PAKAI BATU?" },
];

export function getRailShotAt(frame: number): RailShotSpec {
  return EP_RAIL_SHOTS.find((s) => frame >= s.start && frame < s.end) ?? EP_RAIL_SHOTS[EP_RAIL_SHOTS.length - 1];
}

/** Deterministic PRNG for realistic scattered angular ballast stones (zero Math.random jitter across renders!). */
function seeded(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

/** Builds a sleek 3-car Indonesian Express Train (blue-white-orange modern livery) with spinning steel wheels! */
function buildExpressTrain(): { group: THREE.Group; wheels: THREE.Mesh[] } {
  const group = new THREE.Group();
  const wheels: THREE.Mesh[] = [];

  const bodyWhite = new THREE.MeshStandardMaterial({ color: 0xf0f4f8, roughness: 0.34, metalness: 0.18 });
  const kaiBlue = new THREE.MeshStandardMaterial({ color: 0x1e4e8c, roughness: 0.36, metalness: 0.28 });
  const kaiOrange = new THREE.MeshStandardMaterial({ color: 0xf2741f, roughness: 0.38, metalness: 0.22 });
  const roofGrey = createPbrMaterial("brushed_steel", { color: 0x626c78, roughness: 0.55, metalness: 0.5 });
  const darkSteel = createPbrMaterial("brushed_steel", { color: 0x2a313a, roughness: 0.42, metalness: 0.82 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x1c344d, roughness: 0.12, metalness: 0.72 });
  const headLightMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff2c6, emissiveIntensity: 1.8 });
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.20, 16);
  wheelGeo.rotateX(Math.PI / 2);

  const buildBogie = (cx: number) => {
    const bogie = new THREE.Group();
    bogie.position.set(cx, 0.46, 0);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.26, 1.55), darkSteel);
    bogie.add(frame);
    for (const wx of [-0.72, 0.72]) {
      const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 1.72, 8), darkSteel);
      axle.rotation.x = Math.PI / 2;
      axle.position.set(wx, -0.04, 0);
      bogie.add(axle);
      for (const wz of [-0.78, 0.78]) {
        const w = new THREE.Mesh(wheelGeo, darkSteel);
        w.position.set(wx, -0.04, wz);
        w.castShadow = true;
        bogie.add(w);
        wheels.push(w);
      }
    }
    return bogie;
  };

  // Lead Locomotive + 2 Passenger Coaches (facing +X)
  const carOffsets = [0, -13.2, -26.4];
  carOffsets.forEach((ox, idx) => {
    const car = new THREE.Group();
    car.position.x = ox;
    const isLead = idx === 0;
    const len = isLead ? 12.2 : 12.4;

    const hull = new THREE.Mesh(new THREE.BoxGeometry(len, 2.75, 2.55), bodyWhite);
    hull.position.set(0, 2.25, 0);
    hull.castShadow = true;
    hull.receiveShadow = true;
    car.add(hull);

    // Signature Blue + Orange side stripes
    const blueBand = new THREE.Mesh(new THREE.BoxGeometry(len + 0.04, 0.62, 2.59), kaiBlue);
    blueBand.position.set(0, 1.25, 0);
    const orangeBand = new THREE.Mesh(new THREE.BoxGeometry(len + 0.05, 0.24, 2.60), kaiOrange);
    orangeBand.position.set(0, 1.68, 0);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(len - 0.3, 0.32, 2.32), roofGrey);
    roof.position.set(0, 3.74, 0);
    car.add(blueBand, orangeBand, roof);

    // Side passenger window strip
    const winStrip = new THREE.Mesh(new THREE.BoxGeometry(len - 1.6, 0.85, 2.60), glassMat);
    winStrip.position.set(isLead ? -0.3 : 0, 2.65, 0);
    car.add(winStrip);

    // Aerodynamic nose + LED headlights on Lead Locomotive
    if (isLead) {
      const nose = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.35, 2.42), kaiBlue);
      nose.position.set(len / 2 + 0.55, 2.02, 0);
      nose.rotation.z = -0.18;
      nose.castShadow = true;
      const cabGlass = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.95, 2.15), glassMat);
      cabGlass.position.set(len / 2 + 0.85, 2.75, 0);
      cabGlass.rotation.z = -0.25;
      car.add(nose, cabGlass);
      for (const lz of [-0.68, 0.68]) {
        const hl = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.24, 0.34), headLightMat);
        hl.position.set(len / 2 + 1.32, 1.38, lz);
        car.add(hl);
      }
      // Roof pantograph
      const panto = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.55, 1.2), darkSteel);
      panto.position.set(-2.2, 4.15, 0);
      car.add(panto);
    }

    car.add(buildBogie(-3.8), buildBogie(3.8));
    group.add(car);
  });

  return { group, wheels };
}

/** Builds a red-white striped railway crossing gate + signal crossbuck! */
function createCrossingGate(): THREE.Group {
  const g = new THREE.Group();
  const darkSteel = createPbrMaterial("brushed_steel", { color: 0x353c45, roughness: 0.45, metalness: 0.72 });
  const redMat = new THREE.MeshStandardMaterial({ color: 0xd93829, roughness: 0.42 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f8, roughness: 0.48 });
  const lampRed = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff2218, emissiveIntensity: 1.6 });

  const post = new THREE.Mesh(new THREE.CylinderGeometry(0.10, 0.14, 3.6, 10), darkSteel);
  post.position.y = 1.8;
  post.castShadow = true;
  g.add(post);

  for (const ang of [0.65, -0.65]) {
    const xb = new THREE.Mesh(new THREE.BoxGeometry(0.10, 1.35, 0.22), whiteMat);
    xb.position.set(0, 3.0, 0.14);
    xb.rotation.x = ang;
    g.add(xb);
  }
  for (const lz of [-0.28, 0.28]) {
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(0.14, 0.14, 0.12, 12), lampRed);
    lamp.rotation.z = Math.PI / 2;
    lamp.position.set(0.12, 2.35, lz);
    g.add(lamp);
  }
  // Striped horizontal gate arm
  for (let i = 0; i < 6; i++) {
    const seg = new THREE.Mesh(new THREE.BoxGeometry(0.75, 0.12, 0.08), i % 2 === 0 ? redMat : whiteMat);
    seg.position.set(0.45 + i * 0.75, 1.15, 0);
    seg.castShadow = true;
    g.add(seg);
  }
  snapToGround(g, 0.08);
  return g;
}

export function createRailwayBallastWorld(): DocWorldAdapter {
  const root = new THREE.Group();
  root.name = "ep_v7_railway_ballast_world";

  // 1. V7 Layered Real-World City Backdrop (Sky, Hills, Skyline Buildings, Asphalt Road, Cars + Cargo Trucks, Trees!)
  const backdrop = createLayeredEngineeringBackdrop({
    mood: "day_outdoor",
    includeScaffolding: false,
    includeWorkers: false,
    streetZOffset: 0,
  });
  root.add(backdrop.group);

  // Materials
  const ballastBaseMat = createPbrMaterial("cast_concrete", { color: 0x6f757c, roughness: 0.94, repeat: [18, 2] });
  const stoneLightMat = new THREE.MeshStandardMaterial({ color: 0x8a9199, roughness: 0.90, metalness: 0.05 });
  const stoneDarkMat = new THREE.MeshStandardMaterial({ color: 0x5c636b, roughness: 0.92, metalness: 0.05 });
  const riverPebbleMat = new THREE.MeshStandardMaterial({ color: 0xb9a88f, roughness: 0.28, metalness: 0.08 });
  const sleeperMat = createPbrMaterial("cast_concrete", { color: 0xc9c6be, roughness: 0.85, repeat: [2, 1] });
  const railSteelMat = createPbrMaterial("brushed_steel", { color: 0x8f99a6, roughness: 0.30, metalness: 0.86 });
  const yellowFenceMat = new THREE.MeshStandardMaterial({ color: 0xebb026, roughness: 0.45, metalness: 0.25 });
  const darkSteel = createPbrMaterial("brushed_steel", { color: 0x2f3640, roughness: 0.45, metalness: 0.78 });

  // 2. MAIN RAILWAY CORRIDOR ALONG CENTRAL MEDIAN (z = 0, x ∈ [-75, +75], completely clear of traffic at z = ±4.2!)
  const railwayGroup = new THREE.Group();

  // Raised crushed-ballast trapezoid embankment (y = 0.08..0.88)
  const ballastCore = new THREE.Mesh(new THREE.BoxGeometry(150, 0.74, 3.0), ballastBaseMat);
  ballastCore.position.set(0, 0.45, 0);
  ballastCore.receiveShadow = true;
  ballastCore.castShadow = true;
  railwayGroup.add(ballastCore);

  // 220 Faceted Angular Crushed Ballast Stones scattered realistically across embankment (hero zone x ∈ [-22, +22])!
  const sharpGeo = new THREE.DodecahedronGeometry(0.18, 0);
  for (let i = 0; i < 220; i++) {
    const sx = -24 + seeded(i * 3 + 1) * 48;
    const sz = -1.45 + seeded(i * 3 + 2) * 2.9;
    const sy = 0.78 + seeded(i * 3 + 3) * 0.14;
    const rock = new THREE.Mesh(sharpGeo, i % 2 === 0 ? stoneLightMat : stoneDarkMat);
    rock.position.set(sx, sy, sz);
    rock.scale.set(0.8 + seeded(i + 11) * 0.9, 0.55 + seeded(i + 17) * 0.55, 0.8 + seeded(i + 23) * 0.9);
    rock.rotation.set(seeded(i + 5) * 3, seeded(i + 7) * 3, seeded(i + 9) * 3);
    rock.castShadow = true;
    rock.receiveShadow = true;
    railwayGroup.add(rock);
  }

  // Concrete Sleepers (bantalan beton) along the full railway track
  for (let x = -66; x <= 66; x += 1.45) {
    const sleeper = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.24, 2.35), sleeperMat);
    sleeper.position.set(x, 0.92, 0);
    sleeper.castShadow = true;
    sleeper.receiveShadow = true;
    railwayGroup.add(sleeper);
  }

  // Twin Continuous Steel Rails (z = ±0.78, y = 1.12)
  for (const rz of [-0.78, 0.78]) {
    const rail = new THREE.Mesh(new THREE.BoxGeometry(150, 0.18, 0.13), railSteelMat);
    rail.position.set(0, 1.12, rz);
    rail.castShadow = true;
    railwayGroup.add(rail);
  }

  // Crossing Gates + Railway Shelter framing the city crossing
  const gate1 = createCrossingGate();
  gate1.position.set(-7.5, 0, 2.2);
  gate1.rotation.y = 0.12;
  const gate2 = createCrossingGate();
  gate2.position.set(8.2, 0, -2.2);
  gate2.rotation.y = Math.PI;
  railwayGroup.add(gate1, gate2);

  // Safe Yellow Pedestrian Fence separating sidewalk characters (z=9.6) from road & railway!
  for (let fx = -7.5; fx <= 4.5; fx += 2.0) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 1.15, 8), darkSteel);
    post.position.set(fx, 0.65, 8.6);
    post.castShadow = true;
    railwayGroup.add(post);
  }
  const topFenceRail = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.10, 0.08), yellowFenceMat);
  topFenceRail.position.set(-1.5, 1.15, 8.6);
  const midFenceRail = new THREE.Mesh(new THREE.BoxGeometry(12.2, 0.08, 0.06), yellowFenceMat);
  midFenceRail.position.set(-1.5, 0.68, 8.6);
  railwayGroup.add(topFenceRail, midFenceRail);

  root.add(railwayGroup);

  // 3. SLEEK 3D EXPRESS TRAIN RUNNING ALONG THE STEEL RAILS (y = 1.21 = flush on rail top!)
  const expressTrain = buildExpressTrain();
  expressTrain.group.position.set(-6, 1.21, 0);
  root.add(expressTrain.group);

  // 4. DIALOGUE CHARACTERS ON SAFE FOREGROUND SIDEWALK (Real Audio Lip-Sync, natural 1.35m spacing for 9:16 two-shots!)
  // A) Warga Cewek (voice = Aoede) using citizen's built-in sculpted hair + matching back ponytail!
  const wargaRig: ArticulatedPersonRig = createArticulatedPerson("citizen", { shirtColor: 0xe66a65 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x22262e, roughness: 0.72 });
  const ponytail = new THREE.Mesh(new THREE.SphereGeometry(0.115, 12, 10), hairMat);
  ponytail.scale.set(0.85, 1.35, 0.95);
  ponytail.position.set(0, 0.14, -0.22);
  wargaRig.head.add(ponytail);
  wargaRig.group.position.set(-2.45, 0, 9.9);
  wargaRig.group.rotation.y = 0.42;
  snapToGround(wargaRig.group, 0.08);
  root.add(wargaRig.group);

  const wargaQBubble = createReactionBubble("?");
  wargaQBubble.position.set(0.42, 1.76, 0.08);
  wargaRig.group.add(wargaQBubble);
  const wargaExBubble = createReactionBubble("!");
  wargaExBubble.position.set(0.42, 1.76, 0.08);
  wargaRig.group.add(wargaExBubble);

  // B) Pak Mandor Rel (voice = Charon) with yellow helmet, orange vest & inspection clipboard
  const mandorRig: ArticulatedPersonRig = createArticulatedPerson("worker", { shirtColor: 0x284b70 });
  const clipboard = new THREE.Mesh(
    new THREE.BoxGeometry(0.32, 0.42, 0.04),
    new THREE.MeshStandardMaterial({ color: 0xf0c14b, roughness: 0.5 })
  );
  clipboard.position.set(0.0, -0.35, 0.22);
  clipboard.rotation.x = -0.65;
  mandorRig.leftArm.add(clipboard);
  mandorRig.group.position.set(-1.10, 0, 9.8);
  mandorRig.group.rotation.y = -0.45;
  snapToGround(mandorRig.group, 0.08);
  root.add(mandorRig.group);

  const mandorExBubble = createReactionBubble("!", 0xff6b26);
  mandorExBubble.position.set(-0.36, 1.92, 0.08);
  mandorRig.group.add(mandorExBubble);

  // 5. DEDICATED MECHANICAL CUTAWAY LABS (1:1 WITH NARRATION!)

  // LAB A (S04b & S08b): Rigid Solid Concrete Slab Track that visibly CRACKS & BUCKLES under heat/load!
  const concreteFailGroup = new THREE.Group();
  concreteFailGroup.position.set(16.0, 0.08, 0);
  const rigidSlab = new THREE.Mesh(new THREE.BoxGeometry(9.0, 0.92, 3.2), sleeperMat);
  rigidSlab.position.y = 0.46;
  rigidSlab.castShadow = true;
  rigidSlab.receiveShadow = true;
  concreteFailGroup.add(rigidSlab);

  const crackMat = new THREE.MeshStandardMaterial({
    color: 0xff331f,
    emissive: 0xff2614,
    emissiveIntensity: 1.4,
    roughness: 0.2,
  });
  const crackPlanes: THREE.Mesh[] = [];
  for (let i = 0; i < 4; i++) {
    const cp = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.96, 3.26), crackMat);
    cp.position.set(-2.4 + i * 1.6, 0.47, 0);
    cp.rotation.y = (i % 2 === 0 ? 1 : -1) * 0.24;
    concreteFailGroup.add(cp);
    crackPlanes.push(cp);
  }
  // Segmented buckled rail pieces that bend dramatically into an S-curve during S04b & S08b!
  const buckledRailSegs: Array<{ mesh: THREE.Mesh; baseZ: number; idx: number }> = [];
  for (const rz of [-0.78, 0.78]) {
    for (let k = 0; k < 10; k++) {
      const seg = new THREE.Mesh(new THREE.BoxGeometry(0.88, 0.20, 0.15), railSteelMat);
      seg.position.set(-4.0 + k * 0.88, 1.04, rz);
      concreteFailGroup.add(seg);
      buckledRailSegs.push({ mesh: seg, baseZ: rz, idx: k });
    }
  }
  concreteFailGroup.visible = false;
  root.add(concreteFailGroup);

  // LAB B (S05, S06a, S06b): Macro Sharp Interlocking Ballast vs Smooth Round Slipping Pebbles!
  const ballastLabGroup = new THREE.Group();
  ballastLabGroup.position.set(6.0, 0.95, 0);

  // Macro sharp angular interlocked cluster (S05 & S06b)
  const sharpCluster = new THREE.Group();
  const sharpMacroGeo = new THREE.DodecahedronGeometry(0.36, 0);
  for (let i = 0; i < 24; i++) {
    const col = i % 6;
    const row = Math.floor(i / 6);
    const st = new THREE.Mesh(sharpMacroGeo, i % 2 === 0 ? stoneLightMat : stoneDarkMat);
    st.position.set(-1.35 + col * 0.54, 0.15 + (row % 2) * 0.34, -0.75 + Math.floor(row / 2) * 0.75);
    st.rotation.set(i * 0.7, i * 1.1, i * 0.5);
    st.scale.set(1.05, 0.78, 1.0);
    st.castShadow = true;
    sharpCluster.add(st);
  }
  // Golden interlocking glow lines between sharp stone edges (S05)
  const lockGlowMat = new THREE.MeshStandardMaterial({ color: 0xffd426, emissive: 0xffb800, emissiveIntensity: 1.2 });
  const lockRing = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.055, 8, 28), lockGlowMat);
  lockRing.rotation.x = Math.PI / 2;
  lockRing.position.set(0, 0.52, 0);
  sharpCluster.add(lockRing);

  const stableSleeper = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 2.2), sleeperMat);
  stableSleeper.position.set(0, 0.85, 0);
  sharpCluster.add(stableSleeper);
  ballastLabGroup.add(sharpCluster);

  // Macro smooth round river pebbles that VISIBLY SLIDE & ROLL OUTWARD (S06a)!
  const roundCluster = new THREE.Group();
  const roundGeo = new THREE.SphereGeometry(0.28, 14, 12);
  const roundStones: Array<{ mesh: THREE.Mesh; bx: number; bz: number; dirX: number; dirZ: number }> = [];
  for (let i = 0; i < 18; i++) {
    const col = i % 6;
    const row = Math.floor(i / 6);
    const bx = -1.25 + col * 0.50;
    const bz = -0.65 + row * 0.65;
    const peb = new THREE.Mesh(roundGeo, riverPebbleMat);
    peb.scale.set(1.1, 0.72, 1.0);
    peb.position.set(bx, 0.22, bz);
    peb.castShadow = true;
    roundCluster.add(peb);
    roundStones.push({
      mesh: peb,
      bx,
      bz,
      dirX: bx === 0 ? 0.4 : Math.sign(bx) * (0.7 + (i % 3) * 0.25),
      dirZ: bz === 0 ? 0.35 : Math.sign(bz) * (0.65 + (i % 2) * 0.3),
    });
  }
  const slippingSleeper = new THREE.Mesh(new THREE.BoxGeometry(0.55, 0.28, 2.2), sleeperMat);
  slippingSleeper.position.set(0, 0.65, 0);
  roundCluster.add(slippingSleeper);
  roundCluster.visible = false;
  ballastLabGroup.add(roundCluster);
  ballastLabGroup.visible = false;
  root.add(ballastLabGroup);

  // LAB C (S07b): Glowing Cyan/Amber Shockwave Vibration Rings dispersing downward into ballast!
  const shockRings: THREE.Mesh[] = [];
  const shockMat = new THREE.MeshStandardMaterial({
    color: 0x38d9ff,
    emissive: 0x10b8ff,
    emissiveIntensity: 1.15,
    transparent: true,
    opacity: 0.85,
  });
  for (let i = 0; i < 4; i++) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.85 + i * 0.42, 0.065, 8, 28), shockMat);
    ring.rotation.x = Math.PI / 2;
    ring.position.set(0, 1.05 - i * 0.24, 0);
    ring.visible = false;
    root.add(ring);
    shockRings.push(ring);
  }

  // LAB D (S08a): Warm Sun Heat Shimmer Waves rising above steel rails!
  const heatWaves: THREE.Mesh[] = [];
  const heatMat = new THREE.MeshStandardMaterial({
    color: 0xffaa33,
    emissive: 0xff7b1c,
    emissiveIntensity: 1.1,
    transparent: true,
    opacity: 0.75,
  });
  for (let i = 0; i < 5; i++) {
    const hw = new THREE.Mesh(new THREE.TorusGeometry(0.65, 0.04, 8, 20), heatMat);
    hw.rotation.x = Math.PI / 2;
    hw.position.set(-4 + i * 2.0, 1.5, 0);
    hw.visible = false;
    root.add(hw);
    heatWaves.push(hw);
  }

  // LAB E (S09a–S09b): Crisp Falling Raindrops + Glowing Blue Sub-Ballast Drainage Streams!
  const rainMat = new THREE.MeshStandardMaterial({
    color: 0x4cc4ff,
    emissive: 0x1ea4ff,
    emissiveIntensity: 1.25,
    transparent: true,
    opacity: 0.94,
  });
  const raindrops: Array<{ mesh: THREE.Mesh; bx: number; bz: number; phase: number }> = [];
  const dropGeo = new THREE.CylinderGeometry(0.042, 0.042, 0.95, 6);
  for (let i = 0; i < 60; i++) {
    const rx = -6.5 + seeded(i * 5 + 2) * 13.0;
    const rz = -1.6 + seeded(i * 5 + 4) * 3.4;
    const drop = new THREE.Mesh(dropGeo, rainMat);
    drop.visible = false;
    root.add(drop);
    raindrops.push({ mesh: drop, bx: rx, bz: rz, phase: seeded(i * 7 + 1) });
  }
  const drainStreams: THREE.Mesh[] = [];
  for (let i = 0; i < 6; i++) {
    const st = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.85, 8), rainMat);
    st.rotation.z = Math.PI / 2;
    st.rotation.y = Math.PI / 2;
    st.position.set(-3.2 + i * 1.3, 0.52, 1.55);
    st.visible = false;
    root.add(st);
    drainStreams.push(st);
  }

  // Single Cinematic Light Rig (re-tinted smoothly between day & golden hour — 2x faster CPU shadow render!)
  let rig: ReturnType<typeof applyCinematicRig> | null = null;
  let lightsReady = false;

  return {
    root,
    update: (frame, fps, camera, scene) => {
      const tSec = frame / fps;
      const shot = getRailShotAt(frame);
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
          rig.keyLight.intensity = 3.2;
          rig.keyLight.position.set(-22, 16, 20);
          rig.hemiLight.color.setHex(0xffd7ad);
          rig.hemiLight.groundColor.setHex(0x523f32);
          rig.fillLight.color.setHex(0x80a2d1);
          rig.rimLight.color.setHex(0xffcf87);
          scene.background = new THREE.Color("#e29a68");
          scene.fog = new THREE.FogExp2(0xe6a87c, 0.0026);
        } else {
          rig.keyLight.color.setHex(0xfff4e0);
          rig.keyLight.intensity = 2.95;
          rig.keyLight.position.set(20, 30, 22);
          rig.hemiLight.color.setHex(0xe4f1ff);
          rig.hemiLight.groundColor.setHex(0x5d675b);
          rig.fillLight.color.setHex(0xa8d0f5);
          rig.rimLight.color.setHex(0xffe4bd);
          scene.background = new THREE.Color("#7bb8ec");
          scene.fog = new THREE.FogExp2(0xaed5f5, 0.0022);
        }
      }

      // 1. Update city cars & cargo trucks smoothly
      backdrop.update(tSec);

      // 2. Express Train Position & Spinning Steel Wheels (positioned heroically for S01, S02, S07a, S10a, S10b!)
      let trainX = -38;
      if (shot.id === "S01") trainX = -10 + u * 16;
      else if (shot.id === "S02") trainX = 4 + u * 16;
      else if (shot.id === "S07a") trainX = -6 + u * 15; // rolls right over hero close-up wheels!
      else if (shot.id === "S07b") trainX = 4 + u * 10;
      else if (shot.id === "S10a") trainX = -16 + u * 14;
      else if (shot.id === "S10b") trainX = -22 + u * 12; // loops right into S01 start (-10)!
      else trainX = -46; // park clear of close-up gravel cutaways
      expressTrain.group.position.x = trainX;
      for (const w of expressTrain.wheels) {
        w.rotation.z = -trainX * 1.4;
      }

      // 3. REAL AUDIO-DRIVEN LIP-SYNC FOR WARGA CEWEK (Aoede) & PAK MANDOR (Charon)!
      const wargaEnv = WARGA_MOUTH_ENV[Math.min(WARGA_MOUTH_ENV.length - 1, Math.max(0, frame))] || 0;
      const mandorEnv = MANDOR_MOUTH_ENV[Math.min(MANDOR_MOUTH_ENV.length - 1, Math.max(0, frame))] || 0;

      let wargaExpr: PersonExpression = "curious";
      if (shot.id === "S04a" || shot.id === "S04b") wargaExpr = "shocked";
      else if (shot.id === "S10a") wargaExpr = "happy";
      animateExpressivePerson(wargaRig, tSec, wargaExpr, { gestureSide: 1 });
      if (wargaRig.face?.mouth) {
        // Override mouth directly with real audio amplitude envelope (clearly visible lip movement when speaking!)
        const openY = wargaEnv > 0.05 ? 0.65 + wargaEnv * 2.1 : 0.42;
        const openX = wargaEnv > 0.05 ? 0.95 + wargaEnv * 0.75 : 0.85;
        wargaRig.face.mouth.scale.set(openX, openY, 1.35);
      }
      wargaQBubble.visible = shot.id === "S03a" || shot.id === "S03b";
      wargaExBubble.visible = shot.id === "S10a";

      let mandorExpr: PersonExpression = "thinking";
      if (shot.id === "S04a") mandorExpr = "explaining";
      else if (shot.id === "S10a") mandorExpr = "happy";
      animateExpressivePerson(mandorRig, tSec, mandorExpr, { gestureSide: -1, phaseOffset: 0.7 });
      if (mandorRig.face?.mouth) {
        const openY = mandorEnv > 0.05 ? 0.65 + mandorEnv * 2.2 : 0.40;
        const openX = mandorEnv > 0.05 ? 0.95 + mandorEnv * 0.80 : 0.82;
        mandorRig.face.mouth.scale.set(openX, openY, 1.35);
      }
      mandorExBubble.visible = shot.id === "S04a";

      // 4. MECHANICAL CUTAWAY ANIMATIONS (1:1 SYNCED TO SPOKEN SENTENCES!)

      // A) Concrete Slab Buckling & Red Thermal Cracks (S04b & S08b)
      const showConcreteFail = shot.id === "S04b" || shot.id === "S08b";
      concreteFailGroup.visible = showConcreteFail;
      if (showConcreteFail) {
        const buckle = su * 0.58;
        for (const seg of buckledRailSegs) {
          const phase = (seg.idx / 9) * Math.PI * 2;
          seg.mesh.position.z = seg.baseZ + Math.sin(phase) * buckle;
          seg.mesh.rotation.y = Math.cos(phase) * buckle * 0.45;
        }
        crackMat.emissiveIntensity = 0.8 + Math.abs(Math.sin(tSec * 10)) * 1.1;
        for (const cp of crackPlanes) {
          cp.scale.x = 0.35 + su * 1.3;
        }
      }

      // B) Macro Angular Sharp Ballast vs Sliding Round River Pebbles (S05, S06a, S06b)
      const showBallastLab = shot.id === "S05" || shot.id === "S06a" || shot.id === "S06b";
      ballastLabGroup.visible = showBallastLab;
      sharpCluster.visible = shot.id === "S05" || shot.id === "S06b";
      roundCluster.visible = shot.id === "S06a";
      if (shot.id === "S05") {
        lockGlowMat.color.setHex(0xffd426);
        lockGlowMat.emissive.setHex(0xffb800);
        lockRing.scale.setScalar(0.92 + Math.sin(tSec * 7) * 0.08);
      } else if (shot.id === "S06b") {
        lockGlowMat.color.setHex(0x2ee68a);
        lockGlowMat.emissive.setHex(0x14cc6e);
        lockRing.scale.setScalar(1.0 + Math.sin(tSec * 6) * 0.06);
      }
      if (shot.id === "S06a") {
        // Smooth round river pebbles visibly roll & slide outward while sleeper sinks & tilts!
        for (const rs of roundStones) {
          rs.mesh.position.x = rs.bx + rs.dirX * su * 0.95;
          rs.mesh.position.z = rs.bz + rs.dirZ * su * 0.85;
          rs.mesh.rotation.z = -rs.dirX * su * 3.5;
        }
        slippingSleeper.position.y = 0.65 - su * 0.24;
        slippingSleeper.rotation.z = su * 0.16;
      } else {
        slippingSleeper.position.y = 0.65;
        slippingSleeper.rotation.z = 0;
      }

      // C) Shockwave Vibration Rings dispersing downward (S07b)
      for (let i = 0; i < shockRings.length; i++) {
        shockRings[i].visible = shot.id === "S07b";
        if (shot.id === "S07b") {
          const cyc = (tSec * 2.2 + i * 0.25) % 1.0;
          shockRings[i].position.y = 1.12 - cyc * 0.92;
          shockRings[i].scale.setScalar(0.55 + cyc * 1.15);
        }
      }

      // D) Sun Heat Shimmer Waves (S08a)
      for (let i = 0; i < heatWaves.length; i++) {
        heatWaves[i].visible = shot.id === "S08a";
        if (shot.id === "S08a") {
          const cyc = (tSec * 1.9 + i * 0.2) % 1.0;
          heatWaves[i].position.y = 1.15 + cyc * 1.65;
          heatWaves[i].scale.setScalar(0.75 + Math.sin(cyc * Math.PI) * 0.45);
        }
      }

      // E) Falling Raindrops & Sub-Ballast Rapid Drainage (S09a–S09b)
      const showRain = shot.id === "S09a" || shot.id === "S09b";
      for (const rd of raindrops) {
        rd.mesh.visible = showRain;
        if (showRain) {
          const cyc = (tSec * 2.8 + rd.phase) % 1.0;
          rd.mesh.position.set(rd.bx, 6.2 - cyc * 5.8, rd.bz);
        }
      }
      for (let i = 0; i < drainStreams.length; i++) {
        drainStreams[i].visible = shot.id === "S09b";
        if (shot.id === "S09b") {
          const cyc = (tSec * 2.6 + i * 0.16) % 1.0;
          drainStreams[i].position.z = 1.2 + cyc * 1.35;
          drainStreams[i].scale.set(1, 0.8 + Math.sin(cyc * Math.PI) * 0.5, 1);
        }
      }

      // 5. AERIAL ESTABLISHING -> ZOOM-IN -> DIALOGUE -> CUTAWAYS -> AERIAL LOOP CAMERA CHOREOGRAPHY!
      const poseMap: Record<string, { from: CameraPose; to: CameraPose; impactAt?: number }> = {
        S01: {
          // GRAND AERIAL / HIGH-ANGLE ESTABLISHING OVERVIEW showing full city, railway crossing, express train & vehicles!
          from: { pos: [-22.0, 17.5, 29.0], look: [0.0, 2.5, 0.0], fov: 42 },
          to: { pos: [-14.5, 12.0, 22.5], look: [1.0, 2.0, 0.0], fov: 40 },
        },
        S02: {
          // Smooth dramatic swoop/zoom-in right down from sky onto the steel rails & thick angular gravel bed!
          from: { pos: [-14.5, 12.0, 22.5], look: [1.0, 2.0, 0.0], fov: 40 },
          to: { pos: [3.2, 2.6, 5.8], look: [0.0, 0.9, 0.0], fov: 36 },
        },
        S03a: {
          // Medium close-up on Warga Cewek speaking (face, eyes & real mouth lip-sync 100% clear + '?' bubble!)
          from: { pos: [-1.75, 1.62, 12.8], look: [-2.42, 1.44, 9.85], fov: 36 },
          to: { pos: [-1.95, 1.60, 12.3], look: [-2.44, 1.44, 9.85], fov: 35 },
        },
        S03b: {
          // Clean centered two-shot framing BOTH Warga Cewek (-2.45) & Pak Mandor (-1.10) beside gravel railway!
          from: { pos: [-1.78, 1.85, 15.6], look: [-1.78, 1.35, 9.8], fov: 40 },
          to: { pos: [-1.50, 1.82, 15.0], look: [-1.76, 1.38, 9.8], fov: 39 },
        },
        S04a: {
          // Medium close-up on Pak Mandor answering (face, mustache & real mouth lip-sync + yellow helmet + clipboard!)
          from: { pos: [-1.85, 1.65, 12.7], look: [-1.12, 1.46, 9.75], fov: 36 },
          to: { pos: [-1.62, 1.62, 12.2], look: [-1.12, 1.46, 9.75], fov: 35 },
        },
        S04b: {
          // Dramatic close-up on solid concrete rail slab buckling into S-curve with glowing red cracks!
          from: { pos: [16.5, 4.4, 7.6], look: [16.0, 0.9, 0.0], fov: 37 },
          to: { pos: [15.2, 3.6, 5.8], look: [16.0, 0.9, 0.0], fov: 36 },
          impactAt: 16,
        },
        S05: {
          // Macro close-up on jagged faceted angular ballast stones interlocking tightly!
          from: { pos: [6.8, 2.9, 4.6], look: [6.0, 1.35, 0.0], fov: 35 },
          to: { pos: [5.4, 2.5, 3.8], look: [6.0, 1.35, 0.0], fov: 34 },
        },
        S06a: {
          // Close-up on smooth round river pebbles visibly slipping & rolling outward under sleeper!
          from: { pos: [6.6, 2.7, 4.5], look: [6.0, 1.25, 0.0], fov: 36 },
          to: { pos: [5.6, 2.4, 4.0], look: [6.0, 1.20, 0.0], fov: 35 },
          impactAt: 18,
        },
        S06b: {
          // Stability close-up on angular ballast holding concrete sleeper rock-solid!
          from: { pos: [4.8, 2.6, 4.4], look: [6.0, 1.35, 0.0], fov: 36 },
          to: { pos: [6.4, 2.8, 4.8], look: [6.0, 1.35, 0.0], fov: 36 },
        },
        S07a: {
          // Heroic low-angle close-up framing spinning steel express train bogie wheels & blue-orange body on rails!
          from: { pos: [5.4, 1.55, 7.2], look: [0.5, 1.35, 0.0], fov: 39 },
          to: { pos: [2.8, 1.65, 6.4], look: [1.5, 1.30, 0.0], fov: 38 },
        },
        S07b: {
          // Underground cross-section view of glowing cyan shockwave vibration rings dispersing into ballast!
          from: { pos: [3.4, 2.4, 5.6], look: [0.0, 0.85, 0.0], fov: 37 },
          to: { pos: [-1.8, 2.1, 5.0], look: [0.0, 0.80, 0.0], fov: 36 },
        },
        S08a: {
          // Golden-hour sunlit rails with rising warm heat shimmer over flexible angular ballast!
          from: { pos: [-7.5, 3.2, 7.2], look: [0.5, 1.2, 0.0], fov: 38 },
          to: { pos: [-3.5, 2.8, 6.0], look: [1.5, 1.2, 0.0], fov: 37 },
        },
        S08b: {
          // Golden-hour close-up on rigid solid concrete slab splitting with glowing red thermal fractures!
          from: { pos: [14.8, 4.2, 6.8], look: [16.0, 0.9, 0.0], fov: 36 },
          to: { pos: [17.0, 3.4, 5.4], look: [16.0, 0.9, 0.0], fov: 35 },
          impactAt: 14,
        },
        S09a: {
          // Falling raindrops pouring onto railway track and flowing down between angular ballast stones!
          from: { pos: [-4.2, 3.6, 7.6], look: [0.0, 1.2, 0.0], fov: 38 },
          to: { pos: [-1.2, 2.8, 6.2], look: [0.0, 1.0, 0.0], fov: 37 },
        },
        S09b: {
          // Close-up on blue rapid drainage streams exiting bottom gravel embankment keeping sleepers dry!
          from: { pos: [3.2, 2.1, 5.4], look: [0.0, 0.65, 0.4], fov: 36 },
          to: { pos: [-2.4, 2.0, 5.2], look: [0.0, 0.65, 0.4], fov: 36 },
        },
        S10a: {
          // Golden-hour warm centered two-shot of Warga Cewek & Pak Mandor smiling happily with train gliding past behind!
          from: { pos: [-1.75, 1.85, 15.6], look: [-1.78, 1.42, 9.8], fov: 40 },
          to: { pos: [-2.8, 2.35, 16.4], look: [-1.6, 1.65, 8.2], fov: 40 },
        },
        S10b: {
          // Seamless Loop Crane-Up: orbits right back into Frame 0's EXACT grand aerial establishing pose!
          from: { pos: [-12.0, 8.5, 21.0], look: [-0.5, 2.2, 0.0], fov: 41 },
          to: { pos: [-22.0, 17.5, 29.0], look: [0.0, 2.5, 0.0], fov: 42 },
        },
      };

      const cfg = poseMap[shot.id];
      if (cfg) {
        interpolateCameraPose(camera, cfg.from, cfg.to, u, {
          impactFrame: cfg.impactAt !== undefined ? localF - cfg.impactAt : undefined,
          impactStrength: 0.09,
          minCameraY: 1.2,
        });
      }
    },
  };
}
