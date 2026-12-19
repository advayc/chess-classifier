"""Render the shot list, stems, poster, edit and optional storyboard from a measured sequence."""
import argparse
from dataclasses import dataclass
from fractions import Fraction
from functools import partial
import json
from pathlib import Path
import subprocess
from typing import Callable

from PIL import Image

from graphics import FPS, MODELS, SCAN_START, Shot, match, scan, takeaway
from score import compose


@dataclass
class Clip:
    shot_id: str
    source: str
    seconds: float
    still_at: float
    frame: Callable[[float], Image.Image]
    cues: list


def comparison(manifest, folder, knight):
    clips = []
    # Use the same exact fraction for clocks, sound cues and the on-screen replay label.
    rate = Fraction(str(manifest["edit"]["replayRate"]))
    if rate <= 0 or len(str(rate)) > 6:
        raise ValueError("Use a positive, short replayRate such as \"1/3\"")
    for k, spec in enumerate(manifest["edit"]["comparison"]):
        row = manifest["selected"][spec["image"]]
        shot = Shot(folder, row, 672)
        stops = [SCAN_START + row[key]["ms"] / (rate * 1000) for key in MODELS]
        if min(stops) <= SCAN_START or max(stops) > 4.6:
            raise ValueError("Adjust replayRate to leave at least 1.4 seconds for reading the result")
        cues = [(0.1, "select", 0), (stops[0], "reveal", -0.56), (stops[1], "reveal", 0.56)]
        render = partial(match, shot, spec, k, rate=rate, knight=knight, draft=manifest["draft"])
        clips.append(Clip(spec["id"], row["id"], 6, max(stops) + 0.4, render, cues))
    hardware = "" if manifest["draft"] else manifest["hardware"]
    end = partial(takeaway, manifest["primary"], knight=knight, draft=manifest["draft"], hardware=hardware)
    clips.append(Clip("results", "primary", 6, 1.45, end, [(0.5, "select", 0), (1, "reveal", 0)]))
    return clips


def portrait(manifest, folder, knight):
    spec = manifest["edit"]["scan"]
    row = manifest["selected"][spec["image"]]
    result = row["candidate"]
    if not (result["exact"] and result["reliable"] and row["expected"]["orientation"] == result["orientation"] == "white"):
        raise ValueError("The reconstruction needs a verified, unflagged White-side example")
    shot = Shot(folder, row, 848, ("candidate",))
    # Each close-up lasts 90 frames. still_at selects the storyboard pose within the shot.
    closeup_seconds, still_at = 3, 2.98
    detail = [(s["id"], closeup_seconds, still_at, [(0.1, "select", 0), (1.05, "reveal", 0)])
              for s in spec["details"]]
    shots = detail + [
        ("labels", 4, 1.82, [(0.65, "sweep", 0), (1.42, "reveal", 0)]),
        ("position", 4, 1.7, [(0.65, "sweep", 0), (1.3, "reveal", 0)]),
        ("outro", 3, 1.05, [(0.16, "select", 0)]),
    ]
    return [Clip(key, row["id"], seconds, still, partial(scan, shot, spec, k, knight=knight, draft=manifest["draft"]), cues)
            for k, (key, seconds, still, cues) in enumerate(shots)]


