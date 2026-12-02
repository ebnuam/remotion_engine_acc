/**
 * Shared Cinematic Stylized-Realistis 3D Environment & Smooth Character Kit V6
 * for Kok Iso Yo? (`StageDoc3D` + `cinematicRealism.ts`).
 *
 * Designed specifically to ELIMINATE the "Roblox / flat plastic box" look:
 * - Smooth sculpted CapsuleGeometry human characters with expressive catchlight eyes,
 *   cinematic muted wardrobe, proper shoulder/hip curves & strict ground-snap (`y = 0`)
 * - Modern reflective curtain-wall architectural buildings with projecting cornices,
 *   lobby glass awnings & rooftop structures (catching IBL sky reflections!)
 * - Sleek beveled aerodynamic vehicles (`ExtrudeGeometry`) with tinted reflective windshields
 * - Multi-tone sunlit organic trees & layered volumetric parallax clouds
 * - Foreground parallax framing helper (`createParallaxForegroundProp`) for true cinema depth
 */

import * as THREE from "three";
import { createPbrMaterial, createSculptedTerrain, type LightingMood } from "./cinematicRealism";

function makeCanvasTex(
  w: number,
  h: number,
  drawFn: (ctx: CanvasRenderingContext2D, w: number, h: number) => void
): THREE.CanvasTexture | null {
  if (typeof document === "undefined") return null;
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d");
  if (!ctx) return null;
  drawFn(ctx, w, h);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function snapToGround(obj: THREE.Object3D, groundY = 0): void {
  obj.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(obj);
  if (Number.isFinite(box.min.y)) {
    obj.position.y += groundY - box.min.y;
  }
}

export function createBrightSkyDome(mood: LightingMood = "day_outdoor"): THREE.Group {
  const group = new THREE.Group();
  const isGolden = mood === "golden_hour";
  const isNight = mood === "night_industrial";
  const isUnder = mood === "underwater_deep";

  const skyTex = makeCanvasTex(512, 512, (ctx, w, h) => {
    const grad = ctx.createLinearGradient(0, 0, 0, h);
    if (isGolden) {
      grad.addColorStop(0.0, "#244e85");
      grad.addColorStop(0.32, "#6c86b0");
      grad.addColorStop(0.50, "#e59962");
      grad.addColorStop(0.62, "#ffe1a8");
      grad.addColorStop(1.0, "#244e85");
    } else if (isNight) {
      grad.addColorStop(0.0, "#10213a");
      grad.addColorStop(0.45, "#23436e");
      grad.addColorStop(0.62, "#41638c");
      grad.addColorStop(1.0, "#10213a");
    } else if (isUnder) {
      grad.addColorStop(0.0, "#0e4d73");
      grad.addColorStop(0.52, "#1c7aa3");
      grad.addColorStop(1.0, "#0a3954");
    } else {
      // Rich cinematic sunlit blue sky with atmospheric horizon scatter
      grad.addColorStop(0.0, "#256cc4");
      grad.addColorStop(0.32, "#5ca6eb");
      grad.addColorStop(0.52, "#b5daf9");
      grad.addColorStop(0.60, "#e6f2fc");
      grad.addColorStop(1.0, "#256cc4");
    }
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  });

  const dome = new THREE.Mesh(
    new THREE.SphereGeometry(240, 32, 20),
    new THREE.MeshBasicMaterial({ map: skyTex ?? undefined, side: THREE.BackSide, fog: false })
  );
  group.add(dome);

  if (!isUnder && !isNight) {
    // Glowing sun core + atmospheric halo (triggers subtle Bloom!)
    const sunPos: [number, number, number] = isGolden ? [-108, 36, -140] : [78, 92, -140];
    const sun = new THREE.Mesh(
      new THREE.SphereGeometry(8.5, 20, 20),
      new THREE.MeshBasicMaterial({ color: isGolden ? 0xfff0b8 : 0xfffbe8, fog: false })
    );
    sun.position.set(...sunPos);
    const halo = new THREE.Mesh(
      new THREE.SphereGeometry(16.5, 20, 16),
      new THREE.MeshBasicMaterial({
        color: isGolden ? 0xffc878 : 0xfff5d6,
        transparent: true,
        opacity: 0.24,
        fog: false,
        depthWrite: false,
      })
    );
    halo.position.set(...sunPos);
    group.add(sun, halo);

    // Two-tone cinematic clouds (warm lit tops + subtle cool/peach shaded base)
    const cloudTopMat = new THREE.MeshStandardMaterial({
      color: isGolden ? 0xffe6cc : 0xfbfdff,
      roughness: 0.94,
      metalness: 0.0,
      fog: false,
    });
    const cloudBotMat = new THREE.MeshStandardMaterial({
      color: isGolden ? 0xe0a580 : 0xd5e4f2,
      roughness: 0.96,
      metalness: 0.0,
      fog: false,
    });
    const cloudSpots: [number, number, number, number][] = [
      [-72, 60, -118, 1.5],
      [-14, 70, -135, 1.9],
      [46, 62, -122, 1.6],
      [96, 52, -112, 1.25],
      [-98, 48, -92, 1.15],
    ];
    for (const [cx, cy, cz, sc] of cloudSpots) {
      const cl = new THREE.Group();
      const puffs: [number, number, number, number, boolean][] = [
        [0, 0.4, 0, 5.4, true],
        [-4.6, -0.5, 0.3, 3.8, false],
        [4.8, -0.4, -0.2, 4.0, false],
        [1.9, 2.0, 0.4, 3.6, true],
        [-2.1, 1.6, -0.3, 3.4, true],
        [0, -1.2, 0.2, 4.4, false],
      ];
      for (const [px, py, pz, r, isTop] of puffs) {
        const m = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), isTop ? cloudTopMat : cloudBotMat);
        m.position.set(px, py, pz);
        m.scale.set(1.3, 0.62, 0.86);
        cl.add(m);
      }
      cl.position.set(cx, cy, cz);
      cl.scale.setScalar(sc);
      group.add(cl);
    }
  }
  return group;
}

export type RealPersonRole =
  | "engineer"
  | "worker"
  | "inspector"
  | "driver"
  | "pilot"
  | "citizen";

export type PersonExpression = "happy" | "curious" | "shocked" | "thinking" | "explaining";

export interface ArticulatedPersonRig {
  group: THREE.Group;
  head: THREE.Group;
  leftArm: THREE.Group;
  rightArm: THREE.Group;
  leftLeg: THREE.Group;
  rightLeg: THREE.Group;
  face?: {
    leftEye: THREE.Group;
    rightEye: THREE.Group;
    leftBrow: THREE.Mesh;
    rightBrow: THREE.Mesh;
    mouth: THREE.Mesh;
    baseHeadY: number;
  };
}

/**
 * Smooth Pixar-lite stylized-cinematic 3D character (NO sharp Roblox cylinder/box joints!).
 * Feet soles always sit precisely at y = 0.0.
 */
