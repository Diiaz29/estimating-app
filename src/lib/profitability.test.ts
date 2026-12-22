import { describe, expect, it, vi } from 'vitest'
import { profitabilityRows, loadProfitability } from './profitability'
import { savedEstimate, type ProfitRevision } from './profitabilitySnapshot'
import { supabase } from './supabase'
import type { Bid } from './types'

vi.mock('./supabase', () => ({ supabase: { from: vi.fn() } }))

type Ledger = Parameters<typeof profitabilityRows>[1]
const bid = { id: 'a', job_number: '26-001', status: 'won', completed_at: '2026-12-01T13:00:00Z' } as Bid
const revision: ProfitRevision = {
  bid_id: 'a', rev_number: 1, contract_amount: 1000, true_cost: 700, profit: 300, margin_pct: .3,
  snapshot: {
    settings: { cost_shop_rate: 25 },
    costBreakdown: { materials: 300, shopHours: 8, shopLabor: 200, install: 110, delivery: 50, travel: 40, subs: 0, other: 0 },
    installHours: 4, installLaborCost: 100,
  },
}
const award = { bid_id: 'a', revision_number: 1, contract_amount: 1000, proposal_amount: 1000, selected_options: [] }
const ledger: Ledger = {
  awards: [award], changes: [], revisions: [revision], manual: [], currentRate: 99,
  entries: [
    { bid_id: 'a', kind: 'shop', hours: 4 }, { bid_id: 'a', kind: 'shop', hours: 3 },
    { bid_id: 'a', kind: 'field', hours: 5 }, { bid_id: 'a', kind: 'site_visit', hours: 4 },
    { bid_id: 'a', kind: 'punch_list', hours: 2 },
  ],
  receipts: [
    { bid_id: 'a', category: 'materials', amount: 280 }, { bid_id: 'a', category: 'materials', amount: 30 },
    { bid_id: 'a', category: 'delivery', amount: 40 }, { bid_id: 'a', category: 'travel', amount: 50 },
  ],
}
const report = (input: Partial<Ledger> = {}) => profitabilityRows([bid], { ...ledger, ...input })[0]

describe('completed job profitability', () => {
  it('uses the awarded numbered revision even if there is newer work, and never reprices at current rates', () => {
    const result = report({
      revisions: [{ ...revision, rev_number: 3, true_cost: 800 }, revision],
      changes: [
        { id: 'x', bid_id: 'a', status: 'approved', amount: 150 },
        { id: 'y', bid_id: 'a', status: 'approved', amount: -50 },
        { id: 'z', bid_id: 'a', status: 'draft', amount: 200 },
      ],
    })
    expect(result).toMatchObject({
      complete: true, revenue: 1100, original: 1000, changes: 100, changeCount: 2,
      estimatedRevenue: 1000, estimatedCost: 700, estimatedProfit: 300, estimatedMargin: .3,
      actualCost: 700, actualProfit: 400, actualMargin: 400 / 1100, rate: 25, rateSource: 'snapshot',
    })
    expect(result.costs.find(c => c.key === 'travel')).toMatchObject({ estimated: 50, actual: 50 })
    expect(result.hours.map(h => h.actual)).toEqual([7, 5])
  })
  it('uses explicit manual zero overrides and honors receipt credits', () => {
    const result = report({
      manual: [{ bid_id: 'a', shop_hours: 0, install_hours: null }],
      receipts: [...ledger.receipts, { bid_id: 'a', category: 'other', amount: -20 }],
    })
    expect(result.actualCost).toBe(505)
    expect(result.hours.map(h => h.manual)).toEqual([true, false])
  })
  it('keeps a legacy comparison separate from confirmed profitability', () => {
    const result = report({ awards: [], revisions: [revision, { ...revision, rev_number: 2, contract_amount: 1250 }] })
    expect(result).toMatchObject({ accepted: false, revision: 2, revenue: 1250, actualProfit: 550, complete: false, costsComplete: true })
  })
  it('does not pair a manual award with an unrelated revision or claim today’s rate was saved', () => {
    expect(report({ awards: [{ ...award, revision_number: null }] })).toMatchObject({
      estimatedCost: null, estimatedMargin: null, revision: null, rate: 99, rateSource: 'current', complete: false,
    })
    expect(report({ revisions: [], currentRate: null })).toMatchObject({
      rate: null, actualCost: null, actualProfit: null, recordedCost: 400,
    })
  })
  it('does not add approved changes again when a legacy proposal includes them', () => {
    const area = { id: 'a', change_order_id: 'co', multiplier: 1, is_alternate: false }
    const input: Partial<Ledger> = {
      changes: [{ id: 'co', bid_id: 'a', status: 'approved', amount: 80 }],
      revisions: [{ ...revision, snapshot: { ...revision.snapshot, areas: [area] } }],
    }
    const legacy = report({ ...input, awards: [] })
    expect(legacy).toMatchObject({ estimatedRevenue: 1000, changes: 80, original: null, revenue: null, actualProfit: null })
    expect(legacy.issues.join(' ')).toContain('already includes')
    expect(report(input).complete).toBe(false)
    expect(report({ ...input, awards: [{ ...award, contract_amount: 920 }] })).toMatchObject({ complete: true, revenue: 1000 })
  })
  it('counts a change still shown as an option in the saved base proposal exactly once', () => {
    const area = { id: 'a', change_order_id: 'co', multiplier: 1, is_alternate: true }
    const result = report({
      awards: [],
      changes: [{ id: 'co', bid_id: 'a', status: 'approved', amount: 80 }],
      revisions: [{ ...revision, snapshot: { ...revision.snapshot, areas: [area] } }],
    })
    expect(result).toMatchObject({ estimatedRevenue: 1000, changes: 80, revenue: 1080, actualProfit: 380, complete: false })
  })
  it('never substitutes a new estimate or zero for a missing approved amount', () => {
    expect(report({ changes: [{ id: 'x', bid_id: 'a', status: 'approved', amount: null }] })).toMatchObject({
      complete: false, changes: null, revenue: null, actualProfit: null, actualMargin: null,
    })
  })
  it('surfaces recorded costs but withholds profits when expenses or time are missing', () => {
    for (const input of [
      { receipts: [] }, { receipts: ledger.receipts.slice(2) }, { entries: ledger.entries.slice(2) },
      { entries: ledger.entries.slice(0, 2) }, { receipts: [{ ...ledger.receipts[0], amount: null }] },
    ]) {
      const result = report(input)
      expect(result.recordedCost).toBeGreaterThan(0)
      expect(result).toMatchObject({ complete: false, costsComplete: false, actualCost: null, actualProfit: null, actualMargin: null })
      expect(result.issues.length).toBeGreaterThan(0)
    }
    const partial = report({ receipts: [...ledger.receipts, { bid_id: 'a', category: 'materials', amount: null }] })
    expect(partial.costs.find(c => c.key === 'materials')?.actual).toBeNull()
    expect(partial.recordedCost).toBe(700)
    expect(report({ receipts: [], entries: [] }).recordedCost).toBeNull()
  })
  it('excludes active jobs, unrelated activity and bids that were never won', () => {
    const rows = profitabilityRows([bid, { ...bid, id: 'b', completed_at: null }, { ...bid, id: 'c', status: 'lost' }], {
      ...ledger, entries: [...ledger.entries, { bid_id: 'b', hours: 200, kind: 'shop' }],
      receipts: [...ledger.receipts, { bid_id: 'c', category: 'materials', amount: 1000 }],
    })
    expect(rows).toHaveLength(1)
    expect(rows[0].actualCost).toBe(700)
  })
  it('accepts a supply-only job without requiring field time', () => {
    const result = report({
      entries: ledger.entries.slice(0, 2),
      revisions: [{ ...revision, snapshot: { settings: { cost_shop_rate: 25 }, adders: [{ key: 'install', enabled: false, cost: 500 }] } }],
    })
    expect(result).toMatchObject({ actualCost: 575, complete: true })
    expect(result.hours[1]).toMatchObject({ estimated: 0, actual: null })
  })
})

