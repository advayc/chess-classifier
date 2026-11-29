/**
 * BetterTile inspection bench — isometric explainer for the screenshot CNN.
 * Object: a tile sorter with board stage, gantry, filter stack, and label drawers.
 */
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as k from "./iso-kit.mjs";
import { kitScript } from "./inline-kit.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, "../../public/how-it-works");
const theme = process.argv.includes("--light") ? "light" : "dark";

const WIDTH = 720;
const HEIGHT = 460;

const PLATE = { x: -150, y: -78, w: 300, d: 156, r: 9 };
const PLATE_H = 12;
const FOOT_H = 5;

const STAGE = { x: -128, y: -58, w: 104, d: 104, r: 3 };
const STAGE_Z = 2;
const WELL = 11.5;

const RAIL_Y = [-62, 48];
const RAIL_X0 = -130;
const RAIL_X1 = 118;

const GANTRY = { x: -14, y: -66, w: 28, d: 132, r: 2 };
const HEAD = { x: -10, y: -10, w: 20, d: 20, r: 2.5 };

const STACK_X = 58;
const STACK_Y = -18;
const FILTERS = [
  { z: 18, r: 18, label: "5×5" },
  { z: 36, r: 15, label: "3×3" },
  { z: 52, r: 12, label: "3×3" },
  { z: 66, r: 9, label: "3×3" },
];

const DIAL = [118, 8];
const DIAL_R = 16;
const DIAL_Z = 78;

const BINS = 13;
const BIN_W = 10;
const BIN_START = -70;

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
);

const at = (point) => k.iso(point, P);
const S = (paths, style) => k.solidSvg(paths, style);
const L = (d, style) => k.lineSvg(d, style);
const D = (points, style) => k.dotsSvg(points, style);
const byDepth = (points) =>
  [...points].sort((a, b) => k.depthOf([a[0], a[1], 0], P) - k.depthOf([b[0], b[1], 0], P));

function plate() {
  const out = [`<path class="iso-halo" d="${k.haloOf(PLATE, -PLATE_H - FOOT_H, PLATE_H, P)}"/>`];
  for (const [x, y] of byDepth(k.corners(PLATE, 22))) {
    out.push(S(k.cylinder(x, y, 7, -PLATE_H - FOOT_H, 1.6, P, 28), { tone: "lo" }));
    out.push(S(k.cylinder(x, y, 5.4, -PLATE_H - FOOT_H + 1.6, FOOT_H - 1.6, P, 28), { tone: "mid" }));
  }
  out.push(S(k.slabOf(PLATE, -PLATE_H, PLATE_H, P, 8, 1.6), { tone: "mid" }));
  out.push(L(k.planOutline(k.insetPlan(PLATE, 5), 0, P), { tone: "lo" }));
  const screws = k.corners(PLATE, 10);
  out.push(L(screws.map(([x, y]) => k.ring(x, y, 2.2, 0, P, 16)).join(""), { tone: "lo" }));
  out.push(D(screws.map(([x, y]) => at([x, y, 0])), { size: 0.5 }));

  const strip = { x: -132, y: PLATE.y + PLATE.d - 14, w: 164, d: 7, r: 1 };
  out.push(S(k.slabOf(strip, 0, 0.6, P, 3), { tone: "lo", crease: "none" }));
  const ticks = k.topTicks(strip.x + 4, strip.x + strip.w - 4, 4, 5, strip.y + 0.8, 0.6, [2, 3.6], P);
  out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));

  const label = { x: 52, y: PLATE.y + PLATE.d - 16, w: 78, d: 11, r: 1.5 };
  out.push(S(k.slabOf(label, 0, 0.8, P, 4), { tone: "lo", crease: "none" }));
  out.push(L(k.planOutline(k.insetPlan(label, 1.5), 0.8, P), { tone: "faint" }));
  out.push(L(k.lineOnTop([label.x + 4, label.y + 3.5], [label.x + 48, label.y + 3.5], 0.8, P), { tone: "lo", free: true }));
  out.push(L(k.lineOnTop([label.x + 4, label.y + 6], [label.x + 36, label.y + 6], 0.8, P), { tone: "lo", free: true }));
  out.push(L(k.lineOnTop([label.x + 4, label.y + 8.5], [label.x + 28, label.y + 8.5], 0.8, P), { tone: "lo", free: true }));
  out.push(D([at([label.x + 4, label.y + 5.5, 0.8]), at([label.x + label.w - 4, label.y + 5.5, 0.8])], { size: 0.4 }));
  return out.join("");
}