export function createArticulatedPerson(
  role: RealPersonRole = "engineer",
  options: { shirtColor?: number; pantsColor?: number; skinColor?: number } = {}
): ArticulatedPersonRig {
  const group = new THREE.Group();

  const skinMat = new THREE.MeshStandardMaterial({
    color: options.skinColor ?? 0xe2ad87,
    roughness: 0.58,
    metalness: 0.02,
    envMapIntensity: 0.65,
  });
  const shoeMat = new THREE.MeshStandardMaterial({ color: 0x2d333d, roughness: 0.65, metalness: 0.08 });
  const soleMat = new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 0.72, metalness: 0.02 });
  const eyeWhiteMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.15, metalness: 0.05 });
  const pupilMat = new THREE.MeshStandardMaterial({ color: 0x161b24, roughness: 0.1, metalness: 0.2 });

  // Curated muted-cinematic wardrobe palette (never harsh Roblox primary RGB!)
  const shirtHex =
    options.shirtColor ??
    (role === "pilot"
      ? 0xf0f4f8
      : role === "inspector"
        ? 0x2e587d
        : role === "citizen"
          ? 0x437a76
          : role === "driver"
            ? 0x5c6d7e
            : 0x344e6c);
  const shirtMat = new THREE.MeshStandardMaterial({
    color: shirtHex,
    roughness: 0.72,
    metalness: 0.04,
    envMapIntensity: 0.6,
  });
  const pantsMat = new THREE.MeshStandardMaterial({
    color: options.pantsColor ?? (role === "pilot" ? 0x223042 : 0x343f4e),
    roughness: 0.78,
    metalness: 0.03,
    envMapIntensity: 0.5,
  });

  // Smooth sculpted capsule torso + collar (replaces boxy Roblox cylinder)
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.185, 0.34, 8, 16), shirtMat);
  torso.position.y = 1.13;
  torso.scale.set(1.16, 1.0, 0.72);
  torso.castShadow = true;
  group.add(torso);

  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.085, 0.024, 8, 16), new THREE.MeshStandardMaterial({ color: 0xeef3f8, roughness: 0.65 }));
  collar.rotation.x = Math.PI / 2;
  collar.position.y = 1.40;
  group.add(collar);

  const belt = new THREE.Mesh(new THREE.CapsuleGeometry(0.17, 0.06, 6, 14), shoeMat);
  belt.position.y = 0.85;
  belt.scale.set(1.14, 1.0, 0.74);
  group.add(belt);

  // Tailored high-visibility safety vest for engineering/technical roles
  if (role === "engineer" || role === "worker" || role === "inspector") {
    const vestMat = new THREE.MeshStandardMaterial({
      color: role === "worker" ? 0xeaa928 : 0xe86c2c,
      roughness: 0.56,
      metalness: 0.06,
      envMapIntensity: 0.7,
    });
    const vest = new THREE.Mesh(new THREE.CapsuleGeometry(0.198, 0.28, 8, 16), vestMat);
    vest.position.y = 1.13;
    vest.scale.set(1.17, 1.0, 0.76);
    vest.castShadow = true;
    group.add(vest);

    const stripeMat = new THREE.MeshStandardMaterial({
      color: 0xeaf2fa,
      emissive: 0x3b5266,
      emissiveIntensity: 0.25,
      roughness: 0.22,
      metalness: 0.72,
    });
    for (const sy of [1.01, 1.15]) {
      const stripe = new THREE.Mesh(new THREE.CylinderGeometry(0.202, 0.198, 0.036, 18), stripeMat);
      stripe.position.y = sy;
      stripe.scale.set(1.17, 1.0, 0.77);
      group.add(stripe);
    }
  }

  // Expressive Stylized-Cinematic Head Group
  const head = new THREE.Group();
  head.position.set(0, 1.43, 0);
  const neck = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.07, 6, 12), skinMat);
  neck.position.y = 0.03;
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.145, 22, 18), skinMat);
  skull.position.y = 0.175;
  skull.scale.set(0.94, 1.06, 0.96);
  skull.castShadow = true;
  head.add(neck, skull);

  // Ears
  for (const side of [-1, 1]) {
    const ear = new THREE.Mesh(new THREE.SphereGeometry(0.028, 8, 8), skinMat);
    ear.position.set(side * 0.132, 0.17, 0);
    ear.scale.set(0.65, 1.15, 0.8);
    head.add(ear);
  }

  // Expressive glossy eyes (individually rigged for lively happy/curious/shocked/thinking expressions!)
  const makeEye = (ex: number) => {
    const eyeGroup = new THREE.Group();
    eyeGroup.position.set(ex, 0.186, 0.122);
    const eyeW = new THREE.Mesh(new THREE.SphereGeometry(0.025, 12, 10), eyeWhiteMat);
    const pupil = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 10), pupilMat);
    pupil.position.set(0, 0, 0.015);
    const catchlight = new THREE.Mesh(new THREE.SphereGeometry(0.0055, 6, 6), eyeWhiteMat);
    catchlight.position.set(0.006, 0.007, 0.024);
    eyeGroup.add(eyeW, pupil, catchlight);
    head.add(eyeGroup);

    const brow = new THREE.Mesh(new THREE.CapsuleGeometry(0.0075, 0.036, 4, 8), shoeMat);
    brow.rotation.z = Math.PI / 2;
    brow.position.set(ex, 0.228, 0.128);
    head.add(brow);
    return { eyeGroup, brow };
  };
  const leftEyeRig = makeEye(-0.048);
  const rightEyeRig = makeEye(0.048);

  const nose = new THREE.Mesh(new THREE.SphereGeometry(0.017, 8, 8), skinMat);
  nose.position.set(0, 0.154, 0.14);
  nose.scale.set(0.9, 1.05, 0.9);
  head.add(nose);

  // Expressive sculpted mouth (animates between smile, curious, shocked "O", and talking)
  const mouthMat = new THREE.MeshStandardMaterial({ color: 0x3b2220, roughness: 0.45, metalness: 0.02 });
  const mouth = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.036, 6, 10), mouthMat);
  mouth.rotation.z = Math.PI / 2;
  mouth.position.set(0, 0.118, 0.132);
  head.add(mouth);

  // Role-specific sculpted headwear / hair
  if (role === "engineer" || role === "worker" || role === "inspector") {
    const hMat = new THREE.MeshStandardMaterial({
      color: role === "engineer" ? 0xf2f6fa : role === "inspector" ? 0xe86b24 : 0xf2be2c,
      roughness: 0.26,
      metalness: 0.15,
      envMapIntensity: 0.95,
    });
    const dome = new THREE.Mesh(new THREE.SphereGeometry(0.16, 20, 14, 0, Math.PI * 2, 0, Math.PI * 0.56), hMat);
    dome.position.y = 0.205;
    dome.castShadow = true;
    const brim = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.018, 8, 22), hMat);
    brim.rotation.x = Math.PI / 2;
    brim.position.set(0, 0.205, 0.015);
    const crest = new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.18, 6, 10), hMat);
    crest.rotation.x = Math.PI / 2;
    crest.position.set(0, 0.34, 0);
    head.add(dome, brim, crest);
  } else if (role === "pilot") {
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.155, 0.138, 0.085, 20), shirtMat);
    cap.position.y = 0.29;
    const visor = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.16, 6, 10), shoeMat);
    visor.rotation.z = Math.PI / 2;
    visor.position.set(0, 0.245, 0.115);
    head.add(cap, visor);
  } else {
    const hairMat = new THREE.MeshStandardMaterial({ color: 0x262220, roughness: 0.82, metalness: 0.04 });
    const hairCap = new THREE.Mesh(new THREE.SphereGeometry(0.154, 18, 14, 0, Math.PI * 2, 0, Math.PI * 0.58), hairMat);
    hairCap.position.set(0, 0.195, -0.012);
    const hairTop = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 10), hairMat);
    hairTop.position.set(0.03, 0.30, 0.04);
    hairTop.scale.set(1.3, 0.65, 1.1);
    head.add(hairCap, hairTop);
  }
  group.add(head);

  // Smooth sculpted Capsule arms
  const makeArm = (side: -1 | 1): THREE.Group => {
    const arm = new THREE.Group();
    arm.position.set(side * 0.255, 1.33, 0);
    const upper = new THREE.Mesh(new THREE.CapsuleGeometry(0.055, 0.20, 8, 12), shirtMat);
    upper.position.y = -0.13;
    upper.castShadow = true;
    const lower = new THREE.Mesh(new THREE.CapsuleGeometry(0.046, 0.19, 8, 12), skinMat);
    lower.position.set(0, -0.37, 0.045);
    lower.rotation.x = -0.24;
    lower.castShadow = true;
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.048, 10, 10), skinMat);
    hand.position.set(0, -0.50, 0.085);
    arm.add(upper, lower, hand);
    return arm;
  };
  const leftArm = makeArm(-1);
  const rightArm = makeArm(1);
  group.add(leftArm, rightArm);

  // Smooth sculpted Capsule legs + rounded sneakers (seamless hip-knee-ankle blend)
  const makeLeg = (side: -1 | 1): THREE.Group => {
    const leg = new THREE.Group();
    leg.position.set(side * 0.105, 0.80, 0);
    const thigh = new THREE.Mesh(new THREE.CapsuleGeometry(0.072, 0.27, 8, 12), pantsMat);
    thigh.position.y = -0.175;
    thigh.castShadow = true;
    const shin = new THREE.Mesh(new THREE.CapsuleGeometry(0.062, 0.27, 8, 12), pantsMat);
    shin.position.y = -0.475;
    shin.castShadow = true;
    const shoeUpper = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.11, 8, 12), shoeMat);
    shoeUpper.rotation.x = Math.PI / 2;
    shoeUpper.position.set(0, -0.695, 0.045);
    shoeUpper.castShadow = true;
    const sole = new THREE.Mesh(new THREE.CapsuleGeometry(0.057, 0.115, 6, 10), soleMat);
    sole.rotation.x = Math.PI / 2;
    sole.scale.set(1.02, 0.45, 1.02);
    sole.position.set(0, -0.738, 0.045);
    leg.add(thigh, shin, shoeUpper, sole);
    return leg;
  };
  const leftLeg = makeLeg(-1);
  const rightLeg = makeLeg(1);
  group.add(leftLeg, rightLeg);

  // Strictly ground shoe soles at y = 0.0
  snapToGround(group, 0);
  return {
    group,
    head,
    leftArm,
    rightArm,
    leftLeg,
    rightLeg,
    face: {
      leftEye: leftEyeRig.eyeGroup,
      rightEye: rightEyeRig.eyeGroup,
      leftBrow: leftEyeRig.brow,
      rightBrow: rightEyeRig.brow,
      mouth,
      baseHeadY: head.position.y,
    },
  };
}

