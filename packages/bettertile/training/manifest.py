"""Record the actual preprocessed training and validation tensors without machine-specific paths."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

from train import LABELS, SIZE


SHARDS = ("train-a", "train-b", "train-c", "train-raised", "sprites", "raised", "val")


def describe(folder):
    site = (folder / "site.json").is_file()
    meta = json.loads((folder / ("site.json" if site else "sprites.json")).read_text())
    labels = np.fromfile(folder / "site-labels.u8", dtype=np.uint8)
    expected = 64 * len(meta["boards"]) if site else meta["samples"]
    if not expected or labels.size != expected or labels.max() >= len(LABELS):
        raise ValueError(f"{folder}: incomplete or invalid labels")
    entry = {k: meta[k] for k in ("seed", "busyRate", "focusRate") if k in meta}
    entry["tiles"] = labels.size
    entry["themes"] = sorted({b["theme"] for b in meta["boards"]}) if site else meta["themes"]
    entry["counts"] = {label: int((labels == i).sum()) for i, label in enumerate(LABELS)}
    entry["sha256"] = {}
    lengths = {"site-labels.u8": expected, "site-tiles.u8": expected * SIZE**2}
    if meta.get("rgb", (folder / "site-rgb.u8").is_file()):
        lengths["site-rgb.u8"] = expected * SIZE**2 * 3
    for name in sorted(lengths):
        path = folder / name
        if path.stat().st_size != lengths[name]:
            raise ValueError(f"{path}: incomplete data")
        with path.open("rb") as handle:
            entry["sha256"][name] = hashlib.file_digest(handle, "sha256").hexdigest()
    return entry


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    print(json.dumps({name: describe(args.directory / name) for name in SHARDS}, indent=2))
