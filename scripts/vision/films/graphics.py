"""The editable visual layers for both BetterTile films, drawn in native delivery pixels."""
from functools import lru_cache
import hashlib
import math
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[3]
FONT = ROOT / "node_modules/@fontsource-variable/instrument-sans/files/instrument-sans-latin-wght-normal.woff2"
PIECES = ROOT / "public/themes/pieces/classic"
PAPER, INK, MUTED, RULE = "#f7f7f5", "#1b1b19", "#5d5e59", "#d9d9d4"
RED, GREEN = "#b62515", "#12634f"
CODES = {"K": "king", "Q": "queen", "R": "rook", "B": "bishop", "N": "knight", "P": "pawn"}
MODELS = ("baseline", "candidate")
FPS = 30
SCAN_START = 0.5


@lru_cache(maxsize=100)
def face(size, weight=600):
    font = ImageFont.truetype(FONT, size=size)
    font.set_variation_by_axes([weight])
    return font


def text(draw, x, y, value, size, color=INK, weight=600, anchor="lm", max_width=None, tabular=False):
    font = face(size, weight)
    if max_width and font.getlength(value) > max_width:
        font = face(math.floor(size * max_width / font.getlength(value)), weight)
    draw.text((round(x), round(y)), value, font=font, fill=color, anchor=anchor,
              features=["tnum"] if tabular else None)


def ramp(t, duration=1):
    t = min(1, max(0, t / duration))
    return t * t * (3 - 2 * t)


def expand(placement):
    return "".join("1" * int(c) if c.isdigit() else c for c in placement.replace("/", ""))


def name(label):
    if label == "1":
        return "Empty"
    return ("White " if label.isupper() else "Black ") + CODES[label.upper()]


def tag(label):
    return ("w" if label.isupper() else "b") + label.upper()


def brackets(draw, box, color, length, weight):
    a, b, c, d = map(round, box)
    for x, sx in ((a, 1), (c, -1)):
        for y, sy in ((b, 1), (d, -1)):
            draw.line((x + sx * length, y, x, y, x, y + sy * length), fill=color, width=weight)


def focus(draw, box, size=1):
    brackets(draw, box, "white", int(28 * size), int(11 * size))
    brackets(draw, box, "#ed361e", int(26 * size), int(6 * size))


