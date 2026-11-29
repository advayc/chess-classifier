"""Illustrate a real tile trace and the screenshot worker's scan stages."""
import argparse
import hashlib
from pathlib import Path
import json

import numpy as np
import onnx
import onnxruntime as ort
from onnx import TensorProto, helper
from PIL import Image, ImageDraw, ImageOps

from demo import (
    DOCS, ROOT, BG, CARD, EDGE, GREEN, INK, MUTED, YELLOW, SIZE,
    header, new_frame, prepare_case, squares, text, view,
)

LABELS = "1KQRBNPkqrbnp"
NAMES = {"1": "Empty", "K": "king", "Q": "queen", "R": "rook", "B": "bishop", "N": "knight", "P": "pawn"}


def tile_pixels(gray, bounds, index):
    row, col = divmod(index, 8)
    x = bounds["x0"] + (col * 32 + np.arange(32) + 0.5) * (bounds["x1"] - bounds["x0"]) / 256 - 0.5
    y = bounds["y0"] + (row * 32 + np.arange(32) + 0.5) * (bounds["y1"] - bounds["y0"]) / 256 - 0.5
    left, top = np.floor(x).astype(int), np.floor(y).astype(int)
    dx, dy = x - left, (y - top)[:, None]
    height, width = gray.shape

    def take(y_index, x_index):
        return gray[np.ix_(y_index.clip(0, height - 1), x_index.clip(0, width - 1))]

    upper = take(top, left) * (1 - dx) + take(top, left + 1) * dx
    lower = take(top + 1, left) * (1 - dx) + take(top + 1, left + 1) * dx
    return ((upper * (1 - dy) + lower * dy) / 255).astype(np.float32)


def trace(model_path, pixels):
    model = onnx.load(model_path)
    stages = [node.output[0] for node in model.graph.node if node.op_type == "Relu"][1:4]
    model.graph.output.extend([helper.make_tensor_value_info(name, TensorProto.FLOAT, None) for name in stages])
    options = ort.SessionOptions()
    options.intra_op_num_threads = 1
    session = ort.InferenceSession(model.SerializeToString(), options, providers=["CPUExecutionProvider"])
    probs, *layers = session.run(["probs", *stages], {"tiles": pixels.reshape(1, -1)})
    return probs[0], [layer[0].var(axis=(1, 2)).argmax() for layer in layers], [layer[0] for layer in layers]


def plate(draw, center, y, width, depth, thick, map_values=None, grayscale=False):
    # All four corners use the same parallel projection. Draw far plates first.
    left, right = center - width / 2, center + width / 2
    pts = [(left, y), (center, y - depth), (right, y), (center, y + depth)]
    draw.polygon([pts[0], pts[3], (center, y + depth + thick), (left, y + thick)], fill="#45615d", outline="#101a1c")
    draw.polygon([pts[3], pts[2], (right, y + thick), (center, y + depth + thick)], fill="#30423f", outline="#101a1c")
    draw.polygon(pts, fill="#778781", outline="#233431")
    if map_values is None:
        return
    size = len(map_values)
    start, end = ((17, 27, 28), (193, 232, 151)) if not grayscale else ((17, 22, 24), (240, 244, 237))

    def point(u, v):
        return center + (u - v) * width / 2, y + (u + v - 1) * depth

    for yy in range(size):
        for xx in range(size):
            u, v, step = xx / size, yy / size, 1 / size
            level = float(map_values[yy, xx])
            tint = tuple(round(a + (b - a) * level) for a, b in zip(start, end))
            draw.polygon([point(u, v), point(u + step, v), point(u + step, v + step), point(u, v + step)], fill=tint)
    draw.line([*pts, pts[0]], fill="#92b0a1", width=1)


def connector(draw, x0, x1, y):
    draw.line((x0, y, x1 - 5, y), fill=MUTED, width=2)
    draw.ellipse((x0 - 3, y - 3, x0 + 3, y + 3), fill=MUTED)
    draw.polygon([(x1 - 9, y - 5), (x1, y), (x1 - 9, y + 5)], fill=MUTED)


def label(score):
    symbol = LABELS[score]
    return NAMES[symbol] if symbol == "1" else f'{"White" if symbol.isupper() else "Black"} {NAMES[symbol.upper()]}'


