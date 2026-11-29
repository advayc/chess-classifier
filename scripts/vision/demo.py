"""Make a side-by-side timing replay from measured benchmark runs."""
import argparse
from functools import lru_cache
import hashlib
from io import BytesIO
import json
from pathlib import Path
import subprocess
import tempfile
import wave

import numpy as np

from matplotlib import font_manager
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs/vision"
SIZE = (1280, 720)
FPS = 30
SLOWDOWN = 5
BG, EDGE = "#faf9f6", "#d7d3cd"
INK, MUTED = "#191919", "#55514d"
BASELINE, ACCENT, RED = "#55514d", "#a32732", "#a32732"
MODELS = [
    ("fenshot", "Fenshot 0.1.6", BASELINE),
    ("chessTileCnn", "Chess Tile CNN 0.2.0", ACCENT),
]


@lru_cache
def font(size, bold=False, mono=False):
    family = "DejaVu Sans Mono" if mono else "DejaVu Sans"
    weight = "bold" if bold else "normal"
    return ImageFont.truetype(font_manager.findfont(font_manager.FontProperties(family=family, weight=weight)), size)


def text(draw, point, label, size, color=INK, bold=False, mono=False, anchor=None):
    draw.text(point, label, font=font(size, bold, mono), fill=color, anchor=anchor)


def new_frame():
    image = Image.new("RGB", SIZE, BG)
    return image, ImageDraw.Draw(image)


def header(draw, title, subtitle=""):
    text(draw, (48, 26), title, 42, bold=True)
    if subtitle:
        text(draw, (50, 81), subtitle, 18, MUTED)


def footer(draw, line):
    draw.line((50, 660, 1230, 660), fill=EDGE, width=1)
    text(draw, (50, 674), line, 15, MUTED)


def squares(placement):
    return [label for part in placement.split("/") for c in part for label in ("1" * int(c) if c.isdigit() else c)]


def mismatch_indices(model):
    if not model["mismatches"]:
        return set()
    indices = {(8 - int(item["square"][1])) * 8 + "abcdefgh".index(item["square"][0]) for item in model["mismatches"]}
    return {63 - i for i in indices} if model["orientation"] == "black" else indices


