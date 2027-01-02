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

export interface RoomHours { id: string; name: string; shop: number; install: number }
/** Shop and install hours room by room, without options. Adds up to the hours `priceBid` works out. */
export function roomHours(areas: Area[], linesByArea: ReadonlyMap<string, LineItem[]>, ctx: PricingContext): RoomHours[] {
  return areas.filter(area => !area.is_alternate).map(area => {
    const priced = (linesByArea.get(area.id) ?? []).map(line => priceLine(line, area, ctx))
    return {
      id: area.id, name: area.name || 'Unnamed area',
      shop: priced.reduce((sum, p) => sum + p.shopHours, 0), install: priced.reduce((sum, p) => sum + p.installHours, 0),
    }
  }).filter(room => room.shop + room.install > 0)
}

export type ReceiptKind = 'materials' | 'delivery' | 'travel' | 'subs' | 'other'
export interface JobCostRow { name: string; estimated: number; /** Null when nothing is recorded yet. */ actual: number | null; from: ReceiptKind | 'shop' | 'install' | 'overhead' }
/** Every cost of a job, estimated beside so far. Labor comes from hours, the rest from receipts. */
export function jobCostRows(estimated: Record<ReceiptKind, number>, receipts: { category: ReceiptKind; amount: number | null }[], laborRows: ReturnType<typeof jobLaborCostRows>): JobCostRow[] {
  const paid = (name: string, kind: ReceiptKind): JobCostRow => {
    const mine = receipts.filter(r => r.category === kind)
    return { name, from: kind, estimated: estimated[kind], actual: mine.length ? mine.reduce((sum, r) => sum + Number(r.amount ?? 0), 0) : null }
  }
  return [
    paid('Materials', 'materials'),
    ...laborRows.map(row => ({ name: row.label.replace(/ \(.*\)$/, ''), from: row.label.startsWith('Shop') ? 'shop' as const : row.label.startsWith('Install') ? 'install' as const : 'overhead' as const, estimated: row.estimated, actual: row.actual })),
    paid('Delivery', 'delivery'), paid('Travel', 'travel'), paid('Subcontractors', 'subs'), paid('Other costs', 'other'),
  ]
}
export const jobSpending = (rows: JobCostRow[]): Spending[] => rows.map(r => ({ name: r.name, amount: r.actual ?? 0 }))

/** Money back has no size to draw, so it is said in words. */
export function creditNote(rows: Spending[]): string | null {
  const back = rows.filter(r => r.amount <= -.5)
  return back.length ? `Not in the circle: ${back.map(r => `${r.name} ${wholeDollars(r.amount)}`).join(', ')}.` : null
}
