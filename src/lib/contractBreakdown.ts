import { cents } from './awardedContract'
import type { BidPricing, PricingContext } from './pricing'
import { priceChangeOrder } from './pricing'
import type { ProductionScope } from './productionScope'
import type { ProjectRevenue } from './projectRevenue'
import type { Bid, ChangeOrder, LineItem } from './types'

export interface ContractRow { label: string; value: number | null; style?: 'total' | 'outside' }

interface Input {
  bid: Bid
  scope: Pick<ProductionScope, 'areas' | 'included'>
  linesByArea: Map<string, LineItem[]>
  ctx: PricingContext
  pricing: BidPricing
  revenue: ProjectRevenue
  changeOrders: ChangeOrder[]
}

/** What the customer pays, line by line: the accepted contract and its approved
 * changes, or the rooms and added costs behind an estimate. Then tax, and the
 * work that is priced but not part of the contract. */
export function contractBreakdown({ bid, scope, linesByArea, ctx, pricing, revenue, changeOrders }: Input): ContractRow[] {
  const won = bid.status === 'won'
  const rows: ContractRow[] = []
  if (revenue.source === 'accepted') {
    rows.push({ label: 'Accepted original contract', value: revenue.original })
    for (const co of changeOrders) if (co.status === 'approved')
      rows.push({ label: `Approved CO #${co.co_number} — ${co.title}`, value: co.amount == null ? null : Number(co.amount) })
  } else {
    for (const area of scope.included) {
      const times = Number(area.multiplier) > 1 ? ` (×${Number(area.multiplier)})` : ''
      rows.push({ label: area.name + times, value: pricing.areaTotals.get(area.id)?.price ?? 0 })
    }
    rows.push({ label: 'Cabinet work', value: pricing.cabinetTotal, style: 'total' })
    for (const adder of pricing.adders) if (adder.enabled) rows.push({ label: adder.label, value: adder.price })
    if (pricing.adjustment !== 0)
      rows.push({ label: bid.adjustment_note ?? (pricing.adjustment < 0 ? 'Discount' : 'Price add'), value: pricing.adjustment })
    // The contract line below is then a saved number, which today's estimate may not match.
    if (revenue.source !== 'working') rows.push({ label: 'Working estimate at today’s prices', value: pricing.contractAmount, style: 'outside' })
  }

  const amount = revenue.amount
  const tax = amount == null ? null : cents(bid.tax_exempt ? 0 : amount * (ctx.settings.tax_rate ?? 0))
  rows.push(
    { label: 'Contract amount', value: amount, style: 'total' },
    { label: bid.tax_exempt ? 'Tax (exempt)' : 'Tax', value: tax },
    { label: 'Total with tax', value: amount == null || tax == null ? null : cents(amount + tax), style: 'total' },
  )

  const options = scope.areas.filter(a => a.is_alternate && !a.change_order_id)
    .reduce((sum, a) => sum + (pricing.alternateAllIn.get(a.id) ?? 0), 0)
  const pending = changeOrders.filter(co => co.status === 'draft')
    .reduce((sum, co) => sum + priceChangeOrder(bid, scope.areas, linesByArea, ctx, co.id) + Number(co.price_adjustment ?? 0), 0)
  if (options > 0) rows.push({ label: won ? 'Unaccepted options (not in production)' : 'Options, all-in (not in contract)', value: options, style: 'outside' })
  if (pending !== 0) rows.push({ label: 'Pending change orders (not in contract)', value: pending, style: 'outside' })
  return rows
}
