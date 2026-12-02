#!/usr/bin/env python3
"""
Uniform Branded Thumbnail Generator for Kok Iso Yo? (9:16 Profile Cover + 16:9 + 3 A/B Variants).

Guarantees every episode across YouTube Shorts, Instagram Reels, and Facebook Reels
has a 100% consistent, high-CTR profile grid look:
- Bright, crisp 3D hero scene fill
- Large centered extra-bold headline (3-6 words, e.g. "EKSKALATOR KOK GAADA HABISNYA?")
  in crisp white + signature yellow (#FFD426) punchline with heavy dark outline & soft scrim,
  placed inside the safe zone so viewers scanning the channel profile immediately know
  what each video is about without clicking one by one.
"""

import argparse
import glob
import json
import os
import re
import sys
import numpy as np
from PIL import Image, ImageDraw, ImageEnhance, ImageFilter, ImageFont

FONT_CANDIDATES = [
    "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Bold.ttf",
    "/usr/share/fonts/truetype/freefont/FreeSansBold.ttf",
]

WHITE = (255, 255, 255)
YELLOW = (255, 212, 38)
STROKE = (10, 14, 22)


def get_font(size: int):
    for p in FONT_CANDIDATES:
        if os.path.exists(p):
            return ImageFont.truetype(p, size)
    return ImageFont.load_default()


def clean_headline(raw: str) -> str:
    txt = str(raw or "").strip()
    txt = re.sub(r"#\w+", "", txt)
    txt = re.sub(r"[\U0001F300-\U0001FAFF\u2600-\u27BF]", "", txt)
    txt = re.sub(r"\s+", " ", txt).strip(" -:|.,")
    if not txt:
        return "KOK BISA BEGITU?"
    # Shorten overly long titles to punchy 4-6 words for instant profile readability
    words = txt.split()
    if len(words) > 6:
        # Prefer keeping up to '?' or '!' if within first 7 words
        for i, w in enumerate(words[:7]):
            if w.endswith(("?", "!")):
                words = words[: i + 1]
                break
        else:
            words = words[:6]
    return " ".join(words).upper()


def resolve_headline(job_dir: str, explicit_text: str | None) -> str:
    if explicit_text and explicit_text.strip():
        return clean_headline(explicit_text)
    for fname in ("blueprint.json", "social_pack.json"):
        p = os.path.join(job_dir, fname)
        if not os.path.exists(p):
            continue
        try:
            d = json.load(open(p, encoding="utf-8"))
            if isinstance(d, dict):
                if d.get("thumbnailHeadline"):
                    return clean_headline(d["thumbnailHeadline"])
                sp = d.get("socialPack") if isinstance(d.get("socialPack"), dict) else d
                yt = sp.get("youtube") if isinstance(sp.get("youtube"), dict) else {}
                if yt.get("thumbnailHeadline"):
                    return clean_headline(yt["thumbnailHeadline"])
                if yt.get("title"):
                    return clean_headline(yt["title"])
        except Exception:
            pass
    slug = os.path.basename(os.path.abspath(job_dir)).replace("ep_", "").replace("_", " ")
    return clean_headline(f"{slug} kok bisa?")


def score_still_brightness(img_path: str) -> float:
    try:
        im = Image.open(img_path).convert("RGB")
        orig_w, orig_h = im.size
        small = im.resize((120, 213))
        arr = np.asarray(small, dtype=np.float32) / 255.0
        luma = float(arr.mean())
        sat = float((arr.max(axis=2) - arr.min(axis=2)).mean())
        # Favor well-lit vibrant frames (avoid very dark or blown-out white)
        if luma < 0.14 or luma > 0.90:
            return -1.0
        res_bonus = 0.45 if max(orig_w, orig_h) >= 1200 else 0.0
        hd_bonus = 0.25 if os.path.basename(img_path).startswith(("hd_", "hi_")) else 0.0
        return luma * 0.7 + sat * 1.1 + res_bonus + hd_bonus
    except Exception:
        return -1.0


def pick_hero_stills(job_dir: str, hero: str | None, alt_b: str | None, alt_c: str | None):
    candidates = []
    for pattern in ("proof_stills/hd_*.jpg", "proof_stills/frame_*.jpg", "proof_stills/*.jpg", "proof_stills/*.png"):
        candidates.extend(sorted(glob.glob(os.path.join(job_dir, pattern))))
    # Deduplicate preserving order
    seen = set()
    uniq = []
    for c in candidates:
        ab = os.path.abspath(c)
        if ab not in seen and os.path.isfile(ab):
            seen.add(ab)
            uniq.append(ab)

    scored = sorted(uniq, key=score_still_brightness, reverse=True)
    if not scored:
        raise FileNotFoundError(f"No proof stills found in {job_dir}/proof_stills/")

    pick_a = os.path.abspath(hero) if hero and os.path.exists(hero) else scored[0]
    rest = [p for p in scored if p != pick_a]
    pick_b = os.path.abspath(alt_b) if alt_b and os.path.exists(alt_b) else (rest[0] if rest else pick_a)
    rest2 = [p for p in rest if p != pick_b]
    pick_c = os.path.abspath(alt_c) if alt_c and os.path.exists(alt_c) else (rest2[0] if rest2 else pick_b)
    return pick_a, pick_b, pick_c


