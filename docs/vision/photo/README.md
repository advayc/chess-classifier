# BetterTile photo reader

The [0.5.1 benchmark](v51/) compares the current photo ensemble with the original reader on the same 88 photos. Exact placements including orientation rose from 66 to 73. The [full replay instructions](v51/#replay-in-chrome) cover blur, rotation, simulated perspective, crops and composed positions. The [screenshot regression](v51/screenshots.json) checks the separate screenshot reader on 156 app captures.

## Original 0.5 evaluation

The Chrome worker found all 88 uncropped boards and read **66 of 88 positions exactly**, including orientation. It got 5,567 of 5,632 squares right. With the best rotation supplied after scoring, 68 placements matched. The unchanged screenshot reader found 10 boards and had no exact matches on these photos. A missed board earns zero correct squares.

Use a clear overhead view. This test covers familiar equipment and lighting. It does not establish performance on unfamiliar sets, steep angles or partially hidden pieces. Always check the position before analysis.

### Data and evaluation

[Cloud training run](https://github.com/advayc/chess-classifier/actions/runs/51423598656) · [Dataset](https://github.com/samryan18/chess-dataset/tree/62a8f5b0a45a931c91fd11bf6e1fe0c9fa0d25d9) · [License](../NOTICES.md) · [Validation history](training.json) · [Predictions](results.json)

The split groups duplicate placements, with 372 training, 40 validation and 88 test photos. The test set has 80 distinct positions. Neighboring moves from the same game can cross splits. The integration fixture comes from training. The runner selected epoch 30 by validation square accuracy.

Both modes received the same uncropped JPEGs resized to fit 960 px, with filenames replaced by numbers. The browser caps the longest side at 1,600 px, so it did not resize these inputs again. The 256 px crops in the results are a separate replay of the same positions. The first crop replay missed 11 boards. We added an interior grid check after seeing those misses, so the final crop replay of 70 exact boards and zero misses is a development check.

The [original evaluation code](https://github.com/advayc/chess-classifier/blob/8a313bad0071d429bd5e7ed8f0d3932045be63e9/scripts/vision/photo.mjs) and [workflow](https://github.com/advayc/chess-classifier/blob/8a313bad0071d429bd5e7ed8f0d3932045be63e9/.github/workflows/photo.yml) are preserved with 0.5. Its [frozen network](../../../packages/bettertile/training/photo-v5.onnx) is still needed to assemble the ensemble and reproduce the report.
