"""Render the single-square examples used by the screenshot networks."""
from functools import cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

LABELS = "1KQRBNPkqrbnp"
SIZE = 32


@cache
def glyph_bank():
    """Coverage masks for the small rank and file labels sites print inside edge squares."""
    glyphs = []
    for size in (5, 6, 7, 8, 9):
        font = ImageFont.load_default(size=size + 2)
        for char in "abcdefgh12345678":
            canvas = Image.new("L", (12, 12))
            ImageDraw.Draw(canvas).text((1, 0), char, fill=255, font=font)
            box = canvas.getbbox()
            if box:
                glyphs.append(np.asarray(canvas.crop(box), dtype=np.float32) / 255)
    return glyphs


ROOT = Path(__file__).resolve().parents[3]
HELD_OUT = {"lichess-disguised", "lichess-chessboart"}
FOCUS_THEMES = {"lichess-horsey", "lichess-kiwen-suwi", "lichess-xkcd"}


def load_themes(*roots, raised=False):
    themes = []
    for root in roots:
        if not Path(root).exists():
            continue
        for folder in sorted(Path(root).iterdir()):
            if not folder.is_dir() or folder.name.startswith("3d_") != raised or folder.name in HELD_OUT:
                continue
            paths = []
            for piece in LABELS[1:]:
                code = ("w" if piece.isupper() else "b") + piece.lower()
                candidates = sorted(folder.glob(f"{code}.*"))
                if not candidates:
                    break
                paths.append(candidates[0])
            if len(paths) == 12:
                sprites = [Image.open(path).convert("RGBA") for path in paths]
                if raised:
                    # The app uses object-fit: contain for its four taller WebP sets.
                    sprites = [ImageOps.pad(p, (max(p.size),) * 2, color=(0, 0, 0, 0)) for p in sprites]
                themes.append((folder.name, sprites))
    return themes


def sprite_bank(themes, rng, variants=72):
    """Premultiplied grayscale and opacity at varied sizes and offsets."""
    bank = np.empty((len(LABELS) - 1, len(themes) * variants, 2, SIZE, SIZE), dtype=np.float32)
    for theme_index, (name, pieces) in enumerate(themes):
        print(f"Sprites: {name}", flush=True)
        for piece_index, sprite in enumerate(pieces):
            for variant in range(variants):
                edge = rng.uniform(0.78, 1.10)
                if rng.random() < 0.13:
                    edge *= rng.uniform(0.68, 0.92)
                pixels = round(128 * edge)
                resized = sprite.resize((pixels, pixels), Image.Resampling.LANCZOS)
                if rng.random() < 0.20:
                    resized = resized.transpose(Image.Transpose.FLIP_LEFT_RIGHT)
                canvas = Image.new("RGBA", (128, 128))
                center = (128 - pixels) // 2
                dx, dy = rng.integers(-11, 12, size=2)
                canvas.paste(resized, (center + int(dx), center + int(dy)))
                if rng.random() < 0.20:
                    canvas = canvas.filter(ImageFilter.GaussianBlur(float(rng.uniform(0.7, 2.6))))
                rgba = np.asarray(canvas.resize((SIZE, SIZE), Image.Resampling.LANCZOS), dtype=np.float32) / 255
                alpha = rgba[:, :, 3]
                luma = rgba[:, :, :3] @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
                bank[piece_index, theme_index * variants + variant] = (luma * alpha, alpha)
    return bank


def load_textures():
    textures = []
    for path in sorted((ROOT / "public/themes/boards").glob("*.webp")):
        if path.stem.endswith("-thumb"):
            continue
        with Image.open(path) as board:
            board = np.asarray(board.convert("L").resize((256, 256), Image.Resampling.BILINEAR))
        for y in range(0, 256, SIZE):
            for x in range(0, 256, SIZE):
                textures.append(board[y:y + SIZE, x:x + SIZE])
    return np.asarray(textures, dtype=np.float32) / 255


