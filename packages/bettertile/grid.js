// A well-aligned screenshot has seven long, evenly spaced edges along each axis.
// Project clipped gradients onto x and y. Clipping limits the influence of text,
// piece outlines and the edge of a panel next to a low-contrast board.
function profiles({ data, width, height }, cap = 32) {
  const step = Math.max(1, Math.floor(Math.min(width, height) / 96))
  const xs = new Float32Array(width), ys = new Float32Array(height)
  for (let y = 0; y < height; y += step) {
    const row = y * width
    for (let x = 1; x < width; x++) {
      xs[x] += Math.min(cap, Math.abs(data[row + x] - data[row + x - 1]))
    }
  }
  for (let y = 1; y < height; y++) {
    const row = y * width
    let sum = 0
    for (let x = 0; x < width; x += step) {
      sum += Math.min(cap, Math.abs(data[row + x] - data[row + x - width]))
    }
    ys[y] = sum
  }
  return { xs, ys, step }
}

// Fit the first and last inner lines to pairs of peaks, then score all seven.
// Round each grid edge independently, as the board can span a fractional
// number of pixels per square. Retain the best offset for every candidate size.
function fit(profile, min, max, step, cropped = false) {
  const peaks = []
  for (let i = 1; i < profile.length - 1; i++) {
    if (profile[i] > profile[i - 1] && profile[i] >= profile[i + 1]) peaks.push(i)
  }
  peaks.sort((a, b) => profile[b] - profile[a])
  const top = peaks.slice(0, 24).sort((a, b) => a - b)
  const scores = new Float64Array(max + 1)
  const starts = new Int32Array(max + 1)
  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const length = Math.round((top[j] - top[i]) * 4 / 3)
      if (length < min - 2) continue
      if (length > max + 2) break
      for (let size = Math.max(min, length - 2); size <= Math.min(max, length + 2); size++) {
        const start = top[i] - Math.round(size / 8)
        // Even in a manual crop, all seven interior lines must be visible.
        const slack = cropped ? size * 3 / 32 : 0
        if (start < -slack || start + size > profile.length + slack) continue
        // Do not move an intact grid by a whole file or rank to explain a margin.
        if (cropped && (start > size / 32 || start + size < profile.length - size / 32)) continue
        let sum = 0
        for (let line = 1; line <= 7; line++) sum += profile[start + Math.round(size * line / 8)]
        let score = sum
        if (!cropped) {
          const before = start === 0 ? 24 * size / step : profile[start]
          const after = start + size === profile.length ? 24 * size / step : profile[start + size]
          score += 0.8 * (before + after)
        }
        if (score > scores[size]) {
          scores[size] = score
          starts[size] = start
        }
      }
    }
  }
  return { scores, starts }
}

// A strong frame line can displace an otherwise perfect fit by one square.
// Compare translations using four samples per cell, away from the pieces.
function checker(image, x, y, size, inset, cells = 8) {
  const { data, width } = image
  const step = size / cells, offset = step * inset
  let vote = 0, contrast = 0
  const previous = new Float32Array(8)
  const borders = [0, 0, 0, 0]
  for (let row = 0; row < cells; row++) {
    const top = Math.floor(y + row * step + offset) * width
    const bottom = Math.floor(y + (row + 1) * step - offset) * width
    let last = 0
    for (let col = 0; col < cells; col++) {
      const left = Math.floor(x + col * step + offset)
      const right = Math.floor(x + (col + 1) * step - offset)
      const value = (data[top + left] + data[top + right] + data[bottom + left] + data[bottom + right]) / 4
      const sign = (col + row) % 2 ? -1 : 1
      if (row) {
        const d = sign * (value - previous[col])
        vote += d > 3 ? 1 : d < -3 ? -1 : 0
        contrast += d
        if ((col === 0 || col === cells - 1) && Math.abs(d) > 3) borders[col === 0 ? 0 : 1]++
      }
      if (col) {
        const d = sign * (value - last)
        vote += d > 3 ? 1 : d < -3 ? -1 : 0
        contrast += d
        if ((row === 0 || row === cells - 1) && Math.abs(d) > 3) borders[row === 0 ? 2 : 3]++
      }
      previous[col] = last = value
    }
  }
  // A missing rank or file usually leaves a flat band of page background.
  return Math.abs(vote + contrast / 160) / (2 * cells * (cells - 1)) - (Math.min(...borders) < 4 ? 0.4 : 0)
}

