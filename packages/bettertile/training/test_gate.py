"""Exercise both branches and shifted views with tiny networks of known logits."""
import unittest

import numpy as np
from onnx import helper, TensorProto
from onnx.reference import ReferenceEvaluator

from gate import build, scores


def tiny(scale):
    graph = helper.make_graph([
        helper.make_node("Mul", ["tiles", "scale"], ["logits"]),
        helper.make_node("Add", ["logits", "logits"], ["local"]),
        helper.make_node("Softmax", ["local"], ["probs"], axis=1),
        helper.make_node("Softmax", ["logits"], ["boardProbs"], axis=1),
    ], "model", [scores("tiles")], [scores("probs"), scores("boardProbs")],
       initializer=[helper.make_tensor("scale", TensorProto.FLOAT, [], [scale])])
    return helper.make_model(graph, opset_imports=[helper.make_opsetid("", 17)])


def softmax(x):
    z = np.exp(x - x.max(1, keepdims=True))
    return z / z.sum(1, keepdims=True)


class GateTests(unittest.TestCase):
    def test_only_the_reference_controls_the_second_opinion(self):
        primary, other = tiny(1), tiny(-1)
        engine = ReferenceEvaluator(build(primary, other, 0.98, 0.25))
        self.assertEqual(primary, tiny(1))
        self.assertEqual(other, tiny(-1))
        tiles = np.zeros((68, 13), np.float32)
        tiles[:64, 2] = 10
        # A weak row beyond 64 cannot change a clear board.
        for n in (1, 3, 64, 68):
            local, combined = engine.run(None, {"tiles": tiles[:n]})
            np.testing.assert_allclose(local, softmax(2 * tiles[:n]), atol=1e-6)
            np.testing.assert_allclose(combined, softmax(tiles[:n]), atol=1e-6)
        # Only the board head is uncertain on the last reference square.
        # Its decision also applies to the confident recheck at index 65.
        tiles[63, 2] = 4
        tiles[65, 6] = 7
        local, combined = engine.run(None, {"tiles": tiles})
        np.testing.assert_allclose(local, softmax(2 * tiles), atol=1e-6)
        np.testing.assert_allclose(combined, softmax(0.5 * tiles), atol=1e-6)

    def test_reject_invalid_gate_and_incompatible_models(self):
        for threshold, weight in [(0, 0.5), (1.1, 0.5), (0.95, 0), (0.95, 1)]:
            with self.assertRaises(ValueError):
                build(tiny(1), tiny(2), threshold, weight)
        other = tiny(1)
        other.graph.input[0].name = "different"
        with self.assertRaisesRegex(ValueError, "same inputs"):
            build(tiny(1), other, 0.9, 0.5)


if __name__ == "__main__":
    unittest.main()
