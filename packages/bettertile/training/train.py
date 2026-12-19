"""Train BetterTile from piece sprites and export 13 tile probabilities."""
import argparse
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps
import torch
from torch import nn

LABELS = "1KQRBNPkqrbnp"
SIZE = 32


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


GLYPHS = glyph_bank()
ROOT = Path(__file__).resolve().parents[3]
HELD_OUT = {"lichess-disguised", "lichess-chessboart"}
FOCUS_THEMES = {"lichess-horsey", "lichess-kiwen-suwi", "lichess-xkcd"}


class TileCNN(nn.Sequential):
    def __init__(self, width=1.0):
        c1, c2, c3, c4, hidden = (round(n * width) for n in (16, 24, 40, 56, 48))
        def block(inputs, outputs, kernel=3, stride=1):
            return [
                nn.Conv2d(inputs, outputs, kernel, stride, kernel // 2, bias=False),
                nn.BatchNorm2d(outputs),
                nn.ReLU(),
            ]

        super().__init__(
            nn.Unflatten(1, (1, SIZE, SIZE)),
            *block(1, c1, kernel=5, stride=2),
            *block(c1, c2),
            nn.MaxPool2d(2),
            *block(c2, c3),
            nn.MaxPool2d(2),
            *block(c3, c4),
            nn.Flatten(),
            nn.Linear(c4 * 4 * 4, hidden),
            nn.ReLU(),
            nn.Dropout(0.12),
            nn.Linear(hidden, len(LABELS)),
        )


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
    focus = []
    for theme_index, (name, pieces) in enumerate(themes):
        if name in FOCUS_THEMES:
            focus.extend(range(theme_index * variants, (theme_index + 1) * variants))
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
    return bank, np.asarray(focus, dtype=np.int64)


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
    for index in np.flatnonzero(rng.random(count) < 0.12):
        glyph = GLYPHS[int(rng.integers(0, len(GLYPHS)))]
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
    return torch.from_numpy(images.reshape(count, -1)), torch.from_numpy(labels.astype(np.int64))


def load_corpus(folder, validation_boards):
    """Tiles cut from site-style boards by render-site-corpus.mjs; the last boards are held out."""
    tiles = np.fromfile(folder / "site-tiles.u8", dtype=np.uint8).reshape(-1, SIZE * SIZE)
    labels = np.fromfile(folder / "site-labels.u8", dtype=np.uint8).astype(np.int64)
    split = len(labels) - validation_boards * 64
    pick = lambda part: (torch.from_numpy(np.ascontiguousarray(tiles[part])), torch.from_numpy(labels[part]))
    return pick(slice(0, split)), pick(slice(split, None))


def evaluate(model, xs, ys, device, batch=2048):
    with torch.inference_mode():
        predicted = torch.cat([
            model(chunk.to(device=device, dtype=torch.float32).div(255)).argmax(1).cpu()
            for chunk in xs.split(batch)
        ])
    hits = predicted == ys
    boards = hits[: len(hits) // 64 * 64].view(-1, 64).all(1).float().mean().item()
    return hits.float().mean().item(), boards


def run(args):
    torch.manual_seed(args.seed)
    torch.set_num_threads(6)
    device = torch.device(args.device)
    rng = np.random.default_rng(args.seed)
    themes = load_themes(ROOT / "public/themes/pieces", args.themes)
    if len(themes) < 8:
        raise SystemExit(f"Expected piece themes, found {len(themes)}")
    print(f"Sprite themes {len(themes)}", flush=True)
    bank, focus = sprite_bank(themes, rng)
    textures = load_textures()
    print(f"Rendering {args.samples:,} tiles", flush=True)
    xs, ys = render(bank, textures, args.samples, rng, focus if len(focus) else None)
    vx, vy = render(bank, textures, 8192, np.random.default_rng(args.seed + 1))
    site_val = None
    if args.corpus:
        (cx, cy), site_val = load_corpus(args.corpus, args.corpus_val)
        print(f"Site corpus {len(cy):,} training tiles, {len(site_val[1]):,} held out", flush=True)
        xs, ys = torch.cat([xs, cx]), torch.cat([ys, cy])
    if device.type == "cuda":
        # A few GB of uint8 tiles fit on any Colab GPU; batches then never wait on host copies.
        xs, ys = xs.to(device), ys.to(device)
    model = TileCNN(args.width).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.002)
    batch = 768
    steps = (len(xs) + batch - 1) // batch
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, max_lr=0.002, epochs=args.epochs, steps_per_epoch=steps,
    )
    best = -1.0
    best_state = None
    for epoch in range(args.epochs):
        model.train()
        for ids in torch.randperm(len(xs), device=xs.device).split(batch):
            pixels = xs[ids].to(device=device, dtype=torch.float32).div(255)
            # Brightness, contrast and noise vary between screenshots, so vary them per tile.
            gain = torch.empty(len(ids), 1, device=device).uniform_(0.75, 1.15)
            bias = torch.empty(len(ids), 1, device=device).uniform_(-0.06, 0.06)
            pixels = (pixels * gain + bias + torch.randn_like(pixels) * 0.01).clamp(0, 1)
            loss = nn.functional.cross_entropy(model(pixels), ys[ids].to(device), label_smoothing=0.02)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            optimizer.step()
            scheduler.step()
        model.eval()
        accuracy, _ = evaluate(model, vx, vy, device)
        line = f"Epoch {epoch + 1:2d}: render validation {accuracy:.2%}"
        if site_val:
            site_tiles, site_boards = evaluate(model, *site_val, device)
            line += f", site tiles {site_tiles:.3%}, site boards exact {site_boards:.2%}"
            accuracy = site_tiles
        print(line, flush=True)
        if accuracy >= best:
            best = accuracy
            best_state = {key: value.detach().cpu().clone() for key, value in model.state_dict().items()}
    model.load_state_dict(best_state)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    export(model, args.output)
    print(f"Saved {args.output} from validation {best:.2%}", flush=True)


def export(model, output):
    model.cpu().eval()
    torch.onnx.export(
        nn.Sequential(model, nn.Softmax(dim=1)),
        torch.zeros(64, SIZE * SIZE),
        str(output),
        input_names=["tiles"],
        output_names=["probs"],
        dynamic_axes={"tiles": {0: "tile_count"}, "probs": {0: "tile_count"}},
        opset_version=17,
        dynamo=False,
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--themes", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--samples", type=int, default=262144)
    parser.add_argument("--epochs", type=int, default=16)
    parser.add_argument("--seed", type=int, default=6084)
    parser.add_argument("--device", default="cpu")
    parser.add_argument("--corpus", type=Path, help="directory written by render-site-corpus.mjs")
    parser.add_argument("--corpus-val", type=int, default=600, help="site boards held out for validation")
    parser.add_argument("--width", type=float, default=1.0, help="channel multiplier for the CNN")
    run(parser.parse_args())