def architecture(pixels, probs, selected, layers, square):
    image = Image.new("RGB", (SIZE[0], 482), BG)
    draw = ImageDraw.Draw(image)
    header(draw, "Inside the tile classifier", f"One square ({square}) · the same learned filters run on all 64 tiles")
    draw.rounded_rectangle((48, 137, 1232, 418), radius=15, fill=CARD, outline=EDGE)
    centers = [150, 371, 571, 766]
    dims = [
        ("32 × 32", "Grayscale tile"),
        ("24 × 16 × 16", "Two convolutions"),
        ("40 × 8 × 8", "Pool, then convolution"),
        ("56 × 4 × 4", "Pool, then convolution"),
    ]
    plate(draw, centers[0], 244, 159, 56, 9, pixels, grayscale=True)
    for stage, (center, channel, layer) in enumerate(zip(centers[1:], selected, layers)):
        active = layer[channel]
        active = active / max(float(active.max()), 1e-6)
        width = 150 - stage * 10
        depth = 46 - stage * 4
        for offset in [34, 23, 12]:
            plate(draw, center, 244 + offset, width, depth, 6)
        plate(draw, center, 244, width, depth, 6, active)
    for x0, x1 in [(236, 286), (451, 490), (650, 685), (843, 897)]:
        connector(draw, x0, x1, 244)
    for center, (size, detail) in zip(centers, dims):
        text(draw, (center, 355), size, 19, INK, True, anchor="ma")
        text(draw, (center, 383), detail, 13, MUTED, anchor="ma")
    text(draw, (927, 165), "13 probabilities", 22, INK, True)
    text(draw, (927, 200), "Flatten → 48 units → softmax", 14, MUTED)
    highest = np.argsort(-probs)[:3]
    for i, score in enumerate(highest):
        y = 238 + i * 53
        color = GREEN if i == 0 else MUTED
        value = float(probs[score])
        text(draw, (927, y), label(score), 14, color, i == 0)
        percent = "<0.1%" if value < .001 else ">99.9%" if value > .999 else f"{value:.1%}"
        text(draw, (1202, y), percent, 14, color, True, True, anchor="ra")
        draw.rounded_rectangle((927, y + 24, 1202, y + 28), radius=2, fill=EDGE)
        draw.rectangle((927, y + 24, 927 + max(1, value * 275), y + 28), fill=color)
    text(draw, (49, 442), "Highlighted planes show activations from this tile. The head assigns a score to each piece and to empty.",
         16, MUTED)
    image.save(DOCS / "architecture.png", optimize=True)


def pipeline(case, gray, index):
    row, source, _, _ = case
    model = row["models"]["chessTileCnn"]
    image, draw = new_frame()
    header(draw, "From screenshot to position", "The board finder supplies a crop. The CNN labels the squares inside it.")
    columns = [
        (48, "Find the board", "Fenshot proposes an axis-aligned grid"),
        (453, "Read 64 tiles", "A batch of 32 × 32 grayscale inputs"),
        (858, "Check the placement", "Orient the grid and flag uncertain squares"),
    ]
    for x, title, subtitle in columns:
        draw.rounded_rectangle((x, 139, x + 374, 575), radius=14, fill=CARD, outline=EDGE)
        text(draw, (x + 17, 158), title, 24, INK, True)
        text(draw, (x + 17, 196), subtitle, 14, MUTED)
    image.paste(view(source, model, (340, 330), True, labels=False), (65, 231))
    connector(draw, 425, 449, 394)
    connector(draw, 831, 854, 394)
    size = 300
    normalized = np.empty((256, 256), dtype=np.float32)
    for tile_index in range(64):
        rank, col = divmod(tile_index, 8)
        normalized[rank * 32:rank * 32 + 32, col * 32:col * 32 + 32] = tile_pixels(gray, model["bounds"], tile_index)
    thumbnail = Image.fromarray((normalized * 255).round().astype(np.uint8)).resize((size, size), Image.Resampling.NEAREST)
    x, y = 490, 246
    image.paste(ImageOps.colorize(thumbnail, "#141d1f", "#f4f4e9"), (x, y))
    for line in range(9):
        offset = line * size // 8
        draw.line((x + offset, y, x + offset, y + size), fill="#849b8b", width=1)
        draw.line((x, y + offset, x + size, y + offset), fill="#849b8b", width=1)
    rank, col = divmod(index, 8)
    draw.rectangle((x + col * size // 8, y + rank * size // 8, x + (col + 1) * size // 8, y + (rank + 1) * size // 8),
                   outline=GREEN, width=3)
    image.paste(view(source, model, (340, 330), True), (875, 231))
    draw.rounded_rectangle((48, 604, 1232, 669), radius=12, fill="#282b24", outline=EDGE)
    text(draw, (69, 623), "Board missing or uncertain?", 18, YELLOW, True)
    text(draw, (365, 624), "Crop close to all 64 squares, inspect the marked tiles, or enter the position manually.", 17, INK)
    image.save(DOCS / "pipeline.png", optimize=True)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--images-dir", type=Path, required=True)
    parser.add_argument("--image", required=True)
    parser.add_argument("--benchmark", type=Path, default=DOCS / "benchmark.json")
    parser.add_argument("--model", type=Path, default=ROOT / "packages/chess-tile-cnn/model/chess-tile-cnn-v2.onnx")
    args = parser.parse_args()
    results = json.loads(args.benchmark.read_text())
    model_hash = hashlib.sha256(args.model.read_bytes()).hexdigest()
    if model_hash != results["models"]["chessTileCnn"]["sha256"]:
        raise ValueError("The chosen model does not match the benchmark")
    row = next(row for row in results["entries"] if row["name"] == args.image)
    case = prepare_case(row, args.images_dir)
    model = row["models"]["chessTileCnn"]
    index = squares(model["rawPlacement"]).index("N")
    oriented_index = 63 - index if model["orientation"] == "black" else index
    square = "abcdefgh"[oriented_index % 8] + str(8 - oriented_index // 8)
    gray = np.asarray(case[1]) @ [0.299, 0.587, 0.114]
    pixels = tile_pixels(gray, model["bounds"], index)
    probs, channels, layers = trace(args.model, pixels)
    if LABELS[int(probs.argmax())] != "N":
        raise ValueError("Tile trace differs from the recorded prediction")
    architecture(pixels, probs, channels, layers, square)
    pipeline(case, gray, index)


if __name__ == "__main__":
    main()
