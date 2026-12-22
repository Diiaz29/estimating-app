import type { Warning } from './pricing'

export type WarningLocation = NonNullable<Warning['location']>
export type PriceRef = NonNullable<Warning['ref']>

interface Issue {
  key: string
  message: string
  ref?: PriceRef
  locations: Map<string, WarningLocation>
}

export function groupPricingWarnings(warnings: Warning[]) {
  const missing = new Map<string, Issue>()
  const stale = new Map<string, Issue>()
  for (const { kind, ref, location, message } of warnings) {
    const group = kind === 'stale' ? stale : missing
    const key = kind === 'stale' && ref ? `${ref.table}:${ref.id}` : `${kind}:${message}`
    let issue = group.get(key)
    if (!issue) {
      issue = { key, message, ref, locations: new Map() }
      group.set(key, issue)
    }
    if (location) issue.locations.set(location.lineId, location)
  }
  return { missing: [...missing.values()], stale: [...stale.values()] }
}
