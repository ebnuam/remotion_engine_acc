#!/usr/bin/env python3
"""
Kok Iso Yo? Pro V7 — Zero-Token Audio Pause & Beat Sync Extractor
Detects exact natural sentence/clause pauses in voiceover WAV/M4A so shots.json
aligns 1:1 with the spoken narration (never blind equal totalFrames/N splits!).

Usage:
  python3 .agy/skills/kokisoyo-pro-v7/scripts/sync_beats.py --audio out/<slug>/vo_trim.wav --fps 30
"""

import argparse
import json
import os
import subprocess
import tempfile
import wave
import numpy as np


def load_mono_pcm(audio_path):
    if audio_path.lower().endswith(".wav"):
        with wave.open(audio_path, "rb") as w:
            sr = w.getframerate()
            ch = w.getnchannels()
            raw = np.frombuffer(w.readframes(w.getnframes()), dtype=np.int16).astype(np.float32)
            if ch > 1:
                raw = raw.reshape(-1, ch).mean(axis=1)
            return sr, raw
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tf:
        tmp_wav = tf.name
    try:
        subprocess.run(
            ["ffmpeg", "-y", "-i", audio_path, "-ac", "1", "-ar", "24000", tmp_wav],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.DEVNULL,
            check=True,
        )
        return load_mono_pcm(tmp_wav)
    finally:
        if os.path.exists(tmp_wav):
            os.remove(tmp_wav)


def extract_beats(audio_path, fps=30, min_pause_ms=120):
    sr, data = load_mono_pcm(audio_path)
    dur_sec = len(data) / float(sr)
    total_frames = int(np.ceil(dur_sec * fps))
    hop = max(1, int(sr * 0.02))  # 20ms windows
    rms = np.array([np.sqrt(np.mean(data[i : i + hop] ** 2)) for i in range(0, len(data) - hop, hop)])
    thresh = np.percentile(rms, 80) * 0.06
    silent = rms < thresh
    min_hops = max(2, int(round(min_pause_ms / 20.0)))

    pauses = []
    in_s, s0 = False, 0
    for i, val in enumerate(silent):
        if val and not in_s:
            in_s, s0 = True, i
        elif not val and in_s:
            in_s = False
            if (i - s0) >= min_hops:
                a, b = s0 * 0.02, i * 0.02
                if a > 0.3 and b < dur_sec - 0.3:
                    pauses.append({
                        "startSec": round(a, 2),
                        "endSec": round(b, 2),
                        "midFrame": int(round(((a + b) / 2.0) * fps)),
                    })

    cuts = [0] + [p["midFrame"] for p in pauses] + [total_frames]
    segments = []
    for idx in range(len(cuts) - 1):
        sf, ef = cuts[idx], cuts[idx + 1]
        segments.append({
            "index": idx + 1,
            "startFrame": sf,
            "endFrame": ef,
            "durationSec": round((ef - sf) / float(fps), 2),
            "needsSubSplit": ((ef - sf) / float(fps)) > 3.3,
        })
    return {"durationSec": round(dur_sec, 3), "totalFrames": total_frames, "fps": fps, "segments": segments}


def main():
    ap = argparse.ArgumentParser(description="Extract exact narration sentence cut frames for 1:1 visual sync")
    ap.add_argument("--audio", required=True, help="Path to voiceover WAV/M4A")
    ap.add_argument("--fps", type=int, default=30)
    ap.add_argument("--min-pause-ms", type=int, default=120)
    args = ap.parse_args()
    print(json.dumps(extract_beats(args.audio, fps=args.fps, min_pause_ms=args.min_pause_ms), indent=2))


if __name__ == "__main__":
    main()
