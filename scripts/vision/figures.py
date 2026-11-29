"""Render the benchmark charts and the corresponding LaTeX table."""
import argparse
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.lines import Line2D
from matplotlib.ticker import FuncFormatter, NullLocator, PercentFormatter

ROOT = Path(__file__).resolve().parents[2] / "docs/vision"
FONT_DIR = Path(__file__).resolve().parents[2] / "out/vision/fonts"
PAPER = "#f7f7f5"
INK = "#111111"
MUTED = "#6b6b67"
GRID = "#e4e4e0"
BASELINE = "fenshot"
CURRENT = "chessTileCnn"
MODELS = [BASELINE, "chessTileCnnV1", CURRENT]
LABELS = ["Fenshot 0.1.6", "BetterTile 0.1.0", "BetterTile 0.2.0"]
COLORS = ["#444441", "#8a8a84", "#b42318"]
COHORTS = {
    "reference": "Upstream fixtures",
    "familiar": "Familiar themes",
    "prior-hard": "Monarchy and Minimal Warmth",
    "style-regression": "Kiwen Suwi and XKCD",
    "unseen": "Held-out Chessboart",
}

from matplotlib import font_manager
for otf in ("Inter-Regular.otf", "Inter-Bold.otf", "Inter-Medium.otf", "Inter-SemiBold.otf"):
    path = FONT_DIR / otf
    if path.exists():
        font_manager.fontManager.addfont(str(path))
plt.rcParams.update({
    "font.family": ["Inter", "DejaVu Sans"], "font.size": 10, "text.color": INK,
    "figure.facecolor": PAPER, "axes.facecolor": PAPER, "axes.titlecolor": INK,
    "axes.labelcolor": MUTED, "axes.edgecolor": GRID, "grid.color": GRID,
    "xtick.color": MUTED, "ytick.color": MUTED, "axes.spines.top": False,
    "axes.spines.right": False, "axes.spines.left": False,
})


def header(figure, title, subtitle):
    figure.text(0.045, 0.93, title, weight="bold", fontsize=20)
    figure.text(0.045, 0.865, subtitle, color=MUTED, fontsize=10)


def save(figure, filename):
    figure.savefig(ROOT / filename, dpi=165)
    plt.close(figure)


def accuracy(results):
    figure, (rates, outcomes) = plt.subplots(1, 2, figsize=(11.6, 5.10), gridspec_kw={"width_ratios": [1.24, 1]})
    figure.subplots_adjust(left=0.05, right=0.96, bottom=0.13, top=0.74, wspace=0.23)
    total = results["aggregate"][CURRENT]["all"]["boards"]
    header(figure, "Board failures",
           f"{total} labeled boards")
    rates.set(xlim=(0, 1.20), ylim=(len(COHORTS) - 0.20, -0.50))
    rates.set_xticks([0, 0.25, 0.5, 0.75, 1])
    rates.xaxis.set_major_formatter(PercentFormatter(1))
    rates.set_yticks([])
    rates.grid(axis="x", alpha=0.7)
    rates.set_axisbelow(True)
    for group_index, (name, label) in enumerate(COHORTS.items()):
        rates.text(0, group_index - 0.38, label, size=10.0, weight="bold")
        for model_index, (model, color) in enumerate(zip(MODELS, COLORS)):
            stats = results["aggregate"][model]["cohorts"][name]
            y = group_index - 0.12 + model_index * 0.21
            rates.barh(y, stats["failedRate"], height=0.16, color=color, zorder=3)
            rates.text(stats["failedRate"] + 0.025, y, f'{stats["failedBoards"]}/{stats["boards"]}',
                       va="center", color=color, size=8.5)
    rates.set_xlabel("Exact-board failure rate", labelpad=8)
    outcomes.axis("off")
    outcomes.text(0, 1.01, "Failures and review flags", transform=outcomes.transAxes, fontsize=13, weight="bold")
    values = [
        ("Missed or rejected", "missed"),
        ("Wrong, flagged for review", "wrongFlagged"),
        ("Wrong, passed confidence", "wrongAccepted"),
        ("Exact, flagged for review", "exactFlagged"),
    ]
    col_x = [0.65, 0.81, 0.97]
    for x, tag, color in zip(col_x, LABELS, COLORS):
        outcomes.text(x, 0.85, tag.split()[-1], ha="right", color=color, transform=outcomes.transAxes, weight="bold")
    for i, (row, key) in enumerate(values):
        y = 0.73 - 0.14 * i
        outcomes.plot([0, 0.98], [y - 0.059] * 2, color=GRID, linewidth=0.7, transform=outcomes.transAxes)
        outcomes.text(0, y, row, transform=outcomes.transAxes, fontsize=9.5, va="center")
        for x, model, color in zip(col_x, MODELS, COLORS):
            value = results["aggregate"][model]["all"][key]
            outcomes.text(x, y, str(value), ha="right", va="center",
                          transform=outcomes.transAxes, color=color, fontsize=11, weight="bold")
    rejected = [results["aggregate"][m]["negativesRejected"] for m in MODELS]
    n = len(results["negativeControls"])
    outcomes.text(0, 0.14, f"Board-free inputs rejected ({n} tested)", transform=outcomes.transAxes,
                  color=MUTED, fontsize=9)
    for x, value, color in zip(col_x, rejected, COLORS):
        outcomes.text(x, 0.045, f"{value}/{n}", ha="right", color=color, transform=outcomes.transAxes, fontsize=10)
    labels = [Line2D([0], [0], color=color, lw=5, label=label) for label, color in zip(LABELS, COLORS)]
    figure.legend(handles=labels, ncol=3, frameon=False, loc="upper left",
                  bbox_to_anchor=(0.043, 0.846), borderaxespad=0, fontsize=9)
    save(figure, "accuracy.png")