function boardStage() {
  const out = [];
  out.push(S(k.slabOf(STAGE, 0, STAGE_Z, P, 5, 0.6), { tone: "mid" }));
  out.push(S(k.slabOf(k.insetPlan(STAGE, 2), STAGE_Z, 1.2, P, 4, 0.4), { tone: "lo", crease: "none" }));
  // 8×8 shallow wells
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const x = STAGE.x + 5 + col * WELL;
      const y = STAGE.y + 5 + row * WELL;
      const dark = (row + col) % 2 === 1;
      out.push(
        S(k.slabOf({ x, y, w: WELL - 1.2, d: WELL - 1.2, r: 0.6 }, STAGE_Z + 1.2, dark ? 1.4 : 0.7, P, 2, 0.2), {
          tone: dark ? "lo" : "hi",
          crease: "none",
        }),
      );
    }
  }
  // Glass frame
  const frame = k.insetPlan(STAGE, -2);
  out.push(S(k.slabOf({ ...frame, d: 4 }, STAGE_Z + 1.2, 6, P, 3, 0.4), { tone: "mid" }));
  out.push(S(k.slabOf({ x: frame.x, y: frame.y + frame.d - 4, w: frame.w, d: 4, r: 1 }, STAGE_Z + 1.2, 6, P, 3, 0.4), { tone: "mid" }));
  out.push(S(k.slabOf({ x: frame.x, y: frame.y + 4, w: 4, d: frame.d - 8, r: 1 }, STAGE_Z + 1.2, 6, P, 3, 0.4), { tone: "mid" }));
  out.push(S(k.slabOf({ x: frame.x + frame.w - 4, y: frame.y + 4, w: 4, d: frame.d - 8, r: 1 }, STAGE_Z + 1.2, 6, P, 3, 0.4), { tone: "mid" }));
  out.push(D([
    at([STAGE.x + 3, STAGE.y + 3, STAGE_Z + 7]),
    at([STAGE.x + STAGE.w - 3, STAGE.y + 3, STAGE_Z + 7]),
    at([STAGE.x + 3, STAGE.y + STAGE.d - 3, STAGE_Z + 7]),
    at([STAGE.x + STAGE.w - 3, STAGE.y + STAGE.d - 3, STAGE_Z + 7]),
  ], { size: 0.45 }));
  return out.join("");
}

function rails() {
  const out = [];
  for (const y of RAIL_Y) {
    out.push(S(k.slabOf({ x: RAIL_X0, y, w: RAIL_X1 - RAIL_X0, d: 5, r: 1 }, 0, 4, P, 3, 0.4), { tone: "mid" }));
    out.push(D([RAIL_X0 + 8, RAIL_X1 - 8].map((x) => at([x, y + 2.5, 4])), { size: 0.4 }));
  }
  for (const x of [RAIL_X0 - 5, RAIL_X1]) {
    out.push(S(k.slabOf({ x, y: RAIL_Y[0] - 3, w: 5, d: RAIL_Y[1] - RAIL_Y[0] + 11, r: 1.2 }, 0, 8, P, 3, 0.5), { tone: "mid" }));
    out.push(D([at([x + 2.5, RAIL_Y[0] + 4, 8]), at([x + 2.5, RAIL_Y[1] + 2, 8])], { size: 0.45 }));
  }
  return out.join("");
}

function gantryStatic() {
  // Posts that hold the filter tower beside the stage
  const out = [];
  for (const [dx, dy] of [[-16, -16], [16, -16], [-16, 16], [16, 16]]) {
    out.push(S(k.cylinder(STACK_X + dx, STACK_Y + dy, 2.4, 0, 16, P, 20), { tone: "mid", crease: "none" }));
  }
  return out.join("");
}

