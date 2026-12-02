---
name: kokisoyo-pro-v7
description: Produce high-retention 40-50s vertical (9:16, 1080x1920, 30fps) 3D engineering & applied-science YouTube Shorts/Reels using Three.js + Remotion + Google AI Studio (Gemini TTS) with a 2-worker token-saving split (AGYBridge Hydrogen for text/scripts/metadata + Antigravity Neon for 3D/visual/review). Use whenever creating a new 3D engineering explainer Short, upgrading a Remotion 3D Short for 75%+ Stayed-to-Watch and 85%+ retention, or auditing an episode before render.
license: MIT
metadata:
  version: "7.1.0"
  architecture: "Antigravity Neon (3D/Visual/Review) + AGYBridge Hydrogen (Text/Script) + Remotion Three.js + Gemini TTS"
  token_budget: "6-10 Antigravity tool calls per episode"
---

# Kok Iso Yo? Pro V7 — Ultra-Low-Token 3D Engineering Shorts Skill

Produce viral-ready **40–50s 9:16 3D engineering Shorts** (targeting **75–85%+ Stayed-to-Watch** & **80–100%+ APV**) using a strict **2-worker split** that cuts Antigravity weekly token spend by **70–85% per episode**:
- **AGYBridge (Hydrogen — Lightweight Content Assistant):** Brainstorming, 3-hook variants, 105–135w looping scripts, dialogue, storyboard/shot-list text, metadata/SEO, proofreading (`services/ai-gateway/delegate-task.mjs`).
- **Antigravity (Neon — Main Agent & Visual Producer):** Final script review, 3D scene & mechanical animation (`world.ts`), camera choreography, single-image visual QA, audio integration, and render handoff. **NEVER** delegate 3D, images, Remotion, rendering, or core engine code to AGYBridge.

> **Token Rule #1:** Always start each new episode in a **fresh chat** (or run `/compact`) and read **`references/api-cheatsheet.md`** (55 lines) instead of opening `realWorldAssets.ts` (1,530 lines) or `cinematicRealism.ts` (580 lines)!

## Core Quality Laws (Non-Negotiable)
1. **1:1 Narration-to-Visual Action Sync:** Every concrete noun & verb spoken by the narrator (e.g., *"mobil dan truk melintas"*, *"crane mengangkat segmen baru"*, *"kabel baja ditarik dongkrak"*) MUST have an animated 3D prop + physical motion on screen during that exact audio timestamp (`sync_beats.py`, NEVER blind equal `totalFrames / N` splits!).
2. **Layered Real World:** Call `createLayeredEngineeringBackdrop()` for instant Foreground (barriers/cones/tools) → Midground (hero mechanism + active workers on sidewalks `|z| >= 9.6` + road/cars/trucks at `z = ±4.2` + scaffolding) → Background (city skyline, hills, sky).
3. **One Continuous Cinematic World:** Vary camera scale every 1.8–3.2s (Establishing → Low-Angle → Medium Action → Animated Cutaway Close-Up → Detail) using `interpolateCameraPose()` with `smootherstep` easing. Pass ONLY external obstructions into `applyCameraSightlineGuard()` (NEVER the hero target itself!).
4. **Zero Static Characters & Single Light Rig:** Ground every worker via `snapToGround()` and animate via `animateWorkerAction()` / `animateExpressivePerson()`. Use **1 single** `applyCinematicRig(scene, "day_outdoor", { shadowExtent: 34 })` (re-tint colors for `golden_hour`) and `<StageDoc3D cinematicPost={false} dofStrength={0} ...>` for crisp mobile visuals and 2–3× faster CPU VPS renders.
5. **Consistent Brand Narrator (`Puck`) + Optional Multi-Voice Dialogue Lip-Sync:** The Kok Iso Yo? main narrator MUST ALWAYS use Gemini TTS voice **`Puck`** across every episode for brand consistency. Embed a crisp 2-turn character mini-dialogue (`warga` voice `Aoede` asking `mandor`/`ahli` voice `Charon`) via `scripts/synth_dialogue.mjs` with real audio-amplitude mouth lip-sync (`rig.face.mouth.scale`) gated strictly to each speaker's frame window!
6. **Aerial/Wide Establishing → Zoom-In Opening:** Always open `S01` from a high/wide aerial establishing perspective showing the entire world & topic clearly, then swoop/zoom-in smoothly (`S02`) into the dialogue characters and close-up 3D cutaways, and crane back up to the exact Frame 0 aerial pose in the final shot for a seamless loop. Overlay max 2–4 words via `<ShortsSafeLabel />` (clear of Shorts UI). Frame 0 must be bright, mid-action, with crisp 2-line `hookTitle`.

## Ultra-Low-Token 6-Step Workflow (Target: 6–10 Antigravity Tool Calls)

