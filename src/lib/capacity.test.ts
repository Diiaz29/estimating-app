import { describe, expect, it, vi } from 'vitest'
import { calculateCapacityEstimates, capacityPlan, type CapacityData } from './capacity'
import type { CalendarEvent } from './calendar'
import type { JobTask } from './schedule'
import type { Area, Assembly, Bid, LineItem } from './types'

vi.mock('./supabase', () => ({ supabase: null }))

const job = { id: 'bid', status: 'won', labor_heads: 2, install_heads: 4, adders: { install: true } } as Bid
function data(shop: number, install = 0): CapacityData {
  return {
    jobs: [job], holidays: new Set(['2026-12-25', '2027-01-01']), tasks: [],
    estimates: new Map([[job.id, { shop, install, rooms: [{ name: 'Kitchen', shop }], confirmed: true, issues: [] }]]),
  }
}

function event(kind: CalendarEvent['kind'], date: string, end = date): CalendarEvent {
  return { id: kind + date, bid_id: job.id, title: kind, kind, event_date: date, end_date: end, notes: '', event_time: null }
}
function task(name: string, date: string, business_days = 1): JobTask {
  return { id: name, bid_id: job.id, name, start_date: date, business_days, done: false, sort_order: 0 }
}
const start = '2026-12-20'
const plan = (input: CapacityData, events: CalendarEvent[]) => capacityPlan(input, events, start, 3, {}, start)
const ready = event('build', '2026-12-28')
const install = event('install', '2026-12-31')

