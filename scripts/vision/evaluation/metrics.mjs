const expand = placement => placement.replaceAll('/', '').replace(/[1-8]/g, n => '1'.repeat(Number(n)))
const round = n => Number(n.toFixed(4))

// Indices always refer to the source image from top left to bottom right. The classifier
// enumerates the bottom row first, so only its confidence array needs a row reversal.
export function scorePlacement(placement, expected) {
  if (!placement) return { placement: null, errors: null, tilesCorrect: 0 }
  const actual = expand(placement)
  const errors = [...expand(expected)].flatMap((label, i) => label === actual[i] ? [] : [i])
  return { placement, errors, tilesCorrect: 64 - errors.length }
}

export function scoreRead(row, read, engine, includeConfidences, image) {
  const plausible = Boolean(read?.plausible)
  const reliable = Boolean(read?.reliable)
  if (!row.expected) return { returned: Boolean(read), plausible, reliable }
  const pawnRule = read && engine.orientPlacement(read.placement)
  const oriented = image && read?.corners
    ? engine.orientPlacement(read.placement, { image, bounds: read.corners })
    : pawnRule
  const raw = scorePlacement(read?.placement, row.expected.placement)
  const orientationCorrect = oriented?.orientation === row.expected.orientation
  // Reproduce site-benchmark (raw labels) and detect-benchmark (plausible, oriented FEN)
  // separately, including the latter's definition of a missing board.
  const site = row.seed !== undefined
  const missed = site ? !read : !plausible
  const exact = site ? raw.placement === row.expected.placement : plausible && orientationCorrect && oriented.placement === row.expected.fen
  const confidences = read && Array.from({ length: 64 }, (_, i) => read.confidences[(7 - Math.floor(i / 8)) * 8 + i % 8])
  const uncertain = confidences?.flatMap((p, i) => p < engine.UNCERTAIN_BELOW ? [i] : []) ?? null
  return {
    ...raw, plausible, reliable, exact, missed, uncertain,
    pawnOrientation: pawnRule?.orientation ?? null,
    orientationUncertain: Boolean(oriented?.orientationUncertain),
    orientation: oriented?.orientation ?? null, orientedPlacement: oriented?.placement ?? null,
    corners: read?.corners ?? null, minConfidence: read ? round(read.minConfidence) : null,
    ...(includeConfidences ? { confidences: confidences?.map(round) ?? null } : {}),
  }
}

function midpoint(sorted) {
  return (sorted[Math.floor((sorted.length - 1) / 2)] + sorted[Math.floor(sorted.length / 2)]) / 2
}

export const median = samples => midpoint(samples.toSorted((a, b) => a - b))

function latency(samples) {
  const sorted = samples.toSorted((a, b) => a - b)
  return { p50Ms: round(midpoint(sorted)), p95Ms: round(sorted[Math.ceil(samples.length * 0.95) - 1]) }
}

function side(rows, key) {
  const scans = rows.map(r => r[key])
  const count = test => scans.filter(test).length
  const exact = count(s => s.exact)
  const oriented = r => r[key].orientation === r.expected.orientation && r[key].orientedPlacement === r.expected.fen
  const withPawns = rows.filter(r => r.expected.placement.includes('p') && r.expected.placement.includes('P'))
  return {
    exact, failures: rows.length - exact, missed: count(s => s.missed),
    exactFlagged: count(s => s.exact && !s.reliable),
    wrongFlagged: count(s => !s.exact && !s.missed && !s.reliable),
    wrongReliable: count(s => !s.exact && !s.missed && s.reliable),
    rawExact: count(s => s.tilesCorrect === 64),
    orientedExact: rows.filter(oriented).length,
    reliableWrongOriented: rows.filter(r => r[key].reliable && !oriented(r)).length,
    ...('orientationUncertain' in scans[0] ? {
      orientationWarnings: count(s => s.orientationUncertain),
      wrongWithoutWarning: rows.filter(r => r[key].reliable && !r[key].orientationUncertain && !oriented(r)).length,
    } : {}),
    tilesCorrect: scans.reduce((sum, s) => sum + s.tilesCorrect, 0),
    orientationCorrect: rows.filter(r => r[key].orientation === r.expected.orientation).length,
    orientationFromPawnsCorrect: rows.filter(r => r[key].pawnOrientation === r.expected.orientation).length,
    orientationFixed: rows.filter(r => r[key].orientation === r.expected.orientation &&
      r[key].pawnOrientation !== r.expected.orientation).length,
    orientationRegressed: rows.filter(r => r[key].orientation !== r.expected.orientation &&
      r[key].pawnOrientation === r.expected.orientation).length,
    orientationWithBothPawns: {
      boards: withPawns.length, correct: withPawns.filter(r => r[key].orientation === r.expected.orientation).length,
    },
    ...latency(scans.map(s => s.ms)),
  }
}

