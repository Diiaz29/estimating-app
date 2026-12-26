import type { AwardedScope } from './productionScope'
import { productionScope } from './productionScope'
import type { Area, Assembly, Bid, ChangeOrder, LineItem } from './types'

export type TimedAssembly = Pick<Assembly, 'id' | 'name' | 'category' | 'pricing_unit' | 'build_minutes' | 'install_minutes'>
export type LoggedTime = { bid_id: string; kind: string; hours: number | string; note: string | null }
export type TypedHours = { bid_id: string; shop_hours: number | string | null; install_hours: number | string | null }

export interface BuildTimeJob {
  bid: Pick<Bid, 'id' | 'job_number' | 'name' | 'completed_at' | 'adders'>
  areas: Area[]
  lines: LineItem[]
  award: AwardedScope | null
  changes: Pick<ChangeOrder, 'id' | 'status'>[]
  entries: LoggedTime[]
  typed: TypedHours | null
}

export interface LaborCheck {
  /** Hours the build times in the library allow for this job. */
  planned: number
  /** Hours people recorded, or null when there are none to use. */
  real: number | null
  /** Why these hours can't be trusted yet. */
  problem: string | null
}

export interface JobProduct { id: string; name: string; unit: string; quantity: number; minutes: number }

export interface BuildTimeRow {
  id: string
  jobNumber: string
  name: string
  finished: boolean
  shop: LaborCheck
  install: LaborCheck
  /** Set when the whole job is one product, the only case where job hours say something about that product. */
  product: JobProduct | null
  notes: string[]
}

/** Nobody works more than a day in a day: a longer entry is a clock left running. */
export const LONGEST_ENTRY = 24

// Only a note that says install and nothing else, so "install hinges" stays shop time.
const installNote = /^\s*install(ation|ed|ing)?\s*(fin(ish(ed)?)?|done|complete)?\s*[.!]?\s*$/i
const tidy = (value: number) => Number(value.toFixed(4))
const hoursText = (value: number) => value.toLocaleString('en-US', { maximumFractionDigits: 2 })

export function buildTimeRow(job: BuildTimeJob, assemblies: ReadonlyMap<string, TimedAssembly>): BuildTimeRow {
  const { bid, entries, typed } = job
  const scope = productionScope(job.areas, job.award, job.changes)
  const rooms = new Map(scope.included.map(area => [area.id, Number(area.multiplier)]))
  const products = new Map<string, number>()
  const notes: string[] = []
  let shopMinutes = 0
  let installMinutes = 0
  let withoutTime = 0

  for (const line of job.lines) {
    const count = rooms.get(line.area_id)
    if (count == null) continue
    const assembly = line.kind === 'assembly' && line.assembly_id ? assemblies.get(line.assembly_id) : undefined
    if (!assembly) {
      if (line.kind !== 'sub') withoutTime++
      continue
    }
    const quantity = Number(line.quantity) * count
    shopMinutes += Number(assembly.build_minutes) * quantity
    installMinutes += Number(assembly.install_minutes) * quantity
    if (quantity) products.set(assembly.id, (products.get(assembly.id) ?? 0) + quantity)
  }
  if (withoutTime) notes.push(`${withoutTime} one-off ${withoutTime === 1 ? 'item has' : 'items have'} no build time, so any hours spent on ${withoutTime === 1 ? 'it' : 'them'} count as over.`)

  const logged: Record<'shop' | 'field', { hours: number | null; tooLong: number[] }> = {
    shop: { hours: null, tooLong: [] }, field: { hours: null, tooLong: [] },
  }
  let moved = 0
  for (const entry of entries) {
    if (entry.kind !== 'shop' && entry.kind !== 'field') continue
    const hours = Number(entry.hours)
    const install = entry.kind === 'shop' && installNote.test(entry.note ?? '')
    const kind = install ? 'field' : entry.kind
    if (hours > LONGEST_ENTRY) { logged[kind].tooLong.push(hours); continue }
    if (install) moved += hours
    logged[kind].hours = (logged[kind].hours ?? 0) + hours
  }

  const check = (planned: number, kind: 'shop' | 'field', total: number | string | null | undefined): LaborCheck => {
    planned = tidy(planned)
    // A total typed on the Costs page replaces the time log there, so it does here too.
    if (total != null) {
      const real = Number(total)
      const copied = planned > 0 && Math.abs(real - planned) < 0.1
      return { planned, real, problem: copied ? 'The hours typed on Costs are the same as the build time, so they look copied from the estimate.' : null }
    }
    const { hours, tooLong } = logged[kind]
    return {
      planned, real: hours == null ? null : tidy(hours),
      problem: tooLong.length ? `One day has ${tooLong.map(hoursText).join(' and ')} hours on it, so it’s left out here. Fix it on the Time page.` : null,
    }
  }
  const shop = check(shopMinutes / 60, 'shop', typed?.shop_hours)
  const installOn = bid.adders?.install !== false
  const install = check(installOn ? installMinutes / 60 : 0, 'field', typed?.install_hours)
  if (moved && (typed?.shop_hours == null || typed?.install_hours == null)) notes.push(`${hoursText(tidy(moved))} hours were logged as shop time with the note “install”, so they count as install here.`)
  notes.push(...scope.issues)

  const [only] = products
  const single = products.size === 1 && !withoutTime ? assemblies.get(only[0]) : undefined
  return {
    id: bid.id, jobNumber: bid.job_number ?? '', name: bid.name, finished: !!bid.completed_at, shop, install,
    product: single ? { id: single.id, name: single.name, unit: single.pricing_unit, quantity: only[1], minutes: Number(single.build_minutes) } : null,
    notes,
  }
}

