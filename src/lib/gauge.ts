/** With a limit the dial runs a quarter past it, so going over still moves the needle. */
export const PAST_LIMIT = 1.25

/** Used as a share of a total; null when there is no total to measure against. */
export const shareOf = (used: number, total: number): number | null => total > 0 && Number.isFinite(used) ? used / total : null

export const gaugePercent = (share: number | null) => share == null ? '—' : `${Math.round(share * 100)}%`

/** Where a share sits on the dial, 0 to 100. It stops at both ends. */
export function gaugePoint(share: number | null, limit = false): number {
  if (share == null || !Number.isFinite(share)) return 0
  return Math.min(100, Math.max(0, share / (limit ? PAST_LIMIT : 1) * 100))
}
/** Straight left at 0, straight up halfway, straight right at 100. */
export const needleAngle = (point: number) => Number((point * 1.8 - 90).toFixed(2))
