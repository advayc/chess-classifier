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
if [ "$#" -eq 0 ] && { [ -e "$model.pt" ] || [ -e "$model.onnx" ]; }; then
  echo "Use --resume or choose a new output directory" >&2
  exit 2
fi

# Keep a record of actual inputs. A changed shard invalidates optimizer recovery.
"$python" "$scripts/manifest.py" "$data" > "$output/training-tensors.tmp"
if [ "$#" -gt 0 ] && ! cmp -s "$output/training-tensors.json" "$output/training-tensors.tmp"; then
  echo "Training inputs changed or the original manifest is missing" >&2
  exit 1
fi
mv "$output/training-tensors.tmp" "$output/training-tensors.json"
"$python" -u "$scripts/train_board.py" --corpus \
  "$data/train-a" "$data/train-b" "$data/train-c" "$data/train-raised" "$data/sprites" "$data/raised" \
  --validation "$data/val" --device "$device" --channels 3 --mono-rate 0.4 \
  --marks 0.106 --epochs 24 --batch 16 --seed 18047 --output "$model.onnx" "$@"
"$python" "$scripts/manifest.py" "$data" --bind-model "$model.onnx"
"$python" -u "$scripts/train_coordinates.py" "$data/train-a" "$data/train-b" \
  --output "$output/coordinate-weights.js"