function filterStack() {
  const out = [];
  for (const [dx, dy] of [[-16, -16], [16, -16], [-16, 16], [16, 16]]) {
    out.push(S(k.cylinder(STACK_X + dx, STACK_Y + dy, 2.2, 16, 58, P, 20), { tone: "mid", crease: "none" }));
    out.push(S(k.cylinder(STACK_X + dx, STACK_Y + dy, 3, 74, 2, P, 20), { tone: "mid" }));
  }
  FILTERS.forEach((filter, index) => {
    const plan = { x: STACK_X - filter.r, y: STACK_Y - filter.r, w: filter.r * 2, d: filter.r * 2, r: 2 };
    out.push(S(k.slabOf(plan, filter.z, 3.2, P, 6, 0.5), { tone: index === 0 ? "hi" : "mid" }));
    out.push(L(k.planOutline(k.insetPlan(plan, 2.2), filter.z + 3.2, P), { tone: "faint" }));
    // Etch lines on the glass
    const inset = filter.r * 0.45;
    out.push(L(k.lineOnTop([STACK_X - inset, STACK_Y], [STACK_X + inset, STACK_Y], filter.z + 3.2, P), { tone: "lo", free: true }));
    out.push(L(k.lineOnTop([STACK_X, STACK_Y - inset], [STACK_X, STACK_Y + inset], filter.z + 3.2, P), { tone: "lo", free: true }));
    out.push(D([at([STACK_X + filter.r - 3, STACK_Y + filter.r - 3, filter.z + 3.2])], { size: 0.35, tone: "lo" }));
  });
  // Lit subject: top aperture
  out.push(S(k.cylinder(STACK_X, STACK_Y, 5, 78, 4, P, 28), { tone: "lit" }));
  out.push(D([at([STACK_X, STACK_Y, 82])], { size: 0.55, tone: "lit" }));
  return out.join("");
}

function dial() {
  const out = [];
  const base = { x: DIAL[0] - 14, y: DIAL[1] - 14, w: 28, d: 28, r: 3 };
  out.push(S(k.slabOf(base, 0, 10, P, 5, 0.6), { tone: "mid" }));
  out.push(S(k.cylinder(DIAL[0], DIAL[1], 4, 10, DIAL_Z - 10, P, 24), { tone: "mid", crease: "none" }));
  out.push(S(k.cylinder(DIAL[0], DIAL[1], DIAL_R, DIAL_Z, 8, P, 40), { tone: "hi" }));
  out.push(L(k.ring(DIAL[0], DIAL[1], DIAL_R - 2, DIAL_Z + 8, P, 36), { tone: "lo" }));
  const ticks = k.radialTicks(DIAL[0], DIAL[1], DIAL_R - 2.5, DIAL_Z + 8, 12, 5, [2, 3.5], P);
  out.push(L(ticks.minor, { tone: "lo" }), L(ticks.major, { tone: "mid" }));
  out.push(D([at([DIAL[0], DIAL[1], DIAL_Z + 8])], { size: 0.55, tone: "lit" }));
  return out.join("");
}

function drawers() {
  const out = [];
  const shelf = { x: BIN_START - 4, y: 56, w: BINS * (BIN_W + 1.5) + 6, d: 22, r: 2 };
  out.push(S(k.slabOf(shelf, 0, 4, P, 4, 0.5), { tone: "mid" }));
  out.push(S(k.slabOf(k.insetPlan(shelf, 1.5), 4, 10, P, 3, 0.4), { tone: "lo", crease: "none" }));
  for (let i = 0; i < BINS; i++) {
    const x = BIN_START + i * (BIN_W + 1.5);
    out.push(S(k.slabOf({ x, y: 58, w: BIN_W, d: 16, r: 1 }, 4.5, 7, P, 3, 0.3), { tone: i === 0 ? "hi" : "mid" }));
    out.push(D([at([x + BIN_W / 2, 72, 11.5])], { size: 0.4, tone: "lo" }));
  }
  return out.join("");
}

