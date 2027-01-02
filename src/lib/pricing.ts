// The pricing engine — plan §5, implemented as pure functions.
// Everything reads from the libraries and Settings; nothing is hardcoded here.
import { cents } from './awardedContract'
import type {
  AreaFinishOverride,
  Area,
  Assembly,
  AssemblyMaterial,
  Bid,
  BidAdders,
  ChangeOrderAddedCosts,
  BidFinish,
  Finish,
  LineItem,
  Material,
  Setting,
} from './types'
import { daysSince } from './format'
import { resolveLaminateSlot } from './cabinetLaminate'

export interface PricingContext {
  settings: Record<string, number>
  assemblies: Map<string, Assembly>
  bomByAssembly: Map<string, AssemblyMaterial[]>
  materials: Map<string, Material>
  finishBySlot: Map<string, Finish>
  /** job-level spec swaps: from_material_id → to_material_id */
  materialOverrides: Map<string, string>
  /** per-area swaps, keyed by area id — beat the job-level swap */
  areaOverrides: Map<string, Map<string, string>>
  /** per-area finish picks, area id → slot → finish — beat finishBySlot */
  areaFinishOverrides: Map<string, Map<string, Finish>>
  staleDays: number
}

/** A room's pick beats the job-wide pick, which beats the standard material. */
export function resolveMaterialId(ctx: PricingContext, areaId: string | null, materialId: string): string {
  const areaHit = areaId ? ctx.areaOverrides.get(areaId)?.get(materialId) : undefined
  return areaHit ?? ctx.materialOverrides.get(materialId) ?? materialId
}

/** A room's finish pick for a slot beats the job-wide assignment. */
export function resolveFinish(ctx: PricingContext, areaId: string | null, slot: string, category?: string): Finish | undefined {
  const areaPicks = areaId ? ctx.areaFinishOverrides.get(areaId) : undefined
  return areaPicks?.get(resolveLaminateSlot(slot, category, areaPicks)) ?? ctx.finishBySlot.get(slot)
}

export function buildContext(
  settings: Setting[],
  assemblies: Assembly[],
  bom: AssemblyMaterial[],
  materials: Material[],
  bidFinishes: BidFinish[],
  materialOverrides: Map<string, string> = new Map(),
  areaOverrides: Map<string, Map<string, string>> = new Map(),
  areaFinishOverrides: AreaFinishOverride[] = [],
  shopRateOverride?: number | null,
): PricingContext {
  const s: Record<string, number> = {}
  for (const row of settings) s[row.key] = Number(row.value)
  if (shopRateOverride != null) s.price_shop_rate = Number(shopRateOverride)
  const bomMap = new Map<string, AssemblyMaterial[]>()
  for (const row of bom) {
    if (!bomMap.has(row.assembly_id)) bomMap.set(row.assembly_id, [])
    bomMap.get(row.assembly_id)!.push(row)
  }
  const finishBySlot = new Map<string, Finish>()
  for (const bf of bidFinishes) if (bf.finish) finishBySlot.set(bf.slot, bf.finish)
  const afo = new Map<string, Map<string, Finish>>()
  for (const o of areaFinishOverrides) {
    if (!o.finish) continue
    if (!afo.has(o.area_id)) afo.set(o.area_id, new Map())
    afo.get(o.area_id)!.set(o.slot, o.finish)
  }
  return {
    settings: s,
    assemblies: new Map(assemblies.map((a) => [a.id, a])),
    bomByAssembly: bomMap,
    materials: new Map(materials.map((m) => [m.id, m])),
    finishBySlot,
    materialOverrides,
    areaOverrides,
    areaFinishOverrides: afo,
    staleDays: s.price_staleness_days ?? 90,
  }
}

export interface CrewHeads {
  shop: number
  install: number
}

export function crewHeads(bid: Pick<Bid, 'labor_heads' | 'install_heads'>): CrewHeads {
  return { shop: Math.max(1, Number(bid.labor_heads ?? 1)), install: Math.max(1, Number(bid.install_heads ?? 1)) }
}

export interface Warning {
  kind: 'no-cost' | 'stale' | 'unassigned-slot' | 'no-assembly'
  message: string
  /** Set when grouped into bid totals. A price can be used on many lines. */
  location?: { areaId: string; areaName: string; sheetRef: string | null; changeOrderId: string | null; lineId: string; item: string; position: number }
  /** stale warnings point at the library row so the UI can offer "still good" */
  ref?: { table: 'materials' | 'finishes'; id: string }
}