describe('capacity by local Sunday through Saturday', () => {
  it('works back from ship date and forward from install, skipping holidays without multiplying person hours', () => {
    const out = plan(data(36, 70), [ready, install])
    expect(out.issues).toEqual([])
    expect(out.weeks.map(w => w.planned)).toEqual([{ shop: 20, install: 0 }, { shop: 16, install: 32 }, { shop: 0, install: 38 }])
    expect(out.weeks[0]).toMatchObject({ start, end: '2026-12-26', workdays: 4, holidays: ['2026-12-25'], available: { shop: 64, install: 128 } })
    expect(out.weeks[2].available).toEqual({ shop: 80, install: 160 })
    expect(out.weeks[1].jobs).toHaveLength(1)
    expect(out.weeks[1].jobs[0]).toMatchObject({ shop: 16, install: 32, shopSource: 'Ready to ship', installSource: 'Install date' })
  })
  it('accepts zero and overtime independently without moving demand or modifying estimates', () => {
    const days = [ready, install]
    const source = data(36, 70)
    const result = capacityPlan(source, days, '2026-12-23', 2, { [start]: { shop: 0 }, '2026-12-27': { install: 200 } }, start)
    expect(result.weeks.map(w => w.available)).toEqual([{ shop: 0, install: 128 }, { shop: 64, install: 200 }])
    expect(result.weeks[0].planned.shop).toBe(20)
    expect(plan(source, days).weeks[0].available.shop).toBe(64)
    expect(days[0].event_date).toBe('2026-12-28')
  })
  it('does not pull overdue work into today or hide earlier work when paging', () => {
    const out = capacityPlan(data(36, 70), [ready, install], '2027-01-10', 1, {}, '2027-01-11')
    expect(out.plannedWeeks).toEqual([start, '2026-12-27', '2027-01-03'])
    expect(out.weeks[0].jobs).toHaveLength(0)
    expect(out.issues).toContainEqual(expect.objectContaining({ kind: 'overdue', day: '2027-01-05' }))
  })
  it('splits a multi-day range across distinct workdays, keeps weekend endpoints and reports impossible dates', () => {
    const out = plan(data(90, 12), [
      event('build', '2026-12-24', '2026-12-28'), event('build', '2026-12-28'),
      event('install', '2026-12-26'), event('custom', '2026-12-23'),
    ])
    expect(out.weeks[0].planned).toEqual({ shop: 45, install: 12 })
    expect(out.weeks[1].planned).toEqual({ shop: 45, install: 0 })
    expect(out.issues.map(i => i.message).join(' ')).toMatch(/multiple calendar events.*assigned crew.*before shop/)
  })
  it('gives calendar dates precedence by phase and falls back to matching unfinished tasks', () => {
    const source = data(18, 64)
    source.tasks = [task('Manufacture Kitchen', '2026-12-21', 2), task('Install millwork', '2026-12-31', 2), task('Submittals', '2026-12-24')]
    const out = plan(source, [ready])
    expect(out.weeks.map(w => w.planned)).toEqual([{ shop: 2, install: 0 }, { shop: 16, install: 32 }, { shop: 0, install: 32 }])
    expect(out.weeks[2].jobs[0].installSource).toBe('Job schedule')
    expect(plan(source, []).weeks[0].planned.shop).toBe(18)
    source.tasks[0].done = true
    expect(plan(source, []).weeks[0].jobs).toHaveLength(0)
    expect(plan(source, []).issues).toEqual([])
  })
  it('preserves unscheduled and unestimated flags and excludes completed jobs', () => {
    const source = data(8)
    source.jobs.push({ ...job, id: 'no-estimate' }, { ...job, id: 'complete', completed_at: start })
    const out = plan(source, [event('custom', start)])
    expect(out.issues.map(i => i.kind)).toEqual(['unscheduled', 'estimate'])
    expect(out.plannedWeeks).toEqual([])
  })
  it('reveals a daily crew conflict between two jobs even when the week has room', () => {
    const source = data(12)
    source.jobs.push({ ...job, id: 'bid2' })
    source.estimates.set('bid2', source.estimates.get(job.id)!)
    const out = plan(source, [ready, { ...ready, bid_id: 'bid2', id: 'other' }])
    expect(out.weeks[1].days[1]).toEqual({ day: '2026-12-28', workday: true, planned: { shop: 24, install: 0 }, regular: { shop: 16, install: 32 } })
    expect(out.weeks[1].planned.shop).toBeLessThan(out.weeks[1].available.shop)
    expect(out.weeks[0].days[5]).toMatchObject({ workday: false, regular: { shop: 0, install: 0 } })
    expect(out.weeks[0].days.map(d => d.day)).toEqual([start, '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'])
  })
  it('reports oversized or invalid planning inputs without iterating an unbounded range', () => {
    for (const hours of [Number.MAX_VALUE, NaN, Infinity, -2]) {
      expect(plan(data(hours), [ready]).issues).toHaveLength(1)
    }
    for (const end of ['9999-12-31', '2027-02-31', '2026-11-12', 'invalid']) {
      expect(plan(data(20), [{ ...ready, end_date: end }]).issues[0].kind).toBe('conflict')
    }
    const source = data(18)
    source.tasks = [task('Manufacture Kitchen', start, Infinity)]
    expect(plan(source, []).issues[0].kind).toBe('conflict')
    expect(() => capacityPlan(source, [], start, Infinity)).toThrow()
    expect(() => capacityPlan(source, [], start, 1, { [start]: { shop: -1 } })).toThrow()
    expect(() => capacityPlan(source, [], start, 1, { [start]: { install: NaN } })).toThrow()
  })
  it('normalizes weeks across daylight saving and updates after moving a milestone', () => {
    const run = (date: string) => capacityPlan(data(16), [event('build', date)], '2026-03-04', 2, {}, '2026-03-01')
    expect(run('2026-03-06').weeks.map(w => w.planned.shop)).toEqual([16, 0])
    expect(run('2026-03-09').weeks.map(w => w.planned.shop)).toEqual([0, 16])
  })
})

