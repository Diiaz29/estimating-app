import { productionScope } from './productionScope'
import { groupPricingWarnings } from './pricingWarnings'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { buildContext, priceBid, priceChangeOrder, priceChangeOrderDetails, changeOrderAddedCostsTotal, changeOrderAdderSelection, baseAdderSelection, priceLine, resolveMaterialId } from './pricing'
import { cents } from './awardedContract'
import { actualsLaborCosts } from './actuals'
import type {
  AreaFinishOverride,
  Area,
  Assembly,
  AssemblyMaterial,
  Bid,
  BidAdders,
  BidFinish,
  Finish,
  LineItem,
  Material,
  Setting,
} from './types'

// Keep freshness checks deterministic as the calendar advances.
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-07-23T00:00:00Z'))
})
afterEach(() => vi.useRealTimers())

// Recent relative to the fixed test clock, unless a test says otherwise.
const FRESH = '2026-07-20T00:00:00Z'
const STALE = '2026-01-01T00:00:00Z'

// --- fixture builders -------------------------------------------------------

function setting(key: string, value: number): Setting {
  return { key, label: key, group_name: 'test', value, format: 'number', sort_order: 0 }
}

// A round, predictable set of rates so hand-computed expectations stay readable.
const SETTINGS: Setting[] = [
  setting('material_markup', 1.2),
  setting('sub_markup', 1.15),
  setting('price_shop_rate', 60),
  setting('cost_shop_rate', 30),
  setting('install_rate', 45),
  setting('fuel_price_per_mile', 1),
  setting('fuel_cost_per_mile', 0.5),
  setting('delivery_rate_in_town', 2),
  setting('delivery_rate_out_of_town', 4),
  setting('delivery_distance_threshold', 50),
  setting('equipment_kicker', 1300),
  setting('equipment_kicker_threshold_lf', 100),
  setting('design_hours_per_lf', 0.1),
  setting('punch_pct', 0.02),
  setting('per_diem_rate', 50),
  setting('per_diem_distance_threshold', 50),
  setting('per_diem_workday_hours', 10),
  setting('hotel_rate', 175),
  setting('gc_pct_price', 0.05),
  setting('gc_pct_cost', 0.05),
  setting('insurance_pct', 0.03),
  setting('overhead_pct', 0.1),
  setting('tax_rate', 0.0675),
  setting('price_staleness_days', 90),
]

const MELAMINE: Material = {
  id: 'mat-mel', category: 'panel', name: '3/4 Melamine', unit: 'sheet', cost: 40,
  supplier: 'ACME', notes: null, active: true, cost_updated_at: FRESH,
  created_at: FRESH, updated_at: FRESH,
}
const PREFIN: Material = { ...MELAMINE, id: 'mat-prefin', name: 'Prefinished Ply', cost: 60 }
const NO_COST: Material = { ...MELAMINE, id: 'mat-nocost', name: 'Mystery Panel', cost: null }

const LAMINATE: Finish = {
  id: 'fin-lam', type: 'Laminate', name: 'Std Laminate', brand: null, color_code: null,
  grade: null, unit: 'sq ft', cost: 2, supplier: null, default_slot: 'CABINET_LAM',
  active: true, cost_updated_at: FRESH,
}

// Base cabinet: EA, 60 build min, 30 install min, 24" typical width.
// BOM: 0.5 sheet melamine (no waste) + 6 sq ft CABINET_LAM slot (no waste).
const BASE_CAB: Assembly = {
  id: 'asm-base', category: 'Base Cabinets', name: 'Base Cabinet', description: null,
  pricing_unit: 'EA', build_minutes: 60, install_minutes: 30, typical_width_in: 24,
  width_confirmed: true, active: true, sort_order: 0,
}
const BASE_BOM: AssemblyMaterial[] = [
  { id: 'bom-1', assembly_id: 'asm-base', material_id: 'mat-mel', slot: null, label: 'Box', qty: 0.5, waste_pct: 0 },
  { id: 'bom-2', assembly_id: 'asm-base', material_id: null, slot: 'CABINET_LAM', label: 'Face', qty: 6, waste_pct: 0 },
]

const ALL_ADDERS: BidAdders = {
  install: true, delivery: true, design: true, punch: true,
  per_diem: true, lodging: true, general_conditions: true, insurance: true,
}
const NO_ADDERS: BidAdders = {
  install: false, delivery: false, design: false, punch: false,
  per_diem: false, lodging: false, general_conditions: false, insurance: false,
}

function makeBid(over: Partial<Bid> = {}): Bid {
  return {
    id: 'bid-1', job_number: '26-001', name: 'Test Job', status: 'working',
    due_at: null, address: null, distance_miles: 0, labor_heads: 1, install_heads: 1,
    tax_exempt: false, bid_value: null, drawings_date: null, adders: NO_ADDERS,
    inclusions: null, exclusions: null, notes: null, lost_reason: null,
    sent_at: null, followup_days: null, completed_at: null,
    price_adjustment: 0, adjustment_note: null, adjustment_visible: false, detail_breakdown: false, hidden_adjustment: 0,
    created_at: FRESH, updated_at: FRESH, ...over,
  }
}

