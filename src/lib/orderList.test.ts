import { describe, expect, it } from 'vitest'
import type { MaterialRequest } from './materialRequests'
import { daysAgo, daysLate, groupOrders, sortOrders, stockNeed } from './orderList'

const row = (fields: Partial<MaterialRequest>): MaterialRequest => ({
  id: '1', bid_id: null, title: 'Glue', quantity: 1, unit: 'gal', notes: '', status: 'requested', expected_on: null,
  ordered_at: null, delivered_at: null, requested_by: null, created_at: '2026-12-01T12:00:00Z', updated_at: '', ...fields,
})

describe('material order list', () => {
  it('counts days late only for orders still on their way', () => {
    expect(daysLate(row({ status: 'ordered', expected_on: '2026-12-23' }), '2026-12-25')).toBe(2)
    expect(daysLate(row({ status: 'ordered', expected_on: '2026-12-25' }), '2026-12-25')).toBe(0)
    expect(daysLate(row({ status: 'delivered', expected_on: '2026-12-23' }), '2026-12-25')).toBe(0)
    expect(daysLate(row({ status: 'ordered' }), '2026-12-25')).toBe(0)
  })

  it('splits orders for jobs from the shop', () => {
    const rows = [row({ id: '1' }), row({ id: '2', bid_id: 'b' }), row({ id: '3', bid_id: 'a' })]
    expect(groupOrders(rows).map(g => [g.title, g.rows.map(r => r.id).join('')])).toEqual([['For jobs', '23'], ['For the shop', '1']])
    expect(groupOrders(rows.slice(0, 1))).toHaveLength(1)
  })

  it('counts days across a clock change', () => {
    expect(daysLate(row({ status: 'ordered', expected_on: '2026-03-07' }), '2026-03-09')).toBe(2)
    expect(daysAgo(new Date(2026, 9, 31, 23).toISOString(), '2026-11-02')).toBe('2 days ago')
    expect(daysAgo(new Date(2026, 10, 2, 1).toISOString(), '2026-11-02')).toBe('today')
  })

  it('puts the longest wait first, and orders without a date after dated ones', () => {
    const old = row({ id: 'old', created_at: '2026-11-01T00:00:00Z' }), recent = row({ id: 'new' })
    expect(sortOrders([recent, old], 'requested').map(r => r.id)).toEqual(['old', 'new'])
    const dated = row({ id: 'dated', expected_on: '2026-12-30' })
    expect(sortOrders([recent, dated], 'ordered').map(r => r.id)).toEqual(['dated', 'new'])
  })

  it('takes shop orders already placed off what a stock item needs', () => {
    const item = { title: 'Contact  adhesive', unit: 'gal' as const, on_hand: 2, minimum: 7 }
    const orders = [
      row({ title: 'contact adhesive', quantity: 3 }),
      row({ title: 'contact adhesive', quantity: 9, bid_id: 'job' }),
      row({ title: 'contact adhesive', quantity: 9, status: 'delivered' }),
      row({ title: 'contact adhesive', quantity: 9, unit: 'case' }),
    ]
    expect(stockNeed(item, orders)).toEqual({ short: 5, coming: 3, toOrder: 2 })
    expect(stockNeed({ ...item, on_hand: 7 }, orders).toOrder).toBe(0)
  })
})
