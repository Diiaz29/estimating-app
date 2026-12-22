import type { CrewHours } from './capacity'
import type { Availability } from './crewAvailability'
import { supabase } from './supabase'
import { timeWeek } from './timeWeek'

export interface WeeklyHours {
  start: string
  overrides: Availability
  versions: Record<string, number>
}

interface WeekRow {
  week_start: string
  shop: number | null
  install: number | null
  version: number
}

const table = 'capacity_weekly_hours'
const columns = 'week_start,shop,install,version'

function sunday(value: unknown): value is string {
  return typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && timeWeek(value).start === value
}

function validHours(n: unknown) {
  return n === null || (typeof n === 'number' && Number.isFinite(n) && n >= 0 && Number(n.toFixed(2)) === n)
}

// Keep reset versions even when neither crew has an override. This prevents
// an editor who opened the week before a reset from undoing it by accident.
function applyRow(weeks: WeeklyHours, row: WeekRow) {
  const { week_start: day, shop, install, version } = row
  weeks.versions[day] = version
  if (shop === null && install === null) delete weeks.overrides[day]
  else {
    const hours: Partial<CrewHours> = {}
    if (shop !== null) hours.shop = shop
    if (install !== null) hours.install = install
    weeks.overrides[day] = hours
  }
}

export function withSavedWeek(weeks: WeeklyHours, row: WeekRow): WeeklyHours {
  if (weeks.versions[row.week_start] >= row.version) return weeks
  const updated = { ...weeks, overrides: { ...weeks.overrides }, versions: { ...weeks.versions } }
  applyRow(updated, row)
  return updated
}

export async function loadWeeklyHours(start: string, count: number): Promise<WeeklyHours> {
  if (!sunday(start) || !Number.isInteger(count) || count < 1) throw new Error('Check the planning period.')
  const last = timeWeek(start, count - 1).start
  const { data, error } = await supabase!.from(table).select(columns).gte('week_start', start).lte('week_start', last)
  if (error) throw new Error(error.message)
  if (!Array.isArray(data)) throw new Error('Weekly hours are unavailable.')
  const weeks: WeeklyHours = { start, overrides: {}, versions: {} }
  for (const row of data) {
    if (!sunday(row?.week_start) || row.week_start < start || row.week_start > last || weeks.versions[row.week_start] ||
        !validHours(row.shop) || !validHours(row.install) || !Number.isSafeInteger(row.version) || row.version < 1) {
      throw new Error('The shared weekly hours could not be verified.')
    }
    applyRow(weeks, row)
  }
  return weeks
}

export async function saveWeeklyHours(start: string, hours: Partial<CrewHours>, version: number): Promise<WeekRow | null> {
  const shop = hours.shop ?? null
  const install = hours.install ?? null
  if (!sunday(start) || !validHours(shop) || !validHours(install) || !Number.isSafeInteger(version) || version < 0) {
    throw new Error('Check the week and enter zero or more hours with up to two decimal places.')
  }

  const changes = { shop, install, version: version + 1 }
  const request = supabase!.from(table)
  const write = version === 0
    ? request.insert({ week_start: start, ...changes })
    : request.update(changes).eq('week_start', start).eq('version', version)
  const { data, error } = await write.select(columns).maybeSingle()
  if (error?.code === '23505' || error?.code === '40001') return null
  if (error) throw new Error(error.code === '42501'
    ? 'Your account cannot update weekly hours.'
    : 'Could not confirm the save. Check your connection and try again.')
  if (!data) return null
  if (data.week_start !== start || data.version !== changes.version || data.shop !== shop || data.install !== install) {
    throw new Error('Could not confirm the saved weekly hours.')
  }
  return data
}