def render(bank, textures, count, rng, focus=None):
    labels = rng.integers(0, len(LABELS), count)
    labels[rng.random(count) < 0.29] = 0
    background = rng.uniform(0.12, 0.99, (count, 1, 1)).astype(np.float32)
    tiles = np.broadcast_to(background, (count, SIZE, SIZE)).copy()
    textured = rng.random(count) < 0.35
    tiles[textured] = textures[rng.integers(0, len(textures), int(textured.sum()))]
    y, x = np.indices((SIZE, SIZE), dtype=np.float32)
    printed = rng.random(count) < 0.14
    if printed.any():
        pitch = rng.uniform(1.2, 5.5, (int(printed.sum()), 1, 1))
        angle = rng.choice([-1.0, 1.0], (int(printed.sum()), 1, 1))
        phase = ((x + angle * y) / pitch + rng.random((int(printed.sum()), 1, 1))) % 1
        hatch = np.maximum(0, 1 - np.abs(phase - 0.5) * rng.uniform(2.4, 7, (int(printed.sum()), 1, 1)))
        tiles[printed] = rng.uniform(0.86, 1, (int(printed.sum()), 1, 1)) - hatch * rng.uniform(0.15, 0.67, (int(printed.sum()), 1, 1))

    occupied = labels != 0
    examples = rng.integers(0, bank.shape[1], int(occupied.sum()))
    if focus is not None:
        focused = rng.random(len(examples)) < 0.16
        examples[focused] = rng.choice(focus, size=int(focused.sum()))
    premul, alpha = bank[labels[occupied] - 1, examples].transpose(1, 0, 2, 3)
    tiles[occupied] = tiles[occupied] * (1 - alpha) + premul

    # Legal-move hints drawn by chess sites after a piece is picked up: a soft dot on empty squares
    # (Chess.com, Lichess), a ring or tinted corners on capturable pieces. Without these the CNN
    # reads a dot as a pawn or knight.
    radius = np.hypot(x - 15.5, y - 15.5)
    dotted = np.flatnonzero((labels == 0) & (rng.random(count) < 0.30))
    if dotted.size:
        n = dotted.size
        cx = 15.5 + rng.uniform(-1.2, 1.2, (n, 1, 1))
        cy = 15.5 + rng.uniform(-1.2, 1.2, (n, 1, 1))
        size = rng.uniform(2.6, 7.4, (n, 1, 1))
        soft = rng.uniform(0.4, 1.6, (n, 1, 1))
        disk = np.clip((size - np.hypot(x - cx, y - cy)) / soft + 0.5, 0, 1)
        opacity = rng.uniform(0.10, 0.65, (n, 1, 1))
        shade = np.where(rng.random((n, 1, 1)) < 0.8, rng.uniform(0.0, 0.35, (n, 1, 1)), rng.uniform(0.35, 1.0, (n, 1, 1)))
        tiles[dotted] = tiles[dotted] * (1 - disk * opacity) + disk * opacity * shade
    ringed = np.flatnonzero(rng.random(count) < 0.07)
    if ringed.size:
        n = ringed.size
        outer = rng.uniform(11.5, 16.5, (n, 1, 1))
        width = rng.uniform(1.4, 4.2, (n, 1, 1))
        ring = np.clip(np.minimum(outer - radius, radius - (outer - width)) + 0.5, 0, 1)
        corners = rng.random((n, 1, 1)) < 0.35  # Lichess shades the corners outside a circle instead
        ring = np.where(corners, np.clip(radius - outer - 0.5, 0, 1), ring)
        opacity = rng.uniform(0.12, 0.6, (n, 1, 1))
        shade = rng.uniform(0.0, 0.4, (n, 1, 1))
        tiles[ringed] = tiles[ringed] * (1 - ring * opacity) + ring * opacity * shade

    # Board coordinates printed inside the edge squares.
    glyphs = glyph_bank()
    for index in np.flatnonzero(rng.random(count) < 0.12):
        glyph = glyphs[int(rng.integers(0, len(glyphs)))]
        h, w = glyph.shape
        top = int(rng.integers(0, 3)) if rng.random() < 0.5 else SIZE - h - int(rng.integers(0, 3))
        left = int(rng.integers(0, 3)) if rng.random() < 0.5 else SIZE - w - int(rng.integers(0, 3))
        ink = float(rng.uniform(0.0, 1.0))
        view = tiles[index, top:top + h, left:left + w]
        view[:] = view * (1 - glyph) + glyph * ink

    highlighted = rng.random(count) < 0.12
    overlay = rng.uniform(0.10, 0.34, (int(highlighted.sum()), 1, 1))
    lightness = rng.uniform(0.23, 0.92, overlay.shape)
    tiles[highlighted] = tiles[highlighted] * (1 - overlay) + overlay * lightness

    for index in np.flatnonzero(rng.random(count) < 0.23):
        edge = int(rng.integers(0, 4))
        view = np.rot90(tiles[index], edge)
        view[:int(rng.integers(1, 4))] = rng.uniform(0.18, 0.96)

    marked = rng.random(count) < 0.18
    if marked.any():
        line_x = rng.uniform(-8, SIZE + 8, (int(marked.sum()), 1, 1))
        slope = rng.uniform(-2.2, 2.2, (int(marked.sum()), 1, 1))
        mask = np.abs(x - line_x - slope * (y - 16)) < rng.uniform(0.7, 2.8, (int(marked.sum()), 1, 1))
        tiles[marked] += mask * rng.uniform(-0.30, 0.30, (int(marked.sum()), 1, 1))

    gain = rng.uniform(0.48, 1.13, (count, 1, 1))
    bias = rng.uniform(-0.045, 0.09, (count, 1, 1))
    noise = rng.normal(0, 0.013, tiles.shape).astype(np.float32)
    images = np.clip((tiles * gain + bias + noise) * 255, 0, 255).astype(np.uint8)
    return images.reshape(count, -1), labels.astype(np.uint8)