/**
 * Lively, non-stiff spring-animated character controller inspired by top viral explainer pacing.
 * Drives dynamic eye asymmetry (`o O` curious/shocked), eyebrow tilt, mouth motion, head bob,
 * and expressive gestures so 3D characters feel alive instead of stiff mannequins.
 */
export function animateExpressivePerson(
  rig: ArticulatedPersonRig,
  tSec: number,
  expression: PersonExpression = "explaining",
  opts: { walkSpeed?: number; gestureSide?: -1 | 1; phaseOffset?: number } = {}
): void {
  const t = tSec + (opts.phaseOffset ?? 0);
  const side = opts.gestureSide ?? 1;
  const walk = opts.walkSpeed ?? 0;

  // Natural breathing + energetic spring bounce on head
  const breath = Math.sin(t * 2.8) * 0.012;
  const nod =
    expression === "explaining"
      ? Math.sin(t * 5.2) * 0.09
      : expression === "happy"
        ? Math.sin(t * 6.4) * 0.11
        : expression === "shocked"
          ? -0.10 + Math.sin(t * 9.0) * 0.03
          : expression === "curious"
            ? 0.06 + Math.sin(t * 3.4) * 0.05
            : 0.12 + Math.sin(t * 2.2) * 0.04;

  const tiltZ =
    expression === "curious"
      ? 0.16 * Math.sin(Math.min(1, t * 2.2) * (Math.PI / 2)) + Math.sin(t * 2.5) * 0.03
      : expression === "thinking"
        ? -0.14 + Math.sin(t * 2.0) * 0.03
        : expression === "happy"
          ? Math.sin(t * 3.2) * 0.07
          : Math.sin(t * 2.6) * 0.04;

  rig.head.rotation.x = nod;
  rig.head.rotation.z = tiltZ;
  rig.head.rotation.y = Math.sin(t * 1.9) * (expression === "explaining" ? 0.14 : 0.08);
  if (rig.face) {
    rig.head.position.y = rig.face.baseHeadY + breath;
    const { leftEye, rightEye, leftBrow, rightBrow, mouth } = rig.face;
    // Periodic natural blink every ~3.4s
    const blinkCycle = (t % 3.4);
    const blinkScaleY = blinkCycle > 3.26 ? 0.15 : 1.0;

    if (expression === "curious") {
      // Iconic expressive asymmetric eyes (o O) + raised inquisitive brow!
      leftEye.scale.set(0.88, 0.85 * blinkScaleY, 1);
      rightEye.scale.set(1.26, 1.28 * blinkScaleY, 1);
      leftBrow.position.y = 0.224;
      leftBrow.rotation.z = Math.PI / 2 - 0.18;
      rightBrow.position.y = 0.242;
      rightBrow.rotation.z = Math.PI / 2 + 0.22;
      mouth.scale.set(0.75, 0.65, 1);
    } else if (expression === "shocked") {
      leftEye.scale.set(1.32, 1.35 * blinkScaleY, 1);
      rightEye.scale.set(1.32, 1.35 * blinkScaleY, 1);
      leftBrow.position.y = 0.244;
      leftBrow.rotation.z = Math.PI / 2 + 0.15;
      rightBrow.position.y = 0.244;
      rightBrow.rotation.z = Math.PI / 2 - 0.15;
      mouth.scale.set(1.55, 0.85, 1.2); // open "O" gasp
    } else if (expression === "happy") {
      leftEye.scale.set(1.08, 0.68 * blinkScaleY, 1);
      rightEye.scale.set(1.08, 0.68 * blinkScaleY, 1);
      leftBrow.position.y = 0.236;
      leftBrow.rotation.z = Math.PI / 2 + 0.12;
      rightBrow.position.y = 0.236;
      rightBrow.rotation.z = Math.PI / 2 - 0.12;
      mouth.scale.set(1.25, 1.15, 1);
    } else if (expression === "thinking") {
      leftEye.scale.set(1.0, 0.82 * blinkScaleY, 1);
      rightEye.scale.set(1.12, 1.08 * blinkScaleY, 1);
      leftBrow.position.y = 0.220;
      leftBrow.rotation.z = Math.PI / 2 - 0.20;
      rightBrow.position.y = 0.238;
      rightBrow.rotation.z = Math.PI / 2 + 0.14;
      mouth.scale.set(0.68, 0.72, 1);
    } else {
      // "explaining": lively talking mouth + expressive eyebrows
      leftEye.scale.set(1.06, 1.06 * blinkScaleY, 1);
      rightEye.scale.set(1.06, 1.06 * blinkScaleY, 1);
      const browBounce = Math.abs(Math.sin(t * 4.5)) * 0.01;
      leftBrow.position.y = 0.230 + browBounce;
      rightBrow.position.y = 0.230 + browBounce;
      leftBrow.rotation.z = Math.PI / 2 + 0.06;
      rightBrow.rotation.z = Math.PI / 2 - 0.06;
      const talkOpen = 0.75 + Math.abs(Math.sin(t * 11.0)) * 0.85;
      mouth.scale.set(talkOpen, 1.05, 1);
    }
  }

  // Expressive non-stiff arm choreography
  const activeArm = side > 0 ? rig.rightArm : rig.leftArm;
  const idleArm = side > 0 ? rig.leftArm : rig.rightArm;
  if (expression === "shocked") {
    rig.leftArm.rotation.x = -1.15 + Math.sin(t * 8.0) * 0.08;
    rig.leftArm.rotation.z = -0.35;
    rig.rightArm.rotation.x = -1.15 + Math.cos(t * 8.0) * 0.08;
    rig.rightArm.rotation.z = 0.35;
  } else if (expression === "thinking") {
    activeArm.rotation.x = -1.25 + Math.sin(t * 2.4) * 0.04;
    activeArm.rotation.z = -side * 0.22;
    idleArm.rotation.x = -0.18 + Math.sin(t * 2.0) * 0.05;
    idleArm.rotation.z = -side * 0.08;
  } else if (expression === "curious") {
    activeArm.rotation.x = -0.82 + Math.sin(t * 3.8) * 0.12;
    activeArm.rotation.z = side * 0.28;
    idleArm.rotation.x = -0.22 + Math.cos(t * 3.0) * 0.08;
    idleArm.rotation.z = -side * 0.14;
  } else if (expression === "happy") {
    rig.leftArm.rotation.x = -0.55 + Math.sin(t * 5.6) * 0.22;
    rig.leftArm.rotation.z = -0.28;
    rig.rightArm.rotation.x = -0.55 + Math.cos(t * 5.6) * 0.22;
    rig.rightArm.rotation.z = 0.28;
  } else {
    activeArm.rotation.x = -0.78 + Math.sin(t * 4.8) * 0.24;
    activeArm.rotation.z = side * (0.14 + Math.sin(t * 3.2) * 0.08);
    idleArm.rotation.x = -0.25 + Math.sin(t * 3.6 + 1.2) * 0.12;
    idleArm.rotation.z = -side * 0.10;
  }

  // Optional lively walk cycle or natural subtle weight shift
  if (walk > 0.01) {
    const stride = Math.sin(t * walk * 5.0) * 0.42;
    rig.leftLeg.rotation.x = stride;
    rig.rightLeg.rotation.x = -stride;
  } else {
    rig.leftLeg.rotation.x = Math.sin(t * 1.6) * 0.03;
    rig.rightLeg.rotation.x = -Math.sin(t * 1.6) * 0.03;
  }
}

/**
 * Crisp 3D pop-in reaction badge ("?" or "!") to float above curious/shocked characters
 * at hook & open-loop beats. Animate scale with spring overshoot (`1 + Math.sin(...)`).
 */
