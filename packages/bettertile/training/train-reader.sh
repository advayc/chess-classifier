#!/bin/sh
# Train the 0.4 model from the fixed shards produced by prepare-corpus.sh.
set -eu
if [ "$#" -lt 3 ] || [ "$#" -gt 4 ] || { [ "$#" -eq 4 ] && [ "$4" != "--resume" ]; }; then
  echo "Usage: $0 <corpus directory> <output directory> <mps|cuda|cpu> [--resume]" >&2
  exit 2
fi
data=$1
output=$2
device=$3
shift 3
case "$device" in
  mps|cuda|cpu) ;;
  *) echo "Choose mps, cuda or cpu" >&2; exit 2 ;;
esac
scripts=$(dirname "$0")
python=${PYTHON:-python3}
model=$output/chess-tile-cnn-v4
mkdir -p "$output"
if [ "$#" -eq 0 ]; then
  for name in "$model" "$output/primary" "$output/auxiliary"; do
    if [ -e "$name.pt" ] || [ -e "$name.onnx" ]; then
      echo "Use --resume or choose a new output directory" >&2
      exit 2
    fi
  done
fi

# Keep a record of actual inputs. A changed shard invalidates optimizer recovery.
"$python" "$scripts/manifest.py" "$data" > "$output/training-tensors.tmp"
if [ "$#" -gt 0 ] && ! cmp -s "$output/training-tensors.json" "$output/training-tensors.tmp"; then
  echo "Training inputs changed or the original manifest is missing" >&2
  exit 1
fi
mv "$output/training-tensors.tmp" "$output/training-tensors.json"

# A restart can fall between the two runs. Only restore an optimizer
# for a network that reached the end of at least one epoch.
train() {
  name=$1
  shift
  if [ -f "$name.pt" ]; then
    set -- "$@" --resume
  fi
  "$python" -u "$scripts/train_board.py" --output "$name.onnx" \
    --validation "$data/val" --device "$device" --channels 3 --batch 16 "$@"
}

train "$output/primary" --corpus \
  "$data/train-a" "$data/train-b" "$data/train-c" "$data/train-raised" \
  "$data/train-hard" "$data/train-raised-b" "$data/train-small" "$data/train-raised-small" \
  "$data/train-repost" "$data/train-outlines" "$data/train-outlines-small" \
  "$data/sprites" "$data/raised" \
  --mono-rate 0.43 --marks 0.16 --epochs 26 --seed 274763 --lr 0.00215 --match

train "$output/auxiliary" --corpus \
  "$data/train-a" "$data/train-b" "$data/train-c" "$data/train-raised" \
  "$data/train-hard" "$data/train-raised-b" "$data/train-small" "$data/train-raised-small" \
  "$data/train-repost" "$data/train-outlines" "$data/train-outlines-small" \
  "$data/sprites" "$data/raised" \
  --mono-rate 0.31 --marks 0.145 --epochs 26 --seed 583663 --lr 0.00215 --pool --match --chroma

"$python" "$scripts/gate.py" "$output/primary.onnx" "$output/auxiliary.onnx" "$model.onnx" \
  --threshold 0.985 --weight 0.4
"$python" "$scripts/manifest.py" "$data" --bind-model "$model.onnx"
"$python" -u "$scripts/train_coordinates.py" \
  "$data/train-a" "$data/train-hard" "$data/train-raised-b" "$data/train-small" "$data/train-b" \
  --output "$output/coordinate-weights.js"