function gantryBody() {
  const out = [];
  out.push(S(k.slabOf(GANTRY, 8, 6, P, 4, 0.5), { tone: "mid" }));
  out.push(D([-8, 8].flatMap((x) => [at([x, GANTRY.y + 4, 14]), at([x, GANTRY.y + GANTRY.d - 4, 14])]), { size: 0.4 }));
  // Bushings on rails
  for (const y of RAIL_Y) {
    out.push(S(k.slabOf({ x: -12, y: y - 1, w: 24, d: 7, r: 1.5 }, 4, 5, P, 3, 0.3), { tone: "mid" }));
  }
  out.push(S(k.slabOf(HEAD, 14, 10, P, 4, 0.5), { tone: "lit" }));
  out.push(S(k.cylinder(0, 0, 5, 24, 6, P, 28), { tone: "lit" }));
  out.push(S(k.cylinder(0, 0, 3.2, 30, 4, P, 24), { tone: "hi" }));
  out.push(D([at([0, 0, 34])], { size: 0.5, tone: "lit" }));
  // Knurled focus ring
  out.push(L(k.knurl(0, 0, 5, 24, 30, 24, P), { tone: "lo" }));
  return out.join("");
}

const needleAt = (turn) => {
  const a = -Math.PI / 2 + turn * Math.PI * 2;
  const x1 = DIAL[0] + Math.cos(a) * 2;
  const y1 = DIAL[1] + Math.sin(a) * 2;
  const x2 = DIAL[0] + Math.cos(a) * (DIAL_R - 4);
  const y2 = DIAL[1] + Math.sin(a) * (DIAL_R - 4);
  return k.lineOnTop([x1, y1], [x2, y2], DIAL_Z + 8, P);
};

const staticSvg = [
  plate(),
  boardStage(),
  rails(),
  gantryStatic(),
  drawers(),
  dial(),
  filterStack(),
].join("");

const gantrySvg = gantryBody();
const needle0 = needleAt(0.08);

const svg = k.figureSvg({
  width: WIDTH,
  height: HEIGHT,
  body: `${staticSvg}<g id="gantry">${gantrySvg}</g><path id="needle" class="iso-line iso-lit" d="${needle0}"/>`,
});