function makeArea(over: Partial<Area> = {}): Area {
  return { id: 'area-1', bid_id: 'bid-1', name: 'Kitchen', sheet_ref: null, multiplier: 1, is_alternate: false, inclusions: null, exclusions: null, change_order_id: null, sort_order: 0, ...over }
}

function assemblyLine(over: Partial<LineItem> = {}): LineItem {
  return {
    id: 'line-1', area_id: 'area-1', kind: 'assembly', assembly_id: 'asm-base',
    name: null, quantity: 1, entry_mode: 'unit', entry_value: null, unit_price: null,
    unit_cost: null, rate_override: null, note: null, sort_order: 0, ...over,
  }
}

function ctxWith(opts: {
  materials?: Material[]
  finishes?: BidFinish[]
  materialOverrides?: Map<string, string>
  areaOverrides?: Map<string, Map<string, string>>
  shopRateOverride?: number | null
  areaFinishOverrides?: AreaFinishOverride[]
} = {}) {
  return buildContext(
    SETTINGS,
    [BASE_CAB],
    BASE_BOM,
    opts.materials ?? [MELAMINE, PREFIN, NO_COST],
    opts.finishes ?? [{ bid_id: 'bid-1', slot: 'CABINET_LAM', finish_id: 'fin-lam', finish: LAMINATE }],
    opts.materialOverrides,
    opts.areaOverrides,
    opts.areaFinishOverrides,
    opts.shopRateOverride,
  )
}

describe('Estimate pricing warning navigation', () => {
  it('keeps every occurrence of a missing finish across ordinary and change-order rooms', () => {
    const areas = [makeArea(), makeArea({ id: 'second', name: 'Lobby', sheet_ref: '2/A5.2', change_order_id: 'co-2', is_alternate: true })]
    const lines = new Map([
      ['area-1', [assemblyLine(), assemblyLine({ id: 'line-2' })]],
      ['second', [assemblyLine({ id: 'line-3', area_id: 'second' })]],
    ])
    const priced = priceBid(makeBid(), areas, lines, ctxWith({ finishes: [], materials: [{ ...MELAMINE, cost_updated_at: STALE }] }))
    const groups = groupPricingWarnings(priced.warnings)
    expect(groups.missing).toHaveLength(1)
    expect(groups.stale).toHaveLength(1)
    expect([...groups.missing[0].locations.keys()]).toEqual(['line-1', 'line-2', 'line-3'])
    expect(groups.missing[0].locations.get('line-2')).toMatchObject({ position: 2, item: 'Base Cabinet' })
    expect(groups.missing[0].locations.get('line-3')).toMatchObject({ areaName: 'Lobby', sheetRef: '2/A5.2', changeOrderId: 'co-2' })
    expect(groups.stale[0].locations.size).toBe(3)
  })

  it('separates identically named library records and never treats an old price as missing', () => {
    const groups = groupPricingWarnings(['a', 'a', 'b'].map(id => ({
      kind: 'stale', message: 'White laminate', ref: { table: 'finishes', id },
    })))
    expect(groups.stale.map(issue => issue.ref?.id)).toEqual(['a', 'b'])
    expect(groups.missing).toEqual([])
  })

  it('flags missing assemblies, manual prices and quotes, preserving explicit zero', () => {
    const lines = [
      assemblyLine({ assembly_id: null }),
      assemblyLine({ id: 'line-2', kind: 'manual', name: 'Hardware', assembly_id: null }),
      assemblyLine({ id: 'line-3', kind: 'sub', name: 'Granite', assembly_id: null }),
      assemblyLine({ id: 'line-4', kind: 'sub', name: 'Free sample', assembly_id: null, unit_price: 0 }),
    ]
    const priced = priceBid(makeBid(), [makeArea()], new Map([['area-1', lines]]), ctxWith())
    const groups = groupPricingWarnings(priced.warnings)
    expect(groups.missing.flatMap(issue => [...issue.locations.keys()])).toEqual(['line-1', 'line-2', 'line-3'])
    expect(groups.stale).toEqual([])
  })
})

// Hand-computed reference for ONE base cabinet with the fixture above:
//   material cost = 0.5×40 (melamine) + 6×2 (laminate) = 20 + 12 = 32
//   material price = 32 × 1.2 = 38.4
//   labor price = (60/60) × 60 = 60 ; labor cost = (60/60) × 30 = 30
//   line price = 38.4 + 60 = 98.4 ; line cost = 32 + 30 = 62
//   install hours = 30/60 = 0.5 ; lfEquivalent = 24/12 = 2
it('uses the job hourly charge without changing labor cost or other jobs', () => {
  const line = assemblyLine()
  const area = makeArea()
  const custom = priceLine(line, area, ctxWith({ shopRateOverride: 85.50 }))
  const standard = priceLine(line, area, ctxWith({ shopRateOverride: null }))
  expect(custom.laborPrice).toBe(85.50)
  expect(standard.laborPrice).toBe(60)
  expect(custom.laborCost).toBe(standard.laborCost)
  expect(custom.linePrice - standard.linePrice).toBeCloseTo(25.50)
  const fixed = assemblyLine({ rate_override: 150 })
  expect(priceLine(fixed, area, ctxWith({ shopRateOverride: 85.50 })).linePrice).toBe(150)
})