def wrap_balanced_lines(text: str, font, max_width: int, max_lines: int = 3):
    words = text.split()
    if not words:
        return [""]
    dummy = ImageDraw.Draw(Image.new("RGB", (10, 10)))

    def measure(s: str) -> int:
        bb = dummy.textbbox((0, 0), s, font=font, stroke_width=8)
        return bb[2] - bb[0]

    lines = []
    cur = words[0]
    for w in words[1:]:
        test = f"{cur} {w}"
        if measure(test) <= max_width:
            cur = test
        else:
            lines.append(cur)
            cur = w
    lines.append(cur)

    # Rebalance 2-line split if top line is much longer than bottom
    if len(lines) == 2 and len(words) >= 4:
        mid = len(words) // 2
        a, b = " ".join(words[:mid]), " ".join(words[mid:])
        if measure(a) <= max_width and measure(b) <= max_width:
            lines = [a, b]
    # Return ALL lines without dropping words so auto-font-size loop shrinks cleanly when > max_lines
    return lines


def polish_image(im: Image.Image) -> Image.Image:
    im = ImageEnhance.Contrast(im).enhance(1.16)
    im = ImageEnhance.Color(im).enhance(1.18)
    im = ImageEnhance.Sharpness(im).enhance(1.20)
    return im


def crop_cover(im: Image.Image, tw: int, th: int, y_bias: float = 0.42) -> Image.Image:
    sw, sh = im.size
    scale = max(tw / sw, th / sh)
    nw, nh = int(round(sw * scale)), int(round(sh * scale))
    resized = im.resize((nw, nh), Image.Resampling.LANCZOS)
    x0 = max(0, (nw - tw) // 2)
    y0 = max(0, min(nh - th, int((nh - th) * y_bias)))
    return resized.crop((x0, y0, x0 + tw, y0 + th))


def render_uniform_9x16(src_path: str, out_path: str, headline: str):
    """1080x1920 uniform profile cover: vibrant 3D top + huge centered readable text in profile safe zone."""
    W, H = 1080, 1920
    base = polish_image(crop_cover(Image.open(src_path).convert("RGB"), W, H, y_bias=0.35))

    # Smooth dark gradient scrim behind the lower-center text band (y = 880..1760)
    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    for y in range(860, H):
        t = (y - 860) / (H - 860)
        alpha = int(min(220, 225 * (t ** 1.15)))
        od.line([(0, y), (W, y)], fill=(8, 12, 20, alpha))

    # Auto-size font so 2-3 lines fit cleanly within 940px width
    max_w = 940
    font_size = 102
    lines = [headline]
    while font_size >= 68:
        font = get_font(font_size)
        lines = wrap_balanced_lines(headline, font, max_w, max_lines=3)
        dummy = ImageDraw.Draw(Image.new("RGB", (10, 10)))
        widest = max(dummy.textbbox((0, 0), ln, font=font, stroke_width=10)[2] for ln in lines)
        if widest <= max_w and len(lines) <= 3:
            break
        font_size -= 6
    font = get_font(font_size)

    line_gap = int(font_size * 1.22)
    total_text_h = len(lines) * line_gap
    # Center text block around y = 1320 (safe for 9:16 Reels/Shorts AND square/vertical profile grids!)
    start_y = int(1340 - total_text_h / 2)

    # Signature thin yellow brand accent bar centered above headline
    bar_w, bar_h = 180, 12
    bar_y = start_y - 34
    od.rounded_rectangle(
        [(W - bar_w) // 2, bar_y, (W + bar_w) // 2, bar_y + bar_h],
        radius=6,
        fill=(*YELLOW, 255),
    )

    # Soft shadow layer for extra pop on small phone grids
    shadow_layer = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    sd = ImageDraw.Draw(shadow_layer)
    for idx, ln in enumerate(lines):
        bb = sd.textbbox((0, 0), ln, font=font, stroke_width=10)
        lw = bb[2] - bb[0]
        x = (W - lw) // 2
        y = start_y + idx * line_gap
        sd.text((x, y + 8), ln, font=font, fill=(0, 0, 0, 210), stroke_width=12, stroke_fill=(0, 0, 0, 210))
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=6))

    comp = Image.alpha_composite(base.convert("RGBA"), overlay)
    comp = Image.alpha_composite(comp, shadow_layer).convert("RGB")
    draw = ImageDraw.Draw(comp)

    for idx, ln in enumerate(lines):
        bb = draw.textbbox((0, 0), ln, font=font, stroke_width=10)
        lw = bb[2] - bb[0]
        x = (W - lw) // 2
        y = start_y + idx * line_gap
        # Uniform color rule: top line(s) crisp WHITE, final punchline signature YELLOW!
        color = YELLOW if idx == len(lines) - 1 and len(lines) > 1 else WHITE
        draw.text((x, y), ln, font=font, fill=color, stroke_width=10, stroke_fill=STROKE)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    comp.save(out_path, quality=94)


