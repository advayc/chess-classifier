export type PhotoPoint = { x: number; y: number }
export function photoProjection(points: readonly PhotoPoint[]): ((u: number, v: number) => PhotoPoint) | null
