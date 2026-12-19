"""Check the release edit and encoder without loading images, music or FFmpeg."""
import json
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

HERE = Path(__file__).resolve().parent
with patch.object(sys, "path", [str(HERE), *sys.path]), patch.dict(sys.modules, {"PIL": Mock(), "score": Mock()}):
    import render


class DurationTests(unittest.TestCase):
    def check_film(self, plan, frames, seconds):
        edit = json.loads((HERE / "edit.json").read_text())
        selected = {
            item["image"]: {
                "id": item["image"], "expected": {"orientation": "white"},
                "baseline": {"ms": 500},
                "candidate": {"ms": 10, "orientation": "white", "exact": True, "reliable": True},
            }
            for item in [*edit["comparison"], edit["scan"]]
        }
        with patch.object(render, "Shot"):
            clips = plan({"edit": edit, "selected": selected, "draft": True, "primary": {}}, None, None)

        # Give each shot a unique RGB pixel. Frozen frames must still reach the encoder.
        for i, clip in enumerate(clips):
            pixel = bytes((i, 0, 0))
            clip.frame = lambda t, p=pixel: SimpleNamespace(size=(1, 1), mode="RGB", tobytes=lambda: p)
        with patch.object(render.subprocess, "Popen") as start:
            encoder = start.return_value.__enter__.return_value
            encoder.wait.return_value = 0
            render.encode(Path("unused.mp4"), clips, (1, 1))
        command = start.call_args.args[0]
        self.assertEqual(command[command.index("-r") + 1], "30")
        self.assertEqual(float(command[command.index("-t") + 1]), seconds)
        actual = [call.args[0][0] for call in encoder.stdin.write.call_args_list]
        self.assertEqual(actual, [i for i, count in enumerate(frames) for _ in range(count)])

    def test_portrait_keeps_all_three_seconds_of_each_closeup(self):
        self.check_film(render.portrait, [90, 90, 90, 120, 120, 90], 20)

    def test_comparison_includes_the_entire_results_card(self):
        self.check_film(render.comparison, [180, 180, 180, 180], 24)


if __name__ == "__main__":
    unittest.main()