const ONE_CAB = { price: 98.4, cost: 62, materialCost: 32, installHours: 0.5, lf: 2 }

// --- priceLine --------------------------------------------------------------

describe('priceLine — assembly', () => {
  it('computes material/labor price and cost from the BOM and rates', () => {
    const p = priceLine(assemblyLine(), makeArea(), ctxWith())
    expect(p.materialCost).toBeCloseTo(ONE_CAB.materialCost, 6)
    expect(p.materialPrice).toBeCloseTo(38.4, 6)
    expect(p.laborPrice).toBeCloseTo(60, 6)
    expect(p.laborCost).toBeCloseTo(30, 6)
    expect(p.linePrice).toBeCloseTo(ONE_CAB.price, 6)
    expect(p.lineCost).toBeCloseTo(ONE_CAB.cost, 6)
    expect(p.installHours).toBeCloseTo(ONE_CAB.installHours, 6)
    expect(p.lfEquivalent).toBeCloseTo(ONE_CAB.lf, 6)
    expect(p.warnings).toHaveLength(0)
  })

  it('prices the stored total build and install minutes without multiplying by crew size', () => {
    const area = makeArea({ multiplier: 2 })
    const line = assemblyLine({ quantity: 3 })
    const ctx = ctxWith()
    const p = priceLine(line, area, ctx)
    expect(p.shopHours).toBe(6)
    expect(p.laborPrice).toBe(6 * 60)
    expect(p.laborCost).toBe(6 * 30)
    expect(p.installHours).toBe(3)
    expect(p.materialCost).toBe(6 * ONE_CAB.materialCost)
    const lines = new Map([[area.id, [line]]])
    const oneHead = priceBid(makeBid({ labor_heads: 1, install_heads: 1, adders: { ...NO_ADDERS, install: true } }), [area], lines, ctx)
    const multiHead = priceBid(makeBid({ labor_heads: 2, install_heads: 3, adders: { ...NO_ADDERS, install: true } }), [area], lines, ctx)
    expect(multiHead.cabinetTotal).toBe(p.linePrice)
    expect(multiHead.costBreakdown.shopHours).toBe(6)
    expect(multiHead.adders.find(adder => adder.key === 'install')?.price).toBe(3 * 45)
    expect(multiHead.contractAmount).toBe(oneHead.contractAmount)
    expect(multiHead.installHours).toBe(oneHead.installHours)
  })

  it('scales by line quantity and area multiplier together', () => {
    const p = priceLine(assemblyLine({ quantity: 3 }), makeArea({ multiplier: 2 }), ctxWith())
    // 3 × 2 = 6 units
    expect(p.linePrice).toBeCloseTo(ONE_CAB.price * 6, 6)
    expect(p.installHours).toBeCloseTo(ONE_CAB.installHours * 6, 6)
  })

  it('honors a rate override (per unit, still ×multiplier)', () => {
    const p = priceLine(assemblyLine({ rate_override: 100, quantity: 2 }), makeArea(), ctxWith())
    expect(p.linePrice).toBeCloseTo(200, 6)
  })

  it('emits a no-cost warning and zero cost for a blank-cost material', () => {
    // swap the melamine BOM row's material to the no-cost one via a job override
    const overrides = new Map([['mat-mel', 'mat-nocost']])
    const p = priceLine(assemblyLine(), makeArea(), ctxWith({ materialOverrides: overrides }))
    expect(p.warnings.some((w) => w.kind === 'no-cost')).toBe(true)
    // only the laminate (6×2=12) still contributes; melamine row is skipped at 0
    expect(p.materialCost).toBeCloseTo(12, 6)
  })

  it('emits a stale warning when a material cost is older than the threshold', () => {
    vi.useFakeTimers()
    vi.setSystemTime(new Date('2026-07-23T00:00:00Z'))
    const stale: Material = { ...MELAMINE, cost_updated_at: STALE }
    const p = priceLine(assemblyLine(), makeArea(), ctxWith({ materials: [stale, PREFIN, NO_COST] }))
    expect(p.warnings.some((w) => w.kind === 'stale')).toBe(true)
    vi.useRealTimers()
  })

  it('warns when a finish slot has no assignment', () => {
    const p = priceLine(assemblyLine(), makeArea(), ctxWith({ finishes: [] }))
    expect(p.warnings.some((w) => w.kind === 'unassigned-slot')).toBe(true)
  })
})

