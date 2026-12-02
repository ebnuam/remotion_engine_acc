# 12-Point QA Checklist — Kok Iso Yo? Pro V7

## Stage A — Automated Zero-Token Gate (`staging_gate.py`, runs in <0.5s BEFORE render)
1. **Duration & Word Count:** Script is `95–145` words (`~38–52s` target).
2. **Zero Leaked Stage Directions:** No `[CUT]`, `(kamera ...)`, or `"kamera menyelam..."` in `script.txt`.
3. **Zero Outro / Goodbye:** No `"terima kasih"`, `"subscribe"`, `"sampai jumpa"`.
4. **Shot Pacing:** Every shot in `shots.json` is `1.5–3.4s` (no sluggish >3.5s holds).
5. **Camera Variety:** Mix of `wide`, `medium`, `closeup` / `low_angle` across consecutive shots.
6. **Bright Vivid Mood Ratio:** `>= 75%` shots use `day_outdoor` or `golden_hour`.
7. **Engine Compliance:** Code uses `StageDoc3D` with `cinematicPost={true}` and `hookTitle`, calls `applyCinematicRig`, uses `snapToGround`, animates workers (`animateWorkerAction` or `animateExpressivePerson`), and contains ZERO `ConeGeometry`.

## Stage B — Single-Pass Contact Grid Inspection (`grid_check_1.jpg`, 9–12 frames incl. Frame 0)
8. **Frame 0 Scroll-Stopper:** Bright, vivid, full 3D hero mid-action + crisp 2-line white-yellow `hookTitle` (zero black/white/empty fade frame).
9. **Zero Camera Clipping / Occlusion:** No wall, steel plate, or pillar slicing near-plane or covering `> 30%` of frame.
10. **Physical Grounding & Active Workers:** All vehicles on asphalt, structures on foundation, workers feet on ground with natural non-T-pose body language.
11. **Directional Shadows & 3-Layer Depth:** Visible shadows carving 3D depth; clear Foreground/Midground/Background separation (no flat studio void).
12. **Shorts-Safe Labels & Zero Text Clipping:** No overlay label overlapping right-side Shorts icons (right 175px), top bar (top 165px), or bottom bar (bottom 480px); zero cut-off 3D monitor/sign text.
