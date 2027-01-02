import { daysSince } from './format'

export type PriceState = 'ok' | 'old' | 'missing'
export interface Priced { cost: number | null; cost_updated_at: string }

/** A price is missing, due for a check with the supplier, or fine. */
export function priceState({ cost, cost_updated_at }: Priced, staleDays: number): PriceState {
  if (cost == null) return 'missing'
  return daysSince(cost_updated_at) >= staleDays ? 'old' : 'ok'
}

/** How long ago a price was set or confirmed: "Today", "12 days ago", "4 months ago". */
export function checkedAgo(moment: string): string {
  const days = Math.max(0, daysSince(moment))
  if (days < 1) return 'Today'
  if (days < 61) return days === 1 ? 'Yesterday' : `${days} days ago`
  const months = Math.floor(days / 30.44)
  if (months < 24) return `${months} months ago`
  return `${Math.floor(days / 365.25)} years ago`
}

const UNITS: Record<string, string> = { EACH: 'each', EA: 'each', SHEET: 'per sheet', 'SQ/FT': 'per sq ft', LF: 'per foot', GALLON: 'per gallon' }
export const unitWords = (unit: string) => UNITS[unit.toUpperCase()] ?? `per ${unit.toLowerCase()}`

/** "WOOD PANEL" is how categories are saved; people read "Wood panel". */
export const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1).toLowerCase()
