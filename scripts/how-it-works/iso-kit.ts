// Coordinates on the work surface and in the projected SVG.
export type Point = [x: number, y: number]
export type Point3 = [x: number, y: number, z: number]
type Plan = { x: number; y: number; w: number; d: number; r: number }
type Projection = { origin: Point; scale: number; azimuth: number; elevation: number }
type Tone = 'hi' | 'mid' | 'lo' | 'faint' | 'lit' | 'red'
type SolidStyle = { tone?: Tone; crease?: Tone | 'none'; className?: string }
type LineStyle = { tone?: Tone; className?: string; free?: boolean }
type DotStyle = { size?: number; tone?: Tone }
type WireStyle = { tone: Tone; ends: 'to' | 'from' | 'both'; size: number }
type Diagram = {
  width: number
  height: number
  label: string
  body: string
  standalone: 'dark' | 'light'
  className: string
}

const AZIMUTH = 45
const ELEVATION = 30
const SHADES = 4
const RADIANS = Math.PI / 180
const UNIT = Math.sqrt(1.6)
function cameraOf({ scale, azimuth, elevation }: Projection) {
  const a = azimuth * RADIANS
  const e = elevation * RADIANS
  return { sinA: Math.sin(a), cosA: Math.cos(a), sinE: Math.sin(e), cosE: Math.cos(e), k: scale * UNIT }
}
export function iso([x, y, z]: Point3, projection: Projection): Point {
  const { origin } = projection
  const { sinA, cosA, sinE, cosE, k } = cameraOf(projection)
  return [origin[0] + (x * sinA - y * cosA) * k, origin[1] + ((x * cosA + y * sinA) * sinE - z * cosE) * k]
}
function towardViewer(projection: Projection): Point {
  const { sinA, cosA } = cameraOf(projection)
  return [cosA, sinA]
}
export function depthOf([x, y, z]: Point3, projection: Projection) {
  const { sinA, cosA, sinE, cosE } = cameraOf(projection)
  return (x * cosA + y * sinA) * cosE + z * sinE
}
const tenth = (value: number) => {
  const text = (Math.round(value * 10) / 10).toFixed(1).replace(/\.0$/, '')
  return text === '-0' ? '0' : text
}
function pathOf(points: Point[], closed = false) {
  if (!points.length) return ''
  return points.map(([x, y], at) => `${at ? 'L' : 'M'}${tenth(x)} ${tenth(y)}`).join('') + (closed ? 'Z' : '')
}

