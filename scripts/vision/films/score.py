"""Original 120 BPM score. All notes, percussion and editorial cues are synthesized."""
from pathlib import Path
import wave

import numpy as np

RATE = 48000
BEAT = 0.5
TAU = 2 * np.pi
# The voicings leave space for the moving notes and the dry, close wooden taps.
HARMONY = [
    (38, (57, 60, 64, 65)), (43, (55, 59, 64, 69)),
    (36, (55, 59, 62, 64)), (41, (57, 60, 64, 67)),
    (35, (54, 57, 62, 65)), (40, (56, 59, 62, 65)),
    (33, (55, 59, 60, 64)), (38, (54, 57, 60, 64)),
    (41, (57, 60, 64, 67)), (43, (55, 59, 62, 64)),
    (36, (55, 59, 62, 64)), (36, (55, 59, 62, 64)),
]


def write_wav(path, samples):
    with wave.open(str(path), "wb") as handle:
        handle.setparams((2, 2, RATE, 0, "NONE", "uncompressed"))
        handle.writeframes((np.clip(samples, -1, 1) * 32767).astype("<i2").tobytes())


def compose(folder: Path, film: str, duration: float, cues):
    rng = np.random.default_rng(1766)
    score = np.zeros((round(duration * RATE), 2))
    foley = np.zeros_like(score)
    vertical = film == "scan"

    def voice(track, start, sound, gain, pan=0):
        offset = round(start * RATE)
        n = min(len(sound), len(track) - offset)
        if n > 0:
            stereo = np.sqrt([0.5 - pan * 0.5, 0.5 + pan * 0.5])
            track[offset:offset + n] += sound[:n, None] * gain * stereo

    def note(start, pitch, duration, gain, pan=0, bass=False):
        t = np.arange(round(duration * RATE)) / RATE
        p = TAU * 440 * 2 ** ((pitch - 69) / 12) * t
        if bass:
            tone = np.sin(p + 0.35 * np.sin(p) * np.exp(-8 * t)) + 0.24 * np.sin(2 * p)
            env = (1 - np.exp(-145 * t)) * np.exp(-1.9 * t)
        else:
            tone = np.sin(p + 1.05 * np.exp(-9 * t) * np.sin(2.001 * p))
            tone += 0.25 * np.sin(2.004 * p) + 0.12 * np.exp(-5 * t) * np.sin(3.01 * p)
            env = (1 - np.exp(-285 * t)) * np.exp(-2.8 * t)
        voice(score, start, tone * env * np.minimum((duration - t) / 0.075, 1), gain, pan)

    def tap(track, start, freq, gain, pan):
        t = np.arange(round(RATE * 0.15)) / RATE
        ping = np.sin(TAU * freq * t) + 0.65 * np.sin(TAU * freq * 1.51 * t)
        body = np.sin(TAU * freq * 0.4 * t) * np.exp(-35 * t)
        wood = ping * np.exp(-82 * t) + body + 0.5 * rng.normal(size=len(t)) * np.exp(-180 * t)
        voice(track, start, wood * np.minimum(1, t * 1300), gain, pan)

    def brush(start, gain, pan, duration=0.06):
        t = np.arange(round(RATE * duration)) / RATE
        air = np.diff(rng.normal(size=len(t) + 1))
        voice(score, start, air * np.exp(-5 * t / duration), gain, pan)

    bars = round(duration / BEAT / 4)
    for bar in range(bars):
        start = bar * BEAT * 4
        final = bar == bars - 1
        root, chord = HARMONY[-1] if final else HARMONY[bar % len(HARMONY)]
        # A short rolled chord, answered by a syncopated upper voice.
        for j, key in enumerate(chord):
            note(start + j * 0.012, key, 1.8 if final else 1.36, 0.068, (j - 1.5) * 0.31)
        note(start, root, 1.64 if final else 0.7, 0.23, bass=True)
        if final:
            note(start + 0.11, 72, 1.75, 0.08)
            break
        note(start + BEAT * 2.54, root + (7 if bar % 2 == 0 else 12), 0.52, 0.145, bass=True)
        motif = [(0.55, 2), (1.5, 1), (2, 3)] if vertical else [(0.75, 3), (1.5, 2), (2.54, 0)]
        for j, (beat, degree) in enumerate(motif):
            if j != bar % 4:
                key = chord[(degree + bar // 2) % 4]
                note(start + beat * BEAT, key + 12, 0.73, 0.062, 0.43 * (-1) ** j)
        if bar % 3 == 1:
            for key in chord[1:]:
                note(start + BEAT * 3.5, key, 0.23, 0.042)
        if bar < bars - 2:
            for beat in (0, 2.5):
                t = np.arange(round(RATE * 0.23)) / RATE
                kick = np.sin(TAU * (54 * t + 2.6 * (1 - np.exp(-40 * t)))) * np.exp(-20 * t)
                voice(score, start + beat * BEAT, kick, 0.23)
            for beat in (1, 3):
                tap(score, start + beat * BEAT, 1010, 0.047, -0.12)
                brush(start + beat * BEAT + 0.008, 0.031, 0.22, 0.11)
            for n in range(4):
                brush(start + (n + 0.54) * BEAT, 0.024 if n % 2 else 0.018, 0.38 * (-1) ** n)

    for time, kind, pan in cues:
        if kind == "reveal":
            tap(foley, time, 805, 0.15, pan)
            tap(foley, time + 0.036, 1207, 0.065, pan)
        elif kind == "sweep":
            for i in range(8):
                tap(foley, time + 0.055 * i, 780 + 62 * i, 0.039, (i - 3.5) / 6)
        elif kind == "select":
            tap(foley, time, 1490, 0.092, pan)
        else:
            raise ValueError(f"Unrecognized cue {kind}")

    # Cross-channel room reflections, with the square selections kept close and dry.
    for seconds, gain in ((0.041, 0.105), (0.117, 0.075), (0.247, 0.055)):
        shift = round(RATE * seconds)
        score[shift:] += score[:-shift, ::-1] * gain
    fade = np.linspace(1, 0, int(RATE * 0.48))[:, None]
    for stem in (score, foley):
        stem[-len(fade):] *= fade
    level = 0.78 / np.abs(score + foley).max()
    for name, samples in (("music", score), ("cues", foley), ("mix", score + foley)):
        write_wav(folder / f"{name}.wav", level * samples)
