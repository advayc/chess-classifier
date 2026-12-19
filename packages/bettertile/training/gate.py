"""Add a second board classifier to an ONNX model for low-confidence positions."""
import argparse
from copy import deepcopy
from pathlib import Path

import onnx
from onnx import TensorProto, compose, helper


def board_softmax(model):
    nodes = [node for node in model.graph.node if "boardProbs" in node.output]
    if len(nodes) != 1 or nodes[0].op_type != "Softmax":
        raise ValueError("Expected a single board Softmax output")
    return nodes[0]


def scores(name):
    return helper.make_tensor_value_info(name, TensorProto.FLOAT, ["tile_count", 13])


def build(primary, auxiliary, threshold, weight):
    """Keep local scores independent. Blend board logits only on uncertain boards."""
    if not 0 < threshold <= 1 or not 0 < weight < 1:
        raise ValueError("Invalid score threshold or auxiliary weight")
    if (primary.opset_import != auxiliary.opset_import or primary.graph.input != auxiliary.graph.input
            or primary.graph.output != auxiliary.graph.output):
        raise ValueError("Networks must have the same inputs, outputs and opset")
    if ([x.name for x in primary.graph.input] != ["tiles"]
            or [x.name for x in primary.graph.output] != ["probs", "boardProbs"]):
        raise ValueError("Expected the BetterTile board classifier interface")
    model = deepcopy(primary)
    head = board_softmax(model)
    logits = head.input[0]
    head.output[0] = "firstProbs"
    other_logits = board_softmax(auxiliary).input[0]
    # The If subgraph captures the outer input. Namespacing all other
    # tensors keeps both networks' weights separate in ONNX Runtime.
    other = compose.add_prefix(auxiliary, "aux/").graph
    for node in list(other.node):
        if {"aux/probs", "aux/boardProbs"}.intersection(node.output):
            other.node.remove(node)
            continue
        for i, value in enumerate(node.input):
            if value == "aux/tiles":
                node.input[i] = "tiles"

    make = helper.make_node
    blend = helper.make_graph([
        *other.node,
        make("Mul", [logits, "weight1"], ["logits1"]),
        make("Mul", ["aux/" + other_logits, "weight2"], ["logits2"]),
        make("Add", ["logits1", "logits2"], ["averaged"]),
        make("Softmax", ["averaged"], ["secondOpinion"], axis=1),
    ], "blend", [], [scores("secondOpinion")], initializer=[
        *other.initializer, helper.make_tensor("weight1", TensorProto.FLOAT, [], [1 - weight]),
        helper.make_tensor("weight2", TensorProto.FLOAT, [], [weight]),
    ])
    fast = helper.make_graph([make("Identity", ["firstProbs"], ["single"])], "keep", [], [scores("single")])
    model.graph.initializer.extend([
        helper.make_tensor("threshold", TensorProto.FLOAT, [], [threshold]),
        helper.make_tensor("start", TensorProto.INT64, [1], [0]),
        helper.make_tensor("stop", TensorProto.INT64, [1], [64]),
    ])
    # Additional rows are shifted views. They must use the same branch as
    # their original board, so only the first 64 rows control the decision.
    model.graph.node.extend([
        make("Slice", ["firstProbs", "start", "stop"], ["reference"]),
        make("ReduceMax", ["reference"], ["confidence"], axes=[1], keepdims=0),
        make("ReduceMin", ["confidence"], ["weakest"], axes=[0], keepdims=0),
        make("Less", ["weakest", "threshold"], ["needsReview"]),
        make("If", ["needsReview"], ["boardProbs"], then_branch=blend, else_branch=fast),
    ])
    onnx.checker.check_model(model, full_check=True)
    return model


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("primary", type=Path)
    parser.add_argument("auxiliary", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--threshold", type=float, default=0.98)
    parser.add_argument("--weight", type=float, default=0.5)
    args = parser.parse_args()
    candidate = build(onnx.load(args.primary), onnx.load(args.auxiliary), args.threshold, args.weight)
    temporary = args.output.with_suffix(".tmp.onnx")
    onnx.save(candidate, temporary)
    temporary.replace(args.output)