describe('priceLine — manual and sub', () => {
  it('uses a per-quote markup override instead of sub_markup', () => {
    const p = priceLine(assemblyLine({ kind: 'sub', assembly_id: null, name: 'Quartz', unit_price: 1000, markup_override: 1.4 }), makeArea(), ctxWith())
    expect(p.linePrice).toBeCloseTo(1400, 6)
    expect(p.lineCost).toBeCloseTo(1000, 6)
  })
  it('prices a manual line at its unit price/cost', () => {
    const line = assemblyLine({ kind: 'manual', assembly_id: null, name: 'Custom crate', unit_price: 500, unit_cost: 300, quantity: 2 })
    const p = priceLine(line, makeArea(), ctxWith())
    expect(p.linePrice).toBeCloseTo(1000, 6)
    expect(p.lineCost).toBeCloseTo(600, 6)
  })

  it('marks up a sub quote forward (quote × sub_markup), cost is the raw quote', () => {
    const line = assemblyLine({ kind: 'sub', assembly_id: null, name: 'Quartz tops', unit_price: 1000, quantity: 1 })
    const p = priceLine(line, makeArea(), ctxWith())
    expect(p.linePrice).toBeCloseTo(1150, 6) // 1000 × 1.15
    expect(p.lineCost).toBeCloseTo(1000, 6)
  })

  it('warns when a sub quote is missing', () => {
    const line = assemblyLine({ kind: 'sub', assembly_id: null, name: 'TBD sub', unit_price: null })
    const p = priceLine(line, makeArea(), ctxWith())
    expect(p.warnings.some((w) => w.kind === 'no-cost')).toBe(true)
  })
})

// --- resolveMaterialId (override precedence) --------------------------------

describe('resolveMaterialId — area beats job beats standard', () => {
  it('falls through to the standard material with no overrides', () => {
    expect(resolveMaterialId(ctxWith(), 'area-1', 'mat-mel')).toBe('mat-mel')
  })
  it('applies a job-wide override', () => {
    const ctx = ctxWith({ materialOverrides: new Map([['mat-mel', 'mat-prefin']]) })
    expect(resolveMaterialId(ctx, 'area-1', 'mat-mel')).toBe('mat-prefin')
  })
  it('lets an area override beat the job override', () => {
    const ctx = ctxWith({
      materialOverrides: new Map([['mat-mel', 'mat-prefin']]),
      areaOverrides: new Map([['area-1', new Map([['mat-mel', 'mat-nocost']])]]),
    })
    expect(resolveMaterialId(ctx, 'area-1', 'mat-mel')).toBe('mat-nocost')
    // a different area still gets the job override
    expect(resolveMaterialId(ctx, 'area-2', 'mat-mel')).toBe('mat-prefin')
  })
})

describe('cabinet groups in the same area', () => {
  it('prices a base from the area default and an upper from its own laminate', () => {
    const upper = { ...BASE_CAB, id: 'asm-upper', category: 'Wall Cabinets' }
    const oak = { ...LAMINATE, id: 'oak', name: 'Oak', cost: 3 }
    const white = { ...LAMINATE, id: 'white', name: 'White', cost: 5 }
    const ctx = buildContext(SETTINGS, [BASE_CAB, upper], [...BASE_BOM, ...BASE_BOM.map(row => ({ ...row, assembly_id: upper.id }))], [MELAMINE], [], undefined, undefined, [
      { area_id: 'area-1', slot: 'CABINET_LAM', finish_id: oak.id, finish: oak },
      { area_id: 'area-1', slot: 'CABINET_LAM_UPPER', finish_id: white.id, finish: white },
    ])
    expect(priceLine(assemblyLine(), makeArea(), ctx).materialCost).toBe(38)
    expect(priceLine(assemblyLine({ assembly_id: upper.id }), makeArea(), ctx).materialCost).toBe(50)
  })
})

describe('room finish override — area pick beats the job slot assignment', () => {
  const FANCY: Finish = { ...LAMINATE, id: 'fin-fancy', name: 'Fancy Laminate', cost: 5 }
  it('prices the room on its own laminate and leaves other rooms on the job pick', () => {
    const ctx = ctxWith({
      areaFinishOverrides: [{ area_id: 'area-1', slot: 'CABINET_LAM', finish_id: 'fin-fancy', finish: FANCY }],
    })
    // BOM: 0.5 sheet × $40 + 6 sq ft laminate. Room pick $5/sqft vs job $2/sqft.
    const here = priceLine(assemblyLine(), makeArea(), ctx)
    expect(here.unitMaterialCost).toBeCloseTo(0.5 * 40 + 6 * 5, 6)
    const elsewhere = priceLine(assemblyLine({ area_id: 'area-2' }), makeArea({ id: 'area-2' }), ctx)
    expect(elsewhere.unitMaterialCost).toBeCloseTo(0.5 * 40 + 6 * 2, 6)
  })
  it('fills an unassigned slot for just that room without a warning', () => {
    const ctx = ctxWith({
      finishes: [],
      areaFinishOverrides: [{ area_id: 'area-1', slot: 'CABINET_LAM', finish_id: 'fin-fancy', finish: FANCY }],
    })
    const p = priceLine(assemblyLine(), makeArea(), ctx)
    expect(p.warnings.some((w) => w.kind === 'unassigned-slot')).toBe(false)
    expect(p.unitMaterialCost).toBeCloseTo(0.5 * 40 + 6 * 5, 6)
  })
})

// --- priceBid ---------------------------------------------------------------