function roundedPlan({ x, y, w, d, r }: Plan, steps = 8) {
  const radius = Math.max(0, Math.min(r, w / 2, d / 2))
  const corners = [
    [x + w - radius, y + radius, -90],
    [x + w - radius, y + d - radius, 0],
    [x + radius, y + d - radius, 90],
    [x + radius, y + radius, 180],
  ]
  const out: Point[] = []
  for (const [cx, cy, start] of corners) {
    const count = radius > 0 ? steps : 0
    for (let step = 0; step <= count; step++) {
      const angle = (start + (count ? (90 * step) / count : 45)) * RADIANS
      out.push([cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)])
    }
  }
  return out
}
function signedArea(points: Point[]) {
  let area = 0
  for (let index = 0; index < points.length; index++) {
    const [ax, ay] = points[index]
    const [bx, by] = points[(index + 1) % points.length]
    area += ax * by - bx * ay
  }
  return area / 2
}
const oriented = (points: Point[]) => (signedArea(points) < 0 ? [...points].reverse() : points)
function convexHull(points: Point[]) {
  const sorted = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1])
  if (sorted.length < 3) return sorted
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
  const lower: Point[] = []
  for (const point of sorted) {
    while (lower.length >= 2 && cross(lower[lower.length - 2], lower[lower.length - 1], point) <= 0) lower.pop()
    lower.push(point)
  }
  const upper: Point[] = []
  for (let index = sorted.length - 1; index >= 0; index--) {
    const point = sorted[index]
    while (upper.length >= 2 && cross(upper[upper.length - 2], upper[upper.length - 1], point) <= 0) upper.pop()
    upper.push(point)
  }
  return [...lower.slice(0, -1), ...upper.slice(0, -1)]
}
function runsOf(flags: boolean[], want: boolean) {
  const count = flags.length
  const runs = []
  const start = flags.findIndex((flag, index) => flag !== flags[(index + count - 1) % count])
  if (start < 0) return flags[0] === want ? [Array.from({ length: count + 1 }, (_, index) => index % count)] : []
  let run: number[] | null = null
  for (let step = 0; step < count; step++) {
    const index = (start + step) % count
    if (flags[index] === want) {
      if (!run) run = [index]
      run.push((index + 1) % count)
    } else if (run) {
      runs.push(run)
      run = null
    }
  }
  if (run) runs.push(run)
  return runs
}
function extrude(ring: Point[], z: number, height: number, projection: Projection, bevelWidth: number) {
  const count = ring.length
  const counter = signedArea(ring) > 0
  const [vx, vy] = towardViewer(projection)
  const { sinA, cosA } = cameraOf(projection)
  const normals = ring.map(([ax, ay], index) => {
    const [bx, by] = ring[(index + 1) % count]
    const dx = bx - ax
    const dy = by - ay
    const length = Math.hypot(dx, dy) || 1
    return counter ? [dy / length, -dx / length] : [-dy / length, dx / length]
  })
  const facing = normals.map(([nx, ny]) => nx * vx + ny * vy > 1e-9)
  const top = ring.map(([x, y]) => iso([x, y, z + height], projection))
  const bottom = ring.map(([x, y]) => iso([x, y, z], projection))
  const outline = []
  const crease = []
  for (const run of runsOf(facing, false)) outline.push(pathOf(run.map((index) => top[index])))
  for (const run of runsOf(facing, true)) {
    crease.push(pathOf(run.map((index) => top[index])))
    if (height > 0) outline.push(pathOf(run.map((index) => bottom[index])))
  }
  if (height > 0) {
    for (let index = 0; index < count; index++) {
      if (facing[(index + count - 1) % count] !== facing[index]) outline.push(pathOf([top[index], bottom[index]]))
    }
  }
  const fill = pathOf(convexHull([...top, ...bottom]), true)
  const buckets = Array.from({ length: SHADES }, (): string[] => [])
  if (height > 0) {
    const [lx, ly] = [-sinA, cosA]
    for (let index = 0; index < count; index++) {
      if (!facing[index]) continue
      const [nx, ny] = normals[index]
      const lit = (nx * lx + ny * ly + 1) / 2
      const shade = Math.min(SHADES - 1, Math.max(0, Math.floor(lit * SHADES)))
      const next = (index + 1) % count
      buckets[shade].push(pathOf(oriented([top[index], top[next], bottom[next], bottom[index]]), true))
    }
  }
  let bevel
  if (bevelWidth > 0) {
    const by = bevelWidth
    const inset = ring.map(([x, y], index) => {
      const [ax, ay] = normals[(index + count - 1) % count]
      const [bx, by2] = normals[index]
      const mx = ax + bx
      const my = ay + by2
      const length = Math.hypot(mx, my) || 1
      return [x - (mx / length) * by, y - (my / length) * by]
    })
    const insetTop = inset.map(([x, y]) => iso([x, y, z + height], projection))
    bevel = runsOf(facing, true)
      .map((run) =>
        pathOf([top[run[0]], ...run.slice(1, -1).map((index) => insetTop[index]), top[run[run.length - 1]]]),
      )
      .join('')
  }
  return {
    fill,
    outline: outline.join(''),
    crease: crease.join(''),
    top: pathOf(oriented(top), true),
    shades: buckets.map((paths) => paths.join('')),
    bevel,
  }
}

