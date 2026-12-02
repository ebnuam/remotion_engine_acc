# Kok Iso Yo? Pro V7 — 3D Engine API Cheatsheet (Token-Saver)
*Read ONLY this 55-line cheatsheet instead of reading `realWorldAssets.ts` (1,530 lines) or `cinematicRealism.ts` (580 lines)!*

## 1. Stage & Shorts-Safe Overlay (`src/shared/doc3d/StageDoc3D.tsx`)
```tsx
import { DocWorldAdapter, ShortsSafeLabel, SHORTS_SAFE_ZONE, StageDoc3D } from "../shared/doc3d/StageDoc3D";
// DocWorldAdapter = { root: THREE.Object3D; load?: () => Promise<void>; update(frame, fps, camera, scene): void; dispose?: () => void }
// <StageDoc3D use3D={true} createWorld={createWorld} backgroundHex="#7bb8ec"
//   cinematicPost={false} dofStrength={0} gradePreset="day"
//   hookTitle={{ line1: "LINE 1", line2: "LINE 2?!", durationFrames: 84 }}
//   renderOverlay={(f) => f < 92 ? null : <ShortsSafeLabel text={shot.onScreenLabel} position="top" accentColor="#FFD426" />} />
```
- Always use `cinematicPost={false}` and `dofStrength={0}` on CPU VPS (`--gl=swangle`) for native single-pass `ACESFilmicToneMapping` + Sky IBL + `PCFSoftShadowMap` (2–3× faster, sharper on mobile).

## 2. Lighting, PBR Materials & Smootherstep Camera (`src/shared/doc3d/cinematicRealism.ts`)
```ts
import {
  applyCinematicRig,        // (scene, mood: "day_outdoor"|"golden_hour"|"night_industrial"|"studio_macro"|"underwater_deep", { shadowExtent?: 34 })
                            // Returns { group, keyLight, fillLight, rimLight, hemiLight, backgroundHex } — CREATE ONLY 1 RIG & re-tint for golden_hour!
  createPbrMaterial,        // (preset: "cast_concrete"|"brushed_steel"|"asphalt"|"warm_wood"|"ocean_water"|..., { color?, roughness?, metalness?, repeat?: [number,number] })
  smootherstep,             // (t: 0..1) => Perlin quintic ease-in/out
  interpolateCameraPose,    // (camera, from: CameraPose, to: CameraPose, rawT, { impactFrame?, impactStrength?: 0.10, minCameraY?: 1.4 })
  applyCameraSightlineGuard,// (camera, target: [x,y,z], occluders: THREE.Object3D[], minClearance?: 0.9, ignoreWithinTargetRadius?: 2.0)
                            // CRITICAL: NEVER pass the hero target mesh itself inside `occluders`! Only external obstructions.
  frameHeroSafe9x16,        // (camera, target, { width, height, depth? }, { shotType?, azimuthDeg?, elevationDeg?, progress?, dollyFactor?, orbitDeg?, occluders? })
  createSculptedTerrain,    // ({ width?, depth?, segments?, maxHeight?, seed?, color?, roughness? }) — use instead of ConeGeometry!
} from "../shared/doc3d/cinematicRealism";
// CameraPose = { pos: [number, number, number]; look: [number, number, number]; fov?: number; rollDeg?: number }
```

## 3. Layered World, Vehicles, Crane, Scaffolding & Active Workers (`src/shared/doc3d/realWorldAssets.ts`)
```ts
import {
  createLayeredEngineeringBackdrop, // ({ mood?, includeScaffolding?: true, includeWorkers?: true, streetZOffset?: 0 })
                                    // Returns { group, vehicles, workers, update(tSec) } — 1 call builds sky, hills, city skyline, road, moving sedans + cargo trucks, trees, scaffolding, barriers, active sidewalk workers!
                                    // Coordinate map: cars/trucks drive at z = ±4.2; central median z ∈ [-1.6,+1.6]; safe sidewalks |z| >= 9.6; camera corridor z > +11 unobstructed!
  createDetailedCar,                // (colorHex?) => THREE.Group (faces +X, grounded y=0)
  createDetailedTruck,              // (kind: "cargo"|"flatbed", cabColorHex?) => THREE.Group (faces +X, grounded y=0)
  createArticulatedTowerCrane,      // ({ mastHeight?: 20, jibLength?: 17.5, counterJibLength?: 6.2 })
                                    // Returns { group, slewPivot, trolley, hookGroup, setPose({ slewRad?, trolleyX?, hookDrop? }) } — attach hoisted payload to `hookGroup` at y=-2.85!
  createScaffoldingTower,           // ({ tiers?: 3, width?: 3.6, depth?: 1.5, tierHeight?: 2.1 })
  createConstructionEquipment,      // ("safety_barrier"|"cone_cluster"|"generator"|"tool_crate")
  createArticulatedPerson,          // (role: "engineer"|"worker"|"inspector"|"driver"|"pilot"|"citizen", { shirtColor? }) => ArticulatedPersonRig
  animateExpressivePerson,          // (rig, tSec, expr: "explaining"|"curious"|"thinking"|"happy"|"shocked", { walkSpeed?, gestureSide?, phaseOffset? })
  animateWorkerAction,              // (rig, tSec, action: "idle_breathing"|"inspecting_clipboard"|"operating_lever"|"walking_patrol"|"pointing_explaining", phaseOffset?)
  createReactionBubble,             // ("?"|"!", accentHex?: 0xffd426) => THREE.Group
  createOrganicTree,                // (scale?, seed?) => THREE.Group
  snapToGround,                     // (obj: THREE.Object3D, groundY = 0) => grounds bounding box min.y cleanly to groundY
} from "../shared/doc3d/realWorldAssets";
```

## 4. Delegated Content Worker CLI (`services/ai-gateway/delegate-task.mjs`)
- Delegate text-only tasks (`script_writing`, `brainstorming`, `dialogue`, `storyboard_text`, `shot_list_text`, `metadata`, `proofreading`, `documentation`) to **AGYBridge Hydrogen** so Antigravity Neon saves tokens for 3D/visual/review work:
```bash
node services/ai-gateway/delegate-task.mjs \
  --type script_writing --title "<Title>" --prompt "<Specific specs>" \
  --out-dir out/<slug> --filename script.txt --model gemini-4-hydrogen-high
```
- NEVER delegate 3D scenes, Three.js, Remotion, images, rendering, or core engine changes to AGYBridge.
