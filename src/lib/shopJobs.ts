import { EVENT_KINDS } from './calendar'
import { daysLate } from './orderList'
import type { MaterialRequest } from './materialRequests'
import type { JobDate } from './projectProgress'
import { shortDay } from './schedule'
import type { LineItem } from './types'

export interface ShopJobRow { id: string; job_number: string; name: string }
export type ShopDate = JobDate & { bid_id: string | null }
export type ShopOrder = Pick<MaterialRequest, 'bid_id' | 'status' | 'expected_on'>

const lastDay = (date: JobDate) => date.end_date ?? date.event_date

/** A job's ship and install dates that aren't over yet, soonest first. */
export function comingDates<T extends JobDate>(dates: T[], today: string): T[] {
  return dates.filter(d => d.kind !== 'custom' && lastDay(d) >= today)
    .sort((a, b) => a.event_date.localeCompare(b.event_date) || a.kind.localeCompare(b.kind))
}

/** "Ready to ship" and "Today", "Tue, Dec 29" or "Thu, Dec 31 to Sat, Jan 2". */
export function dateLine(date: JobDate, today: string): { what: string; when: string; now: boolean } {
  const end = lastDay(date)
  const now = date.event_date <= today
  const start = date.event_date === today ? 'Today' : shortDay(date.event_date, today)
  const when = now && end > today ? `Now, until ${shortDay(end, today)}` : now ? 'Today' : end > date.event_date ? `${start} to ${shortDay(end, today)}` : start
  return { what: EVENT_KINDS[date.kind], when, now }
}

/** Active jobs, the one with the soonest date first and the ones without a date last. */
export function shopJobList<T extends ShopJobRow>(jobs: T[], dates: ShopDate[], orders: ShopOrder[], today: string) {
  return jobs.map(job => {
    const coming = orders.filter(o => o.bid_id === job.id && o.status === 'ordered')
    return { job, dates: comingDates(dates.filter(d => d.bid_id === job.id), today), coming: coming.length, late: coming.filter(o => daysLate(o, today) > 0).length }
  }).sort((a, b) => (a.dates[0]?.event_date ?? '9999').localeCompare(b.dates[0]?.event_date ?? '9999') || a.job.name.localeCompare(b.job.name))
}

export type ShopLine = Pick<LineItem, 'id' | 'area_id' | 'kind' | 'assembly_id' | 'name' | 'quantity' | 'entry_mode' | 'entry_value' | 'sort_order'>
export interface ShopAssembly { id: string; name: string; category: string; pricing_unit: string }

/** One item to build and how many, in one copy of the room. */
export function buildItem(line: ShopLine, assemblies: ReadonlyMap<string, ShopAssembly>): { name: string; quantity: string } {
  const assembly = line.assembly_id ? assemblies.get(line.assembly_id) : undefined
  const unit = assembly?.pricing_unit ?? 'EA'
  const quantity = line.entry_mode === 'feet' ? `${Number(line.entry_value)} ft` : unit === 'LF' ? `${Number(line.quantity)} ft` : `${Number(line.quantity)}`
  return { name: assembly?.name ?? (line.name || 'Item without a name'), quantity }
}

interface Swap { from_material_id: string; to_material_id: string }
/** Standard materials this room swaps for something else. The room's own pick beats the job's. */
export function roomSwaps(lines: Pick<ShopLine, 'assembly_id'>[], bom: { assembly_id: string; material_id: string | null }[], job: Swap[], room: Swap[]): Swap[] {
  const picks = new Map([...job, ...room].map(s => [s.from_material_id, s.to_material_id]))
  const built = new Set(lines.map(l => l.assembly_id))
  const used = new Set(bom.filter(row => built.has(row.assembly_id)).map(row => row.material_id))
  return [...picks].filter(([from, to]) => used.has(from) && from !== to).map(([from_material_id, to_material_id]) => ({ from_material_id, to_material_id }))
}
