import { describe, expect, it } from 'vitest'
import { buildTimeRow, combined, groupOf, overBy, productTimes, type BuildTimeJob, type TimedAssembly } from './buildTimes'
import { buildContext, priceBid } from './pricing'
import type { Area, Assembly, Bid, LineItem } from './types'

const library = new Map<string, TimedAssembly>([
  { id: 'base', name: 'Base', category: 'Base Cabinets', pricing_unit: 'EA', build_minutes: 120, install_minutes: 30 },
  { id: 'top', name: 'Top', category: 'Countertops', pricing_unit: 'SF', build_minutes: 30, install_minutes: 10 },
].map(a => [a.id, a as TimedAssembly]))
const area = (id: string, more: Partial<Area> = {}) => ({ id, bid_id: 'job', name: id, multiplier: 1, is_alternate: false, change_order_id: null, ...more }) as Area
const line = (area_id: string, assembly_id: string | null, quantity: number, kind = 'assembly') => ({ id: area_id + assembly_id + kind, area_id, assembly_id, quantity, kind, name: null }) as LineItem
const time = (hours: number, kind = 'shop', note: string | null = null) => ({ bid_id: 'job', kind, hours, note })
const job = (more: Partial<BuildTimeJob> = {}): BuildTimeJob => ({
  bid: { id: 'job', job_number: '1', name: 'Job', completed_at: '2026-01-01', adders: { install: true } as Bid['adders'] },
  areas: [area('a')], lines: [line('a', 'base', 5)], award: null, changes: [], entries: [], typed: null, ...more,
})
const row = (more?: Partial<BuildTimeJob>) => buildTimeRow(job(more), library)

describe('build times', () => {
  it('plans the same hours as the estimate, with typical rooms and without options', () => {
    const areas = [area('a', { multiplier: 3 }), area('option', { is_alternate: true })]
    const lines = [line('a', 'base', 2), line('a', 'top', 12), line('option', 'base', 9)]
    const result = row({ areas, lines })
    const priced = priceBid({ ...job().bid, labor_heads: 1, install_heads: 1 } as Bid, areas,
      new Map(areas.map(a => [a.id, lines.filter(l => l.area_id === a.id)])), buildContext([], [...library.values()] as Assembly[], [], [], [], new Map(), new Map(), []))
    expect(result.shop.planned).toBe(30)
    expect(result.shop.planned).toBeCloseTo(priced.costBreakdown.shopHours)
    expect(result.install.planned).toBeCloseTo(priced.installHours)
  })

  it('counts accepted options and approved change orders only', () => {
    const areas = [area('a'), area('yes', { is_alternate: true }), area('co', { change_order_id: 'c1' }), area('draft', { change_order_id: 'c2' })]
    const result = row({
      areas, lines: areas.map(a => line(a.id, 'base', 1)),
      award: { accepted_option_ids: ['yes'], excluded_option_ids: [], unresolved_options: [] },
      changes: [{ id: 'c1', status: 'approved' }, { id: 'c2', status: 'draft' }],
    })
    expect(result.shop.planned).toBe(6)
  })

  it('compares logged hours with the build time', () => {
    const result = row({ entries: [time(8), time(4.5), time(3, 'field'), time(9, 'site_visit'), time(9, 'punch_list')] })
    expect(result.shop).toEqual({ planned: 10, real: 12.5, problem: null })
    expect(result.install.real).toBe(3)
    expect(overBy(result.shop)).toBeCloseTo(0.25)
  })

  it('leaves out an entry longer than a day and holds the job back until it is fixed', () => {
    const result = row({ entries: [time(8), time(200)] })
    expect(result.shop.real).toBe(8)
    expect(result.shop.problem).toContain('200')
    expect(overBy(result.shop)).toBeNull()
    expect(combined([result], 'shop').jobs).toBe(0)
    expect(groupOf(row({ entries: [time(200)] }))).toBe('finished')
  })

  it('counts shop time noted as install as install, but not other notes', () => {
    const result = row({ entries: [time(8, 'shop', 'INSTALL FIN'), time(2, 'shop', ' install '), time(5, 'shop', 'install hinges')] })
    expect(result.shop.real).toBe(5)
    expect(result.install.real).toBe(10)
    expect(result.notes.join()).toContain('10 hours')
  })

  it('uses a typed total over the log, unless it just repeats the estimate', () => {
    expect(row({ entries: [time(8)], typed: { bid_id: 'job', shop_hours: 14, install_hours: null } }).shop).toEqual({ planned: 10, real: 14, problem: null })
    expect(overBy(row({ typed: { bid_id: 'job', shop_hours: 10, install_hours: null } }).shop)).toBeNull()
  })

  it('combines finished jobs only, weighted by hours', () => {
    const rows = [
      row({ entries: [time(20)] }),
      row({ lines: [line('a', 'base', 15)], entries: [time(24), time(6)] }),
      row({ entries: [time(24)], bid: { ...job().bid, completed_at: null } }),
      row(),
    ]
    expect(combined(rows, 'shop')).toEqual({ jobs: 2, planned: 40, real: 50, over: 0.25 })
    expect(combined(rows, 'install').over).toBeNull()
    expect(rows.map(groupOf)).toEqual(['finished', 'finished', 'open', 'missing'])
  })

  it('times a product only when it had the whole job', () => {
    const alone = row({ entries: [time(15)] })
    const mixed = row({ lines: [line('a', 'base', 5), line('a', 'top', 5)], entries: [time(15)] })
    const withExtra = row({ lines: [line('a', 'base', 5), line('a', null, 1, 'manual')], entries: [time(15)] })
    expect(withExtra.notes.join()).toContain('one-off')
    expect(productTimes([alone, alone, mixed, withExtra])).toEqual([expect.objectContaining({ id: 'base', jobs: 2, quantity: 10, minutes: 120, realMinutes: 180 })])
  })

  it('expects no install hours when install is not in the job', () => {
    expect(row({ bid: { ...job().bid, adders: { install: false } as Bid['adders'] } }).install.planned).toBe(0)
  })
})