export function createReactionBubble(
  symbol: "?" | "!" = "?",
  accentHex = 0xffd426
): THREE.Group {
  const g = new THREE.Group();
  const tex = makeCanvasTex(256, 256, (ctx, w, h) => {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = "#18202c";
    ctx.beginPath();
    ctx.arc(w / 2, h / 2, 108, 0, Math.PI * 2);
    ctx.fill();
    ctx.lineWidth = 14;
    ctx.strokeStyle = `#${accentHex.toString(16).padStart(6, "0")}`;
    ctx.stroke();
    ctx.fillStyle = `#${accentHex.toString(16).padStart(6, "0")}`;
    ctx.font = "900 154px Arial, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(symbol, w / 2, h / 2 + 10);
  });

  const badge = new THREE.Mesh(
    new THREE.CircleGeometry(0.24, 24),
    new THREE.MeshBasicMaterial({
      ...(tex ? { map: tex } : { color: accentHex }),
      transparent: true,
      side: THREE.DoubleSide,
      depthWrite: false,
    })
  );
  g.add(badge);
  return g;
}

export function createOrganicTree(scale = 1.0, seed = 1): THREE.Group {
  const g = new THREE.Group();
  const trunkMat = createPbrMaterial("warm_wood", { color: 0x6e4e34, roughness: 0.86 });
  // Rich natural sunlit foliage palette (vibrant realistic greens, never pale/washed-out)
  const topLeafMat = new THREE.MeshStandardMaterial({ color: 0x529c3a, roughness: 0.76, metalness: 0.02, envMapIntensity: 0.55 });
  const midLeafMat = new THREE.MeshStandardMaterial({ color: seed % 2 === 0 ? 0x387d31 : 0x418a36, roughness: 0.78, metalness: 0.02, envMapIntensity: 0.5 });
  const botLeafMat = new THREE.MeshStandardMaterial({ color: 0x265c26, roughness: 0.82, metalness: 0.02, envMapIntensity: 0.45 });

  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.34, 2.9, 12), trunkMat);
  trunk.position.y = 1.45;
  trunk.castShadow = true;
  g.add(trunk);

  const clusters: [number, number, number, number, THREE.Material][] = [
    [0, 3.65, 0, 1.55, midLeafMat],
    [-1.0, 3.15, 0.45, 1.18, botLeafMat],
    [1.0, 3.2, -0.35, 1.22, midLeafMat],
    [0.25, 4.45, 0.22, 1.12, topLeafMat],
    [-0.45, 4.15, -0.45, 1.02, topLeafMat],
    [-0.2, 3.1, -0.85, 1.05, botLeafMat],
  ];
  for (const [cx, cy, cz, r, mat] of clusters) {
    const canopy = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), mat);
    canopy.position.set(cx, cy, cz);
    canopy.scale.set(1.12, 0.88, 1.06);
    canopy.castShadow = true;
    canopy.receiveShadow = true;
    g.add(canopy);
  }
  g.scale.setScalar(scale);
  snapToGround(g, 0);
  return g;
}

export function createCityBuilding(opts: {
  width?: number;
  height?: number;
  depth?: number;
  facadeColor?: string;
  isNight?: boolean;
}): THREE.Group {
  const w = opts.width ?? 12;
  const h = opts.height ?? 30;
  const d = opts.depth ?? 11;
  const isNight = Boolean(opts.isNight);
  const facadeHex = opts.facadeColor ?? "#d6dce3";

  const tex = makeCanvasTex(256, 512, (ctx, cw, ch) => {
    ctx.fillStyle = isNight ? "#1f3045" : facadeHex;
    ctx.fillRect(0, 0, cw, ch);
    const floors = Math.max(4, Math.min(20, Math.round(h / 2.8)));
    const rowH = ch / floors;
    let seed = Math.round(w * 37 + h * 19);
    const rnd = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0xffffffff;
    };
    for (let r = 0; r < floors; r++) {
      const y = r * rowH;
      // Architectural floor slab & subtle shadow lip
      ctx.fillStyle = isNight ? "#132030" : "rgba(30,45,65,0.16)";
      ctx.fillRect(0, y, cw, Math.max(2, rowH * 0.16));
      for (let col = 0; col < 5; col++) {
        const x = 12 + col * 48;
        const lit = rnd() > 0.35;
        if (isNight) {
          ctx.fillStyle = lit ? "#ffd68a" : "#2f4a66";
        } else {
          // Reflective gradient sky-tinted curtain glass
          const g = ctx.createLinearGradient(x, y, x, y + rowH * 0.65);
          g.addColorStop(0, lit ? "#7cb2de" : "#5b89b5");
          g.addColorStop(1, lit ? "#b4d8f2" : "#89b3d6");
          ctx.fillStyle = g;
        }
        ctx.fillRect(x, y + rowH * 0.24, 34, rowH * 0.60);
      }
    }
  });

  const bodyMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    ...(tex ? { map: tex } : {}),
    emissive: isNight ? 0xffc978 : 0x000000,
    ...(isNight && tex ? { emissiveMap: tex } : {}),
    emissiveIntensity: isNight ? 0.52 : 0,
    roughness: 0.42,
    metalness: 0.28,
    envMapIntensity: 0.95,
  });

  const concreteMat = createPbrMaterial("cast_concrete", { color: 0xb0b8c1, roughness: 0.78 });
  const lobbyGlassMat = new THREE.MeshPhysicalMaterial({
    color: 0x7ec0eb,
    roughness: 0.10,
    metalness: 0.25,
    envMapIntensity: 1.25,
  });

  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), bodyMat);
  body.position.y = h / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  // Architectural protruding mid-cornice + lobby overhang canopy (breaks box silhouette!)
  const awning = new THREE.Mesh(new THREE.BoxGeometry(w + 1.2, 0.45, d + 1.4), concreteMat);
  awning.position.y = 3.6;
  const lobby = new THREE.Mesh(new THREE.BoxGeometry(w * 0.72, 3.2, d + 0.12), lobbyGlassMat);
  lobby.position.y = 1.6;
  const parapet = new THREE.Mesh(new THREE.BoxGeometry(w + 0.65, 0.85, d + 0.65), concreteMat);
  parapet.position.y = h + 0.42;
  const penthouse = new THREE.Mesh(new THREE.BoxGeometry(w * 0.48, 2.2, d * 0.48), concreteMat);
  penthouse.position.set(w * 0.1, h + 1.5, 0);
  g.add(awning, lobby, parapet, penthouse);
  return g;
}

/**
 * Sleek beveled modern car (ExtrudeGeometry aerodynamic profile — NOT stacked Roblox boxes!).
 */
export function createDetailedCar(colorHex = 0x326fa8): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshStandardMaterial({
    color: colorHex,
    roughness: 0.22,
    metalness: 0.55,
    envMapIntensity: 1.2,
  });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x8cc8f0,
    roughness: 0.08,
    metalness: 0.35,
    envMapIntensity: 1.4,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x242930, roughness: 0.85, metalness: 0.08 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xd0d8e0, roughness: 0.25, metalness: 0.85, envMapIntensity: 1.1 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0c4, emissiveIntensity: 1.4 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xd9251c, emissiveIntensity: 1.2 });

  // Aerodynamic side profile
  const shape = new THREE.Shape();
  shape.moveTo(-2.15, 0.34);
  shape.lineTo(2.15, 0.34);
  shape.quadraticCurveTo(2.28, 0.68, 2.08, 0.88);
  shape.lineTo(1.12, 0.98);
  shape.lineTo(0.55, 1.52);
  shape.lineTo(-0.98, 1.52);
  shape.lineTo(-1.58, 0.98);
  shape.lineTo(-2.12, 0.90);
  shape.closePath();

  const bodyGeo = new THREE.ExtrudeGeometry(shape, {
    depth: 1.66,
    bevelEnabled: true,
    bevelThickness: 0.11,
    bevelSize: 0.09,
    bevelSegments: 3,
  });
  bodyGeo.translate(0, 0, -0.83);
  const body = new THREE.Mesh(bodyGeo, bodyMat);
  body.castShadow = true;
  g.add(body);

  // Recessed tinted cabin windshield band
  const glass = new THREE.Mesh(new THREE.BoxGeometry(1.95, 0.44, 1.72), glassMat);
  glass.position.set(-0.22, 1.24, 0);
  g.add(glass);

  // Headlights & taillights
  for (const lz of [-0.56, 0.56]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.16, 0.34), headMat);
    hl.position.set(2.22, 0.68, lz);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.16, 0.36), tailMat);
    tl.position.set(-2.18, 0.72, lz);
    g.add(hl, tl);
  }

  // Wheels + alloy rims
  const wGeo = new THREE.CylinderGeometry(0.35, 0.35, 0.24, 18);
  wGeo.rotateX(Math.PI / 2);
  const rGeo = new THREE.CylinderGeometry(0.20, 0.20, 0.26, 12);
  rGeo.rotateX(Math.PI / 2);
  for (const wx of [-1.32, 1.32]) {
    for (const wz of [-0.90, 0.90]) {
      const w = new THREE.Mesh(wGeo, tireMat);
      w.position.set(wx, 0.35, wz);
      w.castShadow = true;
      const r = new THREE.Mesh(rGeo, rimMat);
      r.position.set(wx, 0.35, wz);
      g.add(w, r);
    }
  }
  snapToGround(g, 0);
  return g;
}

