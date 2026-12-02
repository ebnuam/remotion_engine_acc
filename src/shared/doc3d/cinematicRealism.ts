/**
 * Shared Cinematic 3D PBR Realism & 9:16 Safe-Framing Toolkit for Kok Iso Yo?
 *
 * Designed for use with `StageDoc3D` (`./StageDoc3D.tsx`):
 * - Procedural high-detail PBR materials (albedo + bump + roughness maps) — zero flat cartoon look
 * - 3-point documentary lighting & atmospheric fog presets (`day_outdoor`, `golden_hour`, `night_industrial`, `studio_macro`, `underwater_deep`)
 * - Strict 9:16 anti-cropping framing helper (`frameHeroSafe9x16`) wrapping `calcCameraDistance`
 *   so hero objects never clip off portrait edges or get obscured by Shorts/Reels UI.
 */

import * as THREE from "three";
import { calcCameraDistance, ShotType } from "../camera/autoFraming";

export type PbrMaterialPreset =
  | "brushed_steel"
  | "cast_concrete"
  | "ocean_water"
  | "organic_tissue"
  | "carbon_fiber"
  | "asphalt"
  | "warm_wood"
  | "clear_glass"
  | "painted_metal";

export type LightingMood =
  | "day_outdoor"
  | "golden_hour"
  | "night_industrial"
  | "studio_macro"
  | "underwater_deep";

