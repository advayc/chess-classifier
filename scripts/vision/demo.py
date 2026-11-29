"""Make a side-by-side timing replay from measured benchmark runs."""
import argparse
from functools import lru_cache
import hashlib
from io import BytesIO
import json
from pathlib import Path
import subprocess

from matplotlib import font_manager
from PIL import Image, ImageDraw, ImageFont, ImageOps

ROOT = Path(__file__).resolve().parents[2]
DOCS = ROOT / "docs/vision"
SIZE = (1280, 720)
FPS = 30
SLOWDOWN = 5
BG, CARD, EDGE = "#11171a", "#20292a", "#394748"
INK, MUTED = "#f5f5e9", "#b8c3be"
ORANGE, GREEN, RED, YELLOW = "#f1ab82", "#b8ed91", "#ff827e", "#ffdc87"
MODELS = [
    ("fenshot", "Fenshot 0.1.6", ORANGE),
    ("chessTileCnn", "Chess Tile CNN 0.2.0", GREEN),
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


def header(draw, title, subtitle):
    text(draw, (50, 34), title, 38, bold=True)
    text(draw, (52, 93), subtitle, 19, MUTED)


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


def view(source, model, size, done, *, labels=True):
    image = ImageOps.contain(source, size, Image.Resampling.LANCZOS)
    canvas = Image.new("RGB", size, "#151d20")
    left, top = (size[0] - image.width) // 2, (size[1] - image.height) // 2
    canvas.paste(image, (left, top))
    if not done or not model["bounds"]:
        return canvas
    scale_x, scale_y = image.width / source.width, image.height / source.height
    bounds = model["bounds"]
    x1, y1 = left + bounds["x0"] * scale_x, top + bounds["y0"] * scale_y
    x2, y2 = left + bounds["x1"] * scale_x, top + bounds["y1"] * scale_y
    draw = ImageDraw.Draw(canvas)
    draw.rectangle((x1, y1, x2, y2), outline=GREEN if model["exact"] else YELLOW, width=2)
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
        color = RED if i in wrong else YELLOW if uncertain else "#daf1cb"
        draw.rectangle((x + 2, y + 2, x + (x2 - x1) / 8 - 2, y + (y2 - y1) / 8 - 2), outline=color, width=1)
        tag = "∅" if label == "1" else f"{'w' if label.isupper() else 'b'}{label.upper()}"
        draw.rectangle((x + 2, y + 2, x + 7 + draw.textlength(tag, font=font(label_size, True)),
                        y + label_size + 6), fill="#162021")
        text(draw, (x + 4, y + 2), tag, label_size, color, True)
    return canvas


def status(model):
    return {
        "exact": ("64 / 64 squares correct", GREEN),
        "exact-flagged": ("64 / 64 correct  •  review flagged", YELLOW),
        "missed": ("No plausible board returned", YELLOW),
        "wrong-flagged": (f'{model["tilesCorrect"]} / 64 correct  •  review flagged', YELLOW),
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
    raw = view(source, row["models"]["chessTileCnn"], (558, 324), False)
    outputs = {name: view(source, row["models"][name], (558, 324), True) for name, _, _ in MODELS}
    return row, source, raw, outputs


def race_frame(case, caption, elapsed, index, total):
    row, _, raw, outputs = case
    image, draw = new_frame()
    header(draw, caption, f"Run {index + 1} of {total}   ·   Same screenshot and board finder")
    text(draw, (1220, 100), "MEASURED REPLAY", 15, MUTED, True, anchor="ra")
    for side, (name, label, color) in enumerate(MODELS):
        x = 50 + side * 603
        draw.rounded_rectangle((x, 137, x + 577, 641), radius=12, fill=CARD, outline=EDGE, width=1)
        text(draw, (x + 19, 158), label, 22, color, True)
        model = row["models"][name]
        scan_ms = model["scanMs"]
        done = elapsed >= scan_ms
        text(draw, (x + 19, 198), f"{min(elapsed, scan_ms):7.1f} ms", 36, INK, True, True)
        text(draw, (x + 555, 211), "DONE" if done else "SCANNING", 12, color if done else MUTED, True, anchor="ra")
        draw.rounded_rectangle((x + 19, 250, x + 558, 255), radius=2, fill=EDGE)
        if elapsed > 0:
            draw.rounded_rectangle((x + 19, 250, x + 19 + 539 * min(elapsed / scan_ms, 1), 255),
                                   radius=2, fill=color)
        image.paste(outputs[name] if done else raw, (x + 9, 269))
        label, status_color = status(model) if done else ("Finding the board and reading tiles …", MUTED)
        text(draw, (x + 19, 604), label, 18, status_color, done)
    footer(draw, f"{SLOWDOWN}× slower replay  ·  Clocks show measured scan time  ·  Red tiles differ from ground truth")
    return image


def end_frame(results):
    image, draw = new_frame()
    header(draw, "A faster read, with failures counted",
           f'{results["environment"]["cpu"]} · warm single-threaded WASM · labeled screenshots')
    for i, (key, label) in enumerate([("inference", "64-TILE INFERENCE"), ("fullScan", "FULL SCREENSHOT SCAN")]):
        x = 50 + 600 * i
        draw.rounded_rectangle((x, 153, x + 580, 421), radius=14, fill=CARD, outline=EDGE, width=1)
        text(draw, (x + 20, 175), label, 17, MUTED, True)
        ratio = results["paired"]["fenshot"][key]["medianSpeedup"]
        text(draw, (x + 20, 209), f"{ratio:.2f}×", 73, GREEN, True)
        text(draw, (x + 20, 311), "median paired speedup", 19, INK)
        for j, (name, tag, color) in enumerate(MODELS):
            ms = results["latency"][name][key]["p50Ms"]
            text(draw, (x + 20, 355 + j * 28), f"{tag}   {ms:.1f} ms median", 17, color)
    for j, (name, tag, color) in enumerate(MODELS):
        scores = results["aggregate"][name]["all"]
        text(draw, (52, 451 + j * 44),
             f'{tag}   ·   {scores["exactBoards"]}/{scores["boards"]} exact   ·   '
             f'{scores["wrongAccepted"]} incorrect reads passed confidence', 21, color, True)
    text(draw, (52, 581), "github.com/advayc/chess-classifier/pull/3", 21, INK, mono=True)
    footer(draw, "Full scan starts at grayscale input. Timing excludes file decode and model load.")
    return image


def gallery(cases, captions):
    image, draw = new_frame()
    header(draw, "What the scanner sees", "Chess Tile CNN 0.2.0 · Detected grid and predicted squares")
    width = 377
    for index, (case, caption) in enumerate(zip(cases, captions)):
        row, source, _, _ = case
        x = 50 + index * 403
        model = row["models"]["chessTileCnn"]
        draw.rounded_rectangle((x, 142, x + width, 616), radius=11, fill=CARD, outline=EDGE)
        text(draw, (x + 14, 159), caption, 17, INK, True)
        text(draw, (x + 14, 190), f'Source viewed from {"Black" if row["orientation"] == "black" else "White"}’s side', 14, MUTED)
        image.paste(view(source, model, (width - 16, 342), True), (x + 8, 224))
        label, color = status(model)
        text(draw, (x + 14, 577), label, 15, color, True)
    footer(draw, "Yellow marks detector warnings. Red marks disagreement with the labeled position.")
    return image


def encode(destination, cases, captions, results):
    with subprocess.Popen([
        "ffmpeg", "-v", "error", "-y", "-f", "rawvideo", "-pix_fmt", "rgb24",
        "-video_size", f"{SIZE[0]}x{SIZE[1]}", "-framerate", str(FPS), "-i", "-",
        "-c:v", "libx264", "-crf", "19", "-preset", "fast", "-pix_fmt", "yuv420p",
        "-movflags", "+faststart", str(destination),
    ], stdin=subprocess.PIPE) as process:
        def hold(image, seconds):
            frame = image.tobytes()
            for _ in range(round(seconds * FPS)):
                process.stdin.write(frame)

        for index, (case, caption) in enumerate(zip(cases, captions)):
            hold(race_frame(case, caption, 0, index, len(cases)), 1.15 if index == 0 else 0.55)
            last_ms = max(case[0]["models"][name]["scanMs"] for name, _, _ in MODELS)
            race_frames = round(last_ms * SLOWDOWN / 1000 * FPS)
            for moment in range(1, race_frames + 1):
                elapsed = 1000 * moment / FPS / SLOWDOWN
                process.stdin.write(race_frame(case, caption, elapsed, index, len(cases)).tobytes())
            hold(race_frame(case, caption, last_ms, index, len(cases)), 2.05)
        hold(end_frame(results), 5.50)
        process.stdin.close()
        if process.wait() != 0:
            raise RuntimeError("ffmpeg failed to encode the replay")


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
    race_frame(cases[0], captions[0], first_ms, 0, len(cases)).save(DOCS / "demo-poster.png", optimize=True)
    example_indexes = [0, 1, len(cases) - 1]
    gallery([cases[i] for i in example_indexes], [captions[i] for i in example_indexes]).save(
        DOCS / "examples.png", optimize=True,
    )
    encode(args.output, cases, captions, results)


if __name__ == "__main__":
    main()