/** Safe to compare: a build time to beat, and hours nobody needs to fix first. */
export const comparable = (labor: LaborCheck): labor is LaborCheck & { real: number } =>
  labor.planned > 0 && labor.real != null && labor.real > 0 && !labor.problem

/** 0.25 means the work took a quarter longer than the build times allow. */
export const overBy = (labor: LaborCheck) => comparable(labor) ? labor.real / labor.planned - 1 : null

/** One figure across finished jobs. Big jobs weigh more, as they should. */
export function combined(rows: BuildTimeRow[], kind: 'shop' | 'install') {
  const counted = rows.filter(row => row.finished && comparable(row[kind]))
  const planned = counted.reduce((sum, row) => sum + row[kind].planned, 0)
  const real = counted.reduce((sum, row) => sum + (row[kind].real ?? 0), 0)
  return { jobs: counted.length, planned, real, over: planned > 0 ? real / planned - 1 : null }
}

export interface ProductTime { id: string; name: string; unit: string; quantity: number; minutes: number; realMinutes: number; jobs: number }

/** Real minutes for each product that had a finished job to itself. */
export function productTimes(rows: BuildTimeRow[]): ProductTime[] {
  const found = new Map<string, ProductTime & { hours: number }>()
  for (const { product, finished, shop } of rows) {
    if (!product || !finished || !comparable(shop)) continue
    const known = found.get(product.id) ?? { ...product, quantity: 0, jobs: 0, realMinutes: 0, hours: 0 }
    known.quantity += product.quantity
    known.hours += shop.real
    known.jobs++
    found.set(product.id, known)
  }
  return [...found.values()].map(({ hours, ...product }) => ({ ...product, realMinutes: hours * 60 / product.quantity }))
    .sort((a, b) => b.jobs - a.jobs || a.name.localeCompare(b.name))
}

export type BuildTimeGroup = 'finished' | 'open' | 'missing'

/** Finished jobs with hours, open jobs with hours so far, then jobs with none. */
export const groupOf = (row: BuildTimeRow): BuildTimeGroup =>
  row.shop.real == null && row.install.real == null && !row.shop.problem && !row.install.problem ? 'missing' : row.finished ? 'finished' : 'open'
