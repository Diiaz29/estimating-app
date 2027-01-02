import { describe, expect, it } from 'vitest'
import { buildItem, comingDates, dateLine, roomSwaps, shopJobList, type ShopDate, type ShopLine } from './shopJobs'

const today = '2026-12-26'
const date = (bid_id: string, kind: ShopDate['kind'], event_date: string, end_date = event_date): ShopDate => ({ bid_id, kind, event_date, end_date })
const job = (id: string, name = id) => ({ id, name, job_number: id })

describe('shop jobs', () => {
  it('puts the soonest job first and jobs without a coming date last', () => {
    const rows = shopJobList([job('a'), job('b'), job('c'), job('d')], [
      date('a', 'build', '2026-12-30'), date('b', 'install', '2026-12-20'), date('c', 'install', '2026-12-25', '2026-12-27'), date('d', 'custom', '2026-12-26'),
    ], [], today)
    expect(rows.map(r => r.job.id)).toEqual(['c', 'a', 'b', 'd'])
    expect(rows[2].dates).toEqual([])
  })
  it('counts what is on the way and what is late', () => {
    const [row] = shopJobList([job('a')], [], [
      { bid_id: 'a', status: 'ordered', expected_on: '2026-12-24' }, { bid_id: 'a', status: 'ordered', expected_on: null },
      { bid_id: 'a', status: 'delivered', expected_on: '2026-12-24' }, { bid_id: null, status: 'ordered', expected_on: '2026-12-01' },
    ], today)
    expect([row.coming, row.late]).toEqual([2, 1])
  })
  it('says dates in words', () => {
    expect(dateLine(date('a', 'build', today), today)).toEqual({ what: 'Ready to ship', when: 'Today', now: true })
    expect(dateLine(date('a', 'install', '2026-12-25', '2026-12-27'), today).when).toMatch(/^Now, until /)
    expect(dateLine(date('a', 'install', '2026-12-25', today), today).when).toBe('Today')
    expect(dateLine(date('a', 'install', '2026-12-29', '2026-12-30'), today).when).toMatch(/29 to .*30$/)
    expect(comingDates([date('a', 'install', '2026-12-29'), date('a', 'build', '2026-12-29')], today).map(d => d.kind)).toEqual(['build', 'install'])
  })
})

describe('what to build', () => {
  const line = (fields: Partial<ShopLine>): ShopLine => ({ id: 'l', area_id: 'r', kind: 'assembly', assembly_id: 'x', name: null, quantity: 3, entry_mode: 'unit', entry_value: null, sort_order: 0, ...fields })
  const assemblies = new Map([['x', { id: 'x', name: 'Base, 2 door', category: 'Base cabinets', pricing_unit: 'EA' }], ['t', { id: 't', name: 'Top', category: 'Tops', pricing_unit: 'LF' }]])
  it('shows a count or a length', () => {
    expect(buildItem(line({}), assemblies)).toEqual({ name: 'Base, 2 door', quantity: '3' })
    expect(buildItem(line({ assembly_id: 't', quantity: 14 }), assemblies).quantity).toBe('14 ft')
    expect(buildItem(line({ entry_mode: 'feet', entry_value: 12, quantity: 4 }), assemblies).quantity).toBe('12 ft')
    expect(buildItem(line({ kind: 'manual', assembly_id: null, name: 'Bench' }), assemblies).name).toBe('Bench')
  })
  it("uses the room's material before the job's, only where it is used", () => {
    const bom = [{ assembly_id: 'x', material_id: 'm1' }, { assembly_id: 't', material_id: 'm2' }]
    const swap = (from_material_id: string, to_material_id: string) => ({ from_material_id, to_material_id })
    expect(roomSwaps([line({})], bom, [swap('m1', 'job'), swap('m2', 'job')], [swap('m1', 'room')])).toEqual([swap('m1', 'room')])
    expect(roomSwaps([line({})], bom, [swap('m1', 'job')], [swap('m1', 'm1')])).toEqual([])
  })
})
