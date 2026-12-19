"""Random antialiased review marks for online augmentation of 32 × 32 tiles."""

import numpy as np
from PIL import Image, ImageDraw
import torch


def make_marks(seed, channels, device, count=2048):
    # Antialiased drawings in a small lookup table make every epoch different.
    rng = np.random.default_rng(seed)
    keep = np.ones((count + 1, 32, 32, 1), dtype=np.float32)
    color = np.zeros((count + 1, 32, 32, channels), dtype=np.float32)
    for i in range(count):
        canvas = Image.new("RGBA", (128, 128))
        draw = ImageDraw.Draw(canvas)
        kind = rng.random()
        ink = tuple(map(int, rng.integers(0, 256, size=3))) + (int(rng.uniform(110, 230)),)
        if kind < 0.80:
            angle = rng.uniform(-np.pi, np.pi)
            direction = np.array([np.cos(angle), np.sin(angle)])
            cross = np.array([direction[1], -direction[0]])
            tip = np.array([64, 64]) + rng.uniform(-8, 8, size=2)
            width = int(rng.uniform(13, 29))
            end = tip
            if kind < 0.28:
                length = width * 2.2
                end = tip - length * direction
                wing = length * 0.8 * cross
                draw.polygon([tuple(tip), tuple(end + wing), tuple(end - wing)], fill=ink)
            elif kind < 0.63:
                end = tip + rng.uniform(-48, 48) * cross + 100 * direction
            draw.line([tuple(end - 220 * direction), tuple(end)], fill=ink, width=width)
        elif kind < 0.92:
            scale = rng.uniform(29, 64)
            path = [(0, 0), (0, .8), (.25, .6), (.42, .95), (.55, .88), (.38, .55), (.68, .55)]
            xy = np.array(path) * scale + rng.uniform(-18, 114, size=2)
            draw.polygon(list(map(tuple, xy)), fill=rng.choice(["black", "white"]),
                         outline=rng.choice(["black", "white"]), width=int(rng.integers(1, 5)))
        else:
            x = rng.uniform(105, 138)
            y = rng.uniform(-5, 26)
            radius = rng.uniform(18, 35)
            draw.ellipse((x - radius, y - radius, x + radius, y + radius), fill=ink[:3], outline='white', width=2)
            draw.line([(x - 10, y - 6), (x + 5, y + 12), (x + 11, y - 9)], fill='white', width=5)
        pixels = np.asarray(canvas.resize((32, 32), Image.Resampling.LANCZOS), dtype=np.float32) / 255
        alpha = pixels[:, :, 3:]
        rgb = pixels[:, :, :3]
        if channels == 1:
            rgb = (rgb @ np.array([0.299, 0.587, 0.114], dtype=np.float32))[:, :, None]
        keep[i] = 1 - alpha
        color[i] = rgb * alpha
    return torch.from_numpy(keep).to(device), torch.from_numpy(color).to(device)


def augment(x, rng, channels, marks, rate):
    image = x.reshape(-1, 32, 32, channels)
    if rng.random() < 0.48:
        dy, dx = rng.integers(-1, 2, size=2)
        image = torch.roll(image, (int(dy), int(dx)), (1, 2))
    if rate:
        keep, color = marks
        k = len(keep) - 1
        ids = torch.randint(0, int(k / rate), (len(image),), device=x.device).clamp_max(k)
        image = image * keep[ids] + color[ids]
    # Vary brightness and contrast across complete boards.
    gain = torch.empty(len(x), 1, device=x.device).uniform_(0.89, 1.075)
    bias = torch.empty(len(x), 1, device=x.device).uniform_(-0.018, 0.018)
    return (image.reshape_as(x) * gain + bias + torch.randn_like(x) * 0.004).clamp(0, 1)
