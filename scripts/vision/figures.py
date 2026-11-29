"""Regenerate the report figures from benchmark.json."""
import json
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
from matplotlib.patches import FancyBboxPatch

ROOT = Path(__file__).resolve().parents[2] / "docs/vision"
COLORS = ["#64748b", "#155e75"]
TITLES = ["Fenshot 0.1.6", "Chess Tile CNN"]
MODELS = ["fenshot", "chessTileCnn"]
COHORTS = {
    "upstream-screenshots": "Reference\nscreenshots",
    "rendered-familiar": "Rendered\nfamiliar themes",
    "rendered-held-out": "Rendered\nunseen themes",
}

plt.rcParams.update({
    "font.family": "DejaVu Sans", "font.size": 9, "axes.spines.top": False,
    "axes.spines.right": False, "axes.labelcolor": "#334155", "text.color": "#0f172a",
})


def write_results(results):
    cohorts = [
        ("upstream-screenshots", "Reference screenshots"),
        ("rendered-familiar", "Familiar piece themes"),
        ("rendered-held-out", "Piece sets outside training"),
    ]
    lines = [
        r"\begin{tabular}{@{}lrrrr@{}}",
        r"\toprule",
        r"Set & \multicolumn{2}{c}{Exact boards} & \multicolumn{2}{c}{Squares right} \\",
        r"\cmidrule(lr){2-3}\cmidrule(lr){4-5}",
        r" & Fenshot & Tile CNN & Fenshot & Tile CNN \\",
        r"\midrule",
    ]
    for key, title in cohorts:
        left = results["aggregate"]["fenshot"][key]
        right = results["aggregate"]["chessTileCnn"][key]
        lines.append(
            f"{title} & {left['exactBoards']}/{left['boards']} & {right['exactBoards']}/{right['boards']} "
            f"& {left['tilesCorrect']} & {right['tilesCorrect']} \\\\"
        )
    lines += [r"\bottomrule", r"\end{tabular}", ""]
    latency = results["latency"]
    sizes = results["models"]
    lines.append(
        rf"Fenshot's weight file is {sizes['fenshot']['bytes'] / 1e6:.2f} MB. "
        rf"Chess Tile CNN's file is {sizes['chessTileCnn']['bytes'] / 1e6:.2f} MB. "
        rf"On this machine the median warm inference time is {latency['fenshot']['inference']['p50Ms']:.1f} ms "
        rf"for Fenshot and {latency['chessTileCnn']['inference']['p50Ms']:.1f} ms for Chess Tile CNN. "
        rf"A full scan, from the grayscale image through board detection, takes "
        rf"{latency['fenshot']['fullScan']['p50Ms']:.1f} ms and {latency['chessTileCnn']['fullScan']['p50Ms']:.1f} ms."
    )
    (ROOT / "results.tex").write_text("\n".join(lines) + "\n")


def architecture():
    figure, axis = plt.subplots(figsize=(9.0, 3.2), layout="constrained")
    axis.set(xlim=(0, 9), ylim=(0, 3.2))
    axis.axis("off")
    layers = [
        (0.12, 2.12, 1.55, "32×32", "gray tile", "input"),
        (1.92, 2.12, 1.55, "Conv 5×5, s2", "24 maps · 16×16", "cnn"),
        (3.72, 2.12, 1.55, "Conv 3×3", "32 maps · 16×16", "cnn"),
        (5.52, 2.12, 1.55, "Max pool 2×2", "8×8", "cnn"),
        (7.32, 2.12, 1.55, "Conv 3×3", "56 maps · 8×8", "cnn"),
        (7.32, 0.82, 1.55, "Max pool 2×2", "4×4", "cnn"),
        (5.52, 0.82, 1.55, "Conv 3×3", "64 maps · 4×4", "cnn"),
        (3.72, 0.82, 1.55, "Dense", "48 units", "cnn"),
        (1.92, 0.82, 1.55, "Linear", "13 logits", "cnn"),
        (0.12, 0.82, 1.55, "Softmax", "piece or empty", "output"),
    ]
    for index, (x, y, width, title, detail, kind) in enumerate(layers):
        color = "#64748b" if kind in {"input", "output"} else "#155e75"
        box = FancyBboxPatch((x, y), width, 0.82, boxstyle="round,pad=0.03,rounding_size=0.08",
                             facecolor="#f2f8fa", edgecolor=color)
        axis.add_patch(box)
        axis.text(x + width / 2, y + 0.54, title, ha="center", va="center", fontsize=7.5, weight="bold")
        axis.text(x + width / 2, y + 0.25, detail, ha="center", va="center", fontsize=6.8)
    for index in range(4):
        before, after = layers[index], layers[index + 1]
        axis.annotate("", xy=(after[0] - 0.06, after[1] + 0.41),
                      xytext=(before[0] + before[2] + 0.06, before[1] + 0.41),
                      arrowprops={"arrowstyle": "->", "color": "#475569"})
    before, after = layers[4], layers[5]
    axis.annotate("", xy=(after[0] + after[2] / 2, after[1] + 0.88),
                  xytext=(before[0] + before[2] / 2, before[1] - 0.06),
                  arrowprops={"arrowstyle": "->", "color": "#475569"})
    for index in range(5, 9):
        before, after = layers[index], layers[index + 1]
        axis.annotate("", xy=(after[0] + after[2] + 0.06, after[1] + 0.41),
                      xytext=(before[0] - 0.06, before[1] + 0.41),
                      arrowprops={"arrowstyle": "->", "color": "#475569"})
    axis.text(0.12, 0.22, "The model returns probabilities in label order: 1 K Q R B N P k q r b n p.", fontsize=8.2)
    figure.savefig(ROOT / "architecture.png", dpi=220)
    plt.close(figure)


