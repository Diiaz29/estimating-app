import { describe, expect, it, vi } from 'vitest'
import { contractBreakdown } from './contractBreakdown'
import type { BidPricing, PricingContext } from './pricing'
import type { Area, Bid, ChangeOrder } from './types'

vi.mock('./supabase', () => ({ supabase: null }))

const kitchen = { id: 'k', name: 'Kitchen', multiplier: 2, is_alternate: false, change_order_id: null } as Area
const island = { id: 'i', name: 'Island', multiplier: 1, is_alternate: true, change_order_id: null } as Area
const pricing = {
  areaTotals: new Map([['k', { price: 900 }]]), alternateAllIn: new Map([['i', 250]]), cabinetTotal: 900,
  adders: [{ key: 'install', label: 'Installation', enabled: true, price: 150 }, { key: 'delivery', label: 'Delivery', enabled: false, price: 80 }],
  adjustment: -50, contractAmount: 1000,
} as unknown as BidPricing
const ctx = { settings: { tax_rate: 0.08 } } as unknown as PricingContext
const co = (over: Partial<ChangeOrder>) => ({ id: 'c' + over.co_number, status: 'approved', title: 'Shelf', amount: 300, ...over } as ChangeOrder)
const run = (revenue: object, bid: object = {}, changeOrders: ChangeOrder[] = []) => contractBreakdown({
  bid: { status: 'working', tax_exempt: false, adjustment_note: null, ...bid } as Bid,
  scope: { areas: [kitchen, island], included: [kitchen] }, linesByArea: new Map(), ctx, pricing, changeOrders,
  revenue: { amount: 1000, source: 'working', original: null, approvedChanges: null, note: '', ...revenue } as never,
}).map(r => [r.label, r.value])

describe('what the customer pays', () => {
  it('lists rooms, switched-on added costs and the discount of an estimate, then tax and options', () => {
    expect(run({})).toEqual([
      ['Kitchen (×2)', 900], ['Cabinet work', 900], ['Installation', 150], ['Discount', -50],
      ['Contract amount', 1000], ['Tax', 80], ['Total with tax', 1080], ['Options, all-in (not in contract)', 250],
    ])
  })
  it('lists the accepted contract and approved changes instead of rooms once awarded', () => {
    expect(run({ source: 'accepted', original: 700, amount: 1000 }, { status: 'won', tax_exempt: true }, [co({ co_number: 1 })])).toEqual([
      ['Accepted original contract', 700], ['Approved CO #1 — Shelf', 300],
      ['Contract amount', 1000], ['Tax (exempt)', 0], ['Total with tax', 1000], ['Unaccepted options (not in production)', 250],
    ])
  })
  it('shows today’s estimate beside a saved amount, because the two can differ', () => {
    const rows = run({ source: 'revision', amount: 950 })
    expect(rows).toContainEqual(['Working estimate at today’s prices', 1000])
    expect(rows).toContainEqual(['Contract amount', 950])
  })
  it('never fills in a contract amount that is missing', () => {
    const rows = run({ source: 'unavailable', amount: null }, { status: 'won' })
    for (const label of ['Contract amount', 'Tax', 'Total with tax']) expect(rows).toContainEqual([label, null])
  })
})
