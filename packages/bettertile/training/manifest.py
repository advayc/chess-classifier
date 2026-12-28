"""Record the actual preprocessed training and validation tensors without machine-specific paths."""
import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

from tiles import LABELS, SIZE


SHARDS = (
    "train-a", "train-b", "train-c", "train-raised", "train-hard", "train-raised-b",
    "train-small", "train-raised-small", "train-repost", "train-outlines", "train-outlines-small", "sprites", "raised", "val",
)


COORDINATE_SHARDS = ("train-a", "train-hard", "train-raised-b", "train-small", "train-b")


def describe(folder, *, check_coordinates=False):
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
    # The corner reader uses two additional labels that are absent from the pixel files.
    # Pin them in board order and reject older unlabeled captures before a long CNN run.
    if check_coordinates:
        flags = bytearray()
        for board in meta["boards"]:
            for field in ("flip", "coordinates"):
                if type(board.get(field)) is not bool:
                    raise ValueError(f"{folder}: missing {field} label for the coordinate reader")
                flags.append(board[field])
        entry["coordinateLabelsSha256"] = hashlib.sha256(flags).hexdigest()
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


def bind_model(path, manifest):
    """Record the digest of the checked inputs in the final ONNX bytes."""
    import onnx
    if (path.parent / "training-tensors.json").read_bytes() != manifest:
        raise ValueError("Training inputs changed during the run")
    model = onnx.load(path)
    key = "bettertile.training"
    value = "training-tensors.json sha256:" + hashlib.sha256(manifest).hexdigest()
    existing = [item.value for item in model.metadata_props if item.key == key]
    if len(existing) > 1:
        raise ValueError(f"Duplicate {key} metadata")
    if existing:
        if existing[0] != value:
            raise ValueError("Model already records different training inputs")
        return
    model.metadata_props.add(key=key, value=value)
    onnx.checker.check_model(model)
    temporary = path.with_suffix(".tmp.onnx")
    onnx.save(model, temporary)
    temporary.replace(path)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--bind-model", type=Path, help="Check the original manifest and embed its digest")
    args = parser.parse_args()
    manifest = json.dumps({
        name: describe(args.directory / name, check_coordinates=name in COORDINATE_SHARDS)
        for name in SHARDS
    }, indent=2) + "\n"
    if args.bind_model:
        bind_model(args.bind_model, manifest.encode("utf-8"))
    else:
        print(manifest, end="")