def encode(destination, clips, size, preview=False, board=False, sample=False):
    if preview:
        size = tuple(n // 2 for n in size)
    frames = 5 * FPS if sample else round(sum(c.seconds for c in clips) * FPS)
    command = [
        "ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-filter_threads", "1",
        "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{size[0]}x{size[1]}", "-r", str(FPS), "-i", "-",
        "-i", str(destination.parent / "mix.wav"), "-t", str(frames / FPS),
        "-vf", "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p",
        "-colorspace", "bt709", "-color_trc", "bt709", "-color_primaries", "bt709",
        "-c:v", "libx264", "-threads:v", "2", "-crf", "16", "-g", str(2 * FPS),
        "-preset", "veryfast" if preview else "fast", "-c:a", "aac", "-b:a", "192k",
        "-movflags", "+faststart", str(destination),
    ]
    with subprocess.Popen(command, stdin=subprocess.PIPE) as ffmpeg:
        for clip in clips:
            last = data = None
            for i in range(min(frames, round(clip.seconds * FPS))):
                now = clip.still_at if board else min(i / FPS, clip.still_at)
                if now != last:
                    frame = clip.frame(now)
                    if preview:
                        frame = frame.resize(size, Image.Resampling.LANCZOS)
                    if frame.size != size or frame.mode != "RGB":
                        raise ValueError(f"Unexpected frame format for {clip.shot_id}")
                    data, last = frame.tobytes(), now
                ffmpeg.stdin.write(data)
                frames -= 1
            if not frames:
                break
        ffmpeg.stdin.close()
        if ffmpeg.wait() != 0 or frames:
            raise RuntimeError(f"Failed to render {destination}")


def readme_loop(video, seconds):
    palette = ("fps=12,scale=896:504:flags=lanczos,split[a][b];"
               "[a]palettegen[p];[b][p]paletteuse=dither=bayer:bayer_scale=3:diff_mode=rectangle")
    subprocess.run([
        "ffmpeg", "-v", "error", "-y", "-threads", "1", "-filter_complex_threads", "1",
        "-t", str(seconds), "-i", str(video), "-filter_complex", palette, "-loop", "0", str(video.with_suffix(".gif")),
    ], check=True)


def render(args, film):
    folder = args.output / args.version / film
    folder.mkdir(parents=True, exist_ok=True)
    manifest = json.loads((args.sources / "sequence.json").read_text())
    knight = Image.open(args.sources / "knight.png").convert("RGBA")
    wide = film == "comparison"
    clips = (comparison if wide else portrait)(manifest, args.sources, knight)
    size = (1920, 1080) if wide else (1080, 1920)
    position, shots, cues = 0, [], []
    for clip in clips:
        shots.append({"id": clip.shot_id, "source": clip.source, "in": position, "out": position + clip.seconds})
        cues.extend((round(position + t, 6), sound, pan) for t, sound, pan in clip.cues)
        position += clip.seconds
    timeline = {"fps": FPS, "size": size, "duration": position, "shots": shots, "cues": sorted(cues)}
    if wide:
        timeline["replayRate"] = str(Fraction(str(manifest["edit"]["replayRate"])))
        for shot, spec in zip(shots, manifest["edit"]["comparison"]):
            shot["square"] = spec["square"]
            shot["clockStart"] = shot["in"] + SCAN_START
            shot["scanMs"] = {k: manifest["selected"][shot["source"]][k]["ms"] for k in MODELS}
    (folder / "timeline.json").write_text(json.dumps(timeline, indent=2) + "\n")
    compose(folder, film, position, cues)
    stem = f"{film}-{args.version}"
    poster = clips[0].frame(clips[0].still_at if wide else 0.1)
    poster.save(folder / f"{stem}.webp", quality=94, method=6)
    if args.storyboard:
        encode(folder / f"{stem}-board.mp4", clips, size, True, board=True)
    if args.sample:
        encode(folder / f"{stem}-test.mp4", clips, size, True, sample=True)
    elif not args.storyboard:
        suffix = "-review" if args.preview else ""
        video = folder / f"{stem}{suffix}.mp4"
        encode(video, clips, size, args.preview)
        if wide:
            readme_loop(video, clips[0].seconds)
    print(folder, flush=True)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("sources", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--version", required=True)
    parser.add_argument("--film", choices=["comparison", "scan"])
    parser.add_argument("--preview", action="store_true", help="Render at half resolution")
    parser.add_argument("--storyboard", action="store_true", help="Hold one frame per shot with sound")
    parser.add_argument("--sample", action="store_true", help="Export a five-second motion test")
    options = parser.parse_args()
    for film in ([options.film] if options.film else ["comparison", "scan"]):
        render(options, film)