function paired(rows, compareTimes = true) {
  const fixed = rows.filter(r => !r.baseline.exact && r.candidate.exact).length
  const regressions = rows.filter(r => r.baseline.exact && !r.candidate.exact).length
  const before = rows.filter(r => !r.baseline.exact).length
  const after = before - fixed + regressions
  const changes = { fixed, regressions, errorReductionFactor: after ? round(before / after) : null }
  if (!compareTimes) return changes
  return {
    ...changes, faster: rows.filter(r => r.candidate.ms < r.baseline.ms).length,
    medianSpeedup: round(median(rows.map(r => r.baseline.ms / r.candidate.ms))),
  }
}

function crops(reads) {
  const result = {
    exact: reads.filter(r => r.exact).length, tilesCorrect: reads.reduce((sum, r) => sum + r.tilesCorrect, 0),
    ...latency(reads.map(r => r.ms)),
  }
  if (reads[0].independent) {
    result.independent = crops(reads.map(r => r.independent))
    result.contextVsIndependent = paired(reads.map(r => ({ baseline: r.independent, candidate: r })), false)
  }
  return result
}

// Only the main comparison alternates order. Keep color and independent-head
// follow-ups separate, with their own times but no paired speedup claims.
function cohorts(rows, shadow = false) {
  const [left, right, compare] = shadow ? ['grayscale', 'rgb', 'vsGrayscale'] : ['baseline', 'candidate', 'paired']
  function summarize(subset) {
    const result = {
      boards: subset.length, distinctImages: new Set(subset.map(r => r.sha256)).size, tiles: subset.length * 64,
      [left]: side(subset, 'baseline'), [right]: side(subset, 'candidate'), [compare]: paired(subset, !shadow),
    }
    const known = subset.filter(r => r.baseline.known).map(r => ({ baseline: r.baseline.known, candidate: r.candidate.known }))
    if (known.length) result.known = {
      boards: known.length, tiles: known.length * 64,
      [left]: crops(known.map(r => r.baseline)), [right]: crops(known.map(r => r.candidate)), [compare]: paired(known, !shadow),
    }
    return result
  }
  const primary = rows.filter(r => r.group === 'seen' || r.group === 'busy')
  const separate = rows.filter(r => r.group === 'separate')
  const regression = rows.filter(r => r.seed === undefined && r.expected)
  const negatives = rows.filter(r => !r.expected)
  const controls = key => ({
    rejected: negatives.filter(r => !r[key].plausible).length,
    reliable: negatives.filter(r => r[key].reliable).length,
    regionReturned: negatives.filter(r => r[key].region.returned).length,
    regionPlausible: negatives.filter(r => r[key].region.plausible).length,
    regionReliable: negatives.filter(r => r[key].region.reliable).length,
  })
  const groupBy = (items, key) => Object.fromEntries(
    Object.entries(Object.groupBy(items, r => r[key])).map(([name, subset]) => [name, summarize(subset)]),
  )
  const result = {}
  if (primary.length) result.primary = summarize(primary)
  if (separate.length) {
    result.separate = summarize(separate)
    result.separateThemes = groupBy(separate, 'theme')
  }
  if (regression.length) result.regression = summarize(regression)
  if (negatives.length) result.negatives = {
    total: negatives.length, distinctImages: new Set(negatives.map(r => r.sha256)).size,
    [left]: controls('baseline'), [right]: controls('candidate'),
  }
  result.groups = groupBy([...primary, ...regression], 'group')
  return result
}

export function aggregate(rows) {
  const summary = cohorts(rows)
  const color = rows.filter(r => r.rgbShadow).map(r => ({ ...r, baseline: r.candidate, candidate: r.rgbShadow }))
  if (color.length) summary.rgbShadow = cohorts(color, true)
  return summary
}
