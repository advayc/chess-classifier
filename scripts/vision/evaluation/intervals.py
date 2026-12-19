"""Paired bootstrap intervals for the primary screenshot benchmark."""
import argparse
from decimal import Decimal, ROUND_HALF_UP
import gzip
from hashlib import sha256
import json
from pathlib import Path

import numpy as np


def pairs(directory):
    summary = json.loads((directory / "summary.json").read_text())
    archive = (directory / "rows.jsonl.gz").read_bytes()
    if sha256(archive).hexdigest() != summary["rowsSha256"]:
        raise ValueError("Archive hash does not match the summary")
    groups = {"seen": [], "busy": []}
    for line in gzip.decompress(archive).splitlines():
        row = json.loads(line)
        if row["group"] not in groups:
            continue
        old, new = row["baseline"], row["candidate"]
        groups[row["group"]].append([
            not old["exact"], not new["exact"], old["ms"] / new["ms"],
            not old["known"]["exact"], not new["known"]["exact"],
        ])
    if [len(g) for g in groups.values()] != [4096, 2048]:
        raise ValueError("Run the complete site comparison with known crops first")
    return [np.array(group, dtype=np.float64) for group in groups.values()]


def statistics(rows):
    # Ratios always use a common set of boards for both readers, including misses.
    before, after, speed, old_crop, new_crop = rows.transpose(2, 0, 1)
    with np.errstate(divide="ignore", invalid="ignore"):
        return np.column_stack([
            before.sum(1) / after.sum(1),
            np.median(speed, axis=1),
            old_crop.sum(1) / new_crop.sum(1),
        ])


def bootstrap(groups, seed=10047, draws=10000):
    """Resample pairs within each group, preserving the planned 2:1 mixture."""
    rng = np.random.default_rng(seed)
    point = statistics(np.concatenate(groups)[None])[0]
    samples = np.empty((draws, 3))
    for start in range(0, draws, 64):
        n = min(64, draws - start)
        batch = [g[rng.integers(len(g), size=(n, len(g)))] for g in groups]
        samples[start:start + n] = statistics(np.concatenate(batch, axis=1))

    def rounded(value):
        # Match Number.toFixed(4) in metrics.mjs, including exact half steps.
        if not np.isfinite(value):
            return None
        return float(Decimal.from_float(float(value)).quantize(Decimal("0.0001"), rounding=ROUND_HALF_UP))

    result = {"seed": seed, "draws": draws}
    for i, name in enumerate(["errorReductionFactor", "medianSpeedup", "knownCropErrorReductionFactor"]):
        # A 0/0 draw has no defined ratio. It must not erase the interval
        # for every other draw. Keep positive/zero ratios in the upper tail.
        values = samples[:, i]
        defined = values[~np.isnan(values)]
        low, high = (np.quantile(defined, [0.025, 0.975], method="inverted_cdf")
                     if defined.size else (np.nan, np.nan))
        result[name] = {
            "point": rounded(point[i]),
            "lower95": rounded(low),
            "upper95": rounded(high),
            "undefinedDraws": draws - len(defined),
            "infiniteDraws": int(np.isinf(defined).sum()),
        }
    return result


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    args = parser.parse_args()
    result = bootstrap(pairs(args.directory))
    result["rowsSha256"] = json.loads((args.directory / "summary.json").read_text())["rowsSha256"]
    print(json.dumps(result, indent=2))
