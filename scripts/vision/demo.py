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
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs/vision"
FONTS = ROOT / "out/vision/fonts"
SIZE = (1280, 720)
FPS = 30
SLOWDOWN = 5
BG, EDGE = "#f7f7f5", "#e4e4e0"
INK, MUTED = "#111111", "#6b6b67"
BASELINE, ACCENT, RED = "#444441", "#b42318", "#8a1518"
PRODUCT = "BetterTile"
MODELS = [
    ("fenshot", "Fenshot 0.1.6", BASELINE),
    ("chessTileCnn", f"{PRODUCT} 0.2.0", ACCENT),
]


@lru_cache
def font(size, bold=False, mono=False):
    if mono:
        path = FONTS / ("Inter-SemiBold.otf" if bold else "Inter-Medium.otf")
    elif bold:
        path = FONTS / "Inter-Bold.otf"
    else:
        path = FONTS / "Inter-Regular.otf"
    if not path.exists():
        path = FONTS / "InterVariable.ttf"
    return ImageFont.truetype(str(path), size)


def text(draw, point, label, size, color=INK, bold=False, mono=False, anchor=None):
    draw.text(point, label, font=font(size, bold, mono), fill=color, anchor=anchor)


def ease_out(t):
    t = max(0.0, min(1.0, t))
    return 1 - (1 - t) ** 3


def new_frame():
    image = Image.new("RGB", SIZE, BG)
    return image, ImageDraw.Draw(image)


def header(draw, title, subtitle=""):
    text(draw, (48, 28), title, 36, bold=True)
    if subtitle:
        text(draw, (50, 76), subtitle, 16, MUTED)


def footer(draw, line):
    draw.line((50, 660, 1230, 660), fill=EDGE, width=1)
    text(draw, (50, 674), line, 14, MUTED)


def squares(placement):
    return [label for part in placement.split("/") for c in part for label in ("1" * int(c) if c.isdigit() else c)]


def mismatch_indices(model):
    if not model["mismatches"]:
        return set()
    indices = {(8 - int(item["square"][1])) * 8 + "abcdefgh".index(item["square"][0]) for item in model["mismatches"]}
    return {63 - i for i in indices} if model["orientation"] == "black" else indices


def rgba(hex_color, alpha):
    value = hex_color.lstrip("#")
    r, g, b = int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)
    return (r, g, b, alpha)


