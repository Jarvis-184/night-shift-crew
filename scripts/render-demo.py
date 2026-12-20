#!/usr/bin/env python3
"""Turn a timeline of terminal frames into a video.

The demo is recorded from the real thing: this renders frames built from the
crew's own log and the Tirion session, so the video can be rebuilt from the repo.

    python3 scripts/render-demo.py timeline.json out.mp4

timeline.json: [{"seconds": 2.5, "lines": ["..."], "title": "night-shift-crew"}]
"""
import json
import subprocess
import sys

from PIL import Image, ImageDraw, ImageFont

W, H, FPS = 1280, 720, 12
PAD = 24
LINE_H = 20
FONT = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf", 16)
BOLD = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf", 16)
BG = (12, 14, 18)
FG = (208, 214, 222)
DIM = (120, 130, 145)
ACCENT = (120, 200, 140)
WARN = (230, 180, 100)


def colour(line):
    if "WARN" in line or "resume" in line:
        return WARN
    if line.startswith("$") or line.startswith("#") or line.strip().startswith("tirion:"):
        return ACCENT
    return FG


def frame(lines, title):
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)
    d.rectangle([0, 0, W, 34], fill=(24, 27, 33))
    d.text((PAD, 9), title, font=BOLD, fill=DIM)
    y = 34 + PAD
    for line in lines:
        d.text((PAD, y), line[:118], font=FONT, fill=colour(line))
        y += LINE_H
    return img


def main():
    timeline = json.load(open(sys.argv[1]))
    out = sys.argv[2]
    proc = subprocess.Popen(
        ["ffmpeg", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
         "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", out],
        stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    for step in timeline:
        img = frame(step["lines"], step.get("title", "night-shift-crew"))
        for _ in range(max(1, int(step.get("seconds", 2) * FPS))):
            proc.stdin.write(img.tobytes())
    proc.stdin.close()
    proc.wait()
    print(out)


if __name__ == "__main__":
    main()
