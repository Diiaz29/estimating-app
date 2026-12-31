import type { jobLaborCostRows } from './costAllocation'
import { wholeDollars, type Spending } from './finances'
import { priceLine, type BidPricing, type PricingContext } from './pricing'
import type { Area, BidAdders, LineItem } from './types'

const ADDED: Record<keyof BidAdders, string> = {
  install: 'Install', delivery: 'Delivery', design: 'Site visit, design', punch: 'Punch list', per_diem: 'Per diem',
  lodging: 'Lodging', general_conditions: 'General conditions', insurance: 'Insurance',
}

/** What the customer's price is made of. Adds up to the Rooms and Added costs lines, before any discount or price add. */
export function priceParts(areas: Area[], linesByArea: ReadonlyMap<string, LineItem[]>, ctx: PricingContext, pricing: Pick<BidPricing, 'adders'>): Spending[] {
  let materials = 0, labor = 0, subs = 0, items = 0
  for (const area of areas) {
    if (area.is_alternate) continue
    for (const line of linesByArea.get(area.id) ?? []) {
      const p = priceLine(line, area, ctx)
      const worked = p.materialPrice + p.laborPrice
      if (line.kind === 'sub') subs += p.linePrice
      else if (line.kind === 'manual' || worked <= 0) items += p.linePrice
      else {
        // A typed-in rate is shared out the way the worked-out price would have been.
        materials += p.linePrice * p.materialPrice / worked
        labor += p.linePrice * p.laborPrice / worked
      }
    }
  }
  return [
    { name: 'Materials', amount: materials }, { name: 'Shop labor', amount: labor },
    { name: 'Subcontractors', amount: subs }, { name: 'One-off items', amount: items },
    ...pricing.adders.filter(a => a.enabled).map(a => ({ name: ADDED[a.key], amount: a.price })),
  ]
}

type Receipts = Record<'materials' | 'delivery' | 'travel' | 'subs' | 'other', number | null>
/** What a job has cost so far, in the same rows as the Costs table. */
export function jobSpending(receipts: Receipts, laborRows: ReturnType<typeof jobLaborCostRows>): Spending[] {
  return [
    { name: 'Materials', amount: receipts.materials ?? 0 },
    ...laborRows.map(row => ({ name: row.label.replace(/ \(.*\)$/, ''), amount: row.actual ?? 0 })),
    { name: 'Delivery', amount: receipts.delivery ?? 0 }, { name: 'Travel', amount: receipts.travel ?? 0 },
    { name: 'Subcontractors', amount: receipts.subs ?? 0 }, { name: 'Other costs', amount: receipts.other ?? 0 },
  ]
}

/** Money back has no size to draw, so it is said in words. */
export function creditNote(rows: Spending[]): string | null {
  const back = rows.filter(r => r.amount <= -.5)
  return back.length ? `Not in the circle: ${back.map(r => `${r.name} ${wholeDollars(r.amount)}`).join(', ')}.` : null
}
