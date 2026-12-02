# Cinematic 3D & Anti-PPT Visual Rules — Kok Iso Yo? Pro V7
*Synthesized from `bang-motion/anti-ppt.md`, `claude-animated-shorts`, `claude-shorts-skills`, and `stick-figure-shorts`.*

## 1. Three-Layer Depth Mandate (Every Scene!)
No shot may ever show a lone machine floating in a dark/plain studio void. Every scene must organize 3 distinct Z-depth planes:
- **Foreground (nearest to lens, 1.5–4m clear of lens):** Safety barriers (`createConstructionEquipment("safety_barrier")`), cones, tool crates, truss beams, or railing framing the lower edges for strong parallax. Never place an unrecognisable blob < 1.5m from the lens.
- **Midground (focus plane):** Hero engineering structure/machine + grounded active workers (`animateWorkerAction` / `animateExpressivePerson`) + road with moving vehicles + scaffolding towers (`createScaffoldingTower`).
- **Background (far depth):** Multi-height city buildings (`createCityBuilding`), organic trees (`createOrganicTree`), sculpted terrain hills (`createSculptedTerrain`), bright sky dome & clouds (`createBrightSkyDome`).

## 2. Camera Variety Matrix (Never Just Zoom!)
Consecutive shots MUST change both **framing scale** and **purpose**:
| Shot Type | Purpose | Camera Rule |
|---|---|---|
| **Establishing Wide** | Orient viewer in the full layered world (skyline + road + hero) | High-ish angle (`el 16–24°`), sharp focus (`dofStrength: 0`), sweeping `smootherstep` orbit (`10–14°`) |
| **Medium Action** | Show workers interacting with equipment & vehicles on road | Eye-level (`el 8–14°`), lateral parallax truck (`parallaxTruckX: 2–4`) |
| **Low-Angle Hero** | Convey massive engineering scale (tower, bridge, ship hull) | Low `el 3–7°`, `minCameraY >= 1.2`, upward look toward sky + structure |
| **Cutaway Close-Up** | Reveal internal hydraulics, gears, dampers, cables in motion | Smooth dolly-in via `interpolateCameraPose`, `occluders` passed to `applyCameraSightlineGuard()`, subtle DOF (`0.12–0.16`) |
| **Detail / Gauge** | Emphasize pressure, stress, lock engagement, or reaction | Short `1.8–2.4s` beat, optional 7-frame decaying `impactKick` on mechanical snap! |

## 3. Anti-Clipping, Anti-Freeze & CPU-VPS Render Speed Laws
- **Zero Near-Clip Wall Slicing:** Always use `frameHeroSafe9x16(..., { occluders })` or `interpolateCameraPose()` — automatically sets `camera.near = clamp(dist * 0.015, 0.05, 0.24)`. **CRITICAL:** Pass ONLY external obstructing meshes into `occluders` (NEVER pass the hero target group itself, or rays from inside the target will pull the camera onto its outer wall!).
- **Safe Sidewalks vs Traffic Lanes:** In `createRealCityStreet` / `createLayeredEngineeringBackdrop`, cars drive at `z = ±4.2`. Keep workers & barriers strictly on sidewalks (`|z| >= 9.6`) or central median (`z = 0`).
- **Zero Static Holds (`>= 12 frames` frozen = FAIL):** Even on pause beats, apply continuous creeping push-in (`dollyFactor: -0.06..-0.10`) or gentle orbit (`orbitDeg: 8..14`).
- **Zero Linear Snapping:** All camera interpolation MUST use `smootherstep(t)` ease-in/ease-out.
- **CPU-VPS Render Optimization (`--gl=swangle`):** Keep `dofStrength={0}` and `cinematicPost={false}` on non-GPU VPS hosts so Three.js uses native single-pass `ACESFilmicToneMapping` + full PBR + Sky IBL + `PCFSoftShadowMap` (razor-sharp mobile visual, 2–3× faster than multi-pass EffectComposer/MSAA).

## 4. Lighting & Material Consistency
- **Directional Soft Shadows:** Always initialize lighting via `applyCinematicRig(scene, mood, { shadowExtent: 34 })` so directional sunlight casts readable shadows across buildings, scaffolding, and ground.
- **Bright Vivid Palette:** `>= 75%` of shots use `day_outdoor` or `golden_hour` (curated warm/sky palette, never muddy/grey or neon Roblox primary colors).
- **Zero `ConeGeometry`:** Never use cones for trees, mountains, or traffic bollards; use `createOrganicTree`, `createSculptedTerrain`, and cylinder bollards.

## 5. YouTube Shorts Safe Zone & Anti-PPT Text
- Never burn full sentences or bullet points onto the screen.
- Maximum **2–4 words** per label, rendered ONLY via `<ShortsSafeLabel />` (clear of Top 8% / 165px, Right 16% / 175px action icons, Bottom 25% / 480px channel/title bar).
- 3D CanvasTexture signs/monitors MUST keep `>= 10%` internal margin so text never clips at panel edges.
