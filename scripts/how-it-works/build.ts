/**
 * BetterTile inspection bench — isometric explainer for the screenshot CNN.
 * Object: a tile sorter with a shared board reference and a recheck dial.
 */
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import * as k from './iso-kit'

const HERE = dirname(fileURLToPath(import.meta.url))
const OUT = join(HERE, '../../public/how-it-works')
const theme = process.argv.includes('--light') ? 'light' : 'dark'

const WIDTH = 720
const HEIGHT = 460

const PLATE = { x: -150, y: -78, w: 300, d: 156, r: 9 }
const PLATE_H = 12
const FOOT_H = 5

const STAGE = { x: -128, y: -58, w: 104, d: 104, r: 3 }
const STAGE_Z = 2
const WELL = 11.5

const RAIL_Y = [-62, 48]
const RAIL_X0 = -130
const RAIL_X1 = 118

const GANTRY = { x: -14, y: -66, w: 28, d: 132, r: 2 }
const HEAD = { x: -10, y: -10, w: 20, d: 20, r: 2.5 }

const STACK_X = 58
const STACK_Y = -18
const FILTERS = [
  { z: 18, r: 18, kernel: 5 },
  { z: 36, r: 15, kernel: 3 },
  { z: 52, r: 12, kernel: 3 },
  { z: 66, r: 12, kernel: 3 },
]

const CONTEXT = { x: 76, y: 0, w: 46, d: 46, r: 2 }
const DIAL = [118, -38]
const DIAL_R = 16
const DIAL_Z = 66

const BINS = 13
const BIN_W = 10
const BIN_START = -70

const P = k.fitProjection(
  [
    ...k.boxCorners(PLATE, -PLATE_H - FOOT_H, 0),
    [DIAL[0] + DIAL_R, DIAL[1], DIAL_Z + 14],
    [STACK_X, STACK_Y, 90],
    [RAIL_X1, RAIL_Y[1], 40],
  ],
  WIDTH,
  HEIGHT,
  { pad: 28, azimuth: 40 },
)

const at = (point: k.Point3) => k.iso(point, P)
const { solidSvg: solid, lineSvg: line, dotsSvg: dots } = k
const byDepth = (points: k.Point[]) =>
  [...points].sort((a, b) => k.depthOf([a[0], a[1], 0], P) - k.depthOf([b[0], b[1], 0], P))

function plate() {
  const out = [`<path class="iso-halo" d="${k.haloOf(PLATE, -PLATE_H - FOOT_H, PLATE_H, P)}"/>`]
  for (const [x, y] of byDepth(k.corners(PLATE, 22))) {
    out.push(solid(k.cylinder(x, y, 7, -PLATE_H - FOOT_H, 1.6, P, 28), { tone: 'lo' }))
    out.push(solid(k.cylinder(x, y, 5.4, -PLATE_H - FOOT_H + 1.6, FOOT_H - 1.6, P, 28), { tone: 'mid' }))
  }
  out.push(solid(k.slabOf(PLATE, -PLATE_H, PLATE_H, P, 8, 1.6), { tone: 'mid' }))
  out.push(line(k.planOutline(k.insetPlan(PLATE, 5), 0, P), { tone: 'lo' }))
  const screws = k.corners(PLATE, 10)
  out.push(line(screws.map(([x, y]) => k.ring(x, y, 2.2, 0, P, 16)).join(''), { tone: 'lo' }))
  out.push(
    dots(
      screws.map(([x, y]) => at([x, y, 0])),
      { size: 0.5 },
    ),
  )

  const strip = { x: -132, y: PLATE.y + PLATE.d - 14, w: 164, d: 7, r: 1 }
  out.push(solid(k.slabOf(strip, 0, 0.6, P, 3), { tone: 'lo', crease: 'none' }))
  const ticks = k.topTicks(strip.x + 4, strip.x + strip.w - 4, 4, 5, strip.y + 0.8, 0.6, [2, 3.6], P)
  out.push(line(ticks.minor, { tone: 'lo' }), line(ticks.major, { tone: 'mid' }))

  const label = { x: 52, y: PLATE.y + PLATE.d - 16, w: 78, d: 11, r: 1.5 }
  out.push(solid(k.slabOf(label, 0, 0.8, P, 4), { tone: 'lo', crease: 'none' }))
  out.push(line(k.planOutline(k.insetPlan(label, 1.5), 0.8, P), { tone: 'faint' }))
  out.push(
    line(k.lineOnTop([label.x + 4, label.y + 3.5], [label.x + 48, label.y + 3.5], 0.8, P), {
      tone: 'lo',
      free: true,
    }),
  )
  out.push(
    line(k.lineOnTop([label.x + 4, label.y + 6], [label.x + 36, label.y + 6], 0.8, P), {
      tone: 'lo',
      free: true,
    }),
  )
  out.push(
    line(k.lineOnTop([label.x + 4, label.y + 8.5], [label.x + 28, label.y + 8.5], 0.8, P), {
      tone: 'lo',
      free: true,
    }),
  )
  out.push(
    dots([at([label.x + 4, label.y + 5.5, 0.8]), at([label.x + label.w - 4, label.y + 5.5, 0.8])], { size: 0.4 }),
  )
  return out.join('')
}