describe('capacity crew settings', () => {
  const crew = { shop: 3, install: 1, hours: 6, days: [0, 3, 5, 6] }

  it('uses selected weekend shifts, skips holidays and keeps weekly overrides separate from regular hours', () => {
    const { weeks } = capacityPlan(data(12), [ready], start, 3, {
      [start]: { shop: 0 }, '2026-12-27': { install: 60 },
    }, start, crew)
    expect(weeks[0].workdays).toBe(3)
    expect(weeks[0].days.map(d => d.workday)).toEqual([true, false, false, true, false, false, true])
    expect(weeks[0].days[0].regular).toEqual({ shop: 18, install: 6 })
    expect(weeks[0].days[5].regular).toEqual({ shop: 0, install: 0 })
    expect(weeks[0].regular).toEqual({ shop: 54, install: 18 })
    expect(weeks.map(w => w.available)).toEqual([{ shop: 0, install: 18 }, { shop: 54, install: 60 }, { shop: 72, install: 24 }])
  })

  it('uses the job crew and shift length for duration even with zero workers available', () => {
    const source = data(26, 50)
    const run = (settings: typeof crew) => capacityPlan(source, [ready, install], start, 3, {}, start, settings).weeks
    const empty = run({ ...crew, shop: 0, install: 0 })
    expect(empty.every(w => w.available.shop === 0 && w.available.install === 0)).toBe(true)
    expect(empty.flatMap(w => w.days.map(d => d.planned))).toEqual(run(crew).flatMap(w => w.days.map(d => d.planned)))
    // Monday shipment works back from Sunday. Thursday install starts as entered,
    // then skips the Friday holiday. The assigned crews have two and four people.
    expect(empty.map(w => w.planned)).toEqual([{ shop: 14, install: 0 }, { shop: 12, install: 48 }, { shop: 0, install: 2 }])
    expect(run({ ...crew, hours: 8 }).map(w => w.planned)).toEqual([{ shop: 10, install: 0 }, { shop: 16, install: 50 }, { shop: 0, install: 0 }])
  })

  it('preserves explicit range endpoints and install starts on closed days', () => {
    const { weeks } = capacityPlan(data(30, 30), [
      event('build', '2026-12-21', '2026-12-24'), event('install', '2026-12-25'),
    ], start, 1, {}, start, crew)
    expect(weeks[0].days.map(d => d.planned.shop)).toEqual([0, 10, 0, 10, 10, 0, 0])
    expect(weeks[0].days.map(d => d.planned.install)).toEqual([0, 0, 0, 0, 0, 24, 6])
  })

  it('distributes detailed tasks on selected working days without changing estimated hours', () => {
    const source = data(18, 36)
    source.tasks = [task('Manufacture Kitchen', '2026-12-21', 2), task('Install millwork', '2026-12-24', 2)]
    const { weeks } = capacityPlan(source, [], start, 2, {}, start, crew)
    expect(weeks[0].days.map(d => d.planned.shop)).toEqual([0, 0, 0, 9, 0, 0, 9])
    expect(weeks[0].days[6].planned.install).toBe(18)
    expect(weeks[1].days[0].planned.install).toBe(18)
    expect(weeks.map(w => w.planned)).toEqual([{ shop: 18, install: 18 }, { shop: 0, install: 18 }])
  })
})

describe('capacity estimates', () => {
  const assembly = { id: 'a', build_minutes: 60, install_minutes: 30, pricing_unit: 'EA' } as Assembly
  const room = (id: string, option = false, co: string | null = null) =>
    ({ id, bid_id: job.id, name: id, is_alternate: option, change_order_id: co, multiplier: 2 } as Area)
  const areas = [room('base'), room('option', true), room('rejected', true), room('approved', true, 'c'), room('draft', false, 'd')]
  const rows: Parameters<typeof calculateCapacityEstimates>[1] = {
    areas, assemblies: [assembly],
    lines: areas.map(area => ({ area_id: area.id, kind: 'assembly', assembly_id: assembly.id, quantity: 3 } as LineItem)),
    changes: [{ bid_id: job.id, id: 'c', status: 'approved' }, {bid_id: job.id, id: 'd', status: 'draft'}],
    scopes: [{ bid_id: job.id, accepted_option_ids: ['option'], excluded_option_ids: ['rejected'], unresolved_options: [] }],
  }
  it('honors accepted options and approved changes, excluding drafts and rejected options', () => {
    const result = calculateCapacityEstimates([job], rows).get(job.id)!
    expect(result).toMatchObject({ shop: 18, install: 9, confirmed: true, issues: [] })
    expect(result.rooms.map(r => r.name)).toEqual(['base', 'option', 'approved'])
  })
  it('honors frozen approval hours and install exclusions independently of the base job', () => {
    const altered = { ...job, adders: { ...job.adders, install: false, change_orders: {
      c: { enabled: job.adders, approved: { shopHours: 10, installHours: 8, itemSubtotal: 0, installLaborCost: 0,
        adders: [{ key: 'install' as const, label: 'Install', price: 0, cost: 0, enabled: true }] } },
    } } }
    expect(calculateCapacityEstimates([altered], rows).get(job.id)).toMatchObject({ shop: 22, install: 8 })
    expect(calculateCapacityEstimates([{ ...job, adders: { ...job.adders, install: false } }], rows).get(job.id)?.install).toBe(0)
  })
  it('flags provisional scope and missing labor without inventing demand', () => {
    const result = calculateCapacityEstimates([job], { ...rows, assemblies: [], scopes: [] }).get(job.id)!
    expect(result).toMatchObject({ shop: 0, install: 0, confirmed: false })
    expect(result.issues.join(' ')).toContain('No production hours')
  })
})