def view(source, model, size, done, *, labels=True, crop=None, reveal=1.0):
    offset_x, offset_y = (0, 0)
    if crop:
        offset_x, offset_y = crop[:2]
        source = source.crop(crop)
    image = ImageOps.contain(source, size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", size, "#ecece8")
    left, top = (size[0] - image.width) // 2, (size[1] - image.height) // 2
    canvas.paste(image, (left, top))
    if not done or not model["bounds"]:
        return canvas
    scale_x, scale_y = image.width / source.width, image.height / source.height
    bounds = model["bounds"]
    x1 = left + (bounds["x0"] - offset_x) * scale_x
    y1 = top + (bounds["y0"] - offset_y) * scale_y
    x2 = left + (bounds["x1"] - offset_x) * scale_x
    y2 = top + (bounds["y1"] - offset_y) * scale_y
    overlay = Image.new("RGBA", size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    board_color = RED if not model["exact"] else ACCENT
    draw.rectangle((x1, y1, x2, y2), outline=rgba(board_color, 200), width=2)
    if labels and model["placement"]:
        cell_w, cell_h = (x2 - x1) / 8, (y2 - y1) / 8
        label_size = min(13, max(9, int(min(cell_w, cell_h) / 4.2)))
        wrong = mismatch_indices(model)
        positions = squares(model["rawPlacement"])
        face = font(label_size, True)
        occupied = [i for i, label in enumerate(positions)
                    if label != "1" or i in wrong or model["confidences"][(7 - divmod(i, 8)[0]) * 8 + divmod(i, 8)[1]] < 0.7]
        limit = int(round(len(occupied) * max(0.0, min(1.0, reveal))))
        visible = set(occupied[:limit])
        for i, label in enumerate(positions):
            if i not in visible:
                continue
            rank, file = divmod(i, 8)
            uncertain = model["confidences"][(7 - rank) * 8 + file] < 0.7
            x = x1 + file * cell_w
            y = y1 + rank * cell_h
            color = RED if i in wrong else ACCENT
            inset = max(1.5, min(cell_w, cell_h) * 0.04)
            box = (x + inset, y + inset, x + cell_w - inset, y + cell_h - inset)
            # Soft wash so the piece stays readable under the box.
            draw.rectangle(box, fill=rgba(color, 38), outline=rgba(color, 185), width=2 if not (uncertain and i not in wrong) else 1)
            if uncertain and i not in wrong:
                tick = min(cell_w, cell_h) * 0.18
                for ax, ay in ((box[0], box[1]), (box[2], box[1]), (box[0], box[3]), (box[2], box[3])):
                    draw.line((ax, ay, ax + (tick if ax == box[0] else -tick), ay), fill=rgba(color, 200), width=2)
                    draw.line((ax, ay, ax, ay + (tick if ay == box[1] else -tick)), fill=rgba(color, 200), width=2)
            tag = "—" if label == "1" else f"{'w' if label.isupper() else 'b'}{label.upper()}"
            tw = draw.textlength(tag, font=face)
            tag_h = label_size + 5
            tag_w = tw + 8
            draw.rectangle((box[0], box[1], box[0] + tag_w, box[1] + tag_h), fill=rgba(color, 170))
            draw.text((box[0] + 4, box[1] + 1), tag, font=face, fill=(255, 255, 255, 235))
    canvas = Image.alpha_composite(canvas.convert("RGBA"), overlay).convert("RGB")
    return canvas


def status(model):
    return {
        "exact": ("64/64 squares correct", INK),
        "exact-flagged": ("64/64 correct · Check board", ACCENT),
        "missed": ("No board returned", ACCENT),
        "wrong-flagged": (f'{model["tilesCorrect"]}/64 correct · Check board', ACCENT),
        "wrong-accepted": (f'{model["tilesCorrect"]}/64 correct · confidence passed', RED),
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
    # Precompute a few reveal steps so the race can animate boxes in.
    steps = 12
    outputs = {}
    for key, _, _ in MODELS:
        model = row["models"][key]
        outputs[key] = [
            view(source, model, (580, 430), True, crop=crop, reveal=(i + 1) / steps)
            for i in range(steps)
        ]
        outputs[key].append(view(source, model, (580, 430), True, crop=crop, reveal=1.0))
    return row, source, raw, outputs


def race_frame(case, caption, elapsed):
    row, _, raw, outputs = case
    image, draw = new_frame()
    header(draw, caption)
    draw.line((640, 108, 640, 642), fill=EDGE)
    for side, (name, label, color) in enumerate(MODELS):
        x = 48 + side * 604
        text(draw, (x, 100), label, 20, color, True)
        model = row["models"][name]
        scan_ms = model["scanMs"]
        progress = min(elapsed / scan_ms, 1.0) if scan_ms else 1.0
        done = elapsed >= scan_ms
        if elapsed <= 0:
            board = raw
        else:
            frames = outputs[name]
            index = min(len(frames) - 1, int(progress * (len(frames) - 1)))
            board = frames[index]
        image.paste(board, (x, 136))
        draw.line((x, 584, x + 580, 584), fill=EDGE, width=2)
        if elapsed > 0:
            draw.line((x, 584, x + 580 * progress, 584), fill=color, width=3)
        shown = min(elapsed, scan_ms)
        # Count with one decimal while running; settle hard at the measured value.
        timer = f"{shown:.1f} ms" if not done else f"{scan_ms:.1f} ms"
        text(draw, (x, 596), timer, 34, color, True, True)
        if done:
            # Fade/slide-ish settle: flash the result after finish.
            result, status_color = status(model)
            text(draw, (x + 580, 614), result, 15, status_color, True, anchor="ra")
        elif progress > 0.08:
            pieces = max(1, int(round(64 * ease_out(progress))))
            text(draw, (x + 580, 614), f"Reading {pieces}/64", 15, MUTED, True, anchor="ra")
    footer(draw, "Measured scan replay at ⅕ speed")
    return image


def end_frame(results, progress=1.0):
    t = ease_out(progress)
    image, draw = new_frame()
    header(draw, "How the scans compare", f'{results["environment"]["cpu"]} · Warm scans from grayscale')
    headers = ("", "Fenshot", PRODUCT)
    columns = (50, 680, 965)
    for x, label in zip(columns, headers):
        text(draw, (x, 164), label, 22, INK, True)

    medians = [results["latency"][key]["fullScan"]["p50Ms"] for key, _, _ in MODELS]
    boards = [results["aggregate"][key]["all"]["exactBoards"] for key, _, _ in MODELS]
    totals = [results["aggregate"][key]["all"]["boards"] for key, _, _ in MODELS]
    rows = [
        ("Median full scan", [f"{median * t:.1f} ms" for median in medians]),
        ("Exact boards", [f"{int(round(board * t))}/{total}" for board, total in zip(boards, totals)]),
    ]
    for i, (label, values) in enumerate(rows):
        y = 229 + i * 100
        draw.line((50, y - 16, 1230, y - 16), fill=EDGE, width=1)
        text(draw, (50, y + 4), label, 26, INK, True)
        for x, value, (_, _, color) in zip(columns[1:], values, MODELS):
            text(draw, (x, y), value, 30, color, True, True)
    ratio = results["paired"]["fenshot"]["fullScan"]["medianSpeedup"]
    shown_ratio = 1 + (ratio - 1) * t
    text(draw, (50, 475), f"{shown_ratio:.2f}× faster on the median paired scan", 34, ACCENT, True)
    # Animated underline under the speedup claim.
    underline = 50 + int(620 * t)
    draw.line((50, 520, underline, 520), fill=ACCENT, width=3)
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
        text(draw, (x, 104), caption, 16, INK, True)
        image.paste(view(source, model, (382, 340), True), (x, 140))
        label, color = status(model)
        text(draw, (x, 506), label, 15, color, True)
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
    end_seconds = 5.50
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
        # Animate summary numbers counting up, then hold.
        settle = round(2.2 * FPS)
        for moment in range(1, settle + 1):
            process.stdin.write(end_frame(results, moment / settle).tobytes())
        hold(end_frame(results, 1.0), end_seconds - 2.2)
        process.stdin.close()
        if process.wait() != 0:
            raise RuntimeError("ffmpeg failed to encode the replay")


def showcase_gif(case, caption, destination, poster):
    row, _, raw, overlays = case
    model = row["models"]["chessTileCnn"]
    board_frames = overlays["chessTileCnn"]
    frames = []
    for step in range(16):
        image = Image.new("RGB", (880, 520), BG)
        draw = ImageDraw.Draw(image)
        text(draw, (28, 22), "Chess screenshot to position", 28, bold=True)
        progress = max(0.0, min(1.0, (step - 1) / 10))
        if step <= 1:
            preview = raw.copy()
        else:
            index = min(len(board_frames) - 1, int(progress * (len(board_frames) - 1)))
            preview = board_frames[index].copy()
        preview.thumbnail((560, 400), Image.Resampling.LANCZOS)
        image.paste(preview, (28, 78))
        text(draw, (612, 120), PRODUCT, 20, INK, True)
        if step < 3:
            label = "Finding the board"
            detail = ""
        elif step < 12:
            label = "Labeling occupied squares"
            detail = f"{int(round(64 * ease_out(progress)))}/64"
        else:
            label = f'{model["tilesCorrect"]}/64 squares correct' if model["exact"] else "Check the position"
            detail = f'{model["scanMs"]:.1f} ms'
        text(draw, (612, 156), label, 16, ACCENT if step >= 12 else MUTED)
        if detail:
            text(draw, (612, 198), detail, 28 if step >= 12 else 18, ACCENT if step >= 12 else MUTED, True, step >= 12)
        if step >= 12:
            text(draw, (612, 242), "Red boxes mark each detected piece", 14, MUTED)
        text(draw, (28, 490), f"Measured replay · {caption}", 13, MUTED)
        frames.append(image)
    frames[-1].save(poster, optimize=True)
    frames[0].save(destination, save_all=True, append_images=frames[1:], loop=0,
                   duration=[700] + [90] * 14 + [2600], optimize=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--images-dir", type=Path, required=True)
    parser.add_argument("--benchmark", type=Path, default=DOCS / "benchmark.json")
    parser.add_argument("--output", type=Path, default=ROOT / "out/vision/chess-tile-cnn-demo.mp4")
    parser.add_argument("--case", metavar=("IMAGE", "TITLE"), nargs=2, action="append", required=True)
    args = parser.parse_args()
    if len(args.case) not in (3, 4):
        parser.error("Pass three or four --case IMAGE TITLE pairs")
    if not (FONTS / "Inter-Regular.otf").exists() and not (FONTS / "InterVariable.ttf").exists():
        raise SystemExit(f"Inter fonts missing under {FONTS}")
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
    social = ROOT / "out/vision/chess-tile-cnn-social.mp4"
    if args.output.resolve() != social.resolve():
        social.write_bytes(args.output.read_bytes())
    showcase_gif(cases[0], captions[0], DOCS / "chess-scan.gif", DOCS / "chess-scan.png")


if __name__ == "__main__":
    main()
