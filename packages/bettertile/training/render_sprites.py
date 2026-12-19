"""Generate the augmented single-tile part of the 0.4 corpus, in bounded batches."""
import argparse
import json
from pathlib import Path

import numpy as np
import torch

from train import FOCUS_THEMES, ROOT, load_textures, load_themes, render, sprite_bank


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--themes", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--samples", type=int, default=524288)
    parser.add_argument("--seed", type=int, default=17337)
    parser.add_argument("--raised", action="store_true", help="only the app's four tall, shaded piece sets")
    args = parser.parse_args()
    if args.samples < 1 or args.samples % 64:
        parser.error("--samples must be a positive multiple of 64")
    torch.set_num_threads(2)
    rng = np.random.default_rng(args.seed)
    # Match the 0.3 single-tile pool. Monarchy and Minimal Warmth are sprite-only
    # styles, while Chessboart is excluded here and from the full-board corpus.
    themes = load_themes(ROOT / "public/themes/pieces", args.themes, raised=args.raised)
    expected = 4 if args.raised else 72
    if len(themes) != expected:
        raise ValueError(f"Expected {expected} sprite themes, found {len(themes)}. Check theme sources.")
    textures = load_textures()
    variants = 72
    bank, _ = sprite_bank(themes, rng, variants)
    difficult = FOCUS_THEMES | {"lichess-monarchy", "lichess-minimal-warmth", "lichess-firi", "lichess-shahi-ivory-brown"}
    focus = np.array([i * variants + v for i, (name, _) in enumerate(themes) if name in difficult for v in range(variants)])
    args.output.mkdir(parents=True, exist_ok=True)
    with (args.output / "site-tiles.u8").open("wb") as pixels, (args.output / "site-labels.u8").open("wb") as labels:
        for start in range(0, args.samples, 2048):
            x, y = render(bank, textures, min(2048, args.samples - start), rng, focus if focus.size else None)
            x.numpy().tofile(pixels)
            y.numpy().astype(np.uint8).tofile(labels)
            if (start + len(y)) % 32768 == 0:
                print(f"{start + len(y):,}/{args.samples:,} tiles", flush=True)
    (args.output / "sprites.json").write_text(json.dumps({
        "seed": args.seed, "samples": args.samples, "themes": [theme for theme, _ in themes],
    }, indent=2) + "\n")


if __name__ == "__main__":
    main()
