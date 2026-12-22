import { cents } from './awardedContract'
import type { CostBreakdown } from './pricing'
import type { Area, Bid, LineItem, Revision } from './types'

type FrozenLine = Pick<LineItem, 'area_id' | 'kind' | 'quantity' | 'unit_price' | 'unit_cost' | 'rate_override'>
type FrozenArea = Pick<Area, 'id' | 'multiplier' | 'is_alternate' | 'change_order_id'>
type Detail = { laborPrice: number; materials: { price: number }[] }
interface Snapshot {
  settings?: Record<string, number>
  bid?: Pick<Bid, 'distance_miles' | 'shop_rate_override'> & { adders?: { install: boolean } }
  adders?: { key: string; enabled: boolean; cost: number }[]
  areas?: FrozenArea[]
  lines?: FrozenLine[]
  display?: { areas?: { is_alternate: boolean; lines: { detail?: Detail | null }[] }[] }
  costBreakdown?: CostBreakdown
  installLaborCost?: number
  installHours?: number
}

export type ProfitRevision = Pick<Revision, 'bid_id' | 'rev_number' | 'contract_amount' | 'true_cost' | 'profit' | 'margin_pct'>
  & { snapshot: Snapshot | null }

export const expenseLabels = {
  materials: 'Materials', shop: 'Shop labor', install: 'Install labor', delivery: 'Delivery',
  travel: 'Travel & fuel', subs: 'Subcontractors', other: 'Other',
}
export type ExpenseKey = keyof typeof expenseLabels

export function figure(value: unknown) {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  return Number.isFinite(Number(value)) ? Number(value) : null
}

function sum(...values: (number | null)[]) {
  return values.every(n => n != null) ? values.reduce((a, b) => a + b, 0) : null
}

// Some older revisions stored priced line details but no category totals. Only
// use the frozen costs and rates, never a current assembly, finish or markup.
function legacyCosts(snapshot: Snapshot, savedCost: number | null, rate: number | null) {
  const costs: Partial<CostBreakdown> = {}
  const adder = (key: string) => {
    const row = snapshot.adders?.find(a => a.key === key)
    return !row ? null : row.enabled ? figure(row.cost) : 0
  }
  costs.delivery = adder('delivery') ?? undefined
  costs.install = adder('install') ?? undefined
  costs.travel = sum(adder('per_diem'), adder('lodging')) ?? undefined
  if (!snapshot.areas || !snapshot.lines) return costs

  const room = new Map(snapshot.areas.filter(a => !a.is_alternate).map(a => [a.id, a]))
  const lines = snapshot.lines.filter(l => room.has(l.area_id))
  const directCost = (kind: 'sub' | 'manual') => sum(...lines.filter(l => l.kind === kind).map(l => {
    const unit = figure(kind === 'sub' ? l.unit_price : l.unit_cost ?? l.unit_price)
    const qty = figure(l.quantity)
    const count = figure(room.get(l.area_id)?.multiplier)
    return unit == null || qty == null || count == null ? null : unit * qty * count
  }))
  costs.subs = directCost('sub') ?? undefined
  costs.other = sum(directCost('manual'), adder('punch'), adder('general_conditions'), adder('insurance')) ?? undefined

  // A line override changes the displayed split. Never reverse it or guess a
  // split for an older revision that only saved a combined cabinet amount.
  const assemblies = lines.filter(l => l.kind === 'assembly')
  if (assemblies.some(l => l.rate_override != null) || savedCost == null || rate == null) return costs
  const details = (snapshot.display?.areas ?? []).filter(a => !a.is_alternate)
    .flatMap(a => a.lines.flatMap(l => l.detail ? [l.detail] : []))
  const charge = figure(snapshot.bid?.shop_rate_override ?? snapshot.settings?.price_shop_rate)
  const markup = figure(snapshot.settings?.material_markup)
  if (details.length !== assemblies.length || !charge || !markup || details.some(d => !Array.isArray(d.materials))) return costs
  const labor = sum(...details.map(d => figure(d.laborPrice)))
  const material = sum(...details.flatMap(d => d.materials.map(m => figure(m.price))))
  if (labor == null || material == null) return costs
  const shopHours = labor / charge
  const materials = material / markup
  const shopLabor = shopHours * rate
  const items = sum(materials, shopLabor, costs.subs ?? null, costs.other ?? null,
    costs.delivery ?? null, costs.install ?? null, costs.travel ?? null)
  if (items != null && cents(items) === cents(savedCost)) Object.assign(costs, { shopHours, shopLabor, materials })
  return costs
}

export function savedEstimate(revision?: ProfitRevision) {
  const snapshot = revision?.snapshot ?? {}
  const amount = figure(revision?.contract_amount)
  const profit = figure(revision?.profit)
  const cost = figure(revision?.true_cost) ?? (amount != null && profit != null ? amount - profit : null)
  const rate = figure(snapshot.settings?.cost_shop_rate)
  const parts = snapshot.costBreakdown ?? legacyCosts(snapshot, cost, rate)
  const install = figure(parts.install)
  const enabled = snapshot.adders?.find(a => a.key === 'install')?.enabled ?? snapshot.bid?.adders?.install
  let labor = figure(snapshot.installLaborCost)
  if (labor == null && install === 0) labor = 0
  if (labor == null && install != null && !snapshot.areas?.some(a => a.change_order_id && !a.is_alternate)) {
    // Historical install totals included two fuel trips. Split only when
    // both inputs survive, and the result agrees with the frozen total.
    const miles = figure(snapshot.bid?.distance_miles)
    const fuel = figure(snapshot.settings?.fuel_cost_per_mile)
    if (miles != null && fuel != null && install >= 2 * miles * fuel) labor = install - 2 * miles * fuel
  }
  const travel = figure(parts.travel)
  const costs: Record<ExpenseKey, number | null> = {
    materials: figure(parts.materials), shop: figure(parts.shopLabor), install: labor,
    delivery: figure(parts.delivery), subs: figure(parts.subs), other: figure(parts.other),
    travel: travel != null && install != null && labor != null ? travel + install - labor : null,
  }
  const shopHours = figure(parts.shopHours)
  const installHours = enabled === false && !labor ? 0 : figure(snapshot.installHours)
    ?? (labor != null && rate && rate > 0 ? labor / rate : null)
  return {
    rate, costs, shopHours, installHours,
    amount: amount == null ? null : cents(amount),
    cost: cost == null ? null : cents(cost),
    profit: amount != null && cost != null ? cents(amount - cost) : profit,
    margin: amount != null && amount > 0 && cost != null ? (amount - cost) / amount : figure(revision?.margin_pct),
  }
}
