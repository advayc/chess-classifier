"""Small CPU-only checks for the training data and the exported model contract."""

import argparse
import hashlib
from contextlib import redirect_stdout
import io
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

import numpy as np
import onnx
import torch

import train_coordinates
from tiles import LABELS, SIZE
from manifest import bind_model, describe
from train_board import BoardCNN, batches, export, read_source, run, save_checkpoint, validation_score


class CorpusTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)

    def site(self, name, seed, rgb=False):
        path = self.root / name
        path.mkdir()
        (path / "site.json").write_text(json.dumps({"seed": seed, "rgb": rgb, "boards": [{}, {}]}))
        labels = np.repeat(np.array([3, 4], dtype=np.uint8), 64)
        labels.tofile(path / "site-labels.u8")
        pixels = np.repeat(labels, SIZE**2)
        pixels.tofile(path / "site-tiles.u8")
        if rgb:
            np.stack([pixels + channel for channel in range(3)], axis=1).tofile(path / "site-rgb.u8")
        return path

    def test_shared_seeds_are_rejected_even_after_wraparound(self):
        used = set()
        read_source(self.site("validation", 2**32 - 6006), used, 1, validation=True)
        with self.assertRaisesRegex(ValueError, "overlapping"):
            read_source(self.site("train", 1), used, 1)

    def test_partial_data_and_out_of_range_labels_are_rejected(self):
        for filename, message in [("site-tiles.u8", "luminance"), ("site-rgb.u8", "color"),
                                  ("site-labels.u8", "labels")]:
            with self.subTest(filename=filename):
                path = self.site(filename, 7, rgb=True)
                (path / filename).write_bytes(bytes([len(LABELS)]) * 128)
                with self.assertRaisesRegex(ValueError, message):
                    read_source(path, set(), 3)

    def test_coordinate_labels_are_required_and_hashed_in_board_order(self):
        path = self.site("train-a", 1)
        meta = json.loads((path / "site.json").read_text())
        meta["boards"] = [
            {"theme": "one", "flip": True, "coordinates": False},
            {"theme": "one", "flip": False},
        ]

        def digest():
            (path / "site.json").write_text(json.dumps(meta))
            return describe(path, check_coordinates=True)["coordinateLabelsSha256"]

        with self.assertRaisesRegex(ValueError, "missing coordinates"):
            digest()
        meta["boards"][1]["coordinates"] = True
        original = digest()
        meta["boards"].reverse()
        self.assertNotEqual(digest(), original)

    def test_coordinate_training_rejects_empty_and_nonfinite_splits(self):
        output = self.root / "weights.js"
        output.write_text("previous weights")
        for i, split in enumerate(("training", "held-out")):
            for problem in ("empty", "non-finite"):
                with self.subTest(split=split, problem=problem):
                    patches = torch.zeros(2, 16, 81)
                    labels = torch.zeros(2, 16, dtype=torch.long)
                    empty = torch.ones(2, 16, dtype=torch.bool)
                    if problem == "empty":
                        empty[i] = False
                    else:
                        patches[i] = torch.nan
                    with self.assertRaisesRegex(ValueError, f"{problem} {split}"):
                        train_coordinates.train([(patches, labels, empty)], 1, output)
                    self.assertEqual(output.read_text(), "previous weights")

    def test_sprite_batches_cannot_be_used_for_validation(self):
        path = self.site("data", 8)
        (path / "site.json").unlink()
        (path / "sprites.json").write_text('{"samples": 128}')
        read_source(path, set(), 1)
        with self.assertRaisesRegex(ValueError, "complete boards"):
            read_source(path, set(), 1, validation=True)
        (path / "sprites.json").write_text('{"samples": 127}')
        with self.assertRaisesRegex(ValueError, "multiples of 64"):
            read_source(path, set(), 1)

    def test_mixed_streams_preserve_channels_labels_and_board_boundaries(self):
        used = set()
        mono = read_source(self.site("mono", 81), used, 3)
        color = read_source(self.site("color", 92, rgb=True), used, 3)
        seen = []
        for x, labels in batches([mono, color], 3, 3, np.random.default_rng(91)):
            tiles = x.reshape(-1, 64, SIZE**2, 3)
            self.assertTrue(torch.equal(tiles[:, :, 0, 0].ravel(), labels))
            self.assertTrue((tiles == tiles[:, :1]).all())
            seen.extend(tiles[:, 0, 0].tolist())
        self.assertCountEqual(seen, [[3, 3, 3], [4, 4, 4], [3, 4, 5], [4, 5, 6]])
        x, _ = next(batches([color], 2, 3, np.random.default_rng(18), 1))
        self.assertTrue((x.view(-1, 3).amax(1) == x.view(-1, 3).amin(1)).all())

    def test_checkpoint_selection_prioritizes_complete_boards(self):
        def score(boards, tiles, silent):
            return validation_score(dict(board_errors=boards, tile_errors=tiles, unflagged_errors=silent))

        self.assertLess(score(2, 9, 2), score(3, 3, 0))
        self.assertLess(score(2, 3, 2), score(2, 4, 0))
        self.assertLess(score(2, 3, 0), score(2, 3, 1))

    def test_onnx_names_exactly_one_training_manifest(self):
        path = self.root / "reader.onnx"
        data = b'{"train-a": {}, "val": {}}\n'
        manifest = self.root / "training-tensors.json"
        manifest.write_bytes(data)
        export(BoardCNN(), path)
        model = onnx.load(path)
        model.metadata_props.add(key="description", value="reader")
        onnx.save(model, path)
        with self.assertRaisesRegex(ValueError, "changed"):
            bind_model(path, data + b" ")
        bind_model(path, data)
        model = onnx.load(path)
        digest = "training-tensors.json sha256:" + hashlib.sha256(data).hexdigest()
        self.assertEqual([(item.key, item.value) for item in model.metadata_props],
                         [("description", "reader"), ("bettertile.training", digest)])
        saved = path.read_bytes()
        bind_model(path, data)
        duplicate = self.root / "duplicate.onnx"
        for value in (digest, "conflicting digest"):
            model.metadata_props.add(key="bettertile.training", value=value)
            onnx.save(model, duplicate)
            with self.assertRaisesRegex(ValueError, "Duplicate"):
                bind_model(duplicate, data)
            self.assertEqual(duplicate.read_bytes(), model.SerializeToString())
            model.metadata_props.pop()
        manifest.write_bytes(b"{}")
        with self.assertRaisesRegex(ValueError, "different"):
            bind_model(path, b"{}")
        self.assertEqual(path.read_bytes(), saved)

    def test_resume_restores_the_rng_optimizer_and_cycle(self):
        args = argparse.Namespace(
            corpus=[self.site("training", 13)], validation=self.site("validation", 19),
            device="cpu", channels=1, width=0.5, pool=False, batch=1, epochs=2,
            lr=0.0025, seed=325, marks=0, mono_rate=0, resume=False,
            output=self.root / "continuous.onnx",
        )

        def stop_after_checkpoint(state, path):
            save_checkpoint(state, path)
            if "history" in state:
                raise InterruptedError("Interrupted after one epoch")

        with redirect_stdout(io.StringIO()):
            run(args)
            args.output = self.root / "resumed.onnx"
            with patch("train_board.save_checkpoint", stop_after_checkpoint):
                with self.assertRaises(InterruptedError):
                    run(args)
            args.resume = True
            run(args)
            args.batch = 2
            with self.assertRaisesRegex(ValueError, "Incompatible resume"):
                run(args)

        continuous = torch.load(self.root / "continuous.pt", weights_only=True)
        resumed = torch.load(self.root / "resumed.pt", weights_only=True)
        self.assertEqual(len(resumed["history"]), 2)
        self.assertEqual(resumed["scheduler"], continuous["scheduler"])
        for name, value in continuous["model"].items():
            torch.testing.assert_close(value, resumed["model"][name])

    def test_completed_resume_recovers_best_export_predictions_and_log_from_checkpoint(self):
        args = argparse.Namespace(
            corpus=[self.site("training", 15, rgb=True)], validation=self.site("validation", 17, rgb=True),
            device="cpu", channels=3, width=0.5, pool=True, batch=2, epochs=2,
            lr=0.0025, seed=913, marks=0, mono_rate=0.5, resume=False,
            output=self.root / "restore.onnx",
        )
        with redirect_stdout(io.StringIO()):
            run(args)
            expected = {args.output.with_suffix(ext): args.output.with_suffix(ext).read_bytes()
                        for ext in (".onnx", ".npy", ".rgb.npy", ".json")}
            for path in expected:
                path.unlink()
            args.output.with_suffix(".best.pt").write_bytes(b"partial")
            args.resume = True
            run(args)
        for path, content in expected.items():
            self.assertTrue(path.read_bytes() == content, f"{path.name} changed")
        selected = torch.load(args.output.with_suffix(".best.pt"), weights_only=True)
        self.assertEqual(selected["epoch"], json.loads(args.output.with_suffix(".json").read_text())[-1]["best_epoch"])


class NetworkTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        torch.set_num_threads(1)
        torch.manual_seed(15)

    @torch.inference_mode()
    def test_tile_order_does_not_change_shared_style_or_independent_scores(self):
        model = BoardCNN().eval()
        tiles = torch.rand(128, SIZE**2)
        local, pooled = model(tiles, 2)
        shuffled = torch.randperm(64)
        one, context = model(tiles[shuffled])
        torch.testing.assert_close(one, local[shuffled])
        torch.testing.assert_close(context, pooled[shuffled])
        torch.testing.assert_close(model(tiles[63:64])[0], local[63:64])

    @torch.inference_mode()
    def test_recheck_views_share_context_without_changing_the_original_read(self):
        model = BoardCNN().eval()
        tiles = torch.rand(64, SIZE**2)
        views = torch.cat([tiles[5:6], torch.zeros(32, SIZE**2), tiles[12:13]])
        original = model(tiles)[1]
        extended = model(torch.cat([tiles, views]))[1]
        torch.testing.assert_close(extended[:64], original)
        torch.testing.assert_close(extended[64], original[5])
        torch.testing.assert_close(extended[-1], original[12])

    @torch.inference_mode()
    def test_attention_only_uses_the_reference_and_is_permutation_equivariant(self):
        network = BoardCNN(3, match=True).eval()
        tiles = torch.rand(128, SIZE**2 * 3)
        original = network(tiles, 2)[1]
        shuffled = torch.randperm(64)
        views = torch.cat([tiles[shuffled], tiles[64:], tiles[12:14]])
        output = network(views)[1]
        torch.testing.assert_close(output[:64], original[shuffled])
        torch.testing.assert_close(output[-2:], original[12:14])

    @torch.inference_mode()
    def test_chroma_adds_two_centered_channels_only_for_colored_tiles(self):
        with self.assertRaisesRegex(ValueError, "Color contrast"):
            BoardCNN(1, chroma=True)
        network = BoardCNN(3, pool=True, match=True, chroma=True).eval()
        batches = []
        network.encoder.register_forward_pre_hook(lambda _, inputs: batches.append(inputs[0]))
        gray = torch.rand(64, SIZE**2, 1)
        network(gray.expand(-1, -1, 3))
        color = gray.repeat(1, 1, 3)
        color[:, :256, 0] += 0.2
        color[:, 256:512, 2] += 0.25
        network(color)
        self.assertEqual(batches[0].shape[1], 6)
        self.assertEqual(batches[0][:, 4:].abs().max().item(), 0)
        self.assertGreater(batches[1][:, 4:].abs().mean().item(), 0.05)
        self.assertLess(batches[1][:, 4:].mean((2, 3)).abs().max().item(), 1e-5)

    def test_onnx_has_dynamic_tile_count_and_two_named_outputs(self):
        with tempfile.TemporaryDirectory() as folder:
            for channels in (1, 3):
                output = Path(folder) / "model.onnx"
                export(BoardCNN(channels), output)
                graph = onnx.load(output).graph
                self.assertEqual([i.name for i in graph.input], ["tiles"])
                self.assertEqual([i.name for i in graph.output], ["probs", "boardProbs"])
                width = graph.input[0].type.tensor_type.shape.dim[1]
                if channels == 1:
                    self.assertEqual(width.dim_value, SIZE**2)
                else:
                    self.assertEqual(width.dim_param, "gray_or_rgb")
                for value in [*graph.input, *graph.output]:
                    self.assertEqual(value.type.tensor_type.shape.dim[0].dim_param, "tile_count")


if __name__ == "__main__":
    unittest.main()
