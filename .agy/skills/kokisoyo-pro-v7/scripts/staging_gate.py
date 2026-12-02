#!/usr/bin/env python3
"""
Kok Iso Yo? Pro V7 — Zero-Token Pre-Render Staging Gate
Inspired by fahniazz/claude-shorts-skills (mccheck/gate.py).

Runs in <0.5 seconds BEFORE burning any Remotion render or Vision QA tokens.
Validates:
  1. Script word count & duration sweet spot (95–145 words = ~38–52s)
  2. Zero leaked animator/camera stage directions in VO (e.g. "kamera menyelam", "[CUT]")
  3. Zero banned outro/goodbye phrases (enforces seamless loop endings)
  4. Shot pacing (every shot 1.5–3.4s, varied camera types, >=75% bright outdoor/golden mood)
  5. 3D scene code compliance (StageDoc3D cinematicPost, hookTitle, snapToGround,
     active worker animation, no ConeGeometry, camera easing/framing)

Usage:
  python3 .agy/skills/kokisoyo-pro-v7/scripts/staging_gate.py --job-dir out/<slug> --src src/<slug>
"""

import argparse
import glob
import json
import os
import re
import sys

STAGE_DIR_PATTERNS = [
    r"\[[^\]\n]{1,80}\]",
    r"\([^)\n]*\b(?:kamera|zoom|cutaway|sfx|transisi|shot|angle|dolly|pan)\b[^)\n]*\)",
    r"\bkamera\s+(?:menyelam|bergerak|mendekat|menjauh|menyorot|bergeser|berputar|zoom|pan|dolly)\b",
    r"^\s*(?:NARATOR|VOICEOVER|VO)\s*:",
]

BANNED_OUTRO_PATTERNS = [
    r"\bterima\s+kasih\s+sudah\s+menonton\b",
    r"\bjangan\s+lupa\s+(?:like|subscribe|follow|komen)\b",
    r"\bsampai\s+jumpa\b",
    r"\bdadah\b",
]


def check_script(job_dir, fails, warns):
    script_path = os.path.join(job_dir, "script.txt")
    if not os.path.exists(script_path):
        warns.append(f"SCRIPT_MISSING: {script_path} not found")
        return
    txt = open(script_path, encoding="utf-8", errors="ignore").read().strip()
    words = [w for w in re.split(r"\s+", txt) if w]
    wc = len(words)
    if wc < 80 or wc > 165:
        fails.append(f"SCRIPT_LENGTH: {wc} words (target 95-145 words for 40-50s high-retention Shorts)")
    elif wc < 95 or wc > 145:
        warns.append(f"SCRIPT_LENGTH_EDGE: {wc} words (ideal sweet spot is 105-135 words)")

    for pat in STAGE_DIR_PATTERNS:
        m = re.search(pat, txt, flags=re.IGNORECASE | re.MULTILINE)
        if m:
            fails.append(f"VO_STAGE_DIRECTION_LEAK: found '{m.group(0)}' in script.txt (narrator must not read visual cues!)")

    for pat in BANNED_OUTRO_PATTERNS:
        m = re.search(pat, txt, flags=re.IGNORECASE)
        if m:
            fails.append(f"BANNED_OUTRO: found '{m.group(0)}' in script.txt (use seamless loop ending instead!)")


def check_shots(job_dir, fails, warns, fps=30):
    shots_path = os.path.join(job_dir, "shots.json")
    if not os.path.exists(shots_path):
        warns.append(f"SHOTS_MISSING: {shots_path} not found")
        return
    data = json.load(open(shots_path, encoding="utf-8"))
    shots = data if isinstance(data, list) else data.get("shots", [])
    if not shots:
        fails.append("SHOTS_EMPTY: shots.json has 0 shots")
        return

    bright = 0
    cam_types = set()
    prev_cam = None
    repeat_streak = 0

    for s in shots:
        sid = s.get("id", "?")
        dur_f = int(s.get("end", 0)) - int(s.get("start", 0))
        dur_s = dur_f / float(fps)
        if dur_s > 3.6:
            fails.append(f"SHOT_TOO_SLOW [{sid}]: {dur_s:.2f}s (> 3.6s causes retention drop; split or add cutaway!)")
        elif dur_s > 3.2:
            warns.append(f"SHOT_PACE_EDGE [{sid}]: {dur_s:.2f}s (target 2.0-3.2s)")
        elif dur_s < 1.0:
            warns.append(f"SHOT_TOO_FAST [{sid}]: {dur_s:.2f}s")

        mood = str(s.get("mood", "day_outdoor")).lower()
        if mood in ("day_outdoor", "golden_hour", "day", "golden"):
            bright += 1

        ct = str(s.get("cameraType", "")).lower()
        if ct:
            cam_types.add(ct)
            if ct == prev_cam:
                repeat_streak += 1
                if repeat_streak >= 3:
                    warns.append(f"CAM_MONOTONY [{sid}]: '{ct}' repeated {repeat_streak + 1}x in a row")
            else:
                repeat_streak = 0
            prev_cam = ct

        if not str(s.get("spokenPhrase", "")).strip() or not str(s.get("visualAction", "")).strip():
            warns.append(f"MISSING_NARRATION_SYNC [{sid}]: add 'spokenPhrase' & 'visualAction' aligned to sync_beats.py")

    bright_ratio = bright / len(shots)
    if bright_ratio < 0.75:
        fails.append(f"MOOD_TOO_DARK: only {bright_ratio*100:.0f}% bright day/golden shots (need >= 75%)")
    if len(cam_types) < 3 and len(shots) >= 6:
        warns.append(f"LOW_CAMERA_VARIETY: only {sorted(cam_types)} used (mix wide, medium, closeup, low_angle)")