def plot_benchmark(results):
    figure, axes = plt.subplots(1, 2, figsize=(9.0, 3.2), layout="constrained")
    latency, accuracy = axes
    groups = [results["aggregate"][MODELS[0]][group]["boards"] for group in COHORTS]
    for index, (model, color, title) in enumerate(zip(MODELS, COLORS, TITLES)):
        shift = index * 0.34 - 0.17
        latencies = [results["latency"][model][scope]["p50Ms"] for scope in ("inference", "fullScan")]
        bars = latency.bar([x + shift for x in range(2)], latencies, width=0.32, color=color, label=title)
        latency.bar_label(bars, labels=[f"{value:.1f}" for value in latencies], padding=3, fontsize=8)
        exact = [results["aggregate"][model][group]["exactBoards"] for group in COHORTS]
        bars = accuracy.bar([x + shift for x in range(3)], [count / size * 100 for count, size in zip(exact, groups)],
                            width=0.32, color=color)
        accuracy.bar_label(bars, labels=[f"{count}/{size}" for count, size in zip(exact, groups)], padding=3, fontsize=8)

    latency.set(title="Median warm latency", ylabel="Milliseconds", ylim=(0, latency.get_ylim()[1] * 1.24))
    latency.set_xticks([0, 1], ["64-tile\ninference", "Full scan"])
    accuracy.set(title="Exact board placement", ylabel="Boards correct (%)", ylim=(0, 113))
    accuracy.set_xticks(range(3), COHORTS.values())
    accuracy.set_yticks(range(0, 101, 25))
    for axis in axes:
        axis.grid(axis="y", alpha=0.2)
        axis.set_axisbelow(True)
    latency.legend(loc="upper left", frameon=False, fontsize=8)
    figure.savefig(ROOT / "benchmark.png", dpi=220)
    plt.close(figure)


def flowchart():
    figure, axis = plt.subplots(figsize=(9.0, 3.4), layout="constrained")
    axis.set(xlim=(0, 9), ylim=(0, 3.4))
    axis.axis("off")
    steps = [
        (0.12, 2.18, 1.62, "Screenshot", "Crop and grayscale", "#64748b"),
        (2.1, 2.18, 1.89, "Find board", "Fenshot candidate boxes", "#64748b"),
        (4.35, 2.18, 1.89, "Sample the grid", "64 grayscale tiles", "#155e75"),
        (6.6, 2.18, 2.25, "Score each tile", "4 convolutions + 2 pools", "#155e75"),
        (6.6, 0.72, 2.25, "Read 13 classes", "Empty or a piece", "#155e75"),
        (4.35, 0.72, 1.89, "Decode placement", "64 labels and scores", "#155e75"),
        (2.1, 0.72, 1.89, "Choose alignment", "Fenshot confidence check", "#64748b"),
        (0.12, 0.72, 1.62, "Review board", "Correct flagged squares", "#64748b"),
    ]
    height = 0.78
    for x, y, width, title, detail, color in steps:
        box = FancyBboxPatch((x, y), width, height, boxstyle="round,pad=0.04,rounding_size=0.08",
                             facecolor="#f2f8fa" if color == COLORS[1] else "#f8fafc", edgecolor=color)
        axis.add_patch(box)
        axis.text(x + width / 2, y + 0.52, title, ha="center", va="center", fontsize=10, weight="bold")
        axis.text(x + width / 2, y + 0.25, detail, ha="center", va="center", fontsize=7.8)
    for i, (before, after) in enumerate(zip(steps, steps[1:])):
        bx, by, bw, *_ = before
        ax, ay, aw, *_ = after
        if i == 3:
            start, end = (bx + bw / 2, by - 0.07), (ax + aw / 2, ay + height + 0.07)
        elif i < 3:
            start, end = (bx + bw + 0.06, by + height / 2), (ax - 0.06, ay + height / 2)
        else:
            start, end = (bx - 0.06, by + height / 2), (ax + aw + 0.06, ay + height / 2)
        axis.annotate("", xy=end, xytext=start, arrowprops={"arrowstyle": "->", "color": "#475569"})
    axis.text(0.12, 0.18, "Blue outline  ·  Chess Tile CNN package", color=COLORS[1], fontsize=9)
    figure.savefig(ROOT / "pipeline.png", dpi=220)
    plt.close(figure)


if __name__ == "__main__":
    flowchart()
    architecture()
    benchmark = json.loads((ROOT / "benchmark.json").read_text())
    write_results(benchmark)
    plot_benchmark(benchmark)