def latency(results):
    figure, (bars, paired) = plt.subplots(1, 2, figsize=(11.6, 4.3), gridspec_kw={"width_ratios": [1.28, 1]})
    figure.subplots_adjust(left=0.105, right=0.94, bottom=0.16, top=0.75, wspace=0.40)
    cpu = results["environment"]["cpu"]
    timings = results["latency"]
    n = timings[CURRENT]["fullScan"]["samples"]
    header(figure, "Warm scan latency",
           f"{cpu} · Single-threaded WASM")
    locations = [(index * 1.22 + model_index * 0.27, model, color, label, stage)
                 for index, stage in enumerate(("inference", "fullScan"))
                 for model_index, (model, color, label) in enumerate(zip(MODELS, COLORS, LABELS))]
    max_ms = max(timings[model][stage]["p95Ms"] for _, model, _, _, stage in locations)
    for y, name, color, _, stage in locations:
        stats = timings[name][stage]
        median, p95 = stats["p50Ms"], stats["p95Ms"]
        bars.barh(y, median, color=color, height=.19)
        bars.plot([median, p95], [y, y], color=color, alpha=0.62, lw=1.3)
        bars.scatter([p95], [y], color=color, s=21, zorder=3)
        bars.text(p95 + max_ms * 0.028, y, f"{median:.0f} / {p95:.0f}", va="center", color=color, fontsize=8.5)
    bars.set(xlim=(0, max_ms * 1.25), ylim=(2.0, -0.29), xlabel="Milliseconds · bar median · dot p95")
    bars.set_yticks([0.27, 1.49], [f"Inference\nn={timings[CURRENT]['inference']['samples']}",
                                  f"Full scan\nn={n}"])
    bars.tick_params(axis="y", length=0, pad=9)
    bars.grid(axis="x", alpha=0.65)
    bars.set_axisbelow(True)
    bars.spines["bottom"].set_visible(False)

    xs = [row["models"][BASELINE]["scanMs"] for row in results["entries"]]
    ys = [row["models"][CURRENT]["scanMs"] for row in results["entries"]]
    left, right = min(xs + ys) * .82, max(xs + ys) * 1.14
    ticks = [t for t in (20, 50, 100, 200, 500, 1000, 2000, 5000) if left < t < right]
    paired.spines["left"].set_visible(True)
    paired.set(xscale="log", yscale="log", xlim=(left, right), ylim=(left, right),
               xlabel="Fenshot scan (ms, log scale)", ylabel="BetterTile 0.2.0 scan (ms, log scale)")
    paired.set_xticks(ticks)
    paired.set_yticks(ticks)
    for axis in (paired.xaxis, paired.yaxis):
        axis.set_major_formatter(FuncFormatter(lambda value, _: f"{value:,.0f}"))
        axis.set_minor_locator(NullLocator())
    paired.plot([left, right], [left, right], ls="--", lw=1, color=MUTED, alpha=.75)
    color = [COLORS[-1] if y < x else COLORS[0] for x, y in zip(xs, ys)]
    paired.scatter(xs, ys, s=17, c=color, alpha=0.63, edgecolors="none")
    paired.grid(alpha=0.5)
    paired.set_axisbelow(True)
    paired.text(0.975, 0.06, "Below the line is faster", ha="right", color=MUTED,
                transform=paired.transAxes, fontsize=8, bbox={"color": PAPER, "pad": 3, "alpha": 0.85})
    wins = results["paired"][BASELINE]["fullScan"]["candidateFaster"]
    paired.set_title(f"Faster on {wins}/{n} paired scans", loc="left", fontsize=10.5, fontweight="bold", pad=9)
    labels = [Line2D([0], [0], color=color, lw=5, label=label) for label, color in zip(LABELS, COLORS)]
    figure.legend(handles=labels, ncol=3, frameon=False, loc="upper left",
                  bbox_to_anchor=(0.043, 0.851), borderaxespad=0, fontsize=9)
    save(figure, "benchmark.png")


