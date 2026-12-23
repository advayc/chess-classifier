// Some physical boards print the ranks on both margins. "1" is narrower
// than "8". Require a full row of dark marks and agreement on both sides.
export function rankHint({ width, height, data }, project) {
  function inkWidth(side, row) {
    const patch = []
    for (let j = -8; j <= 8; j++) for (let i = -7; i <= 7; i++) {
      const [x, y] = project(side * 4.2 + i / 44, row - 3.5 + j / 44)
      if (!(x >= 0 && y >= 0 && x < width && y < height)) return null
      patch.push(data[Math.floor(y) * width + Math.floor(x)])
    }
    const sorted = patch.slice().sort((a, b) => a - b)
    const paper = sorted[150], ink = sorted[8]
    if (paper - ink < 30 || sorted[235] - paper > 40) return null
    let min = 15, max = -1, count = 0
    for (let i = 0; i < patch.length; i++) {
      if (patch[i] >= (paper + ink) / 2) continue
      min = Math.min(min, i % 15)
      max = Math.max(max, i % 15)
      count++
    }
    if (count < 9 || count > 80 || min === 0 || max === 14) return null
    return max - min + 1
  }
  function sideHint(side) {
    const widths = Array.from({ length: 8 }, (_, i) => inkWidth(side, i))
    if (!widths[0] || !widths[7] || widths.filter(Boolean).length < 6) return null
    if (widths[0] >= widths[7] * 1.3) return 'white'
    if (widths[7] >= widths[0] * 1.3) return 'black'
    return null
  }
  const left = sideHint(-1)
  return left && left === sideHint(1) ? left : null
}