export function slabOf(plan: Plan, z: number, height: number, projection: Projection, steps = 8, bevel = 0) {
  return extrude(roundedPlan(plan, steps), z, height, projection, bevel)
}
function circleRing(cx: number, cy: number, radius: number, steps = 40): Point[] {
  return Array.from({ length: steps }, (_, step) => {
    const angle = (step / steps) * Math.PI * 2
    return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)]
  })
}
export function cylinder(
  cx: number,
  cy: number,
  radius: number,
  z: number,
  height: number,
  projection: Projection,
  steps = 32,
  bevel = 0,
) {
  return extrude(circleRing(cx, cy, radius, steps), z, height, projection, bevel)
}
export const insetPlan = ({ x, y, w, d, r }: Plan, by: number) => ({
  x: x + by,
  y: y + by,
  w: w - by * 2,
  d: d - by * 2,
  r: Math.max(0, r - by),
})
function onTop(points: Point[], z: number, projection: Projection, closed = false) {
  return pathOf(
    points.map(([x, y]) => iso([x, y, z], projection)),
    closed,
  )
}
export const planOutline = (plan: Plan, z: number, projection: Projection, steps = 8) =>
  onTop(roundedPlan(plan, steps), z, projection, true)
export const lineOnTop = (from: Point, to: Point, z: number, projection: Projection) =>
  onTop([from, to], z, projection)
const segment = (from: Point3, to: Point3, projection: Projection) =>
  pathOf([iso(from, projection), iso(to, projection)])
export const ring = (cx: number, cy: number, radius: number, z: number, projection: Projection, steps = 40) =>
  onTop(circleRing(cx, cy, radius, steps), z, projection, true)
export function corners({ x, y, w, d }: Plan, inset = 0): Point[] {
  return [
    [x + inset, y + inset],
    [x + w - inset, y + inset],
    [x + inset, y + d - inset],
    [x + w - inset, y + d - inset],
  ]
}
export function boxCorners({ x, y, w, d }: Plan, z0: number, z1: number) {
  const out: Point3[] = []
  for (const px of [x, x + w]) for (const py of [y, y + d]) for (const z of [z0, z1]) out.push([px, py, z])
  return out
}
export function knurl(
  cx: number,
  cy: number,
  radius: number,
  z0: number,
  z1: number,
  count: number,
  projection: Projection,
  inset = 0.4,
) {
  const [vx, vy] = towardViewer(projection)
  const lines = []
  for (let index = 0; index < count; index++) {
    const angle = (index / count) * Math.PI * 2
    const nx = Math.cos(angle)
    const ny = Math.sin(angle)
    if (nx * vx + ny * vy < 0.15) continue
    lines.push(
      segment(
        [cx + radius * nx, cy + radius * ny, z0 + inset],
        [cx + radius * nx, cy + radius * ny, z1 - inset],
        projection,
      ),
    )
  }
  return lines.join('')
}
export function topTicks(
  from: number,
  to: number,
  step: number,
  every: number,
  edge: number,
  z: number,
  lengths: Point,
  projection: Projection,
) {
  const minor: string[] = []
  const major: string[] = []
  const first = Math.ceil(from / step) * step
  for (let at = first, index = Math.round(first / step); at <= to + 1e-9; at += step, index++) {
    const big = index % every === 0
    const length = big ? lengths[1] : lengths[0]
    ;(big ? major : minor).push(lineOnTop([at, edge], [at, edge + length], z, projection))
  }
  return { minor: minor.join(''), major: major.join('') }
}
export function radialTicks(
  cx: number,
  cy: number,
  radius: number,
  count: number,
  every: number,
  z: number,
  lengths: Point,
  projection: Projection,
  from = 0,
  span = Math.PI * 2,
) {
  const minor: string[] = []
  const major: string[] = []
  const closed = Math.abs(span - Math.PI * 2) < 1e-9
  const steps = closed ? count : count + 1
  for (let index = 0; index < steps; index++) {
    const angle = from + (index / count) * span
    const big = index % every === 0
    const inner = radius - (big ? lengths[1] : lengths[0])
    const sx = Math.sin(angle)
    const sy = -Math.cos(angle)
    ;(big ? major : minor).push(
      lineOnTop([cx + sx * inner, cy + sy * inner], [cx + sx * radius, cy + sy * radius], z, projection),
    )
  }
  return { minor: minor.join(''), major: major.join('') }
}
export const haloOf = (plan: Plan, z: number, height: number, projection: Projection) =>
  slabOf(plan, z, height, projection).fill