describe('priceBid — totals and adders', () => {
  it('folds the hidden adjustment into the contract without exposing it', () => {
    const ctx = ctxWith()
    const areas = [makeArea()]
    const lines = new Map([['area-1', [assemblyLine()]]])
    const base = priceBid(makeBid(), areas, lines, ctx)
    const p = priceBid(makeBid({ hidden_adjustment: 250 }), areas, lines, ctx)
    expect(p.contractAmount).toBeCloseTo(base.contractAmount + 250, 6)
    expect(p.adjustment).toBe(0)
  })

  const areas = [makeArea()]
  const lines = new Map([['area-1', [assemblyLine()]]])

  it('gives the contract, tax and option prices in whole cents, so a proposal adds up', () => {
    const whole = (n: number) => expect(n).toBe(cents(n))
    const area = makeArea()
    const option = makeArea({ id: 'option', is_alternate: true })
    const lines = new Map([[area.id, [assemblyLine({ quantity: 3.37 })]], ['option', [assemblyLine({ id: 'o', area_id: 'option', quantity: 1.13 })]]])
    const bid = makeBid({ adders: ALL_ADDERS, distance_miles: 60 })
    const r = priceBid(bid, [area, option], lines, ctxWith())
    whole(r.contractAmount); whole(r.tax); whole(r.alternateAllIn.get('option')!)
    const taken = priceBid(bid, [area, { ...option, is_alternate: false }], lines, ctxWith())
    expect(cents(r.contractAmount + r.alternateAllIn.get('option')!)).toBe(taken.contractAmount)
  })

  it('with no adders: contract = cabinet total, tax applied', () => {
    const bid = makeBid({ adders: NO_ADDERS })
    const r = priceBid(bid, areas, lines, ctxWith())
    expect(r.cabinetTotal).toBeCloseTo(ONE_CAB.price, 6)
    expect(r.addersTotal).toBeCloseTo(0, 6)
    expect(r.contractAmount).toBeCloseTo(ONE_CAB.price, 6)
    expect(r.tax).toBe(cents(ONE_CAB.price * 0.0675))
    expect(r.trueCost).toBeCloseTo(ONE_CAB.cost, 6)
    expect(r.profit).toBeCloseTo(ONE_CAB.price - ONE_CAB.cost, 6)
    expect(r.marginPct).toBeCloseTo((ONE_CAB.price - ONE_CAB.cost) / ONE_CAB.price, 6)
  })

  it('tax_exempt zeroes the tax', () => {
    const r = priceBid(makeBid({ tax_exempt: true }), areas, lines, ctxWith())
    expect(r.tax).toBe(0)
  })

  it('overhead is computed for display but not subtracted from profit', () => {
    const r = priceBid(makeBid(), areas, lines, ctxWith())
    expect(r.overhead).toBeCloseTo(r.contractAmount * 0.1, 6)
    expect(r.profit).toBeCloseTo(r.contractAmount - r.trueCost, 6)
  })

  it('install adder = hours×rate + 2 trips of fuel', () => {
    // distance 10 → fuel trip price = 10×1 = 10 ; install price = 0.5×45 + 2×10 = 42.5
    const bid = makeBid({ distance_miles: 10, adders: { ...NO_ADDERS, install: true } })
    const r = priceBid(bid, areas, lines, ctxWith())
    const install = r.adders.find((a) => a.key === 'install')!
    expect(install.price).toBeCloseTo(0.5 * 45 + 2 * 10, 6)
    expect(install.cost).toBeCloseTo(0.5 * 30 + 2 * 5, 6) // labor at cost; fuel cost 0.5/mi
    expect(r.trueCost).toBeCloseTo(ONE_CAB.cost + 25, 6)
    expect(r.profit).toBeCloseTo(r.contractAmount - ONE_CAB.cost - 25, 6)
  })

  it('keeps Actuals estimated costs and profit consistent with Budget, including install fuel', () => {
    const ctx = ctxWith()
    const r = priceBid(makeBid({ distance_miles: 60, adders: ALL_ADDERS }), areas, lines, ctx)
    const cb = r.costBreakdown
    const labor = actualsLaborCosts(ctx.settings, null, null, r.installHours, cb.install, true)
    const estimatedTotal = cb.materials + cb.shopLabor + labor.estimatedInstallCost +
      cb.delivery + cb.travel + cb.subs + cb.other
    expect(labor.estimatedFuel).toBeCloseTo(2 * 60 * 0.5, 6)
    expect(estimatedTotal).toBeCloseTo(r.trueCost, 6)
    expect(r.contractAmount - estimatedTotal).toBeCloseTo(r.profit, 6)
  })

  it('delivery uses in-town rate under threshold and skips the kicker below LF threshold', () => {
    // one cab → lfEquivalent 2, distance 10 (< 50) → in-town rate 2 → delivery = 2×2 = 4
    const bid = makeBid({ distance_miles: 10, adders: { ...NO_ADDERS, delivery: true } })
    const r = priceBid(bid, areas, lines, ctxWith())
    const delivery = r.adders.find((a) => a.key === 'delivery')!
    expect(delivery.price).toBeCloseTo(4, 6)
  })

  it('delivery uses out-of-town rate and adds the equipment kicker past both thresholds', () => {
    // 60 cabs → lf 120 (≥100 kicker threshold), distance 60 (≥50) → out-of-town rate 4
    const manyLines = new Map([['area-1', [assemblyLine({ quantity: 60 })]]])
    const bid = makeBid({ distance_miles: 60, adders: { ...NO_ADDERS, delivery: true } })
    const r = priceBid(bid, areas, manyLines, ctxWith())
    const delivery = r.adders.find((a) => a.key === 'delivery')!
    expect(r.lfTotal).toBeCloseTo(120, 6)
    expect(delivery.price).toBeCloseTo(120 * 4 + 1300, 6)
  })

  it('per diem and lodging are zero under the distance threshold', () => {
    const bid = makeBid({ distance_miles: 10, adders: { ...NO_ADDERS, per_diem: true, lodging: true } })
    const r = priceBid(bid, areas, lines, ctxWith())
    expect(r.adders.find((a) => a.key === 'per_diem')!.price).toBe(0)
    expect(r.adders.find((a) => a.key === 'lodging')!.price).toBe(0)
  })

  it('per diem and lodging kick in past the distance threshold', () => {
    // 60 cabs × 0.5 total install labor hours = 30 labor hours, or 1.5 ten-hour days with two heads.
    const manyLines = new Map([['area-1', [assemblyLine({ quantity: 60 })]]])
    const bid = makeBid({ distance_miles: 60, install_heads: 2, adders: { ...NO_ADDERS, per_diem: true, lodging: true } })
    const r = priceBid(bid, areas, manyLines, ctxWith())
    expect(r.adders.find((a) => a.key === 'per_diem')!.price).toBeCloseTo(1.5 * 2 * 50, 6)
    expect(r.adders.find((a) => a.key === 'lodging')!.price).toBeCloseTo(Math.ceil(2 / 2) * 175 * 2, 6)
  })

  it('sums enabled adders into the contract and excludes disabled ones', () => {
    const allOn = priceBid(makeBid({ distance_miles: 10, adders: ALL_ADDERS }), areas, lines, ctxWith())
    const allOff = priceBid(makeBid({ distance_miles: 10, adders: NO_ADDERS }), areas, lines, ctxWith())
    expect(allOn.contractAmount).toBeGreaterThan(allOff.contractAmount)
    expect(allOff.addersTotal).toBe(0)
  })
})

