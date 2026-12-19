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
for shard in val train-a train-b train-c train-raised train-hard train-raised-b train-small train-raised-small train-repost train-outlines train-outlines-small sprites raised; do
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
node "$render" "$destination/train-hard" "$themes" 8192 --seed 1193450347 --busy 0.90 --focus 0.68 \
  --focus-themes 8_bit,pirouetti,riohacha,kiwen-suwi,cooke,firi,glass,metal --rgb
node "$render" "$destination/train-raised-b" "$themes" 4096 --seed 1389031183 --busy 0.76 --focus 0.25 \
  --focus-themes 3d_chesskid --rgb --raised
node "$render" "$destination/train-small" "$themes" 12288 --seed 2416203181 --busy 0.72 --focus 0.45 \
  --focus-themes 8_bit,luca,pirouetti,riohacha,kiwen-suwi,horsey,shapes,firi,metal,glass --rgb --transcode
node "$render" "$destination/train-raised-small" "$themes" 4096 --seed 3031117609 --busy 0.72 --focus 0.25 \
  --focus-themes 3d_chesskid --rgb --raised --transcode
node "$render" "$destination/train-repost" "$themes" 8192 --seed 3537476369 --busy 0.75 --focus 0.75 \
  --focus-themes 8_bit --rgb --transcode --repost
node "$render" "$destination/train-outlines" "$themes" 6144 --seed 3732291229 --busy 0.90 --focus 0.70 \
  --focus-themes 8_bit,firi,kiwen-suwi,luca,condal,ejgfv,neo_wood,pirouetti,riohacha,xkcd --rgb --smooth
node "$render" "$destination/train-outlines-small" "$themes" 4096 --seed 3966111983 --busy 0.90 --focus 0.70 \
  --focus-themes 8_bit,firi,kiwen-suwi,luca,condal,ejgfv,neo_wood,pirouetti,riohacha,xkcd --rgb --smooth --transcode --repost
"${PYTHON:-python3}" "$scripts/render_sprites.py" --output "$destination/sprites" --themes "$themes"
"${PYTHON:-python3}" "$scripts/render_sprites.py" --output "$destination/raised" --themes "$themes" \
  --raised --samples 65536 --seed 377303
