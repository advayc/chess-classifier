"""Train a context-aware tile network and export both independent and whole-board scores."""
import argparse
import copy
import json
import math
from pathlib import Path
import time

import numpy as np
import onnx
import torch
from torch import nn
from torch.nn import functional as F

from tiles import LABELS, SIZE
from annotations import augment, make_marks


class BoardCNN(nn.Module):
    def __init__(self, channels=1, width=1.0, pool=False, match=False, chroma=False):
        super().__init__()
        self.channels = channels
        if chroma and channels != 3:
            raise ValueError("Color contrast requires RGB inputs")
        self.chroma = chroma
        a, b, c, d, hidden = (max(8, 8 * round(n * width / 8)) for n in (16, 32, 48, 64, 128))

        def block(inputs, outputs, kernel=3, stride=2):
            return [
                nn.Conv2d(inputs, outputs, kernel, stride, kernel // 2, bias=False),
                nn.BatchNorm2d(outputs, momentum=0.04),
                nn.ReLU(),
            ]
        self.encoder = nn.Sequential(
            *block(channels + (3 if chroma else 1), a, kernel=5),
            *block(a, b),
            *block(b, c, stride=1 if pool else 2),
            *([nn.MaxPool2d(2)] if pool else []),
            *block(c, d, stride=1),
            nn.Flatten(),
            nn.Linear(d * 4 * 4, hidden),
            nn.ReLU(),
        )
        self.local = nn.Sequential(nn.Dropout(0.08), nn.Linear(hidden, len(LABELS)))
        self.reduce = nn.Sequential(nn.Linear(hidden, 40), nn.ReLU())
        self.weight = nn.Linear(hidden, 4)
        self.context = nn.Sequential(nn.Linear(240, 96), nn.ReLU(), nn.Linear(96, hidden))
        self.project = nn.Linear(hidden, hidden)
        self.match = match
        if match:
            self.query = nn.Linear(hidden, 32)
            self.key = nn.Linear(hidden, 32)
            self.lookup = nn.Linear(40, hidden, bias=False)
        self.combine = nn.Sequential(nn.ReLU(), nn.Dropout(0.08), nn.Linear(hidden, len(LABELS)))

    def forward(self, x, boards=1):
        x = x.reshape(-1, SIZE, SIZE, self.channels)
        # A piece with the same brightness as its square can still have a
        # faint outline. Keep the original pixels alongside local contrast.
        luma = x.mean(3, keepdim=True) if self.channels == 3 else x
        contrast = luma - luma.mean((1, 2), keepdim=True)
        scale = (contrast.square().mean((1, 2), keepdim=True) + 0.0004).sqrt()
        pixels = torch.cat((x, 0.22 * contrast / scale), 3).permute(0, 3, 1, 2)
        if self.chroma:
            # A yellow piece can have the same brightness as its square.
            # Center red-green and blue-green differences separately,
            # limiting how much we amplify JPEG noise on flat squares.
            differences = torch.cat((x[..., :1], x[..., 2:]), dim=3) - x[..., 1:2]
            differences = differences - differences.mean((1, 2), keepdim=True)
            spread = (differences.square().mean((1, 2), keepdim=True) + 0.0004).sqrt()
            chroma = (0.18 * differences / spread).permute(0, 3, 1, 2)
            pixels = torch.cat((pixels, chroma), dim=1)
        features = self.encoder(pixels)
        logits = self.local(features)
        # Pool only the reference board. At inference, any additional rows
        # are rechecks that use the same style without affecting its estimate.
        # Four soft attention maps supplement the channel means and maxima.
        pooled = self.reduce(features).reshape(boards, -1, 40)[:, :64]
        weights = self.weight(features).reshape(boards, -1, 4)[:, :64].transpose(1, 2).softmax(-1)
        references = torch.bmm(weights, pooled).reshape(boards, -1)
        context = self.context(torch.cat([pooled.mean(1), pooled.amax(1), references], dim=1))
        residual = self.project(features).reshape(boards, -1, features.shape[-1]) + context.unsqueeze(1)
        if self.match:
            # In addition to the global style, a partially covered piece can
            # retrieve examples from the board. Shifted views are queries
            # only. They cannot influence the other tiles or their context.
            query = self.query(features).reshape(boards, -1, 32).tanh()
            key = self.key(features).reshape(boards, -1, 32)[:, :64].tanh()
            scores = torch.bmm(query, key.transpose(1, 2)) / math.sqrt(32)
            neighbors = torch.bmm(scores.softmax(-1), pooled)
            residual = residual + self.lookup(neighbors)
        combined = logits + self.combine(residual.reshape_as(features))
        return logits, combined


class Inference(nn.Module):
    def __init__(self, model):
        super().__init__()
        self.model = model

    def forward(self, tiles):
        # Keep the original [N, 1024] ONNX contract for grayscale consumers.
        # A color model also accepts [N, 3072] with interleaved RGB samples.
        if self.model.channels == 3:
            tiles = tiles.reshape(tiles.shape[0], SIZE**2, -1).expand(-1, -1, 3)
        local, grouped = self.model(tiles)
        return local.softmax(1), grouped.softmax(1)


def export(model, path):
    wrapper = Inference(copy.deepcopy(model).cpu()).eval()
    dummy = torch.zeros(64, SIZE * SIZE * model.channels)
    temp = path.with_suffix(".tmp.onnx")
    axes = {name: {0: "tile_count"} for name in ("tiles", "probs", "boardProbs")}
    if model.channels == 3:
        axes["tiles"][1] = "gray_or_rgb"
    torch.onnx.export(
        wrapper, dummy, str(temp), input_names=["tiles"], output_names=["probs", "boardProbs"],
        dynamic_axes=axes, opset_version=17, dynamo=False,
    )
    onnx.checker.check_model(str(temp))
    temp.replace(path)


def read_source(folder, used, channels, validation=False):
    """Reject incomplete shards and shared seeds before training. Keep the pixels file-backed."""
    site = folder / "site.json"
    rgb_path = folder / "site-rgb.u8"
    has_rgb = False
    if site.exists():
        meta = json.loads(site.read_text())
        count = len(meta["boards"])
        has_rgb = meta.get("rgb", rgb_path.exists())
        seeds = {(meta["seed"] + i * 6007) % 2**32 for i in range(count)}
        if seeds & used:
            raise ValueError(f"{folder}: overlapping board seeds")
        used.update(seeds)
    elif validation:
        raise ValueError("Validation requires complete boards, not single sprites")
    else:
        samples = json.loads((folder / "sprites.json").read_text())["samples"]
        if samples % 64:
            raise ValueError("Generate single sprites in multiples of 64")
        count = samples // 64
    targets = np.fromfile(folder / "site-labels.u8", dtype=np.uint8)
    if count < 1 or len(targets) != count * 64 or targets.max() >= len(LABELS):
        raise ValueError(f"{folder}: incomplete or invalid labels")
    n = count * 64 * SIZE**2
    luma_path = folder / "site-tiles.u8"
    if luma_path.stat().st_size != n:
        raise ValueError(f"{folder}: incomplete luminance data")
    luma = np.memmap(luma_path, mode="r", dtype=np.uint8, shape=(count, 64, SIZE**2))
    rgb = None
    if channels == 3 and has_rgb:
        if rgb_path.stat().st_size != n * 3:
            raise ValueError(f"{folder}: incomplete color data")
        rgb = np.memmap(rgb_path, mode="r", dtype=np.uint8, shape=(count, 64, SIZE**2, 3))
    return luma, targets.astype(np.int64).reshape(count, 64), rgb


def batches(sources, batch, channels, rng=None, mono_rate=0.0):
    # Shuffle boards, preserving the association between pieces and the surrounding 63 squares.
    stops = np.cumsum([0] + [len(y) for _, y, _ in sources])
    order = rng.permutation(stops[-1]) if rng is not None else np.arange(stops[-1])
    for start in range(0, len(order), batch):
        ids = order[start:start + batch]
        xs = np.empty((len(ids), 64, SIZE**2, channels), dtype=np.uint8)
        ys = np.empty((len(ids), 64), dtype=np.int64)
        for i, (luma, targets, rgb) in enumerate(sources):
            mask = (ids >= stops[i]) & (ids < stops[i + 1])
            rows = ids[mask] - stops[i]
            if not len(rows):
                continue
            if rgb is not None:
                if rng is not None and mono_rate:
                    mono = mask & (rng.random(len(mask)) < mono_rate)
                    color = mask & ~mono
                    xs[color] = rgb[ids[color] - stops[i]]
                    xs[mono] = luma[ids[mono] - stops[i], :, :, None]
                else:
                    xs[mask] = rgb[rows]
            else:
                xs[mask] = luma[rows, :, :, None]
            ys[mask] = targets[rows]
        yield torch.from_numpy(xs.reshape(len(ids), -1)), torch.from_numpy(ys.ravel())


@torch.inference_mode()
def evaluate(model, validation, device, batch):
    model.eval()
    grouped, local = [], []
    for x, _ in batches([validation], batch, model.channels):
        logits, board = model(x.to(device=device, dtype=torch.float32).div(255), len(x))
        grouped.append(board.softmax(1).cpu())
        local.append(logits.softmax(1).cpu())
    probs = torch.cat(grouped)
    if not probs.isfinite().all():
        raise ValueError("Non-finite predictions")
    labels = torch.from_numpy(validation[1])
    confidence, predicted = probs.max(dim=1)
    wrong = predicted.view(-1, 64) != labels
    failed = wrong.any(dim=1)
    local_wrong = torch.cat(local).argmax(1).view(-1, 64) != labels
    return {
        "boards": len(failed), "board_errors": int(failed.sum()), "tile_errors": int(wrong.sum()),
        "unflagged_errors": int((failed & (confidence.view(-1, 64).amin(1) >= 0.7)).sum()),
        "local_boards_wrong": int(local_wrong.any(1).sum()), "local_tiles_wrong": int(local_wrong.sum()),
    }, probs.numpy()


def validation_score(metrics):
    """Choose on complete monochrome boards first, including for an RGB model."""
    return metrics["board_errors"], metrics["tile_errors"], metrics["unflagged_errors"]


def save_checkpoint(state, destination):
    temp = destination.with_suffix(".tmp.pt")
    torch.save(state, temp)
    temp.replace(destination)


def validation_passes(model, val, device, batch):
    metrics, probabilities = evaluate(model, (val[0], val[1], None), device, batch)
    rgb = None
    if val[2] is not None:
        metrics["rgb"], rgb = evaluate(model, val, device, batch)
    return metrics, probabilities, rgb


def write_selection(model, output, selected, probabilities, rgb):
    export(model, output)
    save_checkpoint(selected, output.with_suffix(".best.pt"))
    np.save(output.with_suffix(".npy"), probabilities)
    if rgb is not None:
        np.save(output.with_suffix(".rgb.npy"), rgb)


def run(args):
    torch.manual_seed(args.seed)
    torch.set_num_threads(3)
    rng = np.random.default_rng(args.seed)
    device = torch.device(args.device)
    used = set()
    val = read_source(args.validation, used, args.channels, validation=True)
    sources = [read_source(folder, used, args.channels) for folder in args.corpus]
    if args.channels == 3 and (val[2] is None or not any(rgb is not None for _, _, rgb in sources)):
        raise ValueError("Color training requires RGB examples in both training and validation")
    count = sum(len(y) for _, y, _ in sources)
    model = BoardCNN(args.channels, args.width, args.pool, getattr(args, "match", False),
                     getattr(args, "chroma", False)).to(device, memory_format=torch.channels_last)
    marks = make_marks(args.seed, args.channels, device) if args.marks else None
    optimizer = torch.optim.AdamW(model.parameters(), lr=args.lr)
    scheduler = torch.optim.lr_scheduler.OneCycleLR(
        optimizer, max_lr=args.lr, epochs=args.epochs, steps_per_epoch=math.ceil(count / args.batch),
        pct_start=0.12,
    )
    args.output.parent.mkdir(parents=True, exist_ok=True)
    print(f"Training on {count * 64:,} tiles with {device}, {sum(p.numel() for p in model.parameters()):,} parameters", flush=True)
    history = []
    selected = None
    checkpoint = args.output.with_suffix(".pt")
    settings = {k: str(v) for k, v in vars(args).items() if k != "resume"}
    if args.resume:
        ck = torch.load(checkpoint, map_location="cpu", weights_only=True)
        if settings != ck["settings"]:
            raise ValueError("Incompatible resume settings")
        history = ck["history"]
        # A crash can leave the exported files missing, partial, or one epoch
        # ahead of the optimizer. Rebuild them from the last committed selection,
        # including when the saved run already completed its final epoch.
        selected = ck.get("selected")
        if selected is None:  # Earlier checkpoints kept the best weights separately.
            selected = torch.load(args.output.with_suffix(".best.pt"), map_location="cpu", weights_only=True)
        if selected["settings"] != settings or selected["epoch"] != history[-1]["best_epoch"]:
            raise ValueError("Selected weights do not match the saved run")
        model.load_state_dict(selected["model"])
        _, probabilities, rgb = validation_passes(model, val, device, args.batch)
        write_selection(model, args.output, selected, probabilities, rgb)
        args.output.with_suffix(".json").write_text(json.dumps(history, indent=2) + "\n")
        model.load_state_dict(ck["model"])
        optimizer.load_state_dict(ck["optimizer"])
        scheduler.load_state_dict(ck["scheduler"])
        rng.bit_generator.state = ck["rng"]
        torch.set_rng_state(ck["cpu"])
        if args.device != "cpu":
            getattr(torch, args.device).set_rng_state(ck["device"])
    best = min(map(validation_score, history), default=None)
    for epoch in range(len(history) + 1, args.epochs + 1):
        started = time.monotonic()
        model.train()
        for pixels, labels in batches(sources, args.batch, args.channels, rng, args.mono_rate):
            x = pixels.to(device=device, dtype=torch.float32).div(255)
            x = augment(x, rng, args.channels, marks, args.marks)
            labels = labels.to(device)
            logits, board = model(x, len(x))
            independent = F.cross_entropy(logits, labels, label_smoothing=0.003)
            grouped = F.cross_entropy(board, labels, label_smoothing=0.003, reduction='none')
            # Weight hard tiles up to twice as much without backpropagating
            # through the weights or discarding easy examples.
            loss = 0.36 * independent + (grouped * (1 + grouped.detach().clamp_max(1))).mean()
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            optimizer.step()
            scheduler.step()
        metrics, probabilities, rgb = validation_passes(model, val, device, args.batch)
        score = validation_score(metrics)
        if best is None or score < best:
            best = score
            selected = dict(epoch=epoch, settings=settings, model=copy.deepcopy(model.state_dict()))
            write_selection(model, args.output, selected, probabilities, rgb)
        row = {"epoch": epoch, **metrics, "best_epoch": selected["epoch"], "seconds": round(time.monotonic() - started, 2)}
        history.append(row)
        print(json.dumps(row), flush=True)
        args.output.with_suffix(".json").write_text(json.dumps(history, indent=2) + "\n")
        state = dict(settings=settings, model=model.state_dict(), selected=selected, optimizer=optimizer.state_dict(),
                     scheduler=scheduler.state_dict(), history=history, rng=rng.bit_generator.state,
                     cpu=torch.get_rng_state())
        if args.device != "cpu":
            state["device"] = getattr(torch, args.device).get_rng_state().cpu()
        save_checkpoint(state, checkpoint)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--corpus", type=Path, nargs="+", required=True)
    parser.add_argument("--validation", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--epochs", type=int, default=24)
    parser.add_argument("--batch", type=int, default=16, help="boards per batch")
    parser.add_argument("--width", type=float, default=1.0)
    parser.add_argument("--channels", type=int, choices=[1, 3], default=1)
    parser.add_argument("--mono-rate", type=float, default=0.1)
    parser.add_argument("--marks", type=float, default=0.106, help="fraction of tiles with extra annotations")
    parser.add_argument("--pool", action="store_true")
    parser.add_argument("--chroma", action="store_true", help="Add tile-normalized red-green and blue-green contrast")
    parser.add_argument("--match", action="store_true", help="Learn a separate reference weighting per tile")
    parser.add_argument("--device", choices=["mps", "cuda", "cpu"], default="cpu")
    parser.add_argument("--lr", type=float, default=0.0025)
    parser.add_argument("--seed", type=int, default=18047)
    parser.add_argument("--resume", action="store_true")
    options = parser.parse_args()
    if options.output.suffix != ".onnx":
        parser.error("Expected an .onnx output path")
    if not 0 <= options.marks <= 1:
        parser.error("Expected an annotation rate in [0, 1]")
    if not 0 <= options.mono_rate <= 1:
        parser.error("Expected a grayscale sampling rate in [0, 1]")
    if options.batch < 1 or options.epochs < 1 or options.width < 0.5 or options.lr <= 0:
        parser.error("Expected positive batch, epochs and learning rate, and width >= 0.5")
    run(options)