function boardStage() {
  const out = []
  out.push(solid(k.slabOf(STAGE, 0, STAGE_Z, P, 5, 0.6), { tone: 'mid' }))
  out.push(solid(k.slabOf(k.insetPlan(STAGE, 2), STAGE_Z, 1.2, P, 4, 0.4), { tone: 'lo', crease: 'none' }))
  // 8×8 shallow wells
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const x = STAGE.x + 5 + col * WELL
      const y = STAGE.y + 5 + row * WELL
      const dark = (row + col) % 2 === 1
      out.push(
        solid(
          k.slabOf({ x, y, w: WELL - 1.2, d: WELL - 1.2, r: 0.6 }, STAGE_Z + 1.2, dark ? 1.4 : 0.7, P, 2, 0.2),
          {
            tone: dark ? 'lo' : 'hi',
            crease: 'none',
            className: dark ? 'dark-cell' : undefined,
          },
        ),
      )
    }
  }
  // Glass frame
  const frame = k.insetPlan(STAGE, -2)
  out.push(solid(k.slabOf({ ...frame, d: 4 }, STAGE_Z + 1.2, 6, P, 3, 0.4), { tone: 'mid' }))
  out.push(
    solid(
      k.slabOf({ x: frame.x, y: frame.y + frame.d - 4, w: frame.w, d: 4, r: 1 }, STAGE_Z + 1.2, 6, P, 3, 0.4),
      { tone: 'mid' },
    ),
  )
  out.push(
    solid(k.slabOf({ x: frame.x, y: frame.y + 4, w: 4, d: frame.d - 8, r: 1 }, STAGE_Z + 1.2, 6, P, 3, 0.4), {
      tone: 'mid',
    }),
  )
  out.push(
    solid(
      k.slabOf(
        { x: frame.x + frame.w - 4, y: frame.y + 4, w: 4, d: frame.d - 8, r: 1 },
        STAGE_Z + 1.2,
        6,
        P,
        3,
        0.4,
      ),
      { tone: 'mid' },
    ),
  )
  out.push(
    dots(
      [
        at([STAGE.x + 3, STAGE.y + 3, STAGE_Z + 7]),
        at([STAGE.x + STAGE.w - 3, STAGE.y + 3, STAGE_Z + 7]),
        at([STAGE.x + 3, STAGE.y + STAGE.d - 3, STAGE_Z + 7]),
        at([STAGE.x + STAGE.w - 3, STAGE.y + STAGE.d - 3, STAGE_Z + 7]),
      ],
      { size: 0.45 },
    ),
  )
  return out.join('')
}

function rails() {
  const out = []
  for (const y of RAIL_Y) {
    out.push(
      solid(k.slabOf({ x: RAIL_X0, y, w: RAIL_X1 - RAIL_X0, d: 5, r: 1 }, 0, 4, P, 3, 0.4), { tone: 'mid' }),
    )
    out.push(
      dots(
        [RAIL_X0 + 8, RAIL_X1 - 8].map((x) => at([x, y + 2.5, 4])),
        { size: 0.4 },
      ),
    )
  }
  for (const x of [RAIL_X0 - 5, RAIL_X1]) {
    out.push(
      solid(k.slabOf({ x, y: RAIL_Y[0] - 3, w: 5, d: RAIL_Y[1] - RAIL_Y[0] + 11, r: 1.2 }, 0, 8, P, 3, 0.5), {
        tone: 'mid',
      }),
    )
    out.push(dots([at([x + 2.5, RAIL_Y[0] + 4, 8]), at([x + 2.5, RAIL_Y[1] + 2, 8])], { size: 0.45 }))
  }
  return out.join('')
}

function gantryStatic() {
  // Posts that hold the filter tower beside the stage
  const out = []
  for (const [dx, dy] of [
    [-16, -16],
    [16, -16],
    [-16, 16],
    [16, 16],
  ]) {
    out.push(solid(k.cylinder(STACK_X + dx, STACK_Y + dy, 2.4, 0, 16, P, 20), { tone: 'mid', crease: 'none' }))
  }
  return out.join('')
}