export interface BomDetailRow {
  label: string
  source: string          // resolved material/finish name
  qty: number             // per pricing unit
  wastePct: number
  unit: string | null     // SHEET / EA / SQ FT — for customer-facing detail
  unitCost: number | null
  rowCost: number         // qty × (1+waste) × unitCost, per pricing unit
}

export interface LinePricing {
  materialCost: number
  materialPrice: number
  laborPrice: number
  laborCost: number
  shopHours: number
  installHours: number
  linePrice: number
  lineCost: number
  lfEquivalent: number
  unitMaterialCost: number
  bomDetail: BomDetailRow[]
  warnings: Warning[]
}

/** Price one line item (already includes the area multiplier). */
export function priceLine(line: LineItem, area: Area, ctx: PricingContext): LinePricing {
  const mult = Number(area.multiplier) * Number(line.quantity)
  const warnings: Warning[] = []

  if (line.kind === 'manual') {
    const unit = Number(line.unit_price ?? 0)
    const unitCost = line.unit_cost == null ? unit : Number(line.unit_cost)
    if (line.unit_price == null) warnings.push({ kind: 'no-cost', message: `${line.name}: no price entered` })
    return {
      materialCost: 0, materialPrice: 0, laborPrice: 0, laborCost: 0, shopHours: 0, installHours: 0,
      linePrice: unit * mult, lineCost: unitCost * mult, lfEquivalent: 0,
      unitMaterialCost: 0, bomDetail: [], warnings,
    }
  }

  if (line.kind === 'sub') {
    const quote = Number(line.unit_price ?? 0)
    if (line.unit_price == null) warnings.push({ kind: 'no-cost', message: `${line.name}: no sub quote entered` })
    const markup = line.markup_override != null ? Number(line.markup_override) : ctx.settings.sub_markup ?? 1
    // entered forward: quote × markup — no back-division (plan §5)
    return {
      materialCost: 0, materialPrice: 0, laborPrice: 0, laborCost: 0, shopHours: 0, installHours: 0,
      linePrice: quote * markup * mult, lineCost: quote * mult, lfEquivalent: 0,
      unitMaterialCost: 0, bomDetail: [], warnings,
    }
  }

  const assembly = line.assembly_id ? ctx.assemblies.get(line.assembly_id) : undefined
  if (!assembly) {
    return {
      materialCost: 0, materialPrice: 0, laborPrice: 0, laborCost: 0, shopHours: 0, installHours: 0,
      linePrice: 0, lineCost: 0, lfEquivalent: 0,
      unitMaterialCost: 0, bomDetail: [],
      warnings: [{ kind: 'no-assembly', message: 'Line has no assembly' }],
    }
  }

  // per-unit material cost from the BOM, slots resolved through the job's finish assignments
  let unitMaterialCost = 0
  const bomDetail: BomDetailRow[] = []
  for (const row of ctx.bomByAssembly.get(assembly.id) ?? []) {
    let cost: number | null = null
    let sourceName = row.label ?? ''
    let costUpdatedAt: string | null = null
    let unit: string | null = null
    let ref: Warning['ref']
    if (row.slot) {
      const finish = resolveFinish(ctx, area.id, row.slot, assembly.category)
      if (!finish) {
        warnings.push({ kind: 'unassigned-slot', message: `${assembly.name}: slot ${row.slot} has no finish assigned` })
        continue
      }
      cost = finish.cost == null ? null : Number(finish.cost)
      sourceName = finish.name
      costUpdatedAt = finish.cost_updated_at
      unit = finish.unit
      ref = { table: 'finishes', id: finish.id }
    } else if (row.material_id) {
      // spec swaps: this room's pick → job-wide pick → standard
      const effectiveId = resolveMaterialId(ctx, area.id, row.material_id)
      const material = ctx.materials.get(effectiveId)
      cost = material?.cost == null ? null : Number(material.cost)
      sourceName = material?.name ?? sourceName
      costUpdatedAt = material?.cost_updated_at ?? null
      unit = material?.unit ?? null
      if (material) ref = { table: 'materials', id: material.id }
    }
    if (cost == null) {
      warnings.push({ kind: 'no-cost', message: `${sourceName}: no cost in the library` })
      bomDetail.push({ label: row.label ?? sourceName, source: sourceName, qty: Number(row.qty), wastePct: Number(row.waste_pct), unit, unitCost: null, rowCost: 0 })
      continue
    }
    if (costUpdatedAt && daysSince(costUpdatedAt) >= ctx.staleDays) {
      warnings.push({ kind: 'stale', message: `${sourceName}: price is ${daysSince(costUpdatedAt)} days old`, ref })
    }
    const rowCost = Number(row.qty) * (1 + Number(row.waste_pct)) * cost
    bomDetail.push({ label: row.label ?? sourceName, source: sourceName, qty: Number(row.qty), wastePct: Number(row.waste_pct), unit, unitCost: cost, rowCost })
    unitMaterialCost += rowCost
  }

  const s = ctx.settings
  const materialCost = unitMaterialCost * mult
  const materialPrice = materialCost * (s.material_markup ?? 1)
  // Library values are total labor minutes for one assembly unit.
  // Crew size controls elapsed days, not the amount of labor being priced.
  const shopHours = (Number(assembly.build_minutes) / 60) * mult
  const laborPrice = shopHours * (s.price_shop_rate ?? 0)
  const laborCost = shopHours * (s.cost_shop_rate ?? 0)
  const installHours = (Number(assembly.install_minutes) / 60) * mult

  const computedPrice = materialPrice + laborPrice
  const linePrice = line.rate_override != null ? Number(line.rate_override) * mult : computedPrice

  // delivery/design math wants feet of run: LF is already feet, EA converts by
  // typical width, SF divides square feet by the top's depth
  const lfEquivalent =
    assembly.pricing_unit === 'LF'
      ? mult
      : assembly.pricing_unit === 'SF'
        ? mult / (Number(assembly.typical_width_in ?? 25) / 12)
        : mult * (Number(assembly.typical_width_in ?? 24) / 12)

  return {
    materialCost,
    materialPrice,
    laborPrice,
    laborCost,
    shopHours,
    installHours,
    linePrice,
    lineCost: materialCost + laborCost,
    lfEquivalent,
    unitMaterialCost,
    bomDetail,
    warnings,
  }
}

