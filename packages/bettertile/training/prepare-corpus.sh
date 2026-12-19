#!/bin/sh
# Build the fixed 0.4 training and validation splits from a populated themes directory.
set -eu
if [ "$#" -ne 2 ]; then
  echo "Usage: $0 <output directory> <rasterized Lichess themes>" >&2
  exit 2
fi

destination=$1
themes=$2
scripts=$(dirname "$0")
render=$scripts/render-site-corpus.mjs
for shard in val train-a train-b train-c train-raised sprites raised; do
  if [ -e "$destination/$shard" ]; then
    echo "Choose a fresh output directory. Already present: $destination/$shard" >&2
    exit 2
  fi
done

node "$render" "$destination/val" "$themes" 2048 --seed 916273111 --busy 0.55 --rgb
node "$render" "$destination/train-a" "$themes" 8192 --seed 12000377 --busy 0.65 --focus 0.15 \
  --focus-themes xkcd,celtic,kiwen-suwi,shapes,horsey
node "$render" "$destination/train-b" "$themes" 16384 --seed 240003113 --busy 0.75 --focus 0.09 --rgb
node "$render" "$destination/train-c" "$themes" 16384 --seed 528539471 --busy 0.75 --focus 0.05 --rgb
node "$render" "$destination/train-raised" "$themes" 2048 --seed 810033377 --busy 0.65 --rgb --raised
"${PYTHON:-python3}" "$scripts/render_sprites.py" --output "$destination/sprites" --themes "$themes"
"${PYTHON:-python3}" "$scripts/render_sprites.py" --output "$destination/raised" --themes "$themes" \
  --raised --samples 65536 --seed 377303
