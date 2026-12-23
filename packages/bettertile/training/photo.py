import argparse
import hashlib
import io
import json
import os
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageFilter, ImageOps
from torch import nn

from tiles import LABELS

EPOCHS = 48


def placement(file):
    return file.stem.split("_")[0]


def degrade(board, side, quality, sigma=0, phase=(0, 0)):
    small = board.resize((side, side), Image.Resampling.LANCZOS)
    if sigma:
        small = small.filter(ImageFilter.GaussianBlur(sigma))
    x, y = phase
    if x or y:
        small = ImageOps.expand(small, (x, y, 0, 0), fill=(140, 130, 110))
    jpeg = io.BytesIO()
    small.save(jpeg, "JPEG", quality=quality)
    jpeg.seek(0)
    with Image.open(jpeg) as encoded:
        return encoded.crop((x, y, x + side, y + side)).resize((256, 256), Image.Resampling.BICUBIC)


def dataset(optical):
    files = sorted(Path("data/labeled_preprocessed").glob("*.png"))
    assert len(files) == 500
    positions = sorted(set(map(placement, files)), key=lambda s: hashlib.sha256(s.encode()).digest())
    test = set(positions[:80])
    validation = set(positions[80:120])
    x, y, vx, vy = [], [], [], []
    rng = np.random.default_rng(501)
    for path in files:
        fen = placement(path)
        with Image.open(path) as image:
            board = image.convert("RGB").resize((256, 256), Image.Resampling.BOX)
        if fen in test:
            board.save(Path("evaluation/crops") / path.name)
            with Image.open(Path("data/labeled_originals") / (path.stem + ".JPG")) as photo:
                photo = ImageOps.exif_transpose(photo)
                photo.thumbnail((960, 960))
                photo.save(Path("evaluation/photos") / (path.stem + ".jpg"), quality=90)
            continue
        pieces = [LABELS.index(c) for row in fen.split("-") for token in row
                  for c in ("1" * int(token) if token.isdigit() else token)]
        assert len(pieces) == 64
        if not optical:
            variants = [board, degrade(board, 192, 65), degrade(board, 136, 40)]
        else:
            variants = [board, degrade(board, 192, 65, 0.45)]
            if fen in validation:
                variants.append(degrade(board, 160, 25, 1.0, (3, 5)))
            else:
                for _ in range(4):
                    variants.append(degrade(board, int(rng.integers(124, 205)), int(rng.integers(20, 46)),
                                            rng.uniform(0.55, 1.12), rng.integers(8, size=2).tolist()))
        tiles = np.stack(variants).reshape(-1, 8, 32, 8, 32, 3).transpose(1, 3, 0, 5, 2, 4)
        (vx if fen in validation else x).append(tiles.reshape(64, len(variants), 3, 32, 32))
        (vy if fen in validation else y).extend(pieces)
    def tensor(rows):
        return torch.from_numpy(np.concatenate(rows)).float() / 255
    return tensor(x), torch.tensor(y), tensor(vx), torch.tensor(vy)


class Photo(nn.Module):
    def __init__(self):
        super().__init__()
        layers = []
        channels = 3
        for width in (16, 32, 64, 96):
            layers.extend([nn.Conv2d(channels, width, 3, padding=1, bias=False),
                           nn.BatchNorm2d(width), nn.ReLU(), nn.MaxPool2d(2)])
            channels = width
        self.net = nn.Sequential(*layers, nn.Flatten(), nn.Linear(384, 128),
                                 nn.ReLU(), nn.Dropout(0.15), nn.Linear(128, 13))

    def forward(self, tiles):
        return self.net((tiles - 0.5) * 4)


class Export(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, tiles):
        x = tiles.reshape(-1, 32, 32, 3).permute(0, 3, 1, 2)
        return self.model(x).softmax(1)


def augment(x):
    n = len(x)
    x = x.rot90(int(torch.randint(4, ())), (2, 3))
    if torch.rand(()) < 0.5:
        x = x.flip(3)
    x = nn.functional.pad(x, (2,) * 4, mode="replicate")
    a, b = torch.randint(5, (2,)).tolist()
    x = x[:, :, a:a+32, b:b+32]
    if torch.rand(()) < 0.65:
        affine = torch.eye(2, 3).repeat(n, 1, 1)
        affine[:, :, :2] += torch.randn(n, 2, 2) * 0.054
        grid = nn.functional.affine_grid(affine, x.shape, align_corners=False)
        x = nn.functional.grid_sample(x, grid, padding_mode="border", align_corners=False)
    if torch.rand(()) < 0.25:
        x = nn.functional.avg_pool2d(x, 3, 1, 1, count_include_pad=False)
    gray = x.mean(1, keepdim=True)
    x = gray + (x - gray) * torch.rand(n, 1, 1, 1) * 1.5
    gain = 0.75 + torch.rand(n, 1, 1, 1) * 0.5
    x = (x - 0.5) * (0.75 + 0.5 * torch.rand(n, 1, 1, 1)) + 0.5
    x = x * gain + torch.randn(n, 3, 1, 1) * 0.035
    return (x + torch.randn_like(x) * torch.rand(n, 1, 1, 1) * 0.02).clamp(0, 1)


def train(optical):
    torch.manual_seed(502 if optical else 501)
    torch.set_num_threads(4)
    for folder in ("output", "evaluation/crops", "evaluation/photos"):
        Path(folder).mkdir(parents=True, exist_ok=True)
    Path("evaluation/LICENSE.md").write_bytes(Path("data/LICENSE.md").read_bytes())
    x, y, vx, vy = dataset(optical)
    model = Photo().to(memory_format=torch.channels_last)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.003)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, EPOCHS)
    weights = y.bincount().float().pow(-0.55)
    history = []
    best = -1
    for epoch in range(EPOCHS):
        model.train()
        for i in torch.randperm(len(x)).split(256):
            if optical:
                draw = torch.randint(10, (len(i),))
                variant = torch.where(draw < 4, 0, (draw - 4).clamp(min=1))
            else:
                variant = (torch.randint(5, (len(i),)).clamp(max=2) + 1) % 3
            loss = nn.functional.cross_entropy(model(augment(x[i, variant])), y[i], weight=weights)
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
        schedule.step()
        model.eval()
        with torch.no_grad():
            counts = []
            for tiles in vx.unbind(1):
                scores = torch.cat([model(chunk) for chunk in tiles.split(256)])
                correct = scores.argmax(1).eq(vy)
                counts.append(dict(correct=int(correct.sum()), exact=int(correct.view(-1, 64).all(1).sum())))
            score = 3 * counts[0]["correct"] + counts[1]["correct"] + counts[2]["correct"]
            history.append(dict(epoch=epoch + 1, **counts[0], mild=counts[1], strong=counts[2], score=score))
            print(history[-1], flush=True)
            if score > best:
                best = score
                export = Export(model).eval()
                torch.onnx.export(export, torch.zeros(64, 3072), "output/photo-v5-1.onnx",
                                  input_names=["tiles"], output_names=["probs"], opset_version=17,
                                  dynamic_axes={"tiles": {0: "n"}, "probs": {0: "n"}})
    Path("output/training.json").write_text(json.dumps(dict(train=len(y)//64, validation=len(vy)//64,
        test=500-(len(y)+len(vy))//64, history=history), indent=2) + "\n")


if __name__ == "__main__":
    if os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("PHOTO_RUNNER") != "github-hosted":
        raise SystemExit("Use the GitHub-hosted photo workflow")
    parser = argparse.ArgumentParser()
    parser.add_argument("variant", choices=("optical", "compressed"))
    train(optical=parser.parse_args().variant == "optical")