export interface AdderBreakdown {
  key: keyof import('./types').BidAdders
  label: string
  price: number
  cost: number
  enabled: boolean
}

/** Cost side split into buckets that can be compared against real job actuals. */
export interface CostBreakdown {
  materials: number
  shopLabor: number
  shopHours: number
  install: number       // install labor + trip fuel, at cost basis
  delivery: number
  travel: number        // per diem + lodging
  subs: number          // sub quotes at cost
  other: number         // one-off items at cost + punch/GC/insurance cost side
}

export interface BidPricing {
  areaTotals: Map<string, { price: number; warnings: Warning[] }>
  cabinetTotal: number
  /** option areas' line-item sums only (no added costs) */
  alternatesTotal: number
  /** per option area: how much the CONTRACT would rise if it joined the base bid —
      cabinets plus its share of install, delivery, and every percentage adder */
  alternateAllIn: Map<string, number>
  alternatesAllInTotal: number
  installHours: number
  installDays: number
  lfTotal: number
  adders: AdderBreakdown[]
  /** Original bid switches and amounts, excluding separately approved COs. */
  baseAdders: AdderBreakdown[]
  baseAdderFacts: { installHours: number; installDays: number; lfTotal: number }
  approvedChangeOrderAddersTotal: number
  installLaborCost: number
  addersTotal: number
  adjustment: number
  contractAmount: number
  tax: number
  trueCost: number
  overhead: number
  profit: number
  marginPct: number | null
  costBreakdown: CostBreakdown
  warnings: Warning[]
}

/** The whole job: areas → cabinet total → adders → contract, plus the internal cost side.
 *  computeOptionPrices exists only to stop the option-delta recursion below. */
