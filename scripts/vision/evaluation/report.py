"""Rebuild the app's BetterTile 0.4 technical report from verified measurement files."""
import argparse
from hashlib import sha256
from io import BytesIO
import json
import gzip
from pathlib import Path
import re
import subprocess

from fontTools.ttLib import TTFont
from fontTools.varLib.instancer import instantiateVariableFont
from reportlab import rl_config
from reportlab.lib.colors import HexColor
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont as EmbeddedFont
from reportlab.pdfgen.canvas import Canvas


ROOT = Path(__file__).resolve().parents[3]
REPO = "https://github.com/advayc/chess-classifier"
FONT = ROOT / "node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2"
INK, GRAY, RED = "#191C1E", "#51595F", "#BF3223"
RULE, MUTED, TRACK = "#DCDDD9", "#788288", "#EFF0ED"
PAGE = 612, 792
LEFT, RIGHT = 43, 569


def fonts():
    for name, weight in [("Body", 420), ("Medium", 570), ("Title", 700)]:
        font = instantiateVariableFont(TTFont(FONT), {"wght": weight})
        font.flavor = None
        font.recalcTimestamp = False
        for platform, encoding, language in ((3, 1, 1033), (1, 0, 0)):
            font["name"].setName("InstrumentSans-" + name, 6, platform, encoding, language)
        buffer = BytesIO()
        font.save(buffer)
        buffer.seek(0)
        pdfmetrics.registerFont(EmbeddedFont(name, buffer))


def number(n):
    return f"{n:,}"


def percent(n, total):
    return f"{100 * n / total:.2f}%"


def count(n, total):
    return f"{number(n)} / {number(total)}"


def training_counts(directory, summary):
    manifest = (directory / "training-tensors.json").read_bytes()
    audit = json.loads((directory / "positions.json").read_text())
    if (audit["rowsSha256"] != summary["rowsSha256"]
            or audit["modelSha256"] != summary["run"]["candidate"]["sha256"]
            or audit["manifestSha256"] != sha256(manifest).hexdigest()):
        raise ValueError("The training manifest and placement audit do not match this run.")
    shards = json.loads(manifest)
    sprites = sum(shards.pop(name)["tiles"] for name in ("sprites", "raised"))
    if set(shards) != set(audit["shards"]) or any(item["tiles"] % 64 for item in shards.values()):
        raise ValueError("Incomplete rendered training boards.")
    validation = shards.pop("val")["tiles"] // 64
    boards = sum(item["tiles"] for item in shards.values()) // 64
    return boards, sprites, validation


def interval(bounds):
    low, high = bounds["lower95"], bounds["upper95"]
    if low is None:
        return "unbounded" if bounds["infiniteDraws"] else "undefined"
    if high is None:
        return f"{low:.1f}× to an unbounded upper limit"
    return f"{low:.1f}× to {high:.1f}×"


def piece(placement, index):
    expanded = re.sub(r"[1-8]", lambda m: "." * int(m[0]), placement.replace("/", ""))
    label = expanded[index]
    if label == ".":
        return "Empty"
    names = dict(k="king", q="queen", r="rook", b="bishop", n="knight", p="pawn")
    return ("White " if label.isupper() else "Black ") + names[label.lower()]


