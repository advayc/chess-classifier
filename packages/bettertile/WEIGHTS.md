# BetterTile model files

The [MIT license](https://huggingface.co/advaycc/bettertile-chess-classifier/blob/main/LICENSE) covers the BetterTile reader source. The two ONNX files have different training sources.

- **Screenshots** (`chess-tile-cnn-v4.onnx`). The training renderer used Chess.com artwork and [Lichess piece sets](https://github.com/lichess-org/lila/tree/92da3a134970547e9664326c7e21bc873e40f9d7/public/piece). The artwork has separate terms. A license grant for the Chess.com artwork has not been verified. No MIT claim is made for the screenshot weights.
- **Photos** (`photo-v5-1.onnx`). The three component networks were trained on the [Chess Board Dataset](https://github.com/samryan18/chess-dataset/tree/62a8f5b0a45a931c91fd11bf6e1fe0c9fa0d25d9). Its [MIT notice](https://github.com/samryan18/chess-dataset/blob/62a8f5b0a45a931c91fd11bf6e1fe0c9fa0d25d9/LICENSE.md) covers the source data. The release does not specify a separate license for the photo weights.

See the [training recipe](https://github.com/advayc/chess-classifier/tree/main/packages/bettertile/training) and [third-party notices](https://github.com/advayc/chess-classifier/blob/main/docs/vision/NOTICES.md) for provenance.