export interface RealCityStreetResult {
  group: THREE.Group;
  vehicles: { mesh: THREE.Group; baseX: number; speed: number; z: number }[];
  groundY: number;
}

export function createRealCityStreet(opts: {
  length?: number;
  isNight?: boolean;
  includeHills?: boolean;
  omitFrontSideProps?: boolean;
} = {}): RealCityStreetResult {
  const length = opts.length ?? 180;
  const isNight = Boolean(opts.isNight);
  const omitFrontSideProps = Boolean(opts.omitFrontSideProps);
  const group = new THREE.Group();

  const groundMat = createPbrMaterial("cast_concrete", { color: 0xbac2ca, roughness: 0.84, repeat: [20, 12] });
  const grassMat = new THREE.MeshStandardMaterial({ color: 0x438a36, roughness: 0.88, metalness: 0.02 });
  const roadMat = createPbrMaterial("asphalt", { color: 0x2b313a, roughness: 0.86, repeat: [18, 4] });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf2f5f8, roughness: 0.55 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x262c35, roughness: 0.78 });
  const steelMat = createPbrMaterial("brushed_steel", { color: 0xa4b0bc, roughness: 0.32, metalness: 0.78 });
  const lampGlow = new THREE.MeshStandardMaterial({
    color: 0xfff4d6,
    emissive: 0xffd584,
    emissiveIntensity: isNight ? 2.2 : 0.45,
  });

  const baseGround = new THREE.Mesh(new THREE.BoxGeometry(length + 40, 1.0, 140), groundMat);
  baseGround.position.set(0, -0.5, 0);
  baseGround.receiveShadow = true;
  group.add(baseGround);

  const road = new THREE.Mesh(new THREE.BoxGeometry(length, 0.08, 18), roadMat);
  road.position.set(0, 0.04, 0);
  road.receiveShadow = true;
  group.add(road);

  const median = new THREE.Mesh(new THREE.BoxGeometry(length, 0.14, 3.2), grassMat);
  median.position.set(0, 0.07, 0);
  median.receiveShadow = true;
  group.add(median);

  for (let x = -length / 2 + 2; x <= length / 2 - 2; x += 4) {
    const isWhite = Math.floor((x + length / 2) / 4) % 2 === 0;
    const curbM = isWhite ? whiteMat : darkMat;
    for (const cz of [-9.1, -1.7, 1.7, 9.1]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(3.9, 0.18, 0.35), curbM);
      curb.position.set(x, 0.09, cz);
      group.add(curb);
    }
    if (Math.abs(x) % 8 < 4) {
      for (const lz of [-5.4, 5.4]) {
        const dash = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.03, 0.24), whiteMat);
        dash.position.set(x, 0.09, lz);
        group.add(dash);
      }
    }
  }

  for (let x = -72; x <= 72; x += 18) {
    for (const side of [-1, 1]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 6.2, 10), steelMat);
      pole.position.set(x, 3.1, side * 10.2);
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.14, 1.6), steelMat);
      arm.position.set(x, 6.1, side * 9.5);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.45, 0.18, 0.75), lampGlow);
      head.position.set(x, 5.95, side * 8.8);
      group.add(pole, arm, head);

      if (!(omitFrontSideProps && side === 1 && Math.abs(x + 9) < 26)) {
        const tree = createOrganicTree(0.95 + ((Math.abs(x) % 3) * 0.14), Math.abs(x));
        tree.position.set(x + 9, 0, side * 12.6);
        group.add(tree);
      }
    }
  }

  // Curated warm modern architectural palette
  const facadePalette = ["#d8dfe6", "#cbd3dc", "#e3dbd0", "#c2ceda", "#dbd3c5"];
  for (let i = 0; i < 8; i++) {
    const bx = -70 + i * 20;
    const bh1 = 24 + ((i * 11) % 24);
    const bh2 = 20 + ((i * 13) % 22);
    const bBack = createCityBuilding({
      width: 14,
      height: bh1,
      depth: 12,
      facadeColor: facadePalette[i % facadePalette.length],
      isNight,
    });
    bBack.position.set(bx, 0, -24);
    group.add(bBack);
    // Keep front-facing camera corridor clear when omitFrontSideProps is enabled
    if (!(omitFrontSideProps && Math.abs(bx + 6) < 42)) {
      const bFront = createCityBuilding({
        width: 13,
        height: bh2,
        depth: 11,
        facadeColor: facadePalette[(i + 2) % facadePalette.length],
        isNight,
      });
      bFront.position.set(bx + 6, 0, 26);
      group.add(bFront);
    }
  }

  if (opts.includeHills !== false) {
    const hills = createSculptedTerrain({
      width: 240,
      depth: 90,
      segments: 40,
      maxHeight: 28,
      seed: 37,
      color: isNight ? 0x2c3b47 : 0x628564,
      roughness: 0.92,
    });
    hills.position.set(0, -1, -86);
    group.add(hills);
  }

  // Sleek cinematic vehicle fleet (sedans + heavy cargo trucks for authentic highway scale!)
  const carColors = [0xc9493b, 0x356ea8, 0xdca538, 0xeaeef2, 0x3b8072, 0xd46a34];
  const vehicles: RealCityStreetResult["vehicles"] = [];
  for (let i = 0; i < 6; i++) {
    const isTruck = i === 1 || i === 4;
    const veh = isTruck
      ? createDetailedTruck("cargo", i === 1 ? 0xd96b27 : 0x2f6394)
      : createDetailedCar(carColors[i % carColors.length]);
    const laneZ = i % 2 === 0 ? -4.2 : 4.2;
    const speed = i % 2 === 0 ? 7.5 : -7.5;
    const baseX = -65 + i * 24;
    veh.position.set(baseX, 0.08, laneZ);
    if (speed < 0) veh.rotation.y = Math.PI;
    group.add(veh);
    vehicles.push({ mesh: veh, baseX, speed, z: laneZ });
  }

  return { group, vehicles, groundY: 0.08 };
}

// ============================================================================
// V7 LAYERED WORLD KIT: ACTIVE WORKER MOTIONS, SCAFFOLDING & EQUIPMENT
// ============================================================================

export type WorkerActionMode =
  | "idle_breathing"
  | "inspecting_clipboard"
  | "operating_lever"
  | "walking_patrol"
  | "pointing_explaining";

/**
 * Guarantees NO worker/character ever appears frozen in static T-pose!
 * Drives subtle natural breathing, weight shift, head scan, or active tool/equipment work.
 */
export function animateWorkerAction(
  rig: ArticulatedPersonRig,
  tSec: number,
  action: WorkerActionMode = "idle_breathing",
  phaseOffset = 0
): void {
  const t = tSec + phaseOffset;
  const breath = Math.sin(t * 2.2);
  const scan = Math.sin(t * 1.15);

  if (action === "idle_breathing") {
    rig.head.rotation.y = scan * 0.22;
    rig.head.rotation.x = Math.sin(t * 1.7) * 0.07;
    rig.leftArm.rotation.x = -0.14 + breath * 0.06;
    rig.leftArm.rotation.z = 0.08;
    rig.rightArm.rotation.x = -0.18 - breath * 0.06;
    rig.rightArm.rotation.z = -0.08;
    rig.leftLeg.rotation.x = 0.02 * breath;
    rig.rightLeg.rotation.x = -0.02 * breath;
    rig.group.scale.y = 1 + breath * 0.008;
    return;
  }

  if (action === "inspecting_clipboard") {
    rig.head.rotation.x = 0.22 + Math.sin(t * 2.5) * 0.08;
    rig.head.rotation.y = Math.sin(t * 1.3) * 0.16;
    rig.leftArm.rotation.x = -0.82 + breath * 0.04;
    rig.leftArm.rotation.z = 0.16;
    rig.rightArm.rotation.x = -0.68 + Math.sin(t * 4.2) * 0.12;
    rig.rightArm.rotation.z = -0.18;
    rig.group.scale.y = 1 + breath * 0.007;
    return;
  }

  if (action === "operating_lever") {
    const pull = Math.sin(t * 2.6);
    rig.head.rotation.x = 0.10 + pull * 0.06;
    rig.head.rotation.y = -0.15 + pull * 0.10;
    rig.rightArm.rotation.x = -0.95 + pull * 0.32;
    rig.rightArm.rotation.z = -0.10;
    rig.leftArm.rotation.x = -0.45 - pull * 0.12;
    rig.leftArm.rotation.z = 0.12;
    rig.group.scale.y = 1 + breath * 0.008;
    return;
  }

  if (action === "walking_patrol") {
    const stride = Math.sin(t * 4.8);
    rig.leftLeg.rotation.x = stride * 0.42;
    rig.rightLeg.rotation.x = -stride * 0.42;
    rig.leftArm.rotation.x = -stride * 0.36;
    rig.rightArm.rotation.x = stride * 0.36;
    rig.head.rotation.y = Math.sin(t * 1.6) * 0.14;
    rig.group.position.y = Math.abs(Math.sin(t * 4.8)) * 0.04;
    return;
  }

  // pointing_explaining
  rig.head.rotation.y = Math.sin(t * 2.0) * 0.18;
  rig.head.rotation.x = -0.06 + breath * 0.05;
  rig.rightArm.rotation.x = -1.32 + Math.sin(t * 3.4) * 0.14;
  rig.rightArm.rotation.z = -0.22;
  rig.leftArm.rotation.x = -0.32 + breath * 0.08;
  rig.leftArm.rotation.z = 0.14;
  rig.group.scale.y = 1 + breath * 0.008;
}