def view(source, model, size, done, *, labels=True, crop=None):
    offset_x, offset_y = (0, 0)
    if crop:
        offset_x, offset_y = crop[:2]
        source = source.crop(crop)
    source = ImageOps.grayscale(source).convert("RGB")
    image = ImageOps.contain(source, size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", size, "#e9e6e1")
    left, top = (size[0] - image.width) // 2, (size[1] - image.height) // 2
    canvas.paste(image, (left, top))
    if not done or not model["bounds"]:
        return canvas
    scale_x, scale_y = image.width / source.width, image.height / source.height
    bounds = model["bounds"]
    x1, y1 = left + (bounds["x0"] - offset_x) * scale_x, top + (bounds["y0"] - offset_y) * scale_y
    x2, y2 = left + (bounds["x1"] - offset_x) * scale_x, top + (bounds["y1"] - offset_y) * scale_y
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((x1, y1, x2, y2), outline=INK if model["exact"] else RED, width=2)
    if not labels or not model["placement"]:
        return canvas
    label_size = min(14, max(9, int((x2 - x1) / 28)))
    wrong = mismatch_indices(model)
    positions = squares(model["rawPlacement"])
    for i, label in enumerate(positions):
        rank, file = divmod(i, 8)
        uncertain = model["confidences"][(7 - rank) * 8 + file] < 0.7
        if label == "1" and i not in wrong and not uncertain:
            continue
        x = x1 + file * (x2 - x1) / 8
        y = y1 + rank * (y2 - y1) / 8
        color = RED if i in wrong else ACCENT if uncertain else "#252525"
        draw.rectangle((x + 2, y + 2, x + (x2 - x1) / 8 - 2, y + (y2 - y1) / 8 - 2), outline=color, width=1)
        tag = "∅" if label == "1" else f"{'w' if label.isupper() else 'b'}{label.upper()}"
        draw.rectangle((x + 2, y + 2, x + 7 + draw.textlength(tag, font=font(label_size, True)),
                        y + label_size + 6), fill="#fdfcf9")
        text(draw, (x + 4, y + 2), tag, label_size, color, True)
    return canvas


def status(model):
    return {
        "exact": ("64/64 squares correct", INK),
        "exact-flagged": ("64/64 correct · Check board", ACCENT),
        "missed": ("No board returned", ACCENT),
        "wrong-flagged": (f'{model["tilesCorrect"]}/64 correct · Check board', ACCENT),
        "wrong-accepted": (f'{model["tilesCorrect"]} / 64 correct  •  confidence passed', RED),
    }[model["outcome"]]


def prepare_case(row, image_dir):
    name = row["name"]
    filename = name if name.endswith(".png") else name + ".png"
    data = (image_dir / filename).read_bytes()
    if hashlib.sha256(data).hexdigest() != row["sha256"]:
        raise ValueError(f"{filename} does not match the benchmark input")
    with Image.open(BytesIO(data)) as opened:
        source = Image.alpha_composite(Image.new("RGBA", opened.size, "white"), opened.convert("RGBA")).convert("RGB")
    bounds = row["models"]["chessTileCnn"]["bounds"]
    crop = None
    if bounds:
        pad = max(12, (bounds["x1"] - bounds["x0"]) * .045)
        crop = (max(0, int(bounds["x0"] - pad)), max(0, int(bounds["y0"] - pad)),
                min(source.width, int(bounds["x1"] + pad)), min(source.height, int(bounds["y1"] + pad)))
    raw = view(source, row["models"]["chessTileCnn"], (580, 430), False, crop=crop)
    outputs = {name: view(source, row["models"][name], (580, 430), True, crop=crop) for name, _, _ in MODELS}
    return row, source, raw, outputs


def race_frame(case, caption, elapsed):
    row, _, raw, outputs = case
    image, draw = new_frame()
    header(draw, caption)
    draw.line((640, 110, 640, 642), fill=EDGE)
    for side, (name, label, color) in enumerate(MODELS):
        x = 48 + side * 604
        text(draw, (x, 101), label, 23, color, True)
        model = row["models"][name]
        scan_ms = model["scanMs"]
        done = elapsed >= scan_ms
        image.paste(outputs[name] if done else raw, (x, 139))
        draw.line((x, 587, x + 580, 587), fill=EDGE, width=2)
        if elapsed > 0:
            draw.line((x, 587, x + 580 * min(elapsed / scan_ms, 1), 587), fill=color, width=3)
        text(draw, (x, 599), f"{min(elapsed, scan_ms):.1f} ms", 38, color, True, True)
        if done:
            result, status_color = status(model)
            text(draw, (x + 580, 619), result, 16, status_color, True, anchor="ra")
    footer(draw, "Measured scan replay at ⅕ speed")
    return image


def end_frame(results):
    image, draw = new_frame()
    header(draw, "How the scans compare", f'{results["environment"]["cpu"]} · Warm scans from grayscale')
    headers = ("", "Fenshot", "Chess Tile CNN")
    columns = (50, 680, 965)
    for x, label in zip(columns, headers):
        text(draw, (x, 164), label, 24, INK, True)
    rows = [
        ("Median full scan", [f'{results["latency"][key]["fullScan"]["p50Ms"]:.1f} ms' for key, _, _ in MODELS]),
        ("Exact boards", [f'{results["aggregate"][key]["all"]["exactBoards"]}/{results["aggregate"][key]["all"]["boards"]}' for key, _, _ in MODELS]),
    ]
    for i, (label, values) in enumerate(rows):
        y = 229 + i * 100
        draw.line((50, y - 16, 1230, y - 16), fill=EDGE, width=2)
        text(draw, (50, y + 4), label, 28, INK, True)
        for x, value, (_, _, color) in zip(columns[1:], values, MODELS):
            text(draw, (x, y), value, 32, color, True, True)
    ratio = results["paired"]["fenshot"]["fullScan"]["medianSpeedup"]
    text(draw, (50, 475), f"{ratio:.2f}× faster on the median paired scan", 38, ACCENT, True)
    footer(draw, "github.com/advayc/chess-classifier/pull/3")
    return image


def gallery(cases, captions):
    image = Image.new("RGB", (1280, 555), BG)
    draw = ImageDraw.Draw(image)
    header(draw, "Sample detections")
    for index, (case, caption) in enumerate(zip(cases, captions)):
        row, source, _, _ = case
        x = 48 + index * 400
        model = row["models"]["chessTileCnn"]
        text(draw, (x, 104), caption, 18, INK, True)
        image.paste(view(source, model, (382, 340), True), (x, 140))
        label, color = status(model)
        text(draw, (x, 506), label, 16, color, True)
    return image


def music(path, duration):
    """A quiet, original 96 BPM instrumental with keys and a soft pulse."""
    rate = 44100
    mix = np.zeros(round(rate * duration))
    beat = 60 / 96
    chords = [(45, 57, 60, 64, 67), (41, 57, 60, 64, 65), (48, 55, 59, 64, 67), (43, 55, 59, 62, 69)]
    def note(start, pitch, length, gain):
        offset = round(start * rate)
        size = min(round(length * rate), len(mix) - offset)
        if size <= 0:
            return
        t = np.arange(size) / rate
        phase = 2 * np.pi * 440 * 2 ** ((pitch - 69) / 12) * t
        envelope = np.minimum(t / .018, 1) * np.exp(-t * 3 / length) * np.minimum((length - t) / .05, 1)
        mix[offset:offset + size] += gain * envelope * (np.sin(phase) + .19 * np.sin(2 * phase))
    for bar in range(int(duration / (beat * 4)) + 1):
        chord = chords[bar % len(chords)]
        for i, degree in enumerate((1, 3, 2, 4, 1, 2, 3, 4)):
            note((bar * 4 + i / 2) * beat, chord[degree], .58, .05 if i % 2 else .067)
        for i in (0, 2):
            note((bar * 4 + i) * beat, chord[0], 1.1, .084)
    t = np.arange(len(mix)) / rate
    mix *= np.minimum(t / .45, 1) * np.clip((duration - t) / 1, 0, 1)
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", "not compressed"))
        wav.writeframes((mix * 32767).astype("<i2").tobytes())


def encode(destination, cases, captions, results, soundtrack):
    with subprocess.Popen([
        "ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-video_size", f"{SIZE[0]}x{SIZE[1]}", "-framerate", str(FPS), "-i", "-",
        "-i", str(soundtrack), "-c:a", "aac", "-b:a", "128k", "-shortest",
        "-c:v", "libx264", "-crf", "18", "-preset", "fast", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", str(destination),
    ], stdin=subprocess.PIPE) as process:
        def hold(image, seconds):
            frame = image.tobytes()
            for _ in range(round(seconds * FPS)):
                process.stdin.write(frame)

        for index, (case, caption) in enumerate(zip(cases, captions)):
            hold(race_frame(case, caption, 0), 1.15 if index == 0 else 0.55)
            last_ms = max(case[0]["models"][name]["scanMs"] for name, _, _ in MODELS)
            race_frames = round(last_ms * SLOWDOWN / 1000 * FPS)
            for moment in range(1, race_frames + 1):
                elapsed = 1000 * moment / FPS / SLOWDOWN
                process.stdin.write(race_frame(case, caption, elapsed).tobytes())
            hold(race_frame(case, caption, last_ms), 2.05)
        hold(end_frame(results), 5.50)
        process.stdin.close()
        if process.wait() != 0:
            raise RuntimeError("ffmpeg failed to encode the replay")


def showcase_gif(case, caption, destination, poster):
    row, _, raw, overlays = case
    model = row["models"]["chessTileCnn"]
    board = overlays["chessTileCnn"]
    frames = []
    for step in range(15):
        image = Image.new("RGB", (800, 476), BG)
        draw = ImageDraw.Draw(image)
        text(draw, (26, 20), "Chess screenshot to position", 31, bold=True)
        preview = raw.copy()
        revealed = round(board.height * max(0, min((step - 2) / 8, 1)))
        if revealed:
            preview.paste(board.crop((0, 0, board.width, revealed)), (0, 0))
        preview.thumbnail((530, 362), Image.Resampling.LANCZOS)
        image.paste(preview, (26, 75))
        text(draw, (534, 146), "Chess Tile CNN", 22, INK, True)
        label = "Reading 64 squares"
        if step >= 10:
            label = f'{model["tilesCorrect"]}/64 squares correct' if model["exact"] else "Check the position"
        text(draw, (534, 188), label, 18, ACCENT if step >= 10 else MUTED)
        if step >= 10:
            text(draw, (534, 231), f'{model["scanMs"]:.1f} ms', 30, ACCENT, True, True)
        text(draw, (26, 446), f"Measured replay · {caption}", 14, MUTED)
        frames.append(image)
    frames[-1].save(poster, optimize=True)
    frames[0].save(destination, save_all=True, append_images=frames[1:], loop=0,
                   duration=[650] + [80] * 13 + [2300], optimize=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--images-dir", type=Path, required=True)
    parser.add_argument("--benchmark", type=Path, default=DOCS / "benchmark.json")
    parser.add_argument("--output", type=Path, default=ROOT / "out/vision/chess-tile-cnn-demo.mp4")
    parser.add_argument("--case", metavar=("IMAGE", "TITLE"), nargs=2, action="append", required=True)
    args = parser.parse_args()
    if len(args.case) not in (3, 4):
        parser.error("Pass three or four --case IMAGE TITLE pairs")
    results = json.loads(args.benchmark.read_text())
    names = {row["name"]: row for row in results["entries"]}
    cases = [prepare_case(names[name], args.images_dir) for name, _ in args.case]
    captions = [title for _, title in args.case]
    args.output.parent.mkdir(parents=True, exist_ok=True)
    first_ms = max(cases[0][0]["models"][name]["scanMs"] for name, _, _ in MODELS)
    race_frame(cases[0], captions[0], first_ms).save(DOCS / "demo-poster.png", optimize=True)
    example_indexes = [0, 1, len(cases) - 1]
    gallery([cases[i] for i in example_indexes], [captions[i] for i in example_indexes]).save(
        DOCS / "examples.png", optimize=True,
    )
    frames = round(5.5 * FPS)
    for index, case in enumerate(cases):
        last_ms = max(case[0]["models"][key]["scanMs"] for key, _, _ in MODELS)
        frames += round((1.15 if index == 0 else .55) * FPS) + round(2.05 * FPS)
        frames += round(last_ms * SLOWDOWN / 1000 * FPS)
    with tempfile.TemporaryDirectory() as directory:
        soundtrack = Path(directory) / "music.wav"
        music(soundtrack, frames / FPS)
        encode(args.output, cases, captions, results, soundtrack)
    showcase_gif(cases[1], captions[1], DOCS / "chess-scan.gif", DOCS / "chess-scan.png")


if __name__ == "__main__":
    main()
