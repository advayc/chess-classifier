// Read only the printed ranks and files. The classifier sees one 9 x 9 corner
// at a time and predicts 1..8, a..h or no glyph. Never infer a side from piece art.
import { layers } from './coordinate-weights.js'

const network = layers.map(([scale, encoded, biases]) => {
  const bytes = Int8Array.from(atob(encoded), c => c.charCodeAt(0))
  return { weights: Float32Array.from(bytes, b => b * scale), biases }
})

function classify(patch, outputs) {
  let input = patch
  for (let n = 0; n < network.length; n++) {
    const { weights, biases } = network[n]
    const out = outputs[n]
    let k = 0
    for (let i = 0; i < biases.length; i++) {
      let sum = biases[i]
      for (let j = 0; j < input.length; j++) sum += weights[k++] * input[j]
      out[i] = n === network.length - 1 ? sum : Math.max(0, sum)
    }
    input = out
  }
  const largest = Math.max(...input)
  let total = 0
  for (let i = 0; i < input.length; i++) total += input[i] = Math.exp(input[i] - largest)
  for (let i = 0; i < input.length; i++) input[i] /= total
  return input
}

// Pass the same 64 normalized tiles as the board classifier. Return null for
// missing, occluded, contradictory or weak labels. Tiles run A1 to H8 on screen.
export function coordinateOrientation(tiles) {
  const channels = tiles.length / (64 * 32 * 32)
  if (channels !== 1 && channels !== 3) throw new RangeError('Expected 64 grayscale or RGB tiles')
  const patch = new Float32Array(81)
  const outputs = network.map(({ biases }) => new Float32Array(biases.length))
  const support = [0, 0]
  const matches = [0, 0, 0, 0]
  const conflicts = [0, 0]
  for (let i = 0; i < 16; i++) {
    // Left edge ranks use the top left. Bottom edge files use the bottom
    // right, read from the corner inward, as in the training generator.
    const axis = i < 8 ? 0 : 1
    const tile = axis === 0 ? i * 8 : i - 8
    let sum = 0, squareSum = 0
    for (let y = 0; y < 9; y++) {
      for (let x = 0; x < 9; x++) {
        const pixel = y * 32 + x
        const k = (tile * 1024 + (axis === 0 ? pixel : 1023 - pixel)) * channels
        const value = 255 * (channels === 1 ? tiles[k]
          : 0.299 * tiles[k] + 0.587 * tiles[k + 1] + 0.114 * tiles[k + 2])
        patch[y * 9 + x] = value
        sum += value
        squareSum += value * value
      }
    }
    const mean = sum / 81
    const scale = 1 / Math.sqrt(squareSum / 81 - mean * mean + 100)
    for (let k = 0; k < 81; k++) patch[k] = Math.max(-3, Math.min(3, (patch[k] - mean) * scale))

    const probs = classify(patch, outputs)
    // Reversing 0..7 or 8..15 maps the White-side glyph to its Black-side counterpart.
    const white = probs[i], black = probs[i ^ 7]
    let strongest = 0
    for (let k = 0; k < 16; k++) strongest = Math.max(strongest, probs[k])
    support[axis] += white - black
    if (white > 0.35) matches[axis]++
    if (black > 0.35) matches[2 + axis]++
    if (strongest - white > 0.55) conflicts[0]++
    if (strongest - black > 0.55) conflicts[1]++
  }

  // Require agreement across both axes and at least eight matching glyphs.
  // Isolated corner marks and shuffled labels should leave the pawn rule intact.
  const side = support[0] < 0 ? 1 : 0
  const sign = side ? -1 : 1
  const ranks = matches[side * 2], files = matches[side * 2 + 1]
  if (support[0] * sign < 1 || support[1] * sign < 1 || ranks < 3 || files < 3 ||
      ranks + files < 8 || conflicts[side] > 2) return null
  return side ? 'black' : 'white'
}