/**
 * Modular multi-tier steel construction scaffolding tower (pipes, cross-bracing, timber planks,
 * safety toe-boards, and ladder) — grounded strictly at y = 0 via snapToGround.
 */
export function createScaffoldingTower(opts: {
  tiers?: number;
  width?: number;
  depth?: number;
  tierHeight?: number;
} = {}): THREE.Group {
  const tiers = Math.max(1, Math.min(6, opts.tiers ?? 3));
  const width = opts.width ?? 3.6;
  const depth = opts.depth ?? 1.5;
  const tierH = opts.tierHeight ?? 2.1;
  const totalH = tiers * tierH;

  const group = new THREE.Group();
  const steelMat = createPbrMaterial("brushed_steel", { color: 0x9aa4ae, roughness: 0.42, metalness: 0.78 });
  const plankMat = new THREE.MeshStandardMaterial({ color: 0xb08251, roughness: 0.82, metalness: 0.02 });
  const safetyMat = new THREE.MeshStandardMaterial({ color: 0xe6a825, roughness: 0.55, metalness: 0.15 });

  // 4 vertical galvanized poles
  for (const sx of [-width / 2, width / 2]) {
    for (const sz of [-depth / 2, depth / 2]) {
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.045, totalH, 10), steelMat);
      pole.position.set(sx, totalH / 2, sz);
      pole.castShadow = true;
      group.add(pole);
    }
  }

  const braceLen = Math.hypot(width, tierH);
  const braceAngle = Math.atan2(tierH, width);

  for (let t = 0; t < tiers; t++) {
    const yBase = t * tierH;
    const yDeck = (t + 1) * tierH;

    // Timber walkway planks + yellow safety toe-board
    const deck = new THREE.Mesh(new THREE.BoxGeometry(width + 0.16, 0.08, depth - 0.12), plankMat);
    deck.position.set(0, yDeck, 0);
    deck.castShadow = true;
    deck.receiveShadow = true;
    group.add(deck);

    const guard = new THREE.Mesh(new THREE.BoxGeometry(width, 0.14, 0.04), safetyMat);
    guard.position.set(0, yDeck + 0.95, depth / 2);
    guard.castShadow = true;
    group.add(guard);

    // X-bracing on back face
    for (const sign of [-1, 1]) {
      const brace = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, braceLen, 8), steelMat);
      brace.position.set(0, yBase + tierH / 2, -depth / 2);
      brace.rotation.z = sign * (Math.PI / 2 - braceAngle);
      group.add(brace);
    }
  }

  snapToGround(group, 0);
  return group;
}

export type ConstructionEquipmentKind =
  | "safety_barrier"
  | "cone_cluster"
  | "generator"
  | "tool_crate";

/**
 * Grounded industrial/engineering site equipment props for physical worker interaction & foreground depth.
 */
export function createConstructionEquipment(kind: ConstructionEquipmentKind): THREE.Group {
  const group = new THREE.Group();
  const darkSteel = createPbrMaterial("brushed_steel", { color: 0x353c45, roughness: 0.48, metalness: 0.72 });
  const orangeMat = new THREE.MeshStandardMaterial({ color: 0xe36222, roughness: 0.52, metalness: 0.08 });
  const yellowMat = new THREE.MeshStandardMaterial({ color: 0xebaf26, roughness: 0.50, metalness: 0.12 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf0f2f5, roughness: 0.55 });

  if (kind === "safety_barrier") {
    const bar = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.28, 0.08), orangeMat);
    bar.position.y = 0.88;
    bar.castShadow = true;
    group.add(bar);
    for (const sx of [-0.6, 0, 0.6]) {
      const stripe = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.29, 0.09), whiteMat);
      stripe.position.set(sx, 0.88, 0);
      group.add(stripe);
    }
    for (const lx of [-0.88, 0.88]) {
      const post = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.05, 0.09), darkSteel);
      post.position.set(lx, 0.525, 0);
      post.castShadow = true;
      group.add(post);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.06, 0.56), darkSteel);
      foot.position.set(lx, 0.03, 0);
      group.add(foot);
    }
  } else if (kind === "cone_cluster") {
    // Stylized safety bollards using CylinderGeometry (no ConeGeometry per V6 strict rule!)
    const offsets: [number, number][] = [[0, 0], [0.85, 0.25], [-0.75, 0.4]];
    for (const [ox, oz] of offsets) {
      const base = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.05, 0.36), darkSteel);
      base.position.set(ox, 0.025, oz);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.14, 0.62, 12), orangeMat);
      body.position.set(ox, 0.36, oz);
      body.castShadow = true;
      const band = new THREE.Mesh(new THREE.CylinderGeometry(0.085, 0.105, 0.14, 12), whiteMat);
      band.position.set(ox, 0.42, oz);
      group.add(base, body, band);
    }
  } else if (kind === "generator") {
    const chassis = new THREE.Mesh(new THREE.BoxGeometry(1.85, 1.05, 0.98), yellowMat);
    chassis.position.y = 0.62;
    chassis.castShadow = true;
    chassis.receiveShadow = true;
    const skid = new THREE.Mesh(new THREE.BoxGeometry(1.96, 0.12, 1.06), darkSteel);
    skid.position.y = 0.06;
    const grille = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.52, 0.05), darkSteel);
    grille.position.set(-0.35, 0.65, 0.49);
    const exhaust = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.45, 10), darkSteel);
    exhaust.position.set(0.62, 1.32, -0.2);
    group.add(chassis, skid, grille, exhaust);
  } else {
    // tool_crate
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.58, 0.62), orangeMat);
    crate.position.y = 0.29;
    crate.castShadow = true;
    crate.receiveShadow = true;
    const lid = new THREE.Mesh(new THREE.BoxGeometry(1.0, 0.08, 0.66), darkSteel);
    lid.position.y = 0.60;
    group.add(crate, lid);
  }

  snapToGround(group, 0);
  return group;
}

export interface LayeredBackdropResult {
  group: THREE.Group;
  vehicles: RealCityStreetResult["vehicles"];
  workers: Array<{ rig: ArticulatedPersonRig; action: WorkerActionMode; phase: number }>;
  update: (tSec: number) => void;
}

/**
 * One-call V7 Layered Engineering World Builder (Background skyline/hills + Midground road/cars/trees/
 * scaffolding/equipment/active workers + Foreground framing depth).
 * Eliminates empty void backgrounds and slashes per-episode LLM code size & tokens!
 */