### Step 1 — Delegate Script, 3-Hook & Metadata to AGYBridge Hydrogen (1 call)
Delegate text drafting via `delegate-task.mjs` (automatically applies Antigravity's review gate, strips secrets, checks stage-direction leaks & banned outros, and logs to Dashboard `AI Delegation`):
```bash
node services/ai-gateway/delegate-task.mjs \
  --type script_writing \
  --title "Naskah <Topik>" \
  --prompt "Buat naskah voiceover YouTube Shorts Kok Iso Yo? 105-125 kata bahasa Indonesia tentang <topik>. Mulai langsung dengan hook mengejutkan, jelaskan mekanisme teknis + analogi sederhana, akhiri dengan kalimat melingkar menyambung ke kalimat pertama. Tanpa arahan kamera/[CUT] dan tanpa outro subscribe." \
  --out-dir out/<slug> \
  --filename script.txt \
  --model gemini-4-hydrogen-high
```
*(Optional: delegate `--type metadata` or `--type shot_list_text` the same way.)* Antigravity reviews `out/<slug>/script.txt` before moving to Step 2.

### Step 2 — Synthesize Gemini TTS Audio + Extract 1:1 Beat Cuts (1 call)
- Synthesize `vo_gemini.wav` via `services/tts-gateway/` (`gemini_tts`, voice `Puck`), trim/mix with SFX + BGM to `-14 LUFS` at `public/episodes/<slug>/audio_mix.m4a`, and compute `totalFrames = Math.ceil(durationSec * 30)`.
- Run **0-token** sentence pause extractor:
```bash
python3 .agy/skills/kokisoyo-pro-v7/scripts/sync_beats.py --audio out/<slug>/vo_trim.wav --fps 30
```
- Map each spoken clause to `out/<slug>/shots.json` with explicit `spokenPhrase`, `visualAction`, `start`, `end` (split any segment `> 3.3s` into 2 camera angles).

### Step 3 — Build Modular 3D Scene (Antigravity Neon Only, 2 calls)
Read ONLY `references/api-cheatsheet.md`. Create isolated `src/<slug>/` (`index.ts`, `Root.tsx`, `<Comp>.tsx`, `world.ts`) — **NEVER** modify frozen folders (`src/bridge/`, `src/ship/`, `src/ep2_badak/`, `src/ep003_jembatan_laut/`).
- Use `createLayeredEngineeringBackdrop()`, `createDetailedTruck()`, `createArticulatedTowerCrane()`, and custom animated hero mechanics synchronized 1:1 to every `shot.id`.

### Step 4 — Zero-Token Pre-Render Staging Gate (1 call)
```bash
npx tsc --noEmit && python3 .agy/skills/kokisoyo-pro-v7/scripts/staging_gate.py --job-dir out/<slug> --src src/<slug>
```
Fix every `FAIL` in `< 0.5s` at **0 vision tokens** before rendering any stills!

### Step 5 — Single-Image Contact Grid Visual Audit (2 calls)
Render 12–16 shot-midpoint stills (including Frame 0) at `--scale 0.4` into `out/<slug>/grid_check_1.jpg` (JPEG quality 78):
- Inspect **ONLY `grid_check_1.jpg`** (1 single image read — do NOT open 5–6 extra individual images unless a specific frame needs zoom!).
- Check against `references/qa-checklist.md`; fix any framing/clipping defect and re-render only the changed frame numbers.

### Step 6 — Uniform Thumbnail + Detached PM2 1080p Render + Auto QA (1 call, 0 Wait Tokens!)
- Generate uniform thumbnails & `render_meta.json`:
```bash
python3 scripts/generate_uniform_thumbnails.py --job-dir out/<slug>
```
- Launch detached one-shot PM2 render + `short_qa.py` (`--no-autorestart`, `--gl=swangle --concurrency=2 --timeout=180000 --crf=20`) so Antigravity finishes immediately without spending tokens waiting for CPU render.
- Log any real post-publish or QA lessons to `references/ANTI.md`.

## Reference Modules (Load Only When Needed)
- `references/api-cheatsheet.md` — **READ THIS FIRST** (55-line 3D engine & delegation CLI cheatsheet).
- `references/viral-retention-formula.md` — 40–48s pacing math, 3-hook checklist, 5-beat loop.
- `references/cinematic-3d-rules.md` — 3-layer depth, camera variety matrix, anti-clipping, CPU-VPS optimization.
- `references/qa-checklist.md` — 12-point pre-render + visual grid audit criteria.
- `references/ANTI.md` — Measured YouTube Studio & visual QA anti-patterns log.
- `scripts/sync_beats.py` — 0-token voiceover pause/beat extractor.
- `scripts/staging_gate.py` — 0-token pre-render code/script/shots validator.