export function priceBid(
  bid: Bid,
  areas: Area[],
  linesByArea: Map<string, LineItem[]>,
  ctx: PricingContext,
  computeOptionPrices = true,
): BidPricing {
  const s = ctx.settings
  const crew = crewHeads(bid)
  const areaTotals = new Map<string, { price: number; warnings: Warning[] }>()
  let cabinetTotal = 0
  let alternatesTotal = 0
  let installHours = 0
  let lfTotal = 0
  let baseCost = 0
  let adderInstallHours = 0
  let adderLfTotal = 0
  let adderAssemblyTotal = 0
  const approvedCoAdders = new Map<string, ChangeOrderAddedCosts>()
  for (const area of areas) {
    if (area.is_alternate || !area.change_order_id) continue
    const approved = bid.adders.change_orders?.[area.change_order_id]?.approved
    if (approved) approvedCoAdders.set(area.change_order_id, approved)
  }
  const warnings: Warning[] = []

  // Assembly-built work only (V9's percentage adders apply to this, not to
  // one-off items or sub quotes)
  let costMaterials = 0
  let costShopLabor = 0
  let costShopHours = 0
  let costSubs = 0
  let costOneOffs = 0

  for (const area of areas) {
    let areaPrice = 0
    const areaWarnings: Warning[] = []
    for (const [index, line] of (linesByArea.get(area.id) ?? []).entries()) {
      const p = priceLine(line, area, ctx)
      areaPrice += p.linePrice
      for (const warning of p.warnings) {
        const item = line.assembly_id ? ctx.assemblies.get(line.assembly_id)?.name : line.name
        areaWarnings.push({ ...warning, location: {
          areaId: area.id, areaName: area.name, sheetRef: area.sheet_ref, changeOrderId: area.change_order_id ?? null,
          lineId: line.id, position: index + 1, item: item?.trim() || 'Unnamed item',
        } })
      }
      if (!area.is_alternate) {
        installHours += p.installHours
        lfTotal += p.lfEquivalent
        baseCost += p.lineCost
        // Approved CO added costs are already priced separately. Keep the hours
        // and line costs for the job but don't charge the original bid adders again.
        if (!area.change_order_id || !approvedCoAdders.has(area.change_order_id)) {
          adderInstallHours += p.installHours
          adderLfTotal += p.lfEquivalent
          if (line.kind === 'assembly') adderAssemblyTotal += p.linePrice
        }
        if (line.kind === 'assembly') {
          costMaterials += p.materialCost
          costShopLabor += p.laborCost
          costShopHours += p.shopHours
        } else if (line.kind === 'sub') {
          costSubs += p.lineCost
        } else {
          costOneOffs += p.lineCost
        }
      }
    }
    areaTotals.set(area.id, { price: areaPrice, warnings: areaWarnings })
    if (area.is_alternate) alternatesTotal += areaPrice
    else cabinetTotal += areaPrice
    warnings.push(...areaWarnings)
  }

  const distance = Number(bid.distance_miles ?? 0)
  const heads = crew.install
  // V9 basis: a per-diem "day" is install hours per head ÷ workday hours (fractional)
  const workday = s.per_diem_workday_hours ?? 10
  const installDaysFrac = adderInstallHours > 0 ? adderInstallHours / heads / workday : 0
  const baseInstallDays = Math.ceil(installDaysFrac)
  const farJob = distance >= (s.per_diem_distance_threshold ?? Infinity)

  const enabled = bid.adders

  const fuelTrip = distance * (s.fuel_price_per_mile ?? 0)
  const fuelTripCost = distance * (s.fuel_cost_per_mile ?? 0)

  // V9 charges install fuel for two trips (delivery run + install run)
  const installPrice = adderInstallHours * (s.install_rate ?? 0) + 2 * fuelTrip
  const installCost = adderInstallHours * (s.cost_shop_rate ?? 0) + 2 * fuelTripCost

  const deliveryRate = distance >= (s.delivery_distance_threshold ?? Infinity)
    ? (s.delivery_rate_out_of_town ?? 0)
    : (s.delivery_rate_in_town ?? 0)
  const kicker = adderLfTotal >= (s.equipment_kicker_threshold_lf ?? Infinity) ? (s.equipment_kicker ?? 0) : 0
  const delivery = adderLfTotal * deliveryRate + kicker

  // V9: design = LF × hours-per-LF × install rate, plus the site-visit trip's fuel
  const design = adderLfTotal * (s.design_hours_per_lf ?? 0) * (s.install_rate ?? 0) + fuelTrip
  const punch = fuelTrip + adderAssemblyTotal * (s.punch_pct ?? 0)
  const punchCost = fuelTripCost + adderAssemblyTotal * (s.punch_pct ?? 0)

  const perDiem = farJob ? installDaysFrac * heads * (s.per_diem_rate ?? 0) : 0
  const lodging = farJob ? Math.ceil(heads / 2) * (s.hotel_rate ?? 0) * baseInstallDays : 0

  const gc = adderAssemblyTotal * (s.gc_pct_price ?? 0)
  const gcCost = adderAssemblyTotal * (s.gc_pct_cost ?? 0)

  // V9 insurance base: assembly work + adders, excluding one-off items, per diem, lodging
  const preInsurance =
    adderAssemblyTotal +
    (enabled.install ? installPrice : 0) +
    (enabled.delivery ? delivery : 0) +
    (enabled.design ? design : 0) +
    (enabled.punch ? punch : 0) +
    (enabled.general_conditions ? gc : 0)
  const insurance = preInsurance * (s.insurance_pct ?? 0)

  const baseAdders: AdderBreakdown[] = [
    { key: 'install', label: 'Install labor + fuel', price: installPrice, cost: installCost, enabled: enabled.install },
    { key: 'delivery', label: `Delivery${kicker > 0 ? ' (incl. equipment kicker)' : ''}`, price: delivery, cost: delivery, enabled: enabled.delivery },
    { key: 'design', label: 'Site visit / design', price: design, cost: 0, enabled: enabled.design },
    { key: 'punch', label: 'Punch list', price: punch, cost: punchCost, enabled: enabled.punch },
    { key: 'per_diem', label: `Per diem${farJob ? ` (${installDaysFrac.toFixed(1)}d × ${heads})` : ' (under mileage threshold)'}`, price: perDiem, cost: perDiem, enabled: enabled.per_diem },
    { key: 'lodging', label: `Lodging${farJob ? ` (${Math.ceil(heads / 2)} rooms × ${baseInstallDays} nights)` : ' (under mileage threshold)'}`, price: lodging, cost: lodging, enabled: enabled.lodging },
    { key: 'general_conditions', label: 'General conditions', price: gc, cost: gcCost, enabled: enabled.general_conditions },
    { key: 'insurance', label: 'Insurance', price: insurance, cost: insurance, enabled: enabled.insurance },
  ]

  // Only add included, frozen CO charges. A disabled original bid adder
  // remains disabled in its own editor, even if a CO charges that cost.
  const approvedRows = [...approvedCoAdders.values()].flatMap(co => co.adders.filter(a => a.enabled))
  const approvedChangeOrderAddersTotal = approvedRows.reduce((sum, a) => sum + a.price, 0)
  const adders = baseAdders.map(base => {
    const approved = approvedRows.filter(a => a.key === base.key)
    if (!approved.length) return base
    return {
      ...base, enabled: true,
      // Base-only threshold labels would be misleading for aggregated charges.
      label: `${base.key === 'delivery' ? 'Delivery' : base.key === 'per_diem' ? 'Per diem' : base.key === 'lodging' ? 'Lodging' : base.label} (incl. approved COs)`,
      price: (base.enabled ? base.price : 0) + approved.reduce((sum, a) => sum + a.price, 0),
      cost: (base.enabled ? base.cost : 0) + approved.reduce((sum, a) => sum + (a.cost ?? 0), 0),
    }
  })
  const includedCost = (key: keyof BidAdders) => {
    const row = adders.find(a => a.key === key)
    return row?.enabled ? row.cost : 0
  }
  const installLaborCost = (enabled.install ? adderInstallHours * (s.cost_shop_rate ?? 0) : 0)
    + [...approvedCoAdders.values()].reduce((sum, co) => sum + (co.installLaborCost ?? 0), 0)
  const installDays = Math.ceil(installHours / heads / workday)

  const addersTotal = adders.reduce((sum, a) => sum + (a.enabled ? a.price : 0), 0)
  // manual discount (negative) or add (positive) — pure price move, no cost behind it
  const adjustment = Number(bid.price_adjustment ?? 0)
  // the hidden adjustment joins the contract silently — never shown as a line
  // Whole cents, so the contract, tax and total on a proposal add up exactly.
  const contractAmount = cents(cabinetTotal + addersTotal + adjustment + Number(bid.hidden_adjustment ?? 0))
  const tax = bid.tax_exempt ? 0 : cents(contractAmount * (s.tax_rate ?? 0))

  // Cost/margin side: materials at cost + labor at cost rate + subs at quote
  // + install at cost basis + direct expenses.
  // Profit does NOT additionally subtract the overhead allocation: the shop's
  // employees are salaried, so the labor-at-cost lines already carry the
  // overhead (matches V9's BUDGET, where B20 overhead cancels out of B21 cost).
  // Overhead is still computed for display as an allocation reference.
  const trueCost =
    baseCost +
    adders.reduce((sum, a) => sum + (a.enabled ? a.cost : 0), 0)
  const overhead = contractAmount * (s.overhead_pct ?? 0)
  const profit = contractAmount - trueCost
  const marginPct = contractAmount > 0 ? profit / contractAmount : null

  const costBreakdown: CostBreakdown = {
    materials: costMaterials,
    shopLabor: costShopLabor,
    shopHours: costShopHours,
    install: includedCost('install'),
    delivery: includedCost('delivery'),
    travel: includedCost('per_diem') + includedCost('lodging'),
    subs: costSubs,
    other:
      costOneOffs +
      includedCost('punch') + includedCost('general_conditions') + includedCost('insurance'),
  }

  // An option's honest price = contract WITH it minus contract WITHOUT it.
  // Re-pricing the whole job with the option folded in picks up its install
  // hours, delivery footage, and every percentage adder — nothing left out.
  const alternateAllIn = new Map<string, number>()
  let alternatesAllInTotal = 0
  if (computeOptionPrices) {
    for (const area of areas) {
      if (!area.is_alternate) continue
      const flipped = areas.map((a) => (a.id === area.id ? { ...a, is_alternate: false } : a))
      const withOption = priceBid(bid, flipped, linesByArea, ctx, false)
      const delta = cents(withOption.contractAmount - contractAmount)
      alternateAllIn.set(area.id, delta)
      alternatesAllInTotal += delta
    }
  }

  return {
    areaTotals,
    cabinetTotal,
    alternatesTotal,
    alternateAllIn,
    alternatesAllInTotal,
    installHours,
    installDays,
    lfTotal,
    adders,
    baseAdders,
    baseAdderFacts: { installHours: adderInstallHours, installDays: baseInstallDays, lfTotal: adderLfTotal },
    approvedChangeOrderAddersTotal,
    installLaborCost,
    addersTotal,
    adjustment,
    contractAmount,
    tax,
    trueCost,
    overhead,
    profit,
    marginPct,
    costBreakdown,
    warnings,
  }
}


