import type { SupabaseClient } from '@supabase/supabase-js'
import type { TimeCategory } from './timeCategories'

type Entry = { kind: TimeCategory; hours: number | string }
export type LoggedHours = Record<TimeCategory, number | null>

export function summarizeTime(entries: Entry[]): LoggedHours {
  const totals: LoggedHours = { shop: null, field: null, site_visit: null, punch_list: null }
  for (const { kind, hours } of entries) {
    const value = Number(hours)
    if (!Object.hasOwn(totals, kind) || !Number.isFinite(value) || hours == null || hours === '') {
      throw new Error('Review the job’s time entries. A category or hours value is invalid.')
    }
    totals[kind] = (totals[kind] ?? 0) + value
  }
  // Ignore binary rounding noise when comparing decimal hours to a manual total.
  for (const key of Object.keys(totals) as TimeCategory[]) {
    const total = totals[key]
    if (total != null) totals[key] = Number(total.toFixed(10))
  }
  return totals
}

// A null manual field follows the ledger. Explicit zero is a deliberate override.
export function effectiveHours(manual: { shop_hours: number | null; install_hours: number | null }, logged: LoggedHours) {
  return { shop_hours: manual.shop_hours ?? logged.shop, install_hours: manual.install_hours ?? logged.field }
}

export async function loadLoggedHours(client: SupabaseClient, bidId: string) {
  const entries: Entry[] = []
  let expected: number | undefined
  do {
    const { data, error, count } = await client.from('time_entries')
      .select('kind,hours', { count: 'exact' }).eq('bid_id', bidId)
      .order('id').range(entries.length, entries.length + 499)
    if (error) throw new Error(`Logged hours: ${error.message}`)
    if (count == null || !data || (expected != null && expected !== count) || (!data.length && count > entries.length)) {
      throw new Error('Could not verify all time entries. Refresh to try again.')
    }
    expected = count
    entries.push(...data)
  } while (entries.length < expected)
  return summarizeTime(entries)
}
