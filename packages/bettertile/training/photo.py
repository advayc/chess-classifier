import hashlib
import json
import os
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageOps
from torch import nn

LABELS = "1KQRBNPkqrbnp"
EPOCHS = 32


def placement(file):
    return file.stem.split("_")[0]


def dataset():
    files = sorted(Path("data/labeled_preprocessed").glob("*.png"))
    assert len(files) == 500
    positions = sorted(set(map(placement, files)), key=lambda s: hashlib.sha256(s.encode()).digest())
    test = set(positions[:80])
    validation = set(positions[80:120])
    x, y, vx, vy = [], [], [], []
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
        tiles = np.asarray(board).reshape(8, 32, 8, 32, 3).transpose(0, 2, 4, 1, 3)
        (vx if fen in validation else x).append(tiles.reshape(64, 3, 32, 32))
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
    gray = x.mean(1, keepdim=True)
    x = gray + (x - gray) * torch.rand(n, 1, 1, 1) * 1.5
    gain = 0.75 + torch.rand(n, 1, 1, 1) * 0.5
    return (x * gain + torch.randn(n, 3, 1, 1) * 0.035).clamp(0, 1)


def train():
    torch.manual_seed(501)
    torch.set_num_threads(4)
    for folder in ("output", "evaluation/crops", "evaluation/photos"):
        Path(folder).mkdir(parents=True, exist_ok=True)
    Path("evaluation/LICENSE.md").write_bytes(Path("data/LICENSE.md").read_bytes())
    x, y, vx, vy = dataset()
    model = Photo().to(memory_format=torch.channels_last)
    optimizer = torch.optim.AdamW(model.parameters(), lr=0.003)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimizer, EPOCHS)
    weights = y.bincount().float().pow(-0.55)
    history = []
    best = -1
    for epoch in range(EPOCHS):
        model.train()
        for i in torch.randperm(len(x)).split(256):
            loss = nn.functional.cross_entropy(model(augment(x[i])), y[i], weight=weights)
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
        schedule.step()
        model.eval()
        with torch.no_grad():
            pred = torch.cat([model(chunk) for chunk in vx.split(256)]).argmax(1)
            correct = pred.eq(vy)
            score = int(correct.sum())
            history.append(dict(epoch=epoch + 1, correct=score, exact=int(correct.view(-1, 64).all(1).sum())))
            print(history[-1])
            if score > best:
                best = score
                export = Export(model).eval()
                torch.onnx.export(export, torch.zeros(64, 3072), "output/photo-v5.onnx",
                                  input_names=["tiles"], output_names=["probs"], opset_version=17,
                                  dynamic_axes={"tiles": {0: "n"}, "probs": {0: "n"}})
    Path("output/training.json").write_text(json.dumps(dict(train=len(y)//64, validation=len(vy)//64,
        test=500-(len(y)+len(vy))//64, history=history), indent=2) + "\n")


if __name__ == "__main__":
    if os.environ.get("GITHUB_ACTIONS") != "true" or os.environ.get("PHOTO_RUNNER") != "github-hosted":
        raise SystemExit("Use the GitHub-hosted photo workflow")
    train()