function filterStack() {
  const out = []
  for (const [dx, dy] of [
    [-16, -16],
    [16, -16],
    [-16, 16],
    [16, 16],
  ]) {
    out.push(solid(k.cylinder(STACK_X + dx, STACK_Y + dy, 2.2, 16, 58, P, 20), { tone: 'mid', crease: 'none' }))
    out.push(solid(k.cylinder(STACK_X + dx, STACK_Y + dy, 3, 74, 2, P, 20), { tone: 'mid' }))
  }
  FILTERS.forEach((filter, index) => {
    const plan = { x: STACK_X - filter.r, y: STACK_Y - filter.r, w: filter.r * 2, d: filter.r * 2, r: 2 }
    out.push(solid(k.slabOf(plan, filter.z, 3.2, P, 6, 0.5), { tone: index === 0 ? 'hi' : 'mid' }))
    out.push(line(k.planOutline(k.insetPlan(plan, 2.2), filter.z + 3.2, P), { tone: 'faint' }))
    out.push(etchGrid(STACK_X, STACK_Y, filter.z + 3.2, filter.r - 3, filter.kernel))
    out.push(
      dots([at([STACK_X + filter.r - 3, STACK_Y + filter.r - 3, filter.z + 3.2])], { size: 0.35, tone: 'lo' }),
    )
  })
  // Lit subject: top aperture
  out.push(solid(k.cylinder(STACK_X, STACK_Y, 5, 78, 4, P, 28), { tone: 'lit' }))
  out.push(dots([at([STACK_X, STACK_Y, 82])], { size: 0.55, tone: 'lit' }))
  return out.join('')
}

function etchGrid(x: number, y: number, z: number, radius: number, cells: number) {
  const lines = []
  for (let i = 0; i <= cells; i++) {
    const offset = radius * ((2 * i) / cells - 1)
    lines.push(k.lineOnTop([x - radius, y + offset], [x + radius, y + offset], z, P))
    lines.push(k.lineOnTop([x + offset, y - radius], [x + offset, y + radius], z, P))
  }
  return line(lines.join(''), { tone: 'mid' })
}

function boardContext() {
  const x = CONTEXT.x + CONTEXT.w / 2,
    y = CONTEXT.y + CONTEXT.d / 2
  return [
    solid(k.slabOf(CONTEXT, 0, 6, P, 5, 0.5), { tone: 'hi' }),
    solid(k.slabOf(k.insetPlan(CONTEXT, 2), 6, 1, P, 4), { tone: 'mid' }),
    etchGrid(x, y, 7, 18, 8),
    line(k.planOutline(k.insetPlan(CONTEXT, 3), 7, P), { tone: 'red' }),
  ].join('')
}

function dial() {
  const out = []
  const base = { x: DIAL[0] - 14, y: DIAL[1] - 14, w: 28, d: 28, r: 3 }
  out.push(solid(k.slabOf(base, 0, 10, P, 5, 0.6), { tone: 'mid' }))
  out.push(solid(k.cylinder(DIAL[0], DIAL[1], 4, 10, DIAL_Z - 10, P, 24), { tone: 'mid', crease: 'none' }))
  out.push(solid(k.cylinder(DIAL[0], DIAL[1], DIAL_R, DIAL_Z, 8, P, 40), { tone: 'hi' }))
  out.push(line(k.ring(DIAL[0], DIAL[1], DIAL_R - 2, DIAL_Z + 8, P, 36), { tone: 'lo' }))
  const ticks = k.radialTicks(DIAL[0], DIAL[1], DIAL_R - 2.5, 36, 3, DIAL_Z + 8, [2, 3.5], P)
  out.push(line(ticks.minor, { tone: 'lo' }), line(ticks.major, { tone: 'mid' }))
  out.push(dots([at([DIAL[0], DIAL[1], DIAL_Z + 8])], { size: 0.55, tone: 'lit' }))
  return out.join('')
}

function drawers() {
  const out = []
  const shelf = { x: BIN_START - 4, y: 56, w: BINS * (BIN_W + 1.5) + 6, d: 22, r: 2 }
  out.push(solid(k.slabOf(shelf, 0, 4, P, 4, 0.5), { tone: 'mid' }))
  out.push(solid(k.slabOf(k.insetPlan(shelf, 1.5), 4, 10, P, 3, 0.4), { tone: 'lo', crease: 'none' }))
  for (let i = 0; i < BINS; i++) {
    const x = BIN_START + i * (BIN_W + 1.5)
    out.push(
      solid(k.slabOf({ x, y: 58, w: BIN_W, d: 16, r: 1 }, 4.5, 7, P, 3, 0.3), { tone: i === 0 ? 'hi' : 'mid' }),
    )
    out.push(dots([at([x + BIN_W / 2, 72, 11.5])], { size: 0.4, tone: 'lo' }))
  }
  return out.join('')
}