class Report:
    def __init__(self, path, draft, revision):
        self.draft = draft
        self.revision = revision
        # Store binary image streams directly to keep the file small.
        rl_config.useA85 = 0
        self.pdf = Canvas(str(path), pagesize=PAGE, invariant=1, pageCompression=1)
        self.pdf.setTitle("BetterTile 0.4 | Reading chess positions from screenshots")
        self.pdf.setAuthor("Advay Chandorkar")
        self.pdf.setSubject("Paired evaluation of two on-device chessboard readers")

    def text(self, x, y, content, size=10, font="Body", color=INK, right=False, width=None):
        span = pdfmetrics.stringWidth(content, font, size)
        if width is not None and span > width:
            raise ValueError(f"Text exceeds its column by {span - width:.1f} points: {content}")
        xx = x - span if right else x
        if xx < LEFT - 1 or xx + span > RIGHT + 1:
            raise ValueError(f"Text outside page margins: {content}")
        self.pdf.setFillColor(HexColor(color))
        self.pdf.setFont(font, size)
        self.pdf.drawString(xx, PAGE[1] - y, content)

    def paragraph(self, x, y, width, content, size=10.7, leading=15, end=None, color=GRAY):
        line = ""
        for word in content.split():
            maybe = (line + " " + word).lstrip()
            if line and pdfmetrics.stringWidth(maybe, "Body", size) > width:
                self.text(x, y, line, size, color=color, width=width)
                line = word
                y += leading
            else:
                line = maybe
        if line:
            self.text(x, y, line, size, color=color, width=width)
        if end is not None and y > end:
            raise ValueError(f"Paragraph reaches {y} past {end}: {content}")
        return y

    def rule(self, y, left=LEFT, right=RIGHT, color=RULE):
        self.pdf.setStrokeColor(HexColor(color))
        self.pdf.setLineWidth(0.65)
        self.pdf.line(left, PAGE[1] - y, right, PAGE[1] - y)

    def link(self, x, y, title, url, size=9.5):
        self.text(x, y, title, size, "Medium", RED)
        w = pdfmetrics.stringWidth(title, "Medium", size)
        self.pdf.linkURL(url, (x, PAGE[1] - y - 2, x + w, PAGE[1] - y + size), relative=0)

    def header(self, page, label):
        self.pdf.drawImage(ImageReader(str(ROOT / "public/themes/pieces/classic/bn.webp")),
                           LEFT, PAGE[1] - 47, 20, 20, mask="auto")
        self.text(68, 43, "BetterTile", 14, "Title")
        self.text(140, 43, "0.4", 12, "Medium", GRAY)
        self.text(RIGHT, 43, "DEVELOPMENT SAMPLE" if self.draft else label.upper(), 9, "Medium", RED, True)
        self.rule(60)
        self.rule(737)
        self.link(LEFT, 755, "github.com/advayc/chess-classifier", REPO, 9)
        self.text(RIGHT, 755, f"Technical report     /     {page} of 3", 9, "Medium", GRAY, True)

    def bars(self, y, title, names, values, labels, ratio, caption):
        self.text(LEFT, y, title, 15, "Title")
        limit = max(*values, 1)
        for i in range(2):
            yy = y + 27 + 24 * i
            self.text(LEFT, yy, names[i], 10, "Medium", GRAY)
            for val, color in ((limit, TRACK), (values[i], MUTED if i == 0 else RED)):
                self.pdf.setFillColor(HexColor(color))
                self.pdf.rect(80, PAGE[1] - yy, 220 * val / limit, 8.2, fill=1, stroke=0)
            self.text(399, yy, labels[i], 10, "Medium", right=True, width=95)
        result = "0 errors" if ratio is None else f"{ratio:.1f}×"
        self.text(RIGHT, y + 31, result, 27, "Title", RED, True, 155)
        self.text(RIGHT, y + 50, caption, 9.4, "Medium", GRAY, True)

    def table(self, y, headings, rows, ends, space=25, size=10.5):
        for i, line in enumerate([headings, *rows]):
            yy = y + space * i
            for col, (x, content) in enumerate(zip(ends, line)):
                self.text(x, yy, content, size if i else 9, "Medium" if col == 0 or not i else "Body",
                          color=INK if i else GRAY, right=col != 0)
            self.rule(yy + 8)

    def first(self, data, intervals):
        self.header(1, "Paired evaluation")
        primary = data["primary"]
        n = primary["boards"]
        old, new = primary["baseline"], primary["candidate"]
        pair = primary["paired"]
        self.text(LEFT, 112, "Reading chess positions", 36, "Title")
        self.text(LEFT, 151, "from screenshots", 36, "Title")
        self.paragraph(LEFT, 185, 495,
            f"BetterTile 0.4 read all 64 squares correctly on {number(new['exact'])} of {number(n)} rendered pages "
            f"({percent(new['exact'], n)}). Version 0.3 got {number(old['exact'])} right on the same grayscale inputs. "
            "One wrong piece, one extra piece or a missing board counts as a failure.",
            size=12, leading=17, end=236)
        self.rule(250)
        self.bars(282, "Boards with a placement error", ["0.3", "0.4"],
                  [s["failures"] for s in (old, new)],
                  [f"{number(s['failures'])}   {percent(s['failures'], n)}" for s in (old, new)],
                  pair["errorReductionFactor"], "fewer failed boards" if pair["errorReductionFactor"] else "on this sample")
        self.bars(385, "Median warm scan time", ["0.3", "0.4"],
                  [s["p50Ms"] for s in (old, new)], [f"{s['p50Ms']:,.2f} ms" for s in (old, new)],
                  pair["medianSpeedup"], "median paired speedup")
        env = data["run"]["environment"]
        self.paragraph(LEFT, 467, 515,
            f"Each reader scanned the full page on an {env['cpu']} with a single WebAssembly thread. Timing covers "
            "search, sampling, classification and rechecks. It excludes image decoding, resizing, session startup, "
            "orientation, drawing and Stockfish.", end=512)
        self.rule(531)
        self.text(LEFT, 559, "What changed on the same pages", 15, "Title")
        regressions = pair["regressions"]
        changes = ("It kept every previously correct read." if regressions == 0 else
                   f"It introduced {number(regressions)} new {'error' if regressions == 1 else 'errors'}.")
        self.paragraph(LEFT, 582, 515,
            f"The new reader fixed {number(pair['fixed'])} previous failures. {changes} "
            f"The 95th percentile of scan time went from {old['p95Ms']:,.2f} ms to "
            f"{new['p95Ms']:,.2f} ms. The speedup above is the median of the per-page time ratios, so it can differ "
            "from the ratio of the two medians.", end=637)
        if intervals:
            err, speed = intervals["errorReductionFactor"], intervals["medianSpeedup"]
            self.paragraph(LEFT, 666, 519,
                f"Across {number(intervals['draws'])} paired bootstrap samples, the 95% intervals were "
                f"{interval(err)} for error reduction and {interval(speed)} for speedup. These describe sampling "
                "variation within this synthetic workload. Other devices and screenshot styles can behave differently.",
                size=10, leading=14, end=712)
        self.pdf.showPage()

    def crop(self, image, bounds, left, top, size):
        x0, y0, x1, y1 = bounds
        scale = size / (x1 - x0)
        width, height = image.getSize()
        self.pdf.saveState()
        path = self.pdf.beginPath()
        path.rect(left, PAGE[1] - top - size, size, size)
        self.pdf.clipPath(path, stroke=0)
        self.pdf.drawImage(image, left - x0 * scale, PAGE[1] - top - (height - y0) * scale,
                           width * scale, height * scale)
        self.pdf.restoreState()

    def second(self, data, row, idx, source, training):
        self.header(2, "How the reader works")
        self.text(LEFT, 109, "The board gives each piece context", 27.5, "Title")
        self.paragraph(LEFT, 136, 521,
            "The finder looks for seven evenly spaced lines in each direction. It checks alternating brightness "
            "near square corners and falls back to a wider search when the evidence is weak.", end=171)
        b = row["expected"]["bounds"]
        image = ImageReader(str(source))
        if sha256(source.read_bytes()).hexdigest() != row["sha256"]:
            raise ValueError("The example must be the measured source image.")
        self.crop(image, [b["x0"], b["y0"], b["x1"], b["y1"]], LEFT, 181, 224)
        col, rank = idx % 8, idx // 8
        step = (b["x1"] - b["x0"]) / 8
        xx, yy = b["x0"] + col * step, b["y0"] + rank * step
        self.crop(image, [xx, yy, xx + step, yy + step], 292, 181, 83)
        for color, w in (("#FFFFFF", 4), (RED, 2)):
            self.pdf.setStrokeColor(HexColor(color))
            self.pdf.setLineWidth(w)
            self.pdf.rect(LEFT + 28 * col, PAGE[1] - 181 - 28 * (rank + 1), 28, 28, fill=0, stroke=1)
        canonical = 63 - idx if row["expected"]["orientation"] == "black" else idx
        name = "abcdefgh"[canonical % 8] + str(8 - canonical // 8)
        self.text(392, 196, "Square " + name, 13, "Title")
        for i, (label, key) in enumerate([("Truth", "expected"), ("0.3", "baseline"), ("0.4", "candidate")]):
            self.text(392, 217 + i * 19, label, 10, "Medium", GRAY)
            self.text(556, 217 + i * 19, piece(row[key]["placement"], idx), 10.7, "Medium", right=True)
        self.text(292, 291, "What the model sees", 13, "Title")
        self.paragraph(292, 311, 269,
            "The reader samples 32 × 32 pixels per square. It uses all 64 squares to learn the style of the set. "
            "Below 0.985 on any square, it blends two networks’ logits 60/40. It checks uncertain pieces "
            "in four slightly shifted views.", size=10.3, leading=14, end=395)
        self.text(LEFT, 425, f"Selected correction     /     {row['id']}     /     {row['theme']}     /     same source pixels",
                  9.1, "Medium", GRAY)
        self.rule(441)
        self.text(LEFT, 469, "Isolating the classifier", 15, "Title")
        self.paragraph(LEFT, 489, 514,
            "Both readers get the same grayscale tiles from the true bounds. The two 0.4 rows compare the primary "
            "tile scores with the full board model. Times exclude grid search and shifted views.",
            size=10.2, leading=14, end=519)
        known = data["primary"]["known"]
        models = [("0.3", known["baseline"]), ("0.4, independent squares", known["candidate"]["independent"]),
                  ("0.4, with board context", known["candidate"])]
        self.table(546, ["Classifier", "Exact boards", "Wrong squares", "Median time"],
                   [[name, count(r["exact"], known["boards"]), number(known["tiles"] - r["tilesCorrect"]),
                     f"{r['p50Ms']:.2f} ms"] for name, r in models],
                   [LEFT, 312, 451, RIGHT], space=23)
        self.text(LEFT, 653, "Training", 13, "Title")
        if training:
            boards, sprites, validation = training
            description = (f"Training used {number(boards)} rendered boards and {number(sprites)} single squares. "
                           f"The trainer selected checkpoints on {number(validation)} separate validation boards. ")
        else:
            description = "This sample illustrates the evaluation layout using development images. "
        self.paragraph(LEFT, 672, 520,
            description + "The site renderer varies piece size, lighting, JPEG compression, overlays and crop alignment. "
            "Checkpoint selection prioritizes exact boards.", size=10.3, leading=14, end=716)
        self.pdf.showPage()

    def third(self, data):
        self.header(3, "Coverage and limitations")
        self.text(LEFT, 109, "When to check a position", 29, "Title")
        self.paragraph(LEFT, 137, 518,
            "Ordinary pages include the renderer's usual mix of clean and cluttered boards. Forced busy pages "
            "combine several kinds of annotations. These two groups use 70 piece sets and form the primary score.",
            size=10.6, leading=15, end=172)
        groups = [("Ordinary pages", data["groups"]["seen"]), ("Forced busy pages", data["groups"]["busy"])]
        for key, group in sorted(data["separateThemes"].items()):
            groups.append((key.removeprefix("lichess-").replace("-", " ").title(), group))
        self.table(204, ["Page group", "Tested", "0.3 exact", "0.4 exact", "0.4 unflagged errors"],
                   [[label, number(group["boards"]), number(group["baseline"]["exact"]),
                     number(group["candidate"]["exact"]), number(group["candidate"]["wrongReliable"])]
                    for label, group in groups], [LEFT, 232, 324, 423, RIGHT], space=24)
        self.paragraph(LEFT, 358, 512,
            "The last three piece sets are measured separately. Minimal Warmth and Monarchy appeared as isolated "
            "training sprites. Chessboart stayed outside both training sources. All these page layouts are synthetic.",
            size=10.4, leading=14, end=394)
        g = data["primary"]
        n = g["candidate"]
        self.text(LEFT, 427, "Warnings and orientation", 14, "Title")
        self.paragraph(LEFT, 448, 523,
            f"Before rotation, 0.4 flagged {number(n['exactFlagged'])} correct and {number(n['wrongFlagged'])} incorrect "
            f"placements. It missed {number(n['missed'])} {'board' if n['missed'] == 1 else 'boards'} "
            f"and returned {number(n['wrongReliable'])} wrong placements "
            f"without a piece warning. The review threshold rose from 0.70 to "
            f"{data['run']['candidate'].get('uncertainBelow', 0.7):.2f}.", size=10.5, leading=14, end=489)
        silent = n.get("wrongWithoutWarning", n["reliableWrongOriented"])
        warning = (f"{number(silent)} incorrect results passed both checks." if silent else
                   "Every incorrect result returned to the user triggered a warning.")
        self.paragraph(LEFT, 507, 518,
            f"Including orientation, {number(n['orientedExact'])} reads were exact. Reading coordinate marks corrected "
            f"{number(n['orientationFixed'])} guesses and introduced {number(n['orientationRegressed'])} errors "
            f"compared with using pawns alone. {warning}",
            size=10.5, leading=14, end=550)
        self.text(LEFT, 576, "Beyond the primary test", 14, "Title")
        if not self.draft:
            hist, controls = data["regression"], data["negatives"]
            returned = controls["candidate"]["regionReturned"]
            extra = (f"On {number(hist['boards'])} historical cases including orientation, correct reads rose from "
                     f"{hist['baseline']['exact']} to {hist['candidate']['exact']}. On {controls['total']} board-free "
                     f"grayscale inputs, 0.4 returned {number(returned) if returned else 'no'} positions.")
            if "rgbShadow" in data:
                rgb = data["rgbShadow"]["primary"]
                extra += (f" On original color pixels, 0.4 read {number(rgb['rgb']['exact'])} of "
                          f"{number(rgb['boards'])} primary pages exactly in a separate pass.")
            self.paragraph(LEFT, 597, 520, extra, size=10.5, leading=14, end=637)
        self.paragraph(LEFT, 659, 512,
            "Use a complete, flat board. Verify whose turn it is, castling rights and en passant before analysis. "
            "These tests do not establish an accuracy rate for photographs, perspective views or arbitrary new art.",
            size=10.4, leading=14, end=702)
        self.link(LEFT, 717, "Measurement protocol", f"{REPO}/tree/{self.revision}/scripts/vision/evaluation")
        self.link(176, 717, "Training recipe", f"{REPO}/blob/{self.revision}/packages/bettertile/training/colab.md")
        self.link(278, 717, "Individual results", f"{REPO}/tree/{self.revision}/docs/vision/v4")
        self.text(RIGHT, 717, "Model SHA-256   " + data["run"]["candidate"]["sha256"][:12], 8.9, "Medium", GRAY, True)
        self.pdf.save()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--image", type=Path, required=True, help="Original encoded source for the chosen correction")
    parser.add_argument("--case", required=True)
    parser.add_argument("--revision", default="main", help="Pin GitHub links to the commit containing the measurements")
    parser.add_argument("--index", type=int, help="Square counting from the upper left, starting at zero")
    parser.add_argument("--draft", action="store_true", help="Allow the smaller development suite")
    args = parser.parse_args()
    if args.revision != "main" and not re.fullmatch(r"[0-9a-f]{40}", args.revision):
        parser.error("--revision must be main or a full Git commit hash")
    subprocess.run(["node", Path(__file__).with_name("verify.mjs"), args.directory], check=True)
    summary = json.loads((args.directory / "summary.json").read_text())
    if summary["run"]["suite"] != ("dev" if args.draft else "all"):
        parser.error("Production exports require the entire paired evaluation. Use --draft for the development set.")
    packed = (args.directory / "rows.jsonl.gz").read_bytes()
    selected = next(row for row in map(json.loads, gzip.decompress(packed).splitlines()) if row["id"] == args.case)
    if (not selected["candidate"]["exact"] or not selected["baseline"]["errors"]
            or selected["group"] not in {"seen", "busy"}):
        parser.error("Pick a corrected board in the primary comparison")
    idx = args.index if args.index is not None else selected["baseline"]["errors"][0]
    if idx not in selected["baseline"]["errors"]:
        parser.error("The chosen square was already correct")
    intervals = training = None
    if not args.draft:
        training = training_counts(args.directory, summary)
        intervals = json.loads((args.directory / "intervals.json").read_text())
        if intervals["rowsSha256"] != summary["rowsSha256"]:
            parser.error("The intervals come from a different archive")
        for key in ["errorReductionFactor", "medianSpeedup"]:
            if intervals[key]["point"] != summary["primary"]["paired"][key]:
                parser.error("Intervals and summary differ")
    fonts()
    args.output.parent.mkdir(parents=True, exist_ok=True)
    report = Report(args.output, args.draft, args.revision)
    report.first(summary, intervals)
    report.second(summary, selected, idx, args.image, training)
    report.third(summary)


if __name__ == "__main__":
    main()
