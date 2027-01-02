import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Bid } from './types'

type Row = Record<string, unknown>
let tables: Record<string, Row[]> = {}
let written: { table: string; rows: Row[] }[] = []
let refuse: string | null = null
let canDelete = true

/** Just enough of the client for a copy: filters are ignored except by the seeded rows. */
function from(table: string) {
  const reading = { data: tables[table] ?? [], error: null as { message: string } | null }
  let result: { data: unknown; error: { message: string } | null } = reading
  const query = {
    select: () => query, eq: () => query, is: () => query, in: () => query, order: () => query, single: () => query,
    insert: (input: Row | Row[]) => {
      const rows = Array.isArray(input) ? input : [input]
      if (refuse === table) result = { data: null, error: { message: 'refused' } }
      else { written.push({ table, rows }); result = { data: { id: `new-${table}` }, error: null } }
      return query
    },
    delete: () => { result = { data: canDelete ? [{ id: 'new-bids' }] : [], error: null }; return query },
    then: (done: (value: typeof result) => unknown) => Promise.resolve(result).then(done),
  }
  return query
}
vi.mock('./supabase', () => ({ supabase: { from } }))
const { adjustmentWithoutChangeOrders, duplicateBid } = await import('./duplicateBid')

const source = { id: 'old', name: 'Lobby', adders: { install: true, change_orders: { co: {} } }, price_adjustment: 150, shop_rate_override: 90 } as unknown as Bid
const saved = (table: string) => written.filter(w => w.table === table).flatMap(w => w.rows)

beforeEach(() => {
  written = []; refuse = null; canDelete = true
  tables = {
    bids: [{ job_number: '26-001' }],
    change_orders: [{ price_adjustment: -100 }],
    areas: [{ id: 'a', name: 'Room A' }, { id: 'b', name: 'Room B' }],
    line_items: [{ id: 'l1', area_id: 'a', quantity: 2 }, { id: 'l2', area_id: 'b', quantity: 3 }],
  }
})

describe('duplicateBid', () => {
  it('takes approved change order adjustments back out', async () => {
    expect(adjustmentWithoutChangeOrders(150, [{ price_adjustment: -100 }, { price_adjustment: null }])).toBe(250)
    await duplicateBid(source, true)
    expect(saved('bids')[0]).toMatchObject({ price_adjustment: 250, status: 'received', adders: { install: true } })
    expect(saved('bids')[0].adders).not.toHaveProperty('change_orders')
  })
  it('keeps the shop rate only for someone who may set it', async () => {
    await duplicateBid(source, true)
    expect(saved('bids')[0].shop_rate_override).toBe(90)
    written = []
    await duplicateBid(source, false)
    expect(saved('bids')[0]).not.toHaveProperty('shop_rate_override')
  })
  it('puts each item in its own room', async () => {
    await duplicateBid(source, true)
    expect(written.filter(w => w.table === 'line_items').map(w => w.rows)).toEqual([[{ area_id: 'new-areas', quantity: 2 }], [{ area_id: 'new-areas', quantity: 3 }]])
  })
  it('never passes off half a copy as finished', async () => {
    refuse = 'line_items'
    await expect(duplicateBid(source, true)).rejects.toThrow('The copy was not made. refused')
    canDelete = false
    await expect(duplicateBid(source, false)).rejects.toThrow('is missing rooms or items')
  })
})
