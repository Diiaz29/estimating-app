import { describe, expect, it } from 'vitest'
import { creditNote, jobCostRows, jobSpending, priceParts, roomHours } from './moneyParts'
import { buildContext, priceBid } from './pricing'
import type { Area, Assembly, AssemblyMaterial, Bid, LineItem, Material, Setting } from './types'

const setting = (key: string, value: number) => ({ key, label: key, group_name: 't', value, format: 'number', sort_order: 0 }) as Setting
const ctx = buildContext(
  [setting('material_markup', 1.5), setting('price_shop_rate', 60), setting('install_rate', 40), setting('sub_markup', 1.2), setting('insurance_pct', .1)],
  [{ id: 'cab', name: 'Cabinet', category: 'Base', pricing_unit: 'EA', build_minutes: 60, install_minutes: 30, typical_width_in: 24 } as unknown as Assembly],
  [{ id: 'r', assembly_id: 'cab', material_id: 'm', slot: null, qty: 1, waste_pct: 0 } as unknown as AssemblyMaterial],
  [{ id: 'm', name: 'Ply', cost: 80, cost_updated_at: null } as unknown as Material], [], new Map(), new Map(), [], null)
const area = (id: string, more = {}) => ({ id, name: id, multiplier: 1, is_alternate: false, change_order_id: null, ...more }) as unknown as Area
const line = (area_id: string, more: object) => ({ id: Math.random().toString(), area_id, quantity: 1, kind: 'assembly', assembly_id: 'cab', rate_override: null, unit_price: null, unit_cost: null, markup_override: null, ...more }) as unknown as LineItem
const off = { install: false, delivery: false, design: false, punch: false, per_diem: false, lodging: false, general_conditions: false, insurance: false }
const bid = (more = {}) => ({ id: 'b', adders: { ...off, install: true, insurance: true }, price_adjustment: 0, distance_miles: 0, ...more }) as unknown as Bid
const get = (rows: { name: string; amount: number }[], name: string) => rows.find(r => r.name === name)?.amount
const sum = (rows: { amount: number }[]) => rows.reduce((t, r) => t + r.amount, 0)

describe('priceParts', () => {
  const areas = [area('a', { multiplier: 2 }), area('option', { is_alternate: true })]
  const lines = new Map([
    ['a', [line('a', {}), line('a', { rate_override: 90 }), line('a', { kind: 'sub', unit_price: 100 }), line('a', { kind: 'manual', unit_price: 25 })]],
    ['option', [line('option', { quantity: 50 })]],
  ])
  it('adds up to the rooms and added costs, without options, discounts or the hidden adjustment', () => {
    const pricing = priceBid(bid({ price_adjustment: -50, hidden_adjustment: 30 }), areas, lines, ctx)
    const parts = priceParts(areas, lines, ctx, pricing)
    expect(sum(parts)).toBeCloseTo(pricing.cabinetTotal + pricing.addersTotal)
    expect(get(parts, 'Subcontractors')).toBeCloseTo(240)
    expect(get(parts, 'One-off items')).toBeCloseTo(50)
    expect(get(parts, 'Install')).toBeCloseTo(80)
    expect(parts.some(p => p.name === 'Delivery')).toBe(false)
  })
  it('splits the hours by room, adding up to the bid and leaving out options', () => {
    const more = [...areas, area('b'), area('empty')]
    const withB = new Map([...lines, ['b', [line('b', { quantity: 3 })]]])
    const pricing = priceBid(bid(), more, withB, ctx), rooms = roomHours(more, withB, ctx)
    expect(rooms).toEqual([{ id: 'a', name: 'a', shop: 4, install: 2 }, { id: 'b', name: 'b', shop: 3, install: 1.5 }])
    expect(rooms.reduce((t, r) => t + r.shop, 0)).toBeCloseTo(pricing.costBreakdown.shopHours)
    expect(rooms.reduce((t, r) => t + r.install, 0)).toBeCloseTo(pricing.installHours)
  })
  it('shares a typed-in rate between materials and labor', () => {
    const parts = priceParts(areas, lines, ctx, { adders: [] })
    // worked out: 120 materials and 60 labor each; the typed-in 90 splits 60 and 30
    expect(get(parts, 'Materials')).toBeCloseTo(2 * (120 + 60))
    expect(get(parts, 'Shop labor')).toBeCloseTo(2 * (60 + 30))
  })
})

it('lists every cost of a job, and tells nothing recorded from zero', () => {
  const costs = jobCostRows({ materials: 600, delivery: 5, travel: 6, subs: 7, other: 8 }, [
    { category: 'materials', amount: 300 }, { category: 'materials', amount: 200 }, { category: 'materials', amount: null }, { category: 'travel', amount: -20 }, { category: 'other', amount: 10 }], [
    { label: 'Shop labor', estimated: 1, actual: 200 }, { label: 'Install labor', estimated: 1, actual: null }, { label: 'Overhead (shop + install)', estimated: 1, actual: null }])
  expect(costs.map(r => r.name)).toEqual(['Materials', 'Shop labor', 'Install labor', 'Overhead', 'Delivery', 'Travel', 'Subcontractors', 'Other costs'])
  expect(costs.map(r => r.from)).toEqual(['materials', 'shop', 'install', 'overhead', 'delivery', 'travel', 'subs', 'other'])
  expect(costs[0]).toMatchObject({ estimated: 600, actual: 500 })
  expect(costs[4].actual).toBeNull()
  const rows = jobSpending(costs)
  expect(sum(rows)).toBe(690)
  expect(creditNote(rows)).toBe('Not in the circle: Travel \u2212$20.')
  expect(creditNote(rows.filter(r => r.amount >= 0))).toBeNull()
})