export function createLayeredEngineeringBackdrop(opts: {
  mood?: LightingMood;
  includeScaffolding?: boolean;
  includeWorkers?: boolean;
  streetZOffset?: number;
} = {}): LayeredBackdropResult {
  const mood = opts.mood ?? "day_outdoor";
  const group = new THREE.Group();
  group.name = "v7_layered_engineering_backdrop";

  // 1. Bright Sky Dome + Volumetric Clouds
  const sky = createBrightSkyDome(mood);
  group.add(sky);

  // 2. Real City Street (Asphalt, Sidewalks, Buildings, Sculpted Hills, Cars)
  // omitFrontSideProps keeps the front camera corridor (z > +11) unobstructed for wide establishing shots!
  const street = createRealCityStreet({
    isNight: mood === "night_industrial",
    includeHills: true,
    omitFrontSideProps: true,
  });
  if (opts.streetZOffset) {
    street.group.position.z = opts.streetZOffset;
  }
  group.add(street.group);

  // 3. Organic Trees framing midground/background depth (clear of central camera sightline)
  const treeCoords: [number, number, number][] = [
    [-18, 0, -14],
    [-8, 0, -16],
    [14, 0, -15],
    [24, 0, -13],
    [-28, 0, 14],
    [28, 0, 15],
  ];
  treeCoords.forEach(([tx, ty, tz], idx) => {
    const tr = createOrganicTree(0.95 + (idx % 3) * 0.22, idx + 3);
    tr.position.set(tx, ty, tz);
    snapToGround(tr, 0);
    group.add(tr);
  });

  // 4. Scaffolding + Site Equipment STRICTLY on sidewalks (|z| >= 9.6) — NEVER in traffic lanes (z = ±4.2)!
  if (opts.includeScaffolding !== false) {
    const scaff = createScaffoldingTower({ tiers: 3, width: 4.0, depth: 1.6 });
    scaff.position.set(-10.5, 0, -11.2);
    scaff.rotation.y = 0.16;
    group.add(scaff);

    const gen = createConstructionEquipment("generator");
    gen.position.set(9.2, 0, -10.8);
    gen.rotation.y = -0.35;
    group.add(gen);

    const bar1 = createConstructionEquipment("safety_barrier");
    bar1.position.set(-5.2, 0, 9.6);
    bar1.rotation.y = 0.08;
    const bar2 = createConstructionEquipment("safety_barrier");
    bar2.position.set(6.4, 0, 9.6);
    bar2.rotation.y = -0.10;
    const cones = createConstructionEquipment("cone_cluster");
    cones.position.set(4.6, 0, 9.8);
    const crate = createConstructionEquipment("tool_crate");
    crate.position.set(-7.4, 0, -10.6);
    group.add(bar1, bar2, cones, crate);
  }

  // 5. Active Animated Engineers/Workers strictly on safe sidewalks (NEVER on road lanes!)
  const workers: LayeredBackdropResult["workers"] = [];
  if (opts.includeWorkers !== false) {
    const specs: Array<{ role: RealPersonRole; pos: [number, number]; rotY: number; action: WorkerActionMode; phase: number }> = [
      { role: "engineer", pos: [-6.4, -10.2], rotY: 0.45, action: "inspecting_clipboard", phase: 0.0 },
      { role: "worker", pos: [7.8, -10.4], rotY: -0.65, action: "operating_lever", phase: 1.4 },
      { role: "inspector", pos: [6.4, 10.8], rotY: -2.5, action: "pointing_explaining", phase: 2.7 },
    ];
    for (const sp of specs) {
      const rig = createArticulatedPerson(sp.role);
      rig.group.position.set(sp.pos[0], 0, sp.pos[1]);
      rig.group.rotation.y = sp.rotY;
      snapToGround(rig.group, 0);
      group.add(rig.group);
      workers.push({ rig, action: sp.action, phase: sp.phase });
    }
  }

  return {
    group,
    vehicles: street.vehicles,
    workers,
    update: (tSec: number) => {
      for (const v of street.vehicles) {
        const span = 150;
        const wrapped = ((((v.baseX + v.speed * tSec) + span / 2) % span) + span) % span - span / 2;
        v.mesh.position.x = wrapped;
      }
      for (const w of workers) {
        animateWorkerAction(w.rig, tSec, w.action, w.phase);
      }
    },
  };
}

/**
 * Heavy 6-wheel construction/highway truck ("cargo" box truck or "flatbed" precast carrier).
 * Faces +X by default and grounds cleanly at y = 0.
 */
export function createDetailedTruck(
  kind: "cargo" | "flatbed" = "cargo",
  cabColor = 0xd96b27
): THREE.Group {
  const g = new THREE.Group();
  const cabMat = new THREE.MeshStandardMaterial({ color: cabColor, roughness: 0.34, metalness: 0.32 });
  const cargoMat = new THREE.MeshStandardMaterial({ color: 0xe6ebf0, roughness: 0.58, metalness: 0.12 });
  const chassisMat = createPbrMaterial("brushed_steel", { color: 0x2c333d, roughness: 0.55, metalness: 0.72 });
  const deckWoodMat = new THREE.MeshStandardMaterial({ color: 0x9e7447, roughness: 0.85, metalness: 0.04 });
  const glassMat = new THREE.MeshStandardMaterial({ color: 0x263b52, roughness: 0.12, metalness: 0.65 });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x20252b, roughness: 0.88, metalness: 0.06 });
  const rimMat = new THREE.MeshStandardMaterial({ color: 0xcbd4dd, roughness: 0.28, metalness: 0.82 });
  const headMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff0c4, emissiveIntensity: 1.4 });
  const tailMat = new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xd9251c, emissiveIntensity: 1.2 });

  // Heavy steel chassis frame
  const chassis = new THREE.Mesh(new THREE.BoxGeometry(7.2, 0.36, 1.95), chassisMat);
  chassis.position.set(0, 0.76, 0);
  chassis.castShadow = true;
  g.add(chassis);

  // Forward cab (+X front)
  const cab = new THREE.Mesh(new THREE.BoxGeometry(2.05, 1.95, 2.08), cabMat);
  cab.position.set(2.55, 1.88, 0);
  cab.castShadow = true;
  cab.receiveShadow = true;
  g.add(cab);

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.76, 1.88), glassMat);
  windshield.position.set(3.56, 2.25, 0);
  const sideGlass = new THREE.Mesh(new THREE.BoxGeometry(1.15, 0.72, 2.12), glassMat);
  sideGlass.position.set(2.85, 2.25, 0);
  const grille = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.52, 1.42), chassisMat);
  grille.position.set(3.57, 1.38, 0);
  const bumper = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.32, 2.18), chassisMat);
  bumper.position.set(3.62, 0.82, 0);
  g.add(windshield, sideGlass, grille, bumper);

  for (const lz of [-0.74, 0.74]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.22, 0.34), headMat);
    hl.position.set(3.60, 1.18, lz);
    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.10, 0.22, 0.34), tailMat);
    tl.position.set(-3.62, 0.88, lz);
    g.add(hl, tl);
  }

  if (kind === "cargo") {
    const box = new THREE.Mesh(new THREE.BoxGeometry(5.05, 2.48, 2.24), cargoMat);
    box.position.set(-1.12, 2.22, 0);
    box.castShadow = true;
    box.receiveShadow = true;
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(5.07, 0.28, 2.26), cabMat);
    stripe.position.set(-1.12, 1.36, 0);
    g.add(box, stripe);
  } else {
    // Flatbed precast deck + headboard rack
    const bed = new THREE.Mesh(new THREE.BoxGeometry(5.15, 0.22, 2.26), deckWoodMat);
    bed.position.set(-1.10, 1.06, 0);
    bed.castShadow = true;
    bed.receiveShadow = true;
    const rack = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.55, 2.18), chassisMat);
    rack.position.set(1.38, 1.85, 0);
    g.add(bed, rack);
  }

  // 6 heavy truck tires (1 front axle + 2 rear tandem axles)
  const wGeo = new THREE.CylinderGeometry(0.48, 0.48, 0.32, 16);
  wGeo.rotateX(Math.PI / 2);
  const rGeo = new THREE.CylinderGeometry(0.25, 0.25, 0.35, 12);
  rGeo.rotateX(Math.PI / 2);
  for (const wx of [2.55, -1.65, -2.75]) {
    for (const wz of [-1.04, 1.04]) {
      const w = new THREE.Mesh(wGeo, tireMat);
      w.position.set(wx, 0.48, wz);
      w.castShadow = true;
      const r = new THREE.Mesh(rGeo, rimMat);
      r.position.set(wx, 0.48, wz);
      g.add(w, r);
    }
  }

  snapToGround(g, 0);
  return g;
}

export interface TowerCraneRig {
  group: THREE.Group;
  slewPivot: THREE.Group;
  trolley: THREE.Group;
  hookGroup: THREE.Group;
  setPose: (opts: { slewRad?: number; trolleyX?: number; hookDrop?: number }) => void;
}

/**
 * Full articulated Construction Tower Crane (lattice mast, operator cab, counterweights,
 * jib, sliding trolley, dynamic steel hoist cables, hook block & 4-point spreader slings).
 * Attach any hoisted payload directly to `crane.hookGroup` so it lifts, swings & lowers smoothly!
 */