function createProceduralNoiseTexture(
  seed: number,
  baseRgb: [number, number, number],
  variation: number,
  streaks: "none" | "horizontal" | "vertical" | "grid" = "none",
  size = 256
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;

  const img = ctx.createImageData(size, size);
  let s = (seed >>> 0) || 1337;
  const nextRand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };

  for (let y = 0; y < size; y += 1) {
    const rowJitter = streaks === "horizontal" ? (nextRand() - 0.5) * variation * 1.4 : 0;
    for (let x = 0; x < size; x += 1) {
      let delta = (nextRand() - 0.5) * variation + rowJitter;
      if (streaks === "vertical") {
        delta += Math.sin(x * 0.35 + seed) * variation * 0.35;
      } else if (streaks === "grid") {
        const line = x % 32 < 2 || y % 32 < 2 ? -variation * 0.7 : 0;
        delta += line;
      }
      const idx = (y * size + x) * 4;
      img.data[idx] = Math.max(0, Math.min(255, Math.round(baseRgb[0] + delta)));
      img.data[idx + 1] = Math.max(0, Math.min(255, Math.round(baseRgb[1] + delta)));
      img.data[idx + 2] = Math.max(0, Math.min(255, Math.round(baseRgb[2] + delta)));
      img.data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const tex = new THREE.CanvasTexture(canvas);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function createPbrMaterial(
  preset: PbrMaterialPreset,
  overrides: {
    color?: string | number;
    roughness?: number;
    metalness?: number;
    repeat?: [number, number];
    bumpScale?: number;
  } = {}
): THREE.MeshStandardMaterial | THREE.MeshPhysicalMaterial {
  const repeat = overrides.repeat ?? [2, 2];

  if (preset === "clear_glass") {
    return new THREE.MeshPhysicalMaterial({
      color: overrides.color ?? 0xdff2ff,
      roughness: overrides.roughness ?? 0.08,
      metalness: overrides.metalness ?? 0.05,
      transmission: 0.78,
      thickness: 0.6,
      ior: 1.48,
      transparent: true,
      opacity: 0.85,
    });
  }

  const presetSpec: Record<
    Exclude<PbrMaterialPreset, "clear_glass">,
    {
      rgb: [number, number, number];
      variation: number;
      streaks: "none" | "horizontal" | "vertical" | "grid";
      roughness: number;
      metalness: number;
      bumpScale: number;
      seed: number;
    }
  > = {
    brushed_steel: {
      rgb: [176, 184, 192],
      variation: 22,
      streaks: "horizontal",
      roughness: 0.34,
      metalness: 0.86,
      bumpScale: 0.025,
      seed: 101,
    },
    cast_concrete: {
      rgb: [158, 160, 154],
      variation: 34,
      streaks: "grid",
      roughness: 0.86,
      metalness: 0.05,
      bumpScale: 0.05,
      seed: 202,
    },
    ocean_water: {
      rgb: [22, 84, 118],
      variation: 26,
      streaks: "horizontal",
      roughness: 0.16,
      metalness: 0.22,
      bumpScale: 0.06,
      seed: 303,
    },
    organic_tissue: {
      rgb: [198, 134, 128],
      variation: 24,
      streaks: "none",
      roughness: 0.58,
      metalness: 0.02,
      bumpScale: 0.035,
      seed: 404,
    },
    carbon_fiber: {
      rgb: [42, 46, 52],
      variation: 18,
      streaks: "grid",
      roughness: 0.36,
      metalness: 0.55,
      bumpScale: 0.03,
      seed: 505,
    },
    asphalt: {
      rgb: [56, 58, 62],
      variation: 30,
      streaks: "none",
      roughness: 0.92,
      metalness: 0.02,
      bumpScale: 0.06,
      seed: 606,
    },
    warm_wood: {
      rgb: [148, 102, 66],
      variation: 28,
      streaks: "vertical",
      roughness: 0.72,
      metalness: 0.04,
      bumpScale: 0.04,
      seed: 707,
    },
    painted_metal: {
      rgb: [204, 152, 48],
      variation: 14,
      streaks: "none",
      roughness: 0.42,
      metalness: 0.38,
      bumpScale: 0.02,
      seed: 808,
    },
  };

  const spec = presetSpec[preset];
  const map = createProceduralNoiseTexture(spec.seed, spec.rgb, spec.variation, spec.streaks);
  const bumpMap = createProceduralNoiseTexture(spec.seed + 99, [128, 128, 128], spec.variation * 1.4, spec.streaks);
  if (map) map.repeat.set(repeat[0], repeat[1]);
  if (bumpMap) {
    bumpMap.colorSpace = THREE.NoColorSpace;
    bumpMap.repeat.set(repeat[0], repeat[1]);
  }

  return new THREE.MeshStandardMaterial({
    color: overrides.color ?? 0xffffff,
    map: map ?? undefined,
    bumpMap: bumpMap ?? undefined,
    bumpScale: overrides.bumpScale ?? spec.bumpScale,
    roughness: overrides.roughness ?? spec.roughness,
    metalness: overrides.metalness ?? spec.metalness,
    envMapIntensity: 0.95,
  });
}

export interface CinematicRigHandles {
  group: THREE.Group;
  keyLight: THREE.DirectionalLight;
  fillLight: THREE.DirectionalLight;
  rimLight: THREE.DirectionalLight;
  hemiLight: THREE.HemisphereLight;
  backgroundHex: string;
}

export function applyCinematicRig(
  scene: THREE.Scene,
  mood: LightingMood = "day_outdoor",
  opts: { shadowExtent?: number } = {}
): CinematicRigHandles {
  const presets: Record<
    LightingMood,
    {
      bg: string;
      fogHex: number;
      fogDensity: number;
      hemiSky: number;
      hemiGround: number;
      hemiInt: number;
      keyColor: number;
      keyInt: number;
      keyPos: [number, number, number];
      fillColor: number;
      fillInt: number;
      rimColor: number;
      rimInt: number;
    }
  > = {
    day_outdoor: {
      bg: "#5ea8e6",
      fogHex: 0x9acaf0,
      fogDensity: 0.0017,
      hemiSky: 0xd9ecff,
      hemiGround: 0x4b5649,
      hemiInt: 0.72,
      keyColor: 0xfff1d6,
      keyInt: 3.15,
      keyPos: [20, 30, 22],
      fillColor: 0x8dc2f2,
      fillInt: 0.68,
      rimColor: 0xffdeb0,
      rimInt: 1.25,
    },
    golden_hour: {
      bg: "#db8b52",
      fogHex: 0xe39e6b,
      fogDensity: 0.0020,
      hemiSky: 0xffcc96,
      hemiGround: 0x423026,
      hemiInt: 0.70,
      keyColor: 0xffa04a,
      keyInt: 3.35,
      keyPos: [-22, 15, 20],
      fillColor: 0x6f94c9,
      fillInt: 0.64,
      rimColor: 0xffc470,
      rimInt: 1.55,
    },
    night_industrial: {
      bg: "#15263d",
      fogHex: 0x172942,
      fogDensity: 0.0040,
      hemiSky: 0x587ba6,
      hemiGround: 0x1b232d,
      hemiInt: 0.82,
      keyColor: 0xfff0d1,
      keyInt: 2.85,
      keyPos: [12, 20, 16],
      fillColor: 0x5284c7,
      fillInt: 0.92,
      rimColor: 0xffb85c,
      rimInt: 1.55,
    },
    studio_macro: {
      bg: "#1e2833",
      fogHex: 0x1e2833,
      fogDensity: 0.0028,
      hemiSky: 0xdde8f5,
      hemiGround: 0x2e353b,
      hemiInt: 0.78,
      keyColor: 0xffffff,
      keyInt: 2.65,
      keyPos: [10, 15, 13],
      fillColor: 0x98bee8,
      fillInt: 0.85,
      rimColor: 0xffdfb8,
      rimInt: 1.45,
    },
    underwater_deep: {
      bg: "#104c6b",
      fogHex: 0x125475,
      fogDensity: 0.0060,
      hemiSky: 0x62cbe8,
      hemiGround: 0x102d3b,
      hemiInt: 1.0,
      keyColor: 0xa6f4ff,
      keyInt: 2.55,
      keyPos: [6, 26, 8],
      fillColor: 0x3288ad,
      fillInt: 0.9,
      rimColor: 0x8ae8ff,
      rimInt: 1.35,
    },
  };

  const p = presets[mood];
  const group = new THREE.Group();
  group.name = `cinematic_rig_${mood}`;

  const hemiLight = new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemiInt);
  const keyLight = new THREE.DirectionalLight(p.keyColor, p.keyInt);
  keyLight.position.set(p.keyPos[0], p.keyPos[1], p.keyPos[2]);
  keyLight.castShadow = true;
  keyLight.shadow.mapSize.set(1024, 1024);
  // Wide directional shadow frustum so full buildings, bridges & workers cast crisp soft shadows (fixes flat lighting!)
  const ext = Math.max(12, Math.min(80, opts.shadowExtent ?? 34));
  keyLight.shadow.camera.left = -ext;
  keyLight.shadow.camera.right = ext;
  keyLight.shadow.camera.top = ext;
  keyLight.shadow.camera.bottom = -ext;
  keyLight.shadow.camera.near = 1.0;
  keyLight.shadow.camera.far = ext * 4.5;
  keyLight.shadow.bias = -0.00045;
  keyLight.shadow.normalBias = 0.038;
  keyLight.shadow.radius = 2.4;

  const fillLight = new THREE.DirectionalLight(p.fillColor, p.fillInt);
  fillLight.position.set(-p.keyPos[0] * 0.8, p.keyPos[1] * 0.5, -p.keyPos[2] * 0.6);

  const rimLight = new THREE.DirectionalLight(p.rimColor, p.rimInt);
  rimLight.position.set(0, p.keyPos[1] * 0.6, -p.keyPos[2] * 1.1);

  group.add(hemiLight, keyLight, fillLight, rimLight);
  scene.add(group);
  scene.background = new THREE.Color(p.bg);
  scene.fog = new THREE.FogExp2(p.fogHex, p.fogDensity);

  return { group, keyLight, fillLight, rimLight, hemiLight, backgroundHex: p.bg };
}

/** Perlin quintic smootherstep for silky filmic camera ease-in / ease-out (zero robotic linear snapping). */
export function smootherstep(t: number): number {
  const c = Math.max(0, Math.min(1, t));
  return c * c * c * (c * (c * 6 - 15) + 10);
}

export interface CameraPose {
  pos: [number, number, number];
  look: [number, number, number];
  fov?: number;
  rollDeg?: number;
}

/**
 * Smoothly interpolates between two camera poses using smootherstep easing,
 * dynamic near-plane anti-clipping, and optional 7-frame decaying impact shake.
 */
export function interpolateCameraPose(
  camera: THREE.PerspectiveCamera,
  from: CameraPose,
  to: CameraPose,
  rawT: number,
  opts: {
    impactFrame?: number; // frames elapsed since impact (0..7 triggers subtle decaying flip-shake)
    impactStrength?: number;
    minCameraY?: number;
  } = {}
): { distance: number } {
  const u = smootherstep(rawT);
  const px = from.pos[0] + (to.pos[0] - from.pos[0]) * u;
  const rawPy = from.pos[1] + (to.pos[1] - from.pos[1]) * u;
  const py = opts.minCameraY !== undefined ? Math.max(opts.minCameraY, rawPy) : rawPy;
  const pz = from.pos[2] + (to.pos[2] - from.pos[2]) * u;

  const lx = from.look[0] + (to.look[0] - from.look[0]) * u;
  const ly = from.look[1] + (to.look[1] - from.look[1]) * u;
  const lz = from.look[2] + (to.look[2] - from.look[2]) * u;

  let kickY = 0;
  let kickX = 0;
  if (opts.impactFrame !== undefined && opts.impactFrame >= 0 && opts.impactFrame < 8) {
    const decay = Math.pow(1 - opts.impactFrame / 8, 2);
    const sign = opts.impactFrame % 2 === 0 ? 1 : -1;
    const amp = (opts.impactStrength ?? 0.14) * decay;
    kickY = sign * amp;
    kickX = -sign * amp * 0.55;
  }

  const dist = Math.hypot(px - lx, py - ly, pz - lz);
  camera.fov = (from.fov ?? 36) + ((to.fov ?? from.fov ?? 36) - (from.fov ?? 36)) * u;
  camera.aspect = 9 / 16;
  // Dynamic near-plane clamping eliminates near-clip wall slicing on close-ups!
  camera.near = Math.max(0.05, Math.min(0.24, dist * 0.015));
  camera.far = Math.max(480, dist * 20);
  camera.position.set(px + kickX, py + kickY, pz);
  camera.lookAt(lx, ly, lz);

  const rollDeg = (from.rollDeg ?? 0) + ((to.rollDeg ?? 0) - (from.rollDeg ?? 0)) * u;
  if (Math.abs(rollDeg) > 0.01) {
    camera.rotateZ((rollDeg * Math.PI) / 180);
  }
  (camera.userData as { heroFocusDistance?: number }).heroFocusDistance = dist;
  camera.updateProjectionMatrix();
  return { distance: dist };
}

const _guardRay = new THREE.Raycaster();
const _guardDir = new THREE.Vector3();
const _guardTarget = new THREE.Vector3();

/**
 * Sight-line & anti-clipping camera guard:
 * Casts a ray from `target` to `camera.position` against solid occluders.
 * If a wall/beam sits between the hero and lens (or within `minClearance`), smoothly pulls
 * the camera forward into clear line-of-sight and clamps `camera.near` to prevent geometry slicing!
 */
export function applyCameraSightlineGuard(
  camera: THREE.PerspectiveCamera,
  target: [number, number, number],
  occluders: THREE.Object3D[],
  minClearance = 0.85,
  ignoreWithinTargetRadius = 0
): { adjusted: boolean; distance: number } {
  _guardTarget.set(target[0], target[1], target[2]);
  _guardDir.subVectors(camera.position, _guardTarget);
  const fullDist = _guardDir.length();
  if (fullDist < 0.25 || occluders.length === 0) {
    return { adjusted: false, distance: fullDist };
  }
  _guardDir.divideScalar(fullDist);
  _guardRay.set(_guardTarget, _guardDir);
  _guardRay.near = Math.max(0.15, ignoreWithinTargetRadius);
  _guardRay.far = fullDist + minClearance;

  const hits = _guardRay.intersectObjects(occluders, true);
  for (const h of hits) {
    if (!h.object.visible) continue;
    // Ignore ground-only planes or sky domes tagged userData.ignoreSightline
    if ((h.object.userData as { ignoreSightline?: boolean })?.ignoreSightline) continue;
    if (h.distance < fullDist - 0.1) {
      const safeDist = Math.max(ignoreWithinTargetRadius + 0.65, h.distance - minClearance);
      camera.position.copy(_guardTarget).addScaledVector(_guardDir, safeDist);
      camera.near = Math.max(0.04, Math.min(0.18, safeDist * 0.02));
      camera.lookAt(_guardTarget);
      camera.updateProjectionMatrix();
      return { adjusted: true, distance: safeDist };
    }
  }
  return { adjusted: false, distance: fullDist };
}

/**
 * Places a PerspectiveCamera to frame a 3D hero bounding box safely inside 9:16 portrait bounds
 * with smooth cinematic parallax orbit, gentle crane lift, dynamic anti-clip near plane, and auto-DOF focus metadata.
 */
export function frameHeroSafe9x16(
  camera: THREE.PerspectiveCamera,
  target: [number, number, number],
  bounds: { width: number; height: number; depth?: number },
  opts: {
    shotType?: ShotType;
    azimuthDeg?: number;
    elevationDeg?: number;
    elevationDriftDeg?: number; // subtle vertical crane arc for true 3D parallax
    marginPercent?: number;
    fovDeg?: number;
    progress?: number; // 0..1 within shot for smooth cinematic creeping motion
    dollyFactor?: number; // e.g. -0.09 pushes in 9% over the shot
    orbitDeg?: number; // e.g. 12 deg smooth parallax orbit across foreground/midground/background
    parallaxTruckX?: number; // subtle lateral camera truck offset for foreground/background parallax
    minCameraY?: number; // prevents camera dipping below ground plane
    occluders?: THREE.Object3D[]; // optional sight-line occluders to prevent wall clipping
  } = {}
): { distance: number } {
  const fovDeg = Math.min(44, Math.max(32, opts.fovDeg ?? 38));
  const marginPercent = Math.max(0.18, Math.min(0.32, opts.marginPercent ?? 0.22));
  const framing = calcCameraDistance({
    objectWidth: Math.max(0.5, bounds.width),
    objectHeight: Math.max(0.5, bounds.height),
    objectDepth: Math.max(0, bounds.depth ?? bounds.width * 0.5),
    fovDeg,
    aspect: 9 / 16,
    marginPercent,
    shotType: opts.shotType ?? "wide",
  });

  const rawT = Math.max(0, Math.min(1, opts.progress ?? 0));
  // Perlin quintic smootherstep ease-in/ease-out (silky cinematic camera, never robotic linear!)
  const easeT = smootherstep(rawT);

  const dist = framing.distance * (1 + (opts.dollyFactor ?? -0.08) * easeT);
  const orbitSpan = opts.orbitDeg ?? 11;
  const azRad = (((opts.azimuthDeg ?? 24) + orbitSpan * (easeT - 0.5)) * Math.PI) / 180;
  const elDeg = (opts.elevationDeg ?? 14) + (opts.elevationDriftDeg ?? 2.0) * (easeT - 0.5);
  const elRad = (elDeg * Math.PI) / 180;
  const truckX = (opts.parallaxTruckX ?? 0) * (easeT - 0.5);

  const cx = target[0] + Math.sin(azRad) * Math.cos(elRad) * dist + truckX;
  const rawCy = target[1] + Math.sin(elRad) * dist;
  const cy = opts.minCameraY !== undefined ? Math.max(opts.minCameraY, rawCy) : rawCy;
  const cz = target[2] + Math.cos(azRad) * Math.cos(elRad) * dist;

  camera.fov = fovDeg;
  camera.aspect = 9 / 16;
  // Dynamic near-plane clamping eliminates near-clip slicing on steel joints & walls!
  camera.near = Math.max(0.05, Math.min(0.24, dist * 0.015));
  camera.far = Math.max(480, dist * 20);
  camera.position.set(cx, cy, cz);
  camera.lookAt(target[0], target[1], target[2]);
  (camera.userData as { heroFocusDistance?: number }).heroFocusDistance = dist;
  camera.updateProjectionMatrix();

  if (opts.occluders && opts.occluders.length > 0) {
    const guarded = applyCameraSightlineGuard(camera, target, opts.occluders);
    return { distance: guarded.distance };
  }

  return { distance: dist };
}

/**
 * Generates an organic multi-ridge 3D terrain / mountain range mesh using displaced vertices
 * (replaces artificial-looking ConeGeometry pyramids with natural documentary topography).
 */
export function createSculptedTerrain(opts: {
  width?: number;
  depth?: number;
  segments?: number;
  maxHeight?: number;
  seed?: number;
  color?: string | number;
  roughness?: number;
} = {}): THREE.Mesh {
  const width = opts.width ?? 140;
  const depth = opts.depth ?? 100;
  const segs = Math.min(96, Math.max(24, opts.segments ?? 48));
  const maxHeight = opts.maxHeight ?? 24;
  const seed = opts.seed ?? 17;

  const geo = new THREE.PlaneGeometry(width, depth, segs, segs);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const ridge1 = Math.sin(x * 0.065 + seed) * Math.cos(z * 0.07 - seed * 0.5);
    const ridge2 = Math.sin(x * 0.14 - z * 0.11 + seed * 1.7) * 0.45;
    const ridge3 = Math.cos(x * 0.27 + z * 0.23) * 0.18;
    const edgeFade = Math.max(0, 1 - Math.pow(Math.abs(x) / (width * 0.55), 2));
    const h = Math.max(0, (ridge1 * 0.5 + 0.5 + ridge2 + ridge3) * 0.55 * maxHeight * edgeFade);
    pos.setY(i, h);
  }
  geo.computeVertexNormals();

  const mat = createPbrMaterial("cast_concrete", {
    color: opts.color ?? 0x5f6b63,
    roughness: opts.roughness ?? 0.92,
    metalness: 0.02,
    repeat: [6, 6],
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.receiveShadow = true;
  return mesh;
}