def render_uniform_16x9(src_path: str, out_path: str, headline: str, y_bias: float = 0.42):
    """1280x720 uniform landscape thumbnail with identical typography & color identity."""
    W, H = 1280, 720
    base = polish_image(crop_cover(Image.open(src_path).convert("RGB"), W, H, y_bias=y_bias))

    overlay = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    od = ImageDraw.Draw(overlay)
    for y in range(260, H):
        t = (y - 260) / (H - 260)
        alpha = int(min(225, 230 * (t ** 1.25)))
        od.line([(0, y), (W, y)], fill=(8, 12, 20, alpha))

    max_w = 1140
    font_size = 86
    lines = [headline]
    while font_size >= 58:
        font = get_font(font_size)
        lines = wrap_balanced_lines(headline, font, max_w, max_lines=2)
        dummy = ImageDraw.Draw(Image.new("RGB", (10, 10)))
        widest = max(dummy.textbbox((0, 0), ln, font=font, stroke_width=8)[2] for ln in lines)
        if widest <= max_w and len(lines) <= 2:
            break
        font_size -= 6
    font = get_font(font_size)

    line_gap = int(font_size * 1.18)
    total_h = len(lines) * line_gap
    start_y = H - total_h - 46

    bar_w, bar_h = 150, 10
    od.rounded_rectangle(
        [(W - bar_w) // 2, start_y - 26, (W + bar_w) // 2, start_y - 26 + bar_h],
        radius=5,
        fill=(*YELLOW, 255),
    )

    comp = Image.alpha_composite(base.convert("RGBA"), overlay).convert("RGB")
    draw = ImageDraw.Draw(comp)
    for idx, ln in enumerate(lines):
        bb = draw.textbbox((0, 0), ln, font=font, stroke_width=8)
        lw = bb[2] - bb[0]
        x = (W - lw) // 2
        y = start_y + idx * line_gap
        color = YELLOW if idx == len(lines) - 1 and len(lines) > 1 else WHITE
        draw.text((x, y), ln, font=font, fill=color, stroke_width=8, stroke_fill=STROKE)

    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    comp.save(out_path, quality=94)


def main():
    parser = argparse.ArgumentParser(description="Generate uniform Kok Iso Yo? thumbnails.")
    parser.add_argument("--job-dir", required=True, help="Episode output dir (e.g. out/ep_xxx)")
    parser.add_argument("--text", default=None, help="Short punchy 3-6 word headline")
    parser.add_argument("--hero", default=None, help="Explicit primary hero image path")
    parser.add_argument("--alt-b", default=None, help="Explicit B variant image path")
    parser.add_argument("--alt-c", default=None, help="Explicit C variant image path")
    args = parser.parse_args()

    job_dir = os.path.abspath(args.job_dir)
    headline = resolve_headline(job_dir, args.text)
    src_a, src_b, src_c = pick_hero_stills(job_dir, args.hero, args.alt_b, args.alt_c)

    out_9x16 = os.path.join(job_dir, "thumbnail_9x16.jpg")
    out_16x9 = os.path.join(job_dir, "thumbnail_16x9.jpg")
    ab_dir = os.path.join(job_dir, "thumbnails_ab")
    os.makedirs(ab_dir, exist_ok=True)

    render_uniform_9x16(src_a, out_9x16, headline)
    render_uniform_16x9(src_a, out_16x9, headline, y_bias=0.42)
    render_uniform_16x9(src_a, os.path.join(ab_dir, "thumb_A_utama.jpg"), headline, y_bias=0.42)
    render_uniform_16x9(src_b, os.path.join(ab_dir, "thumb_B_kontras.jpg"), headline, y_bias=0.45)
    render_uniform_16x9(src_c, os.path.join(ab_dir, "thumb_C_detail.jpg"), headline, y_bias=0.45)

    print(json.dumps({
        "ok": True,
        "headline": headline,
        "sources": {"A": src_a, "B": src_b, "C": src_c},
        "outputs": [
            out_9x16,
            out_16x9,
            os.path.join(ab_dir, "thumb_A_utama.jpg"),
            os.path.join(ab_dir, "thumb_B_kontras.jpg"),
            os.path.join(ab_dir, "thumb_C_detail.jpg"),
        ],
    }, ensure_ascii=False))


if __name__ == "__main__":
    main()