describe('priceBid — alternates', () => {
  it('keeps alternate areas out of the base cabinet total and install hours', () => {
    const areas = [makeArea(), makeArea({ id: 'area-2', name: 'Alt', is_alternate: true })]
    const lines = new Map([
      ['area-1', [assemblyLine()]],
      ['area-2', [assemblyLine({ id: 'line-2', area_id: 'area-2' })]],
    ])
    const r = priceBid(makeBid(), areas, lines, ctxWith())
    expect(r.cabinetTotal).toBeCloseTo(ONE_CAB.price, 6)
    expect(r.alternatesTotal).toBeCloseTo(ONE_CAB.price, 6)
    // install hours come only from the base area
    expect(r.installHours).toBeCloseTo(ONE_CAB.installHours, 6)
  })
})

describe('itemized change order pricing', () => {
  it('includes all rooms in the selected draft, applies a combined delivery threshold once, and excludes unrelated options', () => {
    const bid = makeBid({ adders: { ...NO_ADDERS, delivery: true }, price_adjustment: 250 })
    const areas = [
      makeArea({ id: 'base' }),
      makeArea({ id: 'co-a', is_alternate: true, change_order_id: 'co-1' }),
      makeArea({ id: 'co-b', is_alternate: true, change_order_id: 'co-1' }),
      makeArea({ id: 'other', is_alternate: true, change_order_id: 'co-2' }),
      makeArea({ id: 'option', is_alternate: true }),
    ]
    const counts = [10, 20, 20, 70, 70]
    const lines = new Map(areas.map((a, i) => [a.id, [assemblyLine({ area_id: a.id, quantity: counts[i] })]]))
    const ctx = ctxWith()
    const before = priceBid(bid, areas, lines, ctx)
    const after = priceBid(bid, areas.map(a => a.change_order_id === 'co-1' ? { ...a, is_alternate: false } : a), lines, ctx)
    const total = priceChangeOrder(bid, areas, lines, ctx, 'co-1')
    expect(before.lfTotal).toBe(20)
    expect(after.lfTotal).toBe(100)
    expect(total).toBeCloseTo(after.contractAmount - before.contractAmount, 6)
    expect(total).toBeCloseTo(before.alternateAllIn.get('co-a')! + before.alternateAllIn.get('co-b')! + 1300, 6)
    expect(priceChangeOrder(bid, areas, lines, ctx, 'empty')).toBe(0)
  })

  it('retains the signed contract total when a draft has only a manual item or a subcontract', () => {
    const bid = makeBid()
    const base = makeArea()
    const draft = makeArea({ id: 'co', multiplier: 2, is_alternate: true, change_order_id: 'co-1' })
    const lines = new Map([
      [base.id, [assemblyLine()]],
      [draft.id, [
        assemblyLine({ id: 'manual', area_id: draft.id, kind: 'manual', assembly_id: null, quantity: 3, unit_price: 100, unit_cost: 50 }),
        assemblyLine({ id: 'quote', area_id: draft.id, kind: 'sub', assembly_id: null, quantity: 1, unit_cost: 200 }),
      ]],
    ])
    const ctx = ctxWith()
    const before = priceBid(bid, [base, draft], lines, ctx)
    expect(before.contractAmount).toBeCloseTo(priceBid(bid, [base], lines, ctx).contractAmount)
    const expected = lines.get(draft.id)!.reduce((sum, line) => sum + priceLine(line, draft, ctx).linePrice, 0)
    expect(priceChangeOrder(bid, [base, draft], lines, ctx, 'co-1')).toBeCloseTo(expected)
  })
})