/** Copy only the original eight switches (no change-order history). */
export function baseAdderSelection(adders: Bid['adders']): BidAdders {
  const { install, delivery, design, punch, per_diem, lodging, general_conditions, insurance } = adders
  return { install, delivery, design, punch, per_diem, lodging, general_conditions, insurance }
}

export function changeOrderAdderSelection(bid: Bid, id: string): BidAdders {
  return bid.adders.change_orders?.[id]?.enabled ?? baseAdderSelection(bid.adders)
}

/** Price a CO's incremental scope, with its own switches. The with/without
 * comparison preserves the existing marginal pricing model, including joint
 * delivery and travel thresholds, without changing original bid switches.
 * Disabled rows show their potential incremental cost for the estimator. */
export function priceChangeOrderDetails(
  bid: Bid,
  areas: Area[],
  linesByArea: Map<string, LineItem[]>,
  ctx: PricingContext,
  changeOrderId: string,
): ChangeOrderAddedCosts & { shopHours: number; installHours: number } {
  const configured = changeOrderAdderSelection(bid, changeOrderId)
  const scopedBid = { ...bid, adders: configured }
  const beforeAreas = areas.map(a => a.change_order_id === changeOrderId ? { ...a, is_alternate: true } : a)
  const afterAreas = beforeAreas.map(a => a.change_order_id === changeOrderId ? { ...a, is_alternate: false } : a)
  const before = priceBid(scopedBid, beforeAreas, linesByArea, ctx, false)
  const after = priceBid(scopedBid, afterAreas, linesByArea, ctx, false)
  return {
    itemSubtotal: after.cabinetTotal - before.cabinetTotal,
    shopHours: after.costBreakdown.shopHours - before.costBreakdown.shopHours,
    installHours: after.installHours - before.installHours,
    installLaborCost: after.installLaborCost - before.installLaborCost,
    adders: after.baseAdders.map((row, i) => ({
      ...row,
      label: row.key === 'delivery' ? 'Delivery' : row.key === 'per_diem' ? 'Per diem' : row.key === 'lodging' ? 'Lodging' : row.label,
      price: row.price - before.baseAdders[i].price,
      cost: row.cost - before.baseAdders[i].cost,
    })),
  }
}

export function changeOrderAddedCostsTotal(details: ChangeOrderAddedCosts): number {
  return details.adders.reduce((sum, a) => sum + (a.enabled ? a.price : 0), 0)
}

export function priceChangeOrder(
  bid: Bid,
  areas: Area[],
  linesByArea: Map<string, LineItem[]>,
  ctx: PricingContext,
  changeOrderId: string,
): number {
  const details = priceChangeOrderDetails(bid, areas, linesByArea, ctx, changeOrderId)
  return details.itemSubtotal + changeOrderAddedCostsTotal(details)
}
