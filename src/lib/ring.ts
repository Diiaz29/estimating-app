/** Draws a ring that is open at the bottom, cut into pieces, on a 200 by 172 canvas with its center at 100, 100. */
const INNER = 75, OUTER = 93, MIDDLE = (INNER + OUTER) / 2
const START = -135, SWEEP = 270
/** Degrees left clear on each side of a cut, and how round a corner can be. */
const CLEAR = 1, CORNER = 5

export interface RingPiece { path: string; /** Outline that rounds the corners; draw it in the piece's own color. */ corner: number }

const at = (radius: number, degrees: number) => {
  const a = degrees * Math.PI / 180
  return `${(100 + radius * Math.sin(a)).toFixed(2)} ${(100 - radius * Math.cos(a)).toFixed(2)}`
}

/** One piece per amount, in order, sized by its part of the total. Amounts must be above zero. */
export function ringPieces(amounts: number[]): RingPiece[] {
  const all = amounts.reduce((sum, n) => sum + n, 0)
  let done = 0
  return amounts.map((amount, i) => {
    const from = START + done / all * SWEEP + (i ? CLEAR : 0)
    done += amount
    // A sliver keeps enough width to be seen.
    const to = Math.max(from + .6, START + done / all * SWEEP - (i < amounts.length - 1 ? CLEAR : 0))
    const perPixel = 180 / Math.PI / MIDDLE
    const corner = Math.min(CORNER, (to - from) / perPixel / 2 * .9)
    const a = from + corner * perPixel, b = to - corner * perPixel
    const large = b - a > 180 ? 1 : 0
    const inner = INNER + corner, outer = OUTER - corner
    return { corner: Number(corner.toFixed(2)), path: `M${at(outer, a)}A${outer} ${outer} 0 ${large} 1 ${at(outer, b)}L${at(inner, b)}A${inner} ${inner} 0 ${large} 0 ${at(inner, a)}Z` }
  })
}
/** The whole ring as one line, to wipe it in from the left. */
export const RING_LINE = `M${at(MIDDLE, START - 3)}A${MIDDLE} ${MIDDLE} 0 1 1 ${at(MIDDLE, START + SWEEP + 3)}`