const stops = Array.from({ length: 8 }, (_, i) => STAGE.x + 5 + i * WELL + (WELL - 1.2) / 2);
const live = `
const stage = document.querySelector(".iso-stage");
const gantry = document.getElementById("gantry");
const needle = document.getElementById("needle");
const readout = document.querySelector("[data-readout]");
const still = matchMedia("(prefers-reduced-motion: reduce)");
const P = ${JSON.stringify(P)};
const DIAL = ${JSON.stringify(DIAL)};
const DIAL_R = ${DIAL_R};
const DIAL_Z = ${DIAL_Z};
const STAGE = ${JSON.stringify(STAGE)};
const WELL = ${WELL};
const stops = ${JSON.stringify(stops)};
const labels = ${JSON.stringify(["empty", "K", "Q", "R", "B", "N", "P", "k", "q", "r", "b", "n", "p"])};
const needleAt = (turn) => {
  const a = -Math.PI / 2 + turn * Math.PI * 2;
  const x1 = DIAL[0] + Math.cos(a) * 2, y1 = DIAL[1] + Math.sin(a) * 2;
  const x2 = DIAL[0] + Math.cos(a) * (DIAL_R - 4), y2 = DIAL[1] + Math.sin(a) * (DIAL_R - 4);
  return lineOnTop([x1, y1], [x2, y2], DIAL_Z + 8, P);
};
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
let col = 3, row = 4, targetCol = col, targetRow = row;
let x = stops[col], y = STAGE.y + 5 + row * WELL + (WELL - 1.2) / 2;
let tx = x, ty = y, turn = 0.08, targetTurn = 0.08;
let frame = 0, last = 0, clock = 0, touring = true, visible = false, idleTimer = 0;
function squareName(c, r) {
  return "abcdefgh"[c] + String(8 - r);
}
function draw() {
  gantry.setAttribute("transform", translateAlong(P, [x, y, 0]));
  needle.setAttribute("d", needleAt(turn));
  const label = labels[Math.floor(targetTurn * 12.99)];
  const text = squareName(Math.round(col), Math.round(row)) + " · class " + label + " · p=" + (0.55 + 0.4 * Math.sin(targetTurn * 6)).toFixed(2);
  if (readout.textContent !== text) readout.textContent = text;
}
function tick(now) {
  const dt = last ? Math.min((now - last) / 1000, 1 / 30) : 1 / 60;
  last = now;
  const calm = still.matches;
  if (touring) {
    clock += dt;
    const step = Math.floor(clock / 1.6) % 16;
    targetCol = step % 8;
    targetRow = Math.floor(step / 8) * 3 + 2;
    targetTurn = (0.05 + (targetCol + targetRow) * 0.07) % 1;
  }
  tx = stops[targetCol];
  ty = STAGE.y + 5 + targetRow * WELL + (WELL - 1.2) / 2;
  const ease = calm ? 1 : (1 - Math.exp(-dt / 0.32));
  x += (tx - x) * ease;
  y += (ty - y) * ease;
  col += (targetCol - col) * ease;
  row += (targetRow - row) * ease;
  turn += (targetTurn - turn) * (calm ? 1 : (1 - Math.exp(-dt / 0.4)));
  draw();
  const settled = !touring && Math.abs(tx - x) < 0.05 && Math.abs(targetTurn - turn) < 0.002;
  frame = visible && !settled ? requestAnimationFrame(tick) : 0;
}
const run = () => { if (!frame && visible) { last = 0; frame = requestAnimationFrame(tick); } };
const steer = (c, r) => {
  touring = false;
  targetCol = clamp(c, 0, 7);
  targetRow = clamp(r, 0, 7);
  targetTurn = (0.05 + (targetCol + targetRow) * 0.07) % 1;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => { touring = !still.matches; clock = 0; run(); }, 3800);
  run();
};
new IntersectionObserver((entries) => { visible = entries[entries.length - 1].isIntersecting; if (visible) run(); }, { rootMargin: "120px 0px" }).observe(stage);
if (still.matches) touring = false;
stage.addEventListener("pointermove", (event) => {
  const box = stage.getBoundingClientRect();
  const u = clamp((event.clientX - box.left) / box.width, 0, 1);
  const v = clamp((event.clientY - box.top) / box.height, 0, 1);
  steer(Math.floor(u * 7.99), Math.floor(v * 7.99));
});
stage.addEventListener("keydown", (event) => {
  let c = targetCol, r = targetRow;
  if (event.key === "ArrowRight") c += 1;
  else if (event.key === "ArrowLeft") c -= 1;
  else if (event.key === "ArrowDown") r += 1;
  else if (event.key === "ArrowUp") r -= 1;
  else return;
  event.preventDefault();
  steer(c, r);
});
draw();
`;

const body = k.plateHtml({
  fig: "Fig 1",
  title: "BetterTile inspection bench",
  hint: "Hover the board to steer the gantry",
  readout: "e4 · class N · p=0.92",
  keys: [
    { mark: "lit", label: "Scan head and filter aperture — the live path through the network" },
    { mark: "raised", label: "Four etched plates stand for the convolution stack" },
    { mark: "mid", label: "Thirteen drawers hold the softmax classes" },
  ],
  caption:
    "A board stage holds the cropped screenshot. The gantry reads one 32×32 well at a time into a stack of four filter plates (the convolutions). The dial tracks the running class score; the drawers are the thirteen softmax bins.",
  body: `<div class="iso-stage" tabindex="0" role="img" aria-label="BetterTile inspection bench. Arrow keys move the gantry across the board.">${svg}</div>`,
});

const page = k.pageHtml({
  title: "BetterTile inspection bench",
  theme,
  body,
  script: kitScript() + live,
});

writeFileSync(join(OUT, theme === "light" ? "bench-light.html" : "bench.html"), page);
writeFileSync(join(OUT, theme === "light" ? "bench-light.svg" : "bench.svg"), k.figureSvg({
  width: WIDTH,
  height: HEIGHT,
  standalone: theme,
  body: staticSvg + `<g id="gantry">${gantrySvg}</g><path class="iso-line iso-lit" d="${needle0}"/>`,
}));
console.log("wrote", theme, "bench");