describe('independent change order added costs', () => {
  const base = makeArea({ id: 'base' })
  const draft = makeArea({ id: 'co-room', change_order_id: 'co-1', is_alternate: true })
  const other = makeArea({ id: 'co-other', change_order_id: 'co-2', is_alternate: true })
  const areaRows = [base, draft, other]
  const lines = new Map(areaRows.map((a, i) => [a.id, [assemblyLine({ area_id: a.id, quantity: [10, 3, 2][i] })]]))

  it('counts only this change order’s assembly hours, including room quantities even when install is excluded from price', () => {
    const rooms = [base, { ...draft, multiplier: 2 }, { ...other, is_alternate: false }]
    const bid = makeBid({ adders: NO_ADDERS })
    const ctx = ctxWith()
    expect(priceChangeOrderDetails(bid, rooms, lines, ctx, 'co-1')).toMatchObject({ shopHours: 6, installHours: 3 })
    expect(priceChangeOrderDetails(bid, rooms, lines, ctx, 'co-2')).toMatchObject({ shopHours: 2, installHours: 1 })
    expect(priceChangeOrderDetails(bid, rooms, lines, ctx, 'empty')).toMatchObject({ shopHours: 0, installHours: 0 })
  })

  it('inherits switches for legacy drafts, and lets one CO override them without changing the original or another draft', () => {
    const ctx = ctxWith()
    const original = makeBid({ adders: { ...NO_ADDERS, delivery: true } })
    const defaults = priceChangeOrderDetails(original, areaRows, lines, ctx, 'co-1')
    const configured = { ...original, adders: { ...original.adders, change_orders: { 'co-1': { enabled: { ...NO_ADDERS, install: true } } } } }
    const custom = priceChangeOrderDetails(configured, areaRows, lines, ctx, 'co-1')
    expect(defaults.adders.find(a => a.key === 'delivery')?.enabled).toBe(true)
    expect(custom.adders.find(a => a.key === 'install')?.enabled).toBe(true)
    expect(custom.adders.find(a => a.key === 'delivery')?.enabled).toBe(false)
    expect(custom.adders.find(a => a.key === 'delivery')!.price).toBeGreaterThan(0)
    expect(changeOrderAddedCostsTotal(custom)).toBeCloseTo(custom.adders.find(a => a.key === 'install')!.price)
    expect(priceBid(configured, areaRows, lines, ctx).contractAmount).toBeCloseTo(priceBid(original, areaRows, lines, ctx).contractAmount)
    expect(priceChangeOrder(configured, areaRows, lines, ctx, 'co-2')).toBeCloseTo(priceChangeOrder(original, areaRows, lines, ctx, 'co-2'))
    expect(changeOrderAdderSelection(configured, 'co-2')).toEqual(baseAdderSelection(original.adders))
  })

  it('reconciles the approved contract exactly, with original and CO costs separate, and excludes the reopened draft', () => {
    const ctx = ctxWith()
    const original = makeBid({ distance_miles: 60, adders: { ...ALL_ADDERS, install: false } })
    const enabled = { ...NO_ADDERS, install: true, insurance: true }
    const bid = { ...original, adders: { ...original.adders, change_orders: { 'co-1': { enabled } } } }
    const before = priceBid(bid, areaRows, lines, ctx)
    const details = priceChangeOrderDetails(bid, areaRows, lines, ctx, 'co-1')
    const approvedBid = { ...bid, adders: { ...bid.adders, change_orders: { 'co-1': { enabled, approved: details } } } }
    const approvedAreas = areaRows.map(a => a.id === draft.id ? { ...a, is_alternate: false } : a)
    const after = priceBid(approvedBid, approvedAreas, lines, ctx)
    const delta = priceChangeOrder(bid, areaRows, lines, ctx, 'co-1')
    // Both contracts are whole cents, so they can differ from the unrounded change by one.
    expect(Math.abs(after.contractAmount - before.contractAmount - delta)).toBeLessThanOrEqual(0.0101)
    expect(after.cabinetTotal + after.addersTotal).toBeCloseTo(before.cabinetTotal + before.addersTotal + delta, 6)
    expect(after.baseAdders).toEqual(before.baseAdders)
    expect(after.addersTotal).toBeCloseTo(before.addersTotal + changeOrderAddedCostsTotal(details), 6)
    expect(after.baseAdders.find(a => a.key === 'install')!.enabled).toBe(false)
    expect(after.adders.find(a => a.key === 'install')!.enabled).toBe(true)
    expect(after.installLaborCost).toBeCloseTo(details.installLaborCost!)
    expect(after.costBreakdown.install).toBeCloseTo(details.adders.find(a => a.key === 'install')!.cost!)
    expect(priceBid(approvedBid, areaRows, lines, ctx).contractAmount).toBeCloseTo(before.contractAmount)
  })

  it('preserves all legacy approved scope and charges separately approved COs only once even with multiple rooms', () => {
    const ctx = ctxWith()
    const legacy = makeArea({ id: 'legacy', change_order_id: 'legacy-co' })
    const extraRoom = makeArea({ id: 'co-room-2', change_order_id: 'co-1', is_alternate: true })
    const areas = [base, legacy, draft, extraRoom, other]
    const allLines = new Map(areas.map((a, i) => [a.id, [assemblyLine({ area_id: a.id, quantity: i + 1 })]]))
    const bid = makeBid({ adders: ALL_ADDERS })
    const before = priceBid(bid, areas, allLines, ctx)
    const details = priceChangeOrderDetails(bid, areas, allLines, ctx, 'co-1')
    const configured = { ...bid, adders: { ...bid.adders, change_orders: { 'co-1': { enabled: ALL_ADDERS, approved: details } } } }
    const approved = areas.map(a => a.change_order_id === 'co-1' ? { ...a, is_alternate: false } : a)
    const after = priceBid(configured, approved, allLines, ctx)
    expect(after.baseAdders).toEqual(before.baseAdders)
    expect(after.cabinetTotal + after.addersTotal).toBeCloseTo(before.cabinetTotal + before.addersTotal + details.itemSubtotal + changeOrderAddedCostsTotal(details), 6)
    expect(Math.abs(after.contractAmount - before.contractAmount - details.itemSubtotal - changeOrderAddedCostsTotal(details))).toBeLessThanOrEqual(0.0101)
    expect(after.approvedChangeOrderAddersTotal).toBeCloseTo(changeOrderAddedCostsTotal(details))
  })

  it('keeps approved added costs fixed when current bid rates or switches change', () => {
    const ctx = ctxWith()
    const bid = makeBid({ adders: ALL_ADDERS })
    const enabled = { ...NO_ADDERS, delivery: true }
    const configured = { ...bid, adders: { ...bid.adders, change_orders: { 'co-1': { enabled } } } }
    const approved = priceChangeOrderDetails(configured, areaRows, lines, ctx, 'co-1')
    const approvedBid = { ...configured, adders: { ...NO_ADDERS, change_orders: { 'co-1': { enabled, approved } } } }
    const approvedAreas = areaRows.map(a => a.id === draft.id ? { ...a, is_alternate: false } : a)
    const later = { ...ctx, settings: { ...ctx.settings, delivery_rate_in_town: 999 } }
    const priced = priceBid(approvedBid, approvedAreas, lines, later)
    expect(priced.addersTotal).toBeCloseTo(changeOrderAddedCostsTotal(approved))
    expect(priced.baseAdders.find(a => a.key === 'delivery')?.enabled).toBe(false)
    expect(priced.adders.find(a => a.key === 'delivery')?.price).toBeCloseTo(changeOrderAddedCostsTotal(approved))
  })
})


