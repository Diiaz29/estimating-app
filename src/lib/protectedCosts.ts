import { supabase } from './supabase'
import type { BidPricing } from './pricing'
import type { Area, Bid, ChangeOrderAddedCosts } from './types'

// Only admins and office can read the shop's hourly cost and the costs frozen
// when a change order was approved. Anyone else prices without them, and the
// database fills them in when that person saves (20261223040000_lock_profit_data.sql).

export interface ChangeOrderCosts {
  change_order_id: string
  install_labor_cost: number
  adder_costs: Record<string, number>
}

const missingTable = (error: { code?: string } | null) => ['PGRST205', '42P01'].includes(error?.code ?? '')

/** Reads saved revisions with costs included only for admins. Falls back to the
 *  table itself until the database update is applied. */
export async function readRevisions<R extends { error: { code?: string } | null }>(
  query: (table: 'revision_records' | 'revisions') => PromiseLike<R>,
): Promise<R> {
  const result = await query('revision_records')
  return missingTable(result.error) ? query('revisions') : result
}

/** What the database needs to finish a revision's costs, or null when this
 *  person can see the hourly cost and the costs are already complete. */
export function revisionCostBasis(settings: Record<string, number>, pricing: BidPricing, bid: Bid, areas: Area[]) {
  if (settings.cost_shop_rate != null) return null
  const included = areas.filter(a => !a.is_alternate && a.change_order_id && bid.adders.change_orders?.[a.change_order_id]?.approved)
  return {
    shopHours: pricing.costBreakdown.shopHours,
    installHours: pricing.baseAdderFacts.installHours,
    changeOrders: [...new Set(included.map(a => a.change_order_id!))],
  }
}

/** Marks an approval whose labor cost the database still has to add. */
export function approvalToSave(details: ChangeOrderAddedCosts, settings: Record<string, number>): ChangeOrderAddedCosts {
  return settings.cost_shop_rate != null ? details : { ...details, costs_pending: true }
}

/** Puts the protected change order costs back on a bid for cost calculations. */
export function withChangeOrderCosts(bid: Bid, rows: ChangeOrderCosts[]): Bid {
  const saved = bid.adders.change_orders
  if (!saved || !rows.length) return bid
  const change_orders = { ...saved }
  for (const row of rows) {
    const entry = change_orders[row.change_order_id]
    if (!entry?.approved) continue
    change_orders[row.change_order_id] = { ...entry, approved: {
      ...entry.approved,
      installLaborCost: Number(row.install_labor_cost),
      adders: entry.approved.adders.map(a => ({ ...a, cost: Number(row.adder_costs[a.key] ?? 0) })),
    } }
  }
  return { ...bid, adders: { ...bid.adders, change_orders } }
}

/** People who can't read costs simply get no rows. */
export async function loadChangeOrderCosts(bid: Bid): Promise<Bid> {
  if (!Object.values(bid.adders.change_orders ?? {}).some(c => c.approved)) return bid
  const { data, error } = await supabase!.from('change_order_costs')
    .select('change_order_id, install_labor_cost, adder_costs').eq('bid_id', bid.id)
  if (missingTable(error)) return bid
  if (error) throw new Error(error.message)
  return withChangeOrderCosts(bid, (data ?? []) as ChangeOrderCosts[])
}
