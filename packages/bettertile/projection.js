// Map the unit square to four clockwise corners, allowing off-image coordinates.
export function photoProjection(points) {
  if (!Array.isArray(points) || points.length !== 4) return null
  for (const p of points) {
    if (!p || ![p.x, p.y].every(v => Number.isFinite(v) && v >= -1 && v <= 2)) return null
  }
  let twiceArea = 0
  for (let i = 0; i < 4; i++) {
    const a = points[i], b = points[(i + 1) % 4], c = points[(i + 2) % 4]
    if ((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x) < 1e-5) return null
    twiceArea += a.x * b.y - a.y * b.x
  }
  if (twiceArea < 0.02) return null
  const [a, b, c, d] = points
  const x1 = b.x - c.x, x2 = d.x - c.x, x3 = a.x - b.x + c.x - d.x
  const y1 = b.y - c.y, y2 = d.y - c.y, y3 = a.y - b.y + c.y - d.y
  const det = x1 * y2 - x2 * y1
  const g = (x3 * y2 - x2 * y3) / det, h = (x1 * y3 - x3 * y1) / det
  return (u, v) => {
    const s = (1 + g) * u, t = (1 + h) * v, w = 1 + g * u + h * v
    return { x: a.x + ((b.x - a.x) * s + (d.x - a.x) * t) / w,
      y: a.y + ((b.y - a.y) * s + (d.y - a.y) * t) / w }
  }
}
