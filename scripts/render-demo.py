#!/usr/bin/env python3
"""Render the demo video from the timeline in docs/demo-timeline.json.

No command-line arguments on purpose: the input and the output are fixed paths
inside this repository, so the render cannot be pointed at another file.

    python3 scripts/render-demo.py

If docs/narration/segNN.wav files exist, each one is laid at the start of its
segment and the segment is lengthened when the narration needs more room, so the
voice is never sped up. The result is docs/demo.mp4.
"""
import json
import subprocess
import wave
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parent.parent
DOCS = ROOT / "docs"
TIMELINE = DOCS / "demo-timeline.json"
OUTPUT = DOCS / "demo.mp4"
NARRATION = DOCS / "narration"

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
GAP = 0.4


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


def narration_lengths(count):
    lengths = []
    for i in range(1, count + 1):
        path = NARRATION / f"seg{i:02d}.wav"
        if not path.exists():
            return None
        with wave.open(str(path)) as handle:
            lengths.append(handle.getnframes() / handle.getframerate())
    return lengths


def render_frames(steps):
    proc = subprocess.Popen(
        ["ffmpeg", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS),
         "-i", "-", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-crf", "23", str(DOCS / "demo-silent.mp4")],
        stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )
    for step in steps:
        img = frame(step["lines"], step.get("title", "night-shift-crew"))
        for _ in range(max(1, int(round(step["seconds"] * FPS)))):
            proc.stdin.write(img.tobytes())
    proc.stdin.close()
    proc.wait()


def build_audio(starts, lengths):
    inputs = []
    filters = []
    for i, start in enumerate(starts, start=1):
        inputs += ["-i", str(NARRATION / f"seg{i:02d}.wav")]
        delay = int(start * 1000)
        filters.append(f"[{i - 1}:a]adelay={delay}|{delay}[a{i}]")
    mix = "".join(f"[a{i}]" for i in range(1, len(lengths) + 1))
    filters.append(f"{mix}amix=inputs={len(lengths)}:normalize=0[aout]")
    subprocess.run(
        ["ffmpeg", "-y", *inputs, "-filter_complex", ";".join(filters), "-map", "[aout]",
         "-ac", "1", "-ar", "48000", str(DOCS / "demo-voice.wav")],
        check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
    )


def main():
    steps = json.loads(TIMELINE.read_text())
    lengths = narration_lengths(len(steps))
    starts = []
    if lengths:
        for step, length in zip(steps, lengths):
            step["seconds"] = max(step["seconds"], round(length + GAP, 1))
    total = 0.0
    for step in steps:
        starts.append(total)
        total += step["seconds"]
    render_frames(steps)
    if lengths:
        build_audio(starts, lengths)
        # The voice track ends with the last sentence, so pad it out to the length of
        # the video instead of cutting the video at the end of the audio.
        subprocess.run(
            ["ffmpeg", "-y", "-i", str(DOCS / "demo-silent.mp4"), "-i", str(DOCS / "demo-voice.wav"),
             "-af", "apad", "-t", f"{total:.2f}",
             "-c:v", "copy", "-c:a", "aac", "-b:a", "128k", str(OUTPUT)],
            check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        )
    else:
        (DOCS / "demo-silent.mp4").replace(OUTPUT)
    print(f"{OUTPUT} {total:.1f}s")


if __name__ == "__main__":
    main()