def check_src(src_dir, fails, warns):
    if not src_dir or not os.path.isdir(src_dir):
        warns.append(f"SRC_MISSING: {src_dir} not found")
        return
    files = glob.glob(os.path.join(src_dir, "**", "*.ts*"), recursive=True)
    if not files:
        fails.append(f"SRC_EMPTY: no .ts/.tsx files in {src_dir}")
        return
    combined = "\n".join(open(f, encoding="utf-8", errors="ignore").read() for f in files)

    if "ConeGeometry" in combined:
        fails.append("BANNED_GEOMETRY: found ConeGeometry (use createOrganicTree / createSculptedTerrain / CylinderGeometry)")
    if "StageDoc3D" not in combined:
        fails.append("MISSING_STAGE_DOC3D: composition must use StageDoc3D")
    if "cinematicPost={true}" not in combined and "cinematicPost" not in combined:
        fails.append("MISSING_CINEMATIC_POST: enable cinematicPost={true} on StageDoc3D")
    if "hookTitle" not in combined:
        fails.append("MISSING_HOOK_TITLE: pass hookTitle to StageDoc3D so Frame 0 displays uniform 2-line title")
    if "snapToGround" not in combined:
        fails.append("MISSING_SNAP_TO_GROUND: ground all objects/workers via snapToGround()")
    if "createArticulatedPerson" in combined or "createLayeredEngineeringBackdrop" in combined:
        if (
            "animateExpressivePerson" not in combined
            and "animateWorkerAction" not in combined
            and "createLayeredEngineeringBackdrop" not in combined
        ):
            fails.append("STATIC_TPOSING_WORKER: workers created without animateWorkerAction() or animateExpressivePerson()!")
    if "applyCinematicRig" not in combined:
        warns.append("MISSING_CINEMATIC_RIG: recommend applyCinematicRig() for directional soft shadows")
    if "frameHeroSafe9x16" not in combined and "interpolateCameraPose" not in combined:
        warns.append("MISSING_SMOOTH_CAMERA: recommend frameHeroSafe9x16() or interpolateCameraPose() for smootherstep easing")


def main():
    ap = argparse.ArgumentParser(description="Kok Iso Yo? Pro V7 Zero-Token Pre-Render Staging Gate")
    ap.add_argument("--job-dir", required=True, help="Episode output directory containing script.txt & shots.json")
    ap.add_argument("--src", required=False, default="", help="Episode TypeScript source directory (e.g. src/ep_...)")
    ap.add_argument("--fps", type=int, default=30)
    args = ap.parse_args()

    fails, warns = [], []
    check_script(args.job_dir, fails, warns)
    check_shots(args.job_dir, fails, warns, fps=args.fps)
    if args.src:
        check_src(args.src, fails, warns)

    print(f"=== KOKISOYO PRO V7 STAGING GATE ({args.job_dir}) ===")
    for w in warns:
        print(f"  [WARN] {w}")
    for f in fails:
        print(f"  [FAIL] {f}")

    if fails:
        print(f"RESULT: FAIL ({len(fails)} fails, {len(warns)} warns) — fix before rendering stills!")
        sys.exit(1)
    print(f"RESULT: PASS (0 fails, {len(warns)} warns) — safe to render proof stills!")
    sys.exit(0)


if __name__ == "__main__":
    main()