export function fitProjection(
  points: Point3[],
  width: number,
  height: number,
  { pad = 24, headroom = 0, azimuth = AZIMUTH, elevation = ELEVATION } = {},
): Projection {
  const unit: Projection = { origin: [0, 0], scale: 1, azimuth, elevation }
  const flat = points.map((point) => iso(point, unit))
  const xs = flat.map(([x]) => x)
  const ys = flat.map(([, y]) => y)
  const left = Math.min(...xs)
  const right = Math.max(...xs)
  const up = Math.min(...ys)
  const down = Math.max(...ys)
  const scale = Math.min((width - pad * 2) / (right - left), (height - pad * 2 - headroom) / (down - up))
  return {
    origin: [
      width / 2 - ((left + right) / 2) * scale,
      headroom + (height - headroom) / 2 - ((up + down) / 2) * scale,
    ],
    scale,
    azimuth,
    elevation,
  }
}
const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
const attrs = (pairs: Record<string, string | undefined>) =>
  Object.entries(pairs)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => ` ${key}="${escape(String(value))}"`)
    .join('')
export function solidSvg(
  paths: ReturnType<typeof extrude>,
  { tone = 'hi', crease = 'faint', className }: SolidStyle = {},
) {
  const parts = []
  parts.push(`<path class="iso-fill" d="${paths.fill}"/>`)
  paths.shades.forEach((d, shade) => {
    if (d) parts.push(`<path class="iso-shade" data-shade="${shade}" d="${d}"/>`)
  })
  parts.push(`<path class="iso-top" d="${paths.top}"/>`)
  if (crease !== 'none' && paths.crease)
    parts.push(`<path class="iso-line iso-crease" data-tone="${crease}" d="${paths.crease}"/>`)
  if (crease !== 'none' && paths.bevel)
    parts.push(`<path class="iso-line iso-bevel" data-tone="${crease}" d="${paths.bevel}"/>`)
  parts.push(`<path class="iso-line iso-edge" data-tone="${tone}" d="${paths.outline}"/>`)
  return `<g${attrs({ class: className ? `iso-solid ${className}` : 'iso-solid' })}>${parts.join('')}</g>`
}
export function lineSvg(d: string, { tone = 'lo', className, free }: LineStyle = {}) {
  if (!d) return ''
  return `<path${attrs({
    class: className ? `iso-line ${className}` : 'iso-line',
    'data-tone': tone,
    'data-free': free ? '' : undefined,
    d,
  })}/>`
}
export function dotsSvg(points: Point[], { size = 0.5, tone = 'mid' }: DotStyle = {}) {
  const dots = points.map(([x, y]) => `<circle cx="${tenth(x)}" cy="${tenth(y)}" r="${size}"/>`).join('')
  return `<g class="iso-dots" data-tone="${tone}">${dots}</g>`
}
export function wireSvg(from: Point, to: Point, { tone, ends, size }: WireStyle) {
  const d = pathOf([from, to])
  const end = ([x, y]: Point) => `<circle class="iso-wire-end" cx="${tenth(x)}" cy="${tenth(y)}" r="${size}"/>`
  return `<g class="iso-wire" data-tone="${tone}">${lineSvg(d, { tone })}${ends === 'both' || ends === 'from' ? end(from) : ''}${ends === 'both' || ends === 'to' ? end(to) : ''}</g>`
}
export function figureSvg({ width, height, label, body, standalone, className }: Diagram) {
  const style = `<style>${ISO_CSS}</style>`
  return `<svg${attrs({
    xmlns: 'http://www.w3.org/2000/svg',
    class: `iso-svg iso ${className}`,
    'data-theme': standalone,
    viewBox: `0 0 ${width} ${height}`,
    role: 'img',
    'aria-label': label,
  })}>${style}${body}</svg>`
}
const ISO_CSS = `
.iso{
  --anatomy-page:#0b0b0b;--anatomy-card:#131313;--anatomy-text:#a3a3a3;--anatomy-strong:#e6e6e6;--anatomy-muted:#6e6e6e;
  --anatomy-paper:#131313;--anatomy-face:#1b1b1b;--anatomy-top:#1c1c1c;
  --anatomy-shade-0:#0f0f0f;--anatomy-shade-1:#121212;--anatomy-shade-2:#151515;--anatomy-shade-3:#181818;
  --anatomy-lit-top:#262626;--anatomy-lit-shade:#1d1d1d;
  --anatomy-hi:#d4d4d4;--anatomy-mid:#6a6a6a;--anatomy-lo:#3e3e3e;--anatomy-faint:#2a2a2a;--anatomy-lit:#ffffff;
  --anatomy-halo:#050505;--anatomy-halo-opacity:.9;--anatomy-dot:#e6e6e6;
  --anatomy-red:#ff6b6b;--anatomy-green:#6be0a0;--anatomy-blue:#6b9bff;
  --anatomy-weight:.6px;--anatomy-ease:cubic-bezier(.32,.72,0,1);
  --anatomy-mono:ui-monospace,"SF Mono",Menlo,Consolas,monospace;
  --anatomy-lift:inset 0 1px 0 0 #ffffff0a,inset 0 0 0 1px #ffffff06,0 0 0 1px #00000026,0 1px 1px -.5px #00000014,0 3px 3px -1.5px #00000014,0 6px 6px -3px #00000014,0 12px 12px -6px #00000014;
}
.iso[data-theme="light"]{
  --anatomy-page:#f2f2ef;--anatomy-card:#fbfbfa;--anatomy-text:#57575a;--anatomy-strong:#18181a;--anatomy-muted:#8c8c90;
  --anatomy-paper:#fbfbfa;--anatomy-face:#ffffff;--anatomy-top:#ffffff;
  --anatomy-shade-0:#dcdcd9;--anatomy-shade-1:#e5e5e2;--anatomy-shade-2:#ededea;--anatomy-shade-3:#f4f4f1;
  --anatomy-lit-top:#ffffff;--anatomy-lit-shade:#eeeeeb;
  --anatomy-hi:#26262a;--anatomy-mid:#8a8a8f;--anatomy-lo:#b4b4b8;--anatomy-faint:#d4d4d6;--anatomy-lit:#000000;
  --anatomy-halo:#8a8a80;--anatomy-halo-opacity:.32;--anatomy-dot:#3a3a3e;
  --anatomy-red:#e5484d;--anatomy-green:#30a46c;--anatomy-blue:#3e63dd;
  --anatomy-lift:inset 0 1px 0 0 #ffffff,0 0 0 1px #0000000f,0 1px 1px -.5px #0000000a,0 3px 3px -1.5px #0000000a,0 6px 6px -3px #0000000a,0 12px 12px -6px #0000000a;
}
.iso-svg{display:block;width:100%;height:auto;overflow:visible}
.iso-svg path,.iso-svg circle{vector-effect:non-scaling-stroke}
.iso-fill{fill:var(--anatomy-paper);stroke:none}
.iso-solid[data-lit]>.iso-fill{fill:var(--anatomy-face)}
.iso-shade,.iso-top{stroke:none}
.iso-shade[data-shade="0"]{fill:var(--anatomy-shade-0)}
.iso-shade[data-shade="1"]{fill:var(--anatomy-shade-1)}
.iso-shade[data-shade="2"]{fill:var(--anatomy-shade-2)}
.iso-shade[data-shade="3"]{fill:var(--anatomy-shade-3)}
.iso-top{fill:var(--anatomy-top)}
.iso-solid[data-lit]>.iso-top{fill:var(--anatomy-lit-top)}
.iso-solid[data-lit]>.iso-shade{fill:var(--anatomy-lit-shade)}
.iso-solid[data-seamless]>.iso-shade,.iso-solid[data-seamless]>.iso-top{stroke-width:.4;stroke-linejoin:round}
.iso-solid[data-seamless]>.iso-shade[data-shade="0"]{stroke:var(--anatomy-shade-0)}
.iso-solid[data-seamless]>.iso-shade[data-shade="1"]{stroke:var(--anatomy-shade-1)}
.iso-solid[data-seamless]>.iso-shade[data-shade="2"]{stroke:var(--anatomy-shade-2)}
.iso-solid[data-seamless]>.iso-shade[data-shade="3"]{stroke:var(--anatomy-shade-3)}
.iso-solid[data-seamless]>.iso-top{stroke:var(--anatomy-top)}
.iso-solid[data-seamless][data-lit]>.iso-top{stroke:var(--anatomy-lit-top)}
.iso-solid[data-seamless][data-lit]>.iso-shade{stroke:var(--anatomy-lit-shade)}
.iso-solid[data-lit]>.iso-edge{stroke:var(--anatomy-lit)}
.iso-halo{fill:var(--anatomy-halo);stroke:none;filter:blur(9px);opacity:var(--anatomy-halo-opacity);transform:translateY(3px)}
.iso-line{fill:none;stroke:var(--anatomy-lo);stroke-width:var(--anatomy-weight);stroke-linecap:round;stroke-linejoin:round}
.iso-line[data-tone="hi"]{stroke:var(--anatomy-hi)}
.iso-line[data-tone="mid"]{stroke:var(--anatomy-mid)}
.iso-line[data-tone="lo"]{stroke:var(--anatomy-lo)}
.iso-line[data-tone="faint"]{stroke:var(--anatomy-faint)}
.iso-line[data-tone="lit"]{stroke:var(--anatomy-lit)}
.iso-line[data-tone="red"]{stroke:var(--anatomy-red)}
.iso-line[data-tone="green"]{stroke:var(--anatomy-green)}
.iso-line[data-tone="blue"]{stroke:var(--anatomy-blue)}
.iso-line[data-dotted]{stroke-dasharray:.01 3.5;stroke-width:1}
.iso-line[data-dashed]{stroke-dasharray:3 3}
.iso-line[data-flow]{stroke-dasharray:2 6}
.iso-wire-end{fill:var(--anatomy-paper);stroke:var(--anatomy-lo);stroke-width:var(--anatomy-weight)}
.iso-wire[data-tone="hi"] .iso-wire-end{stroke:var(--anatomy-hi)}
.iso-wire[data-tone="mid"] .iso-wire-end{stroke:var(--anatomy-mid)}
.iso-wire[data-tone="faint"] .iso-wire-end{stroke:var(--anatomy-faint)}
.iso-wire[data-tone="lit"] .iso-wire-end{stroke:var(--anatomy-lit)}
.iso-dots circle{fill:var(--anatomy-dot);stroke:none;opacity:.32}
.iso-dots[data-tone="hi"] circle{opacity:.85}
.iso-dots[data-tone="mid"] circle{opacity:.45}
.iso-dots[data-tone="lo"] circle{opacity:.22}
.iso-dots[data-tone="faint"] circle{opacity:.12}
.iso-face-text{fill:var(--anatomy-mid);font-family:var(--anatomy-mono);letter-spacing:.04em}
.iso-face-text[data-tone="hi"]{fill:var(--anatomy-hi)}
.iso-face-text[data-tone="lo"]{fill:var(--anatomy-lo)}
.iso-face-text[data-tone="faint"]{fill:var(--anatomy-faint)}
.tb-body{fill:var(--anatomy-shade-2);stroke:none}
.tb-shine{fill:var(--anatomy-top);stroke:none}
.tb-shade{fill:var(--anatomy-shade-0);stroke:none}
.tb-ring{fill:none;stroke:var(--anatomy-lo);stroke-width:.45;stroke-linecap:butt;stroke-linejoin:round}
.tb-ring[data-tone="mid"]{stroke:var(--anatomy-mid)}
.tb-ring[data-tone="faint"]{stroke:var(--anatomy-faint)}
.tb-ring[data-tone="hi"]{stroke:var(--anatomy-hi)}
@keyframes iso-flow{to{stroke-dashoffset:-32}}
@keyframes iso-pulse{0%,100%{opacity:.18}12%{opacity:1}40%{opacity:.18}}
.iso-line[data-flow]{animation:iso-flow 1600ms linear infinite}
.iso-dots circle[data-pulse]{animation:iso-pulse 1600ms steps(1,end) infinite;animation-delay:var(--pulse-at,0ms)}
.iso-figure{margin:32px 0 36px}
.iso-plate{position:relative;padding:52px 24px;border-radius:0;background:var(--anatomy-card);box-shadow:0 0 0 1px var(--anatomy-mid);--anatomy-paper:var(--anatomy-card)}
.iso-plate-corners{position:absolute;inset:18px 20px;pointer-events:none}
.iso-plate-corner{position:absolute;color:var(--anatomy-muted);font-family:var(--anatomy-mono);font-size:10.5px;line-height:1;letter-spacing:.04em;white-space:nowrap}
.iso-plate-corner[data-corner="fig"]{top:0;left:0;color:var(--anatomy-text)}
.iso-plate-corner[data-corner="title"]{top:0;right:0;text-transform:uppercase;letter-spacing:.1em}
.iso-plate-corner[data-corner="hint"]{bottom:0;left:0;text-transform:uppercase;letter-spacing:.1em}
.iso-plate-corner[data-corner="readout"]{right:0;bottom:0;color:var(--anatomy-text);font-variant-numeric:tabular-nums}
.iso-plate .iso-svg{margin:0 auto}
.iso-legend{display:grid;gap:8px;margin-top:12px;color:var(--anatomy-muted);font-size:13px;line-height:1.55}
.iso-keys{display:flex;flex-wrap:wrap;gap:6px 18px}
.iso-key{display:inline-flex;align-items:center;gap:7px}
.iso-swatch{width:16px;height:10px;flex:none;overflow:visible}
.iso-swatch path{fill:none;stroke:var(--anatomy-hi);stroke-width:1;vector-effect:non-scaling-stroke;stroke-linejoin:round;stroke-linecap:round}
.iso-swatch[data-mark="raised"] path,.iso-swatch[data-mark="flat"] path{stroke:var(--anatomy-mid)}
.iso-swatch[data-mark="lit"] path{stroke:var(--anatomy-lit)}
.iso-swatch[data-mark="dim"] path{stroke:var(--anatomy-lo)}
.iso-swatch[data-mark="dotted"] path{stroke-dasharray:.01 3;stroke-width:1.4}
.iso-swatch[data-mark="dashed"] path{stroke-dasharray:3 2.5}
.iso-swatch[data-mark="red"] path{stroke:var(--anatomy-red)}
.iso-swatch[data-mark="green"] path{stroke:var(--anatomy-green)}
.iso-swatch[data-mark="blue"] path{stroke:var(--anatomy-blue)}
.iso-swatch-crease{stroke:var(--anatomy-lo)!important}
@media (max-width:560px){.iso-plate{padding:48px 12px 70px}.iso-plate-corner[data-corner="hint"]{bottom:18px}}
@media (prefers-reduced-motion:reduce){.iso-line[data-flow],.iso-dots circle[data-pulse]{animation:none}}
`