function gantryBody() {
  const out = []
  out.push(solid(k.slabOf(GANTRY, 8, 6, P, 4, 0.5), { tone: 'mid' }))
  out.push(
    dots(
      [-8, 8].flatMap((x) => [at([x, GANTRY.y + 4, 14]), at([x, GANTRY.y + GANTRY.d - 4, 14])]),
      { size: 0.4 },
    ),
  )
  // Bushings on rails
  for (const y of RAIL_Y) {
    out.push(solid(k.slabOf({ x: -12, y: y - 1, w: 24, d: 7, r: 1.5 }, 4, 5, P, 3, 0.3), { tone: 'mid' }))
  }
  out.push(solid(k.slabOf(HEAD, 14, 10, P, 4, 0.5), { tone: 'lit' }))
  out.push(solid(k.cylinder(0, 0, 5, 24, 6, P, 28), { tone: 'lit' }))
  out.push(solid(k.cylinder(0, 0, 3.2, 30, 4, P, 24), { tone: 'hi' }))
  out.push(dots([at([0, 0, 34])], { size: 0.5, tone: 'lit' }))
  // Knurled focus ring
  out.push(line(k.knurl(0, 0, 5, 24, 30, 24, P), { tone: 'lo' }))
  for (const [i, tone] of ['red', 'green', 'blue'].entries()) {
    const [cx, cy] = at([7, 4 - i * 4, 24])
    out.push(`<circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="1.7" fill="var(--anatomy-${tone})"/>`)
  }
  return out.join('')
}

const needleAt = (turn: number) => {
  const a = -Math.PI / 2 + turn * Math.PI * 2
  const x1 = DIAL[0] + Math.cos(a) * 2
  const y1 = DIAL[1] + Math.sin(a) * 2
  const x2 = DIAL[0] + Math.cos(a) * (DIAL_R - 4)
  const y2 = DIAL[1] + Math.sin(a) * (DIAL_R - 4)
  return k.lineOnTop([x1, y1], [x2, y2], DIAL_Z + 8, P)
}

function callout(
  label: string,
  text: k.Point,
  start: k.Point,
  target: k.Point3,
  anchor: 'start' | 'middle' | 'end' = 'start',
) {
  return [
    k.wireSvg(start, at(target), { tone: 'mid', ends: 'to', size: 2.3 }),
    `<text x="${text[0]}" y="${text[1]}" text-anchor="${anchor}">${label}</text>`,
  ].join('')
}

const diagram = [
  `<style>
    .bench { --anatomy-weight: .8px }
    .dark-cell > .iso-top { fill: ${theme === 'light' ? '#dfdfdb' : '#383836'} }
    .bench text { fill: var(--anatomy-strong); font: 500 20px system-ui, sans-serif }
    .bench .iso-wire .iso-line, .bench .iso-wire-end { stroke: var(--anatomy-text); stroke-width: 1 }
    .bench .needle { stroke-width: 1.8 }
    @media (max-width: 480px) { .bench text { font-size: 26px } }
    @media (max-width: 320px) { .bench text { font-size: 29px } }
  </style>`,
  plate(),
  boardStage(),
  rails(),
  gantryStatic(),
  gantryBody(),
  drawers(),
  dial(),
  line(needleAt(0.08), { tone: 'red', className: 'needle' }),
  filterStack(),
  boardContext(),
  callout('64 tiles', [48, 58], [159, 51], [-94, -13, 5]),
  callout('4 convolutions', [466, 43], [468, 54], [STACK_X, STACK_Y, 82], 'middle'),
  callout('Recheck', [682, 100], [633, 110], [DIAL[0] + 6, DIAL[1] - 9, DIAL_Z + 8], 'end'),
  callout('13 labels', [48, 327], [167, 296], [-20, 69, 12]),
  callout('Board context', [686, 414], [560, 384], [CONTEXT.x + 32, CONTEXT.y + 20, 7], 'end'),
].join('')

const svg = k.figureSvg({
  width: WIDTH,
  height: HEIGHT,
  label:
    'BetterTile reads 64 tiles through four convolutions, combines them with board context, scores 13 labels and rechecks uncertain tiles.',
  standalone: theme,
  className: 'bench',
  body: diagram,
})
writeFileSync(join(OUT, theme === 'light' ? 'bench-light.svg' : 'bench.svg'), svg)
console.log('wrote', theme, 'bench')