// Check a fallback square against the same grid evidence as the finder.
export function alignedGrid(image, { x0, y0, x1, y1 }) {
  const side = x1 - x0
  return side === y1 - y0 && [0.08, 0.12, 0.16].some(inset => checker(image, x0, y0, side, inset) >= 0.85)
}

// A selection shifted by a full square can still show both kings and a
// convincing grid. If one strip is page background, even the interior
// pieces have the wrong addresses. The user needs to recrop the image.
export function missingBorder(image, { x0, y0, x1, y1 }) {
  const { width, height, data } = image
  const dx = (x1 - x0) / 8, dy = (y1 - y0) / 8
  const flat = (vertical, start) => {
    let low = Infinity, high = -Infinity
    for (let along = 0.25; along < 8; along += 0.5) {
      for (let across = start + 0.25; across < start + 1; across += 0.25) {
        const x = Math.floor(x0 + dx * (vertical ? across : along))
        const y = Math.floor(y0 + dy * (vertical ? along : across))
        // A fitted board may extend beyond the manual crop.
        const pixel = data[Math.max(0, Math.min(height - 1, y)) * width + Math.max(0, Math.min(width - 1, x))]
        low = Math.min(low, pixel)
        high = Math.max(high, pixel)
        if (high - low > 3) return false
      }
    }
    return true
  }
  if (!(flat(true, 0) || flat(true, 7) || flat(false, 0) || flat(false, 7))) return false
  // A gridless manual selection may have a solid background throughout.
  return Math.abs(dx - dy) <= 1 &&
    [0.08, 0.16].some(inset => checker(image, x0 + dx, y0 + dy, 6 * dx, inset, 6) >= 0.85)
}

// Grid lines alternate in contrast down a file and across a rank.
// Summing signed changes cancels outlines and cuts through coordinates.
// Score both light-on-dark and dark-on-light boards.
function lineProfile(image, x, y, side, vertical) {
  const { width, height, data } = image
  const start = vertical ? x : y
  const len = vertical ? width : height
  const end = start + side
  const step = vertical ? 1 : width
  const delta = vertical ? width : 1
  const span = Math.round(side / 40) // at most a fifth of a square
  const radius = Math.max(1, Math.round(side / 320))
  const offsets = []
  for (let k = 0; k < 8; k++) {
    const edge = (vertical ? y : x) + side * k / 8
    for (const frac of [0.10, 0.22, 0.78, 0.90]) {
      offsets.push(Math.floor(edge + side * frac / 8) * delta)
    }
  }
  let best = -1, at = 0
  for (let shift = Math.max(-span, -start); shift <= Math.min(span, len - end); shift++) {
    let value = 0
    for (let line = 1; line < 8; line++) {
      const mid = step * (start + Math.round(line * side / 8) + shift)
      let sum = 0
      for (let k = 0; k < offsets.length; k++) {
        const p = mid + offsets[k]
        const d = data[p - radius * step] - data[p + (radius - 1) * step]
        sum += ((k >> 2) & 1 ? -1 : 1) * Math.max(-32, Math.min(32, d))
      }
      value += (line % 2 ? 1 : -1) * sum
    }
    // Prefer the original alignment when two positions have similar contrast.
    const score = Math.abs(value) - 20 * Math.abs(shift)
    if (score > best) { best = score; at = shift }
  }
  return { start: start + at, score: best / (7 * offsets.length) }
}

