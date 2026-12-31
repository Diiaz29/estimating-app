/** With a limit the ring runs a quarter past it, so going over still shows. */
const PAST_LIMIT = 1.25
/** Half the opening left at the limit, in hundredths of the ring; the rounded ends take up most of it. */
const GAP = 3

/** Used as a share of a total; null when there is no total to measure against. */
export const shareOf = (used: number, total: number): number | null => total > 0 && Number.isFinite(used) ? used / total : null

export const gaugePercent = (share: number | null) => share == null ? '—' : `${Math.round(share * 100)}%`

/** Lengths along the ring, in hundredths. With a limit there are two pieces: up to it, and past it. */
export function gaugeArcs(share: number | null, limit = false) {
  const line = 100 / PAST_LIMIT
  const main = limit ? line - GAP : 100
  const past = limit ? 100 - line - GAP : 0
  const known = share != null && Number.isFinite(share) ? Math.max(0, share) : 0
  return {
    main, past, pastFrom: line + GAP,
    fill: Math.min(1, known) * main,
    over: limit && known > 1 + 1e-6 ? Math.min(1, (known - 1) / (PAST_LIMIT - 1)) * past : null,
  }
}