describe('awarded production scope', () => {
  it('includes base, accepted options and approved CO material and labor once; ignores rejected options and draft COs even when flags drift', () => {
    const rows=[
      makeArea({id:'base'}),
      makeArea({id:'accepted',name:'Accepted option',is_alternate:true,multiplier:2}),
      makeArea({id:'excluded',name:'Rejected option',is_alternate:false}),
      makeArea({id:'approved',change_order_id:'approved-co',is_alternate:true}),
      makeArea({id:'draft',change_order_id:'draft-co',is_alternate:false}),
    ]
    const originalFlags=rows.map(a=>a.is_alternate)
    const allLines=new Map(rows.map(a=>[a.id,[assemblyLine({area_id:a.id})]]))
    const scope=productionScope(rows,{accepted_option_ids:['accepted'],excluded_option_ids:['excluded'],unresolved_options:[]},[{id:'approved-co',status:'approved'},{id:'draft-co',status:'draft'}])
    expect(scope.included.map(a=>a.id)).toEqual(['base','accepted','approved'])
    expect(scope.acceptedCount).toBe(1)
    expect(scope.approvedCount).toBe(1)
    const priced=priceBid(makeBid({status:'won'}),scope.areas,allLines,ctxWith())
    expect(priced.costBreakdown.shopHours).toBe(4)
    expect(priced.installHours).toBe(2)
    expect(priced.costBreakdown.materials).toBeCloseTo(ONE_CAB.materialCost*4)
    expect(priced.trueCost).toBeCloseTo(ONE_CAB.cost*4)
    expect(rows.map(a=>a.is_alternate)).toEqual(originalFlags)
  })
  it('reports unresolved or missing options instead of silently choosing an unrelated room',()=>{
    const scope=productionScope([makeArea({id:'base'}),makeArea({id:'orphan',change_order_id:'unknown',is_alternate:false})],{accepted_option_ids:['missing'],excluded_option_ids:[],unresolved_options:['Unknown option']},[])
    expect(scope.included.map(a=>a.id)).toEqual(['base'])
    expect(scope.issues).toHaveLength(3)
  })
})