function alignGrid(image, startX, startY, side, refined = false) {
  // A neighboring panel can supply several regularly spaced peaks. Search
  // translations of up to half a board while keeping the fitted line spacing.
  let x0, y0, score = -1, bestAlignment = -1
  for (let r = -4; r <= 4; r++) {
    const y = startY + Math.round(side * r / 8)
    if (y < 0 || y + side > image.height) continue
    for (let c = -4; c <= 4; c++) {
      const x = startX + Math.round(side * c / 8)
      if (x < 0 || x + side > image.width) continue
      // Textures and coordinates can cover every sample at a fixed inset.
      // Try a second radius instead of relaxing the checkerboard threshold.
      const near = checker(image, x, y, side, 0.08), far = checker(image, x, y, side, 0.16)
      const strongest = Math.max(near, far)
      // Unless the line profiles agree, weak signals need support from both
      // probes or the original inset.
      let vote = strongest
      if (refined || strongest < 1) {
        vote = Math.max(refined ? strongest : (near + far) / 2, checker(image, x, y, side, 0.12))
      }
      // Favor a translation that works at both radii. Keep this bonus out
      // of the detection threshold so a weak grid still gets a wider search.
      const alignment = vote + 0.25 * Math.min(near, far)
      if (alignment > bestAlignment) {
        x0 = x
        y0 = y
        score = vote
        bestAlignment = alignment
      }
    }
  }
  return { x0, y0, score }
}

function strongestGrid(image, min, max, cropped = false) {
  const { xs, ys, step } = profiles(image, cropped ? 16 : 32)
  const cols = fit(xs, min, max, step, cropped), rows = fit(ys, min, max, step, cropped)
  let best = 0, side = 0
  for (let size = min; size <= max; size++) {
    const score = cols.scores[size] * rows.scores[size]
    if (score > best) {
      best = score
      side = size
    }
  }
  if (!side) return null
  const strength = Math.sqrt(best) * step / (8.6 * side)
  return { side, strength, x: cols.starts[side], y: rows.starts[side] }
}

// For a clipped manual selection, fit all seven visible edges on both
// axes. Verify the central six ranks and files independently of the rim.
export function clippedGrid(image) {
  const { width, height } = image
  const min = Math.max(64, Math.ceil(Math.max(width, height) * 0.94))
  const max = Math.floor(Math.min(width, height) * 1.2)
  if (min > max) return null
  const match = strongestGrid(image, min, max, true)
  if (!match) return null
  const { side, x, y } = match
  if (x >= 0 && y >= 0 && x + side <= width && y + side <= height) return null
  const step = side / 8
  const support = inset => checker(image, x + step, y + step, 6 * step, inset, 6)
  if (Math.max(support(0.08), support(0.16)) < 0.85) return null
  return { x0: x, y0: y, x1: x + side, y1: y + side }
}

export function projectedGrid(image, minSide = 64) {
  const max = Math.min(image.width, image.height)
  // Small thumbnails leave much more room for unrelated lines to line up.
  // Only accept them when both frame contrast and checker agreement are strong.
  const regular = Math.ceil(max * 0.45)
  const min = Math.max(80, Math.ceil(minSide), Math.min(regular, Math.max(160, Math.ceil(max * 0.30))))
  if (max < min) return null
  const match = strongestGrid(image, min, max)
  if (!match || match.strength < 10) return null
  const { side, strength, x, y } = match
  let { x0, y0, score } = alignGrid(image, x, y, side)
  if (x0 === undefined) return null
  // Busy gutters and repeated piece outlines can pull a weak peak slightly
  // off the board. Require independent evidence along both sets of lines.
  if (side >= 160 && (score < 1.05 || strength < 19)) {
    const cx = lineProfile(image, x0, y0, side, true)
    const cy = lineProfile(image, x0, y0, side, false)
    if (Math.min(cx.score, cy.score) >= 6) {
      // Moving the ranks can change which files agree with the checkerboard
      // and vice versa. Reconsider both axes only when a line actually moved.
      if (cx.start !== x0 || cy.start !== y0) {
        const next = alignGrid(image, cx.start, cy.start, side, true)
        if (next.score >= Math.max(0.85, score - 0.12)) {
          x0 = next.x0
          y0 = next.y0
          score = next.score
        }
      } else {
        score = Math.max(...[0.08, 0.12, 0.16].map(inset => checker(image, x0, y0, side, inset)))
      }
    }
  }
  const combined = score + Math.min(1, strength / 32)
  if (score < 0.85 || (side < regular && combined < 2.25)) return null
  return { x0, y0, x1: x0 + side, y1: y0 + side, score: combined }
}