def mast(frame, knight, number, count, title, portrait=False):
    draw = ImageDraw.Draw(frame)
    x, y, edge = (84, 180, 70) if portrait else (72, 67, 60)
    logo = knight.resize((edge, edge), Image.Resampling.LANCZOS)
    frame.paste(logo, (x, y - edge // 2), logo)
    text(draw, x + edge + 16, y - 2, title, 49 if portrait else 42, weight=690)
    w = 49 if portrait else 55
    left = frame.width - (148 if portrait else x) - count * (w + 10) + 10
    for k in range(count):
        start = left + k * (w + 10)
        draw.rectangle((start, y - 3, start + w, y + 3), fill=RED if k == number else RULE)


class Shot:
    """A source crop, the true labels and both measured reads in the same screen coordinates."""
    def __init__(self, folder, row, size, readers=MODELS):
        src = folder / (row["id"] + ".image")
        if hashlib.sha256(src.read_bytes()).hexdigest() != row["sha256"]:
            raise ValueError(f"Changed source bytes for {src.name}")
        im = Image.open(src).convert("RGB")
        if im.size != (row["sourceWidth"], row["sourceHeight"]):
            raise ValueError(f"Unexpected dimensions for {src.name}")
        self.row, self.size = row, size
        self.truth = expand(row["expected"]["placement"])
        bounds = self.bounds = row["expected"]["bounds"]
        self.source = im.crop(tuple(bounds[k] for k in ("x0", "y0", "x1", "y1")))
        self.board = self.source.resize((size, size), Image.Resampling.LANCZOS)
        self.labels = {}
        for side in readers:
            read = row[side]
            if not read["placement"]:
                raise ValueError(f"No placement to show for {side} in {src.name}")
            labels = self.labels[side] = expand(read["placement"])
            errors = [i for i in range(64) if labels[i] != self.truth[i]]
            if len(labels) != 64 or errors != read["errors"] or read["tilesCorrect"] != 64 - len(errors):
                raise ValueError(f"Inconsistent predictions for {side} in {src.name}")

    def index(self, square):
        i = "abcdefgh".index(square[0]) + (8 - int(square[1])) * 8
        return 63 - i if self.row["expected"]["orientation"] == "black" else i

    def box(self, i, side=None):
        # Input coordinates may differ from the source by browser-style resizing and grid fit.
        if side is None:
            x, y, w, h = 0, 0, self.size, self.size
        else:
            corners = self.row[side]["corners"]
            sx = self.row["sourceWidth"] / self.row["width"]
            sy = self.row["sourceHeight"] / self.row["height"]
            x = (corners["x0"] * sx - self.bounds["x0"]) * self.size / self.source.width
            y = (corners["y0"] * sy - self.bounds["y0"]) * self.size / self.source.height
            w = (corners["x1"] - corners["x0"]) * sx * self.size / self.source.width
            h = (corners["y1"] - corners["y0"]) * sy * self.size / self.source.height
        r, c = divmod(i, 8)
        return tuple(round(v) for v in (x + w*c/8, y + h*r/8, x + w*(c+1)/8, y + h*(r+1)/8))

    @lru_cache(maxsize=20)
    def tile(self, i, size):
        r, c = divmod(i, 8)
        step = self.source.width / 8
        return self.source.crop((round(c*step), round(r*step), round((c+1)*step), round((r+1)*step))).resize(
            (size, size), Image.Resampling.LANCZOS,
        )

    @lru_cache(maxsize=8)
    def marked(self, side, labels=False):
        image = self.board.copy()
        draw = ImageDraw.Draw(image, "RGBA")
        for i, label in enumerate(self.labels[side]):
            wrong = i in self.row[side]["errors"]
            if label == "1" and not wrong:
                continue
            a, b, c, d = self.box(i, side)
            if labels:
                draw.rectangle((a+3, b+3, c-4, d-4), outline=RED, width=3)
                draw.rectangle((a+3, b+3, a+55, b+37), fill=RED)
                text(draw, a+29, b+19, tag(label), 30, "white", 680, "mm")
            else:
                brackets(draw, (a+5, b+5, c-6, d-6), (255, 255, 255, 195), 15, 4)
                brackets(draw, (a+5, b+5, c-6, d-6), (35, 39, 35, 224), 14, 2)
            if wrong:
                draw.rectangle((a+3, b+3, c-4, d-4), fill=(222, 51, 30, 48), outline=RED, width=4)
        return image

    @lru_cache(maxsize=1)
    def clean(self):
        img = Image.new("RGB", self.board.size)
        draw = ImageDraw.Draw(img)
        for i, label in enumerate(self.labels["candidate"]):
            a, b, c, d = self.box(i)
            draw.rectangle((a, b, c-1, d-1), fill=("#f0ebd9", "#8ba98f")[(i // 8 + i % 8) % 2])
            if label != "1":
                glyph = Image.open(PIECES / f"{tag(label).lower()}.webp").convert("RGBA")
                glyph = glyph.resize((c-a, d-b), Image.Resampling.LANCZOS)
                img.paste(glyph, (a, b), glyph)
        return img


def reveal(draw, x, y, value, size, elapsed, color=INK, **kwargs):
    alpha = ramp(elapsed, 0.26)
    if alpha > 0:
        rgb = tuple(int(color[i:i+2], 16) for i in (1, 3, 5))
        text(draw, x, y + 20 * (1 - alpha), value, size, (*rgb, round(alpha * 255)), **kwargs)


def match(shot, spec, index, t, rate, knight, draft):
    frame = Image.new("RGB", (1920, 1080), PAPER)
    mast(frame, knight, index, 4, "BetterTile")
    draw = ImageDraw.Draw(frame, "RGBA")
    text(draw, 1570, 66, "Test cut" if draft else "Warm grayscale scans", 39, MUTED, 550, "rm")
    draw.line((72, 117, 1848, 117), fill=RULE, width=2)
    square = spec["square"]
    which = shot.index(square)
    t_scan = (t - SCAN_START) * rate * 1000
    finish = max(shot.row[k]["ms"] for k in MODELS) / (1000 * rate) + SCAN_START
    for side, x in zip(MODELS, (72, 1176)):
        old = side == "baseline"
        result = shot.row[side]
        version = "Version 0.3" if old else ("Candidate" if draft else "Version 0.4")
        tone = INK if old else RED
        text(draw, x, 176, version, 44, tone, 640)
        ms = min(max(0, t_scan), result["ms"])
        text(draw, x+672, 171, f"{ms:.1f} ms", 62, tone, 660, "rm", tabular=True)
        board = shot.board.copy()
        overlay = ImageDraw.Draw(board, "RGBA")
        age = (t_scan - result["ms"]) / (rate * 1000)
        if age >= 0:
            board = Image.blend(board, shot.marked(side), ramp(age, 0.22))
            overlay = ImageDraw.Draw(board, "RGBA")
        elif t_scan > 0:
            cursor = round(shot.size * ms / result["ms"])
            overlay.rectangle((0, max(0, cursor - 42), shot.size, cursor), fill=(255, 255, 255, 52))
            overlay.line((0, cursor, shot.size, cursor), fill="white", width=3)
        a, b, c, d = shot.box(which)
        focus(overlay, (a+4, b+4, c-5, d-5), 0.86)
        frame.paste(board, (x, 230))
        if age < 0:
            text(draw, x, 965, "Reading…" if t_scan > 0 else "Ready", 42, MUTED, 500)
        else:
            current = shot.labels[side][which]
            color = GREEN if current == shot.truth[which] else RED
            reveal(draw, x, 958, name(current), 48, age, color, weight=640)
            reveal(draw, x+672, 958, f'{result["tilesCorrect"]}/64', 50, age, anchor="rm", weight=670)
            reveal(draw, x+672, 1015, "squares correct", 37, age, MUTED, anchor="rm", weight=520)
            if not result["reliable"]:
                reveal(draw, x, 1015, "Board flagged", 37, age, MUTED, weight=520)

    text(draw, 960, 296, "What’s on", 49, INK, 540, "mm")
    text(draw, 960, 393, square + "?", 121, INK, 680, "mm")
    frame.paste(shot.tile(which, 250), (835, 492))
    brackets(draw, (823, 480, 1097, 754), RED, 44, 6)
    reveal(draw, 960, 821, name(shot.truth[which]), 49, t - finish, anchor="mm", weight=650)
    reveal(draw, 960, 876, "Reference label", 37, t - finish, MUTED, anchor="mm", weight=520)
    text(draw, 960, 983, f"{rate}× replay", 43, MUTED, 580, "mm")
    return frame


def takeaway(primary, t, knight, draft, hardware):
    frame = Image.new("RGB", (1920, 1080), PAPER)
    mast(frame, knight, 3, 4, "BetterTile")
    draw = ImageDraw.Draw(frame, "RGBA")
    label = "Test cut" if draft else f"{hardware}  ·  Warm grayscale scans"
    text(draw, 1570, 66, label, 39, MUTED, 550, "rm", max_width=1100)
    draw.line((72, 117, 1848, 117), fill=RULE, width=2)
    speedup = primary["paired"]["medianSpeedup"]
    reveal(draw, 76, 244, f"{speedup:.1f}× median paired speedup", 99, t, weight=680, max_width=1760)
    detail = f'{primary["boards"]:,} rendered screenshots. All 64 squares must match in screen order.'
    reveal(draw, 80, 354, detail, 49, t-0.1, MUTED, weight=490, max_width=1760)
    for y in (538, 732):
        draw.line((80, y, 1840, y), fill=RULE, width=2)
    for column, key, version in ((1260, "baseline", "0.3"), (1835, "candidate", "Draft" if draft else "0.4")):
        ink = INK if key == "baseline" else RED
        result = primary[key]
        reveal(draw, column, 477, "BetterTile " + version, 48, t-0.25, ink, anchor="rm")
        reveal(draw, column, 626, f'{result["failures"]:,}', 100, t-0.5, ink, anchor="rm", weight=660)
        reveal(draw, column, 821, f'{result["p50Ms"]:,.1f} ms', 92, t-1, ink, anchor="rm", weight=660, max_width=490)
    reveal(draw, 78, 633, "Incorrect or missed boards", 65, t-0.5)
    reveal(draw, 78, 828, "Median scan time", 65, t-1)
    draw.line((80, 930, 1840, 930), fill=RULE, width=2)
    text(draw, 80, 999, "Times exclude decoding, resizing and orientation.", 38, MUTED, 530, max_width=1050)
    text(draw, 1840, 999, "github.com/advayc/chess-classifier", 38, INK, 580, "rm")
    return frame


def wipe(before, after, t):
    """Replace whole squares diagonally, leaving the board fixed and glyphs intact."""
    if t <= 0:
        return before
    if t >= 1:
        return after
    mask = Image.new("L", (8, 8))
    mask.putdata([round(255 * ramp(t - (i % 8 + i // 8) * 0.06, 0.16)) for i in range(64)])
    return Image.composite(after, before, mask.resize(before.size, Image.Resampling.NEAREST))


def scan(shot, spec, index, t, knight, draft):
    frame = Image.new("RGB", (1080, 1920), PAPER)
    mast(frame, knight, index, 6, "BetterTile draft" if draft else "BetterTile 0.4", True)
    draw = ImageDraw.Draw(frame, "RGBA")
    y = 548
    x = 84
    bottom = y + shot.size
    if index < 3:
        detail = spec["details"][index]
        square = detail["square"]
        i = shot.index(square)
        title = detail["title"]
        board = shot.board.copy()
        a, b, c, d = shot.box(i)
        mask = ramp(t - 0.25, 0.54) * (1 - ramp(t - 2.6, 0.4))
        if mask:
            ImageDraw.Draw(board, "RGBA").rectangle((0, 0, shot.size, shot.size), fill=(16, 18, 16, round(58 * mask)))
            board.paste(shot.board.crop((a, b, c, d)), (a, b))
        frame.paste(board, (x, y))
        gap = 11 * (1 - ramp(t, 0.38)) - 5
        focus(draw, (x+a-gap, y+b-gap, x+c+gap, y+d+gap), 1.33)
        frame.paste(shot.tile(i, 160), (x, bottom + 39))
        text(draw, x + 186, bottom + 119, square, 86, INK, 650)
        draw.line((x+323, bottom+64, x+323, bottom+181), fill=RULE, width=3)
        if t < 1.05:
            text(draw, x + 367, bottom + 120, "?", 85, MUTED, 560)
        else:
            reveal(draw, x+367, bottom+119, name(shot.labels["candidate"][i]), 76, t-1.05, GREEN, max_width=481, weight=660)
    elif index == 3:
        title = "All 64\nsquares."
        occupied = 64 - shot.labels["candidate"].count("1")
        board = wipe(shot.board, shot.marked("candidate", labels=True), (t-0.33) / 1.22)
        frame.paste(board, (x, y))
        for xx, value, label in ((x, occupied, "pieces"), (x+441, 64-occupied, "empty")):
            reveal(draw, xx, bottom+126, str(value), 107, t-1.42, weight=650)
            reveal(draw, xx+154, bottom+141, label, 56, t-1.42, MUTED, weight=480)
    elif index == 4:
        title = "Just the\npieces."
        board = wipe(shot.marked("candidate", labels=True), shot.clean(), (t-0.33) / 1.17)
        frame.paste(board, (x, y))
        ranks = shot.row["candidate"]["orientedPlacement"].split("/")
        reveal(draw, x, bottom+58, "FEN piece placement", 40, t-0.65, MUTED, weight=540)
        lines = ("/".join(ranks[:4]) + "/", "/".join(ranks[4:]))
        width = max(face(55, 570).getlength(line) for line in lines)
        size = min(55, math.floor(55 * shot.size / width))
        for n, line in enumerate(lines):
            reveal(draw, x, bottom+120+n*58, line, size, t-(1 + n*0.3), weight=570)
    else:
        title = "Try your own\nscreenshot."
        frame.paste(wipe(shot.clean(), shot.board, (t-0.16)/0.77), (x, y))
        reveal(draw, x, bottom+111, "github.com/advayc/chess-classifier", 56, t-0.16, max_width=shot.size)
    for n, line in enumerate(title.split("\n")):
        text(draw, x-5, 296 + n * 125, line, 122, RED if n and index < 3 else INK, 685, max_width=shot.size)
    return frame