def tex_table(title, rows):
    return ([r"\begin{tabular}{@{}lrrr@{}}", r"\toprule", title + r" \\", r"\midrule"]
            + [" & ".join(map(str, row)) + r" \\" for row in rows]
            + [r"\bottomrule", r"\end{tabular}"])


def write_results(results):
    rows = []
    for name, label in COHORTS.items():
        scores = [results["aggregate"][model]["cohorts"][name] for model in MODELS]
        rows.append((label, *(f"{score['exactBoards']}/{score['boards']}" for score in scores)))
    totals = [results["aggregate"][model]["all"] for model in MODELS]
    rows.extend([
        ("All exact boards", *(f"\\textbf{{{score['exactBoards']}/{score['boards']}}}" for score in totals)),
        ("Exact-board failure rate", *(f"{score['failedRate']:.1%}".replace("%", r"\%") for score in totals)),
        ("Missed or rejected", *(score["missed"] for score in totals)),
        ("Wrong, flagged for review", *(score["wrongFlagged"] for score in totals)),
        ("Wrong, unflagged", *(score["wrongAccepted"] for score in totals)),
        ("Tile accuracy with known bounds", *(f"{score['fixedTilesCorrect'] / (64 * score['fixedBoards']):.1%}".replace("%", r"\%") for score in totals)),
        ("Non-board inputs rejected", *(f"{results['aggregate'][model]['negativesRejected']}/{len(results['negativeControls'])}"
                                         for model in MODELS)),
    ])
    lines = [r"\newcommand{\accuracyresults}{%"] + tex_table(r"Exact placement & Fenshot 0.1.6 & BetterTile 0.1.0 & BetterTile 0.2.0", rows)
    lines.extend(["}", "", r"\newcommand{\latencyresults}{%"])
    timings = results["latency"]
    sizes = results["models"]
    lines += tex_table(r"Measure & Fenshot 0.1.6 & BetterTile 0.1.0 & BetterTile 0.2.0", [
        (label, *(f"{timings[model][key]['p50Ms']:.1f} / {timings[model][key]['p95Ms']:.1f}" for model in MODELS))
        for label, key in [("64-tile inference (ms), median / p95", "inference"), ("Full scan (ms), median / p95", "fullScan")]
    ] + [("ONNX weights (kB)", *(f"{sizes[model]['bytes'] / 1000:.0f}" for model in MODELS))])
    lines.append("}")
    (ROOT / "results.tex").write_text("\n".join(lines) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--benchmark", type=Path, default=ROOT / "benchmark.json")
    results = json.loads(parser.parse_args().benchmark.read_text())
    accuracy(results)
    latency(results)
    write_results(results)