describe('legacy saved estimates', () => {
  const old: ProfitRevision = {
    ...revision,
    snapshot: {
      settings: { cost_shop_rate: 25, price_shop_rate: 50, material_markup: 1.5, fuel_cost_per_mile: .5 },
      bid: { distance_miles: 10 },
      adders: [
        { key: 'install', enabled: true, cost: 110 }, { key: 'per_diem', enabled: true, cost: 40 },
        { key: 'delivery', enabled: true, cost: 50 },
        ...['lodging','general_conditions','insurance','punch'].map(key => ({ key, enabled: false, cost: 99 })),
      ],
      areas: [{ id: 'room', multiplier: 1, is_alternate: false, change_order_id: null }],
      lines: [{ area_id: 'room', kind: 'assembly', quantity: 1, unit_cost: null, unit_price: null, rate_override: null }],
      display: { areas: [{ is_alternate: false, lines: [{ detail: { laborPrice: 400, materials: [{ price: 450 }] } }] }] },
    },
  }
  it('uses only reconciled historical line details and charges', () => {
    expect(savedEstimate(old)).toMatchObject({
      shopHours: 8, installHours: 4, costs: { materials: 300, shop: 200, install: 100, travel: 50, delivery: 50 },
    })
  })
  it('keeps the frozen total, leaving unknown category splits blank', () => {
    for (const r of [{ ...old, snapshot: { ...old.snapshot, display: undefined } }, { ...old, true_cost: 735 }]) {
      expect(savedEstimate(r)).toMatchObject({ cost: r.true_cost, costs: { shop: null, materials: null, delivery: 50 } })
    }
  })
})

describe('loading job ledgers', () => {
  it('rejects incomplete pages rather than totaling a truncated history', async () => {
    const range = vi.fn().mockResolvedValue({ data: [], count: 2 })
    const query = { select: vi.fn(), in: vi.fn(), eq: vi.fn(), order: vi.fn(), not: vi.fn(), maybeSingle: vi.fn(), range }
    for (const fn of [query.select, query.in, query.eq, query.order, query.not]) fn.mockReturnValue(query)
    query.maybeSingle.mockResolvedValue({ data: { value: 10 } })
    vi.mocked(supabase!.from).mockReturnValue(query as never)
    expect(await loadProfitability([])).toEqual([])
    await expect(loadProfitability([bid])).rejects.toThrow('could not be verified')
  })
})