export function createArticulatedTowerCrane(opts: {
  mastHeight?: number;
  jibLength?: number;
  counterJibLength?: number;
} = {}): TowerCraneRig {
  const mastH = opts.mastHeight ?? 20.0;
  const jibL = opts.jibLength ?? 17.5;
  const counterL = opts.counterJibLength ?? 6.2;

  const group = new THREE.Group();
  const yellowMat = createPbrMaterial("brushed_steel", { color: 0xf0b21a, roughness: 0.42, metalness: 0.42 });
  const darkSteel = createPbrMaterial("brushed_steel", { color: 0x2f3742, roughness: 0.40, metalness: 0.78 });
  const redAccent = createPbrMaterial("brushed_steel", { color: 0xd64030, roughness: 0.40, metalness: 0.45 });
  const concreteMat = createPbrMaterial("cast_concrete", { color: 0xb9b6ae, roughness: 0.88, repeat: [1, 1] });
  const cabGlass = new THREE.MeshStandardMaterial({ color: 0x3b6c94, roughness: 0.14, metalness: 0.55 });

  // Heavy concrete ballast foundation base
  const base = new THREE.Mesh(new THREE.BoxGeometry(3.2, 0.85, 3.2), concreteMat);
  base.position.y = 0.425;
  base.castShadow = true;
  base.receiveShadow = true;
  group.add(base);

  // Lattice tower mast (4 vertical chords + horizontal rungs + diagonal braces)
  const mw = 1.25;
  for (const sx of [-mw / 2, mw / 2]) {
    for (const sz of [-mw / 2, mw / 2]) {
      const chord = new THREE.Mesh(new THREE.BoxGeometry(0.14, mastH, 0.14), yellowMat);
      chord.position.set(sx, mastH / 2 + 0.85, sz);
      chord.castShadow = true;
      group.add(chord);
    }
  }
  const segH = 2.0;
  const numSegs = Math.floor(mastH / segH);
  for (let i = 0; i < numSegs; i++) {
    const yb = 0.85 + i * segH;
    for (const sz of [-mw / 2, mw / 2]) {
      const rung = new THREE.Mesh(new THREE.BoxGeometry(mw, 0.08, 0.08), yellowMat);
      rung.position.set(0, yb + segH, sz);
      const diag = new THREE.Mesh(new THREE.BoxGeometry(Math.hypot(mw, segH), 0.07, 0.07), yellowMat);
      diag.position.set(0, yb + segH / 2, sz);
      diag.rotation.z = (i % 2 === 0 ? 1 : -1) * Math.atan2(segH, mw);
      group.add(rung, diag);
    }
  }

  // Rotating slew pivot at top of mast
  const slewPivot = new THREE.Group();
  slewPivot.position.set(0, mastH + 0.9, 0);
  group.add(slewPivot);

  const slewRing = new THREE.Mesh(new THREE.CylinderGeometry(0.85, 0.85, 0.55, 16), darkSteel);
  slewPivot.add(slewRing);

  // Operator cabin beside mast top
  const cabBody = new THREE.Mesh(new THREE.BoxGeometry(1.55, 1.85, 1.35), yellowMat);
  cabBody.position.set(0.85, 0.95, 1.25);
  cabBody.castShadow = true;
  const cabWin = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.15, 1.12), cabGlass);
  cabWin.position.set(1.62, 1.05, 1.25);
  slewPivot.add(cabBody, cabWin);

  // Apex mast peak + steel pendant tie cables
  const apexH = 3.6;
  const apexL = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, apexH, 8), yellowMat);
  apexL.position.set(0, 0.3 + apexH / 2, -0.42);
  const apexR = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.12, apexH, 8), yellowMat);
  apexR.position.set(0, 0.3 + apexH / 2, 0.42);
  slewPivot.add(apexL, apexR);

  // Main Jib extending toward +X
  const jibTop = new THREE.Mesh(new THREE.BoxGeometry(jibL, 0.16, 0.16), yellowMat);
  jibTop.position.set(jibL / 2, 1.45, 0);
  jibTop.castShadow = true;
  slewPivot.add(jibTop);
  for (const sz of [-0.52, 0.52]) {
    const jibBot = new THREE.Mesh(new THREE.BoxGeometry(jibL, 0.14, 0.14), yellowMat);
    jibBot.position.set(jibL / 2, 0.25, sz);
    jibBot.castShadow = true;
    slewPivot.add(jibBot);
  }
  for (let x = 1.2; x < jibL; x += 2.2) {
    for (const sz of [-0.52, 0.52]) {
      const strut = new THREE.Mesh(new THREE.BoxGeometry(0.09, 1.28, 0.09), yellowMat);
      strut.position.set(x, 0.85, sz * 0.5);
      strut.rotation.x = sz > 0 ? -0.36 : 0.36;
      slewPivot.add(strut);
    }
  }

  // Counter-Jib extending toward -X + heavy concrete counterweight blocks
  const cJib = new THREE.Mesh(new THREE.BoxGeometry(counterL, 0.32, 1.05), yellowMat);
  cJib.position.set(-counterL / 2, 0.45, 0);
  cJib.castShadow = true;
  const cw = new THREE.Mesh(new THREE.BoxGeometry(1.9, 1.45, 1.35), concreteMat);
  cw.position.set(-counterL + 0.95, 0.85, 0);
  cw.castShadow = true;
  slewPivot.add(cJib, cw);

  // Guy/pendant steel cables from apex to main jib and counter-jib
  const addTie = (x1: number, y1: number, x2: number, y2: number) => {
    const len = Math.hypot(x2 - x1, y2 - y1);
    const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.035, len, 6), darkSteel);
    tie.position.set((x1 + x2) / 2, (y1 + y2) / 2, 0);
    tie.rotation.z = Math.atan2(y2 - y1, x2 - x1) - Math.PI / 2;
    slewPivot.add(tie);
  };
  addTie(0, 3.85, jibL * 0.72, 1.45);
  addTie(0, 3.85, -counterL + 0.4, 0.65);

  // Sliding Red Trolley along Main Jib (+X)
  const trolley = new THREE.Group();
  trolley.position.set(jibL * 0.65, 0.12, 0);
  const trolleyBox = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.42, 1.28), redAccent);
  trolleyBox.castShadow = true;
  trolley.add(trolleyBox);
  slewPivot.add(trolley);

  // Dynamic Hoist Cables (twin steel wire ropes)
  const cableGroup = new THREE.Group();
  const cableL = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 6), darkSteel);
  cableL.position.z = -0.22;
  const cableR = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 1.0, 6), darkSteel);
  cableR.position.z = 0.22;
  cableGroup.add(cableL, cableR);
  trolley.add(cableGroup);

  // Hook Block + Yellow Spreader Beam + 4 Angled Steel Rigging Slings
  const hookGroup = new THREE.Group();
  const hookBlock = new THREE.Mesh(new THREE.BoxGeometry(0.65, 0.65, 0.55), yellowMat);
  hookBlock.position.y = 0.25;
  hookBlock.castShadow = true;
  const hookStripe = new THREE.Mesh(new THREE.BoxGeometry(0.67, 0.18, 0.57), darkSteel);
  hookStripe.position.y = 0.25;
  const spreader = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.24, 0.32), redAccent);
  spreader.position.y = -0.45;
  spreader.castShadow = true;
  hookGroup.add(hookBlock, hookStripe, spreader);

  // 4 rigging slings hanging from spreader bar down to payload corners (y = -0.5 to -2.0)
  for (const sx of [-0.95, 0.95]) {
    for (const sz of [-0.95, 0.95]) {
      const slingLen = Math.hypot(0.18, 1.55, sz);
      const sling = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, slingLen, 6), darkSteel);
      sling.position.set(sx, -1.22, sz * 0.5);
      sling.rotation.x = sz > 0 ? -0.52 : 0.52;
      hookGroup.add(sling);
    }
  }
  trolley.add(hookGroup);

  const setPose = (pose: { slewRad?: number; trolleyX?: number; hookDrop?: number }) => {
    if (pose.slewRad !== undefined) slewPivot.rotation.y = pose.slewRad;
    if (pose.trolleyX !== undefined) {
      trolley.position.x = Math.max(2.2, Math.min(jibL - 1.2, pose.trolleyX));
    }
    const drop = Math.max(1.2, pose.hookDrop ?? 5.5);
    cableGroup.scale.y = drop;
    cableGroup.position.y = -drop / 2;
    hookGroup.position.y = -drop;
  };
  setPose({ slewRad: 0, trolleyX: jibL * 0.65, hookDrop: 5.5 });

  snapToGround(group, 0);
  return { group, slewPivot, trolley, hookGroup, setPose };
}
