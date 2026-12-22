import type { MaterialRequest, RequestInput } from './materialRequests'
import type { StockItem } from './shopInventory'

export interface OrderLine {
  key: string
  name: string
  supplier: string
  buyQty: number
  unit: string
}

type Order = Pick<MaterialRequest, 'created_at' | 'bid_id' | 'title' | 'notes' | 'unit' | 'quantity' | 'status'>
type Stock = Pick<StockItem, 'title' | 'unit' | 'on_hand' | 'minimum'>
const tidy = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ')
const aliases: Record<string, string> = { ea: 'each', gallon: 'gal', lf: 'ft', feet: 'ft', 'linear foot': 'ft' }
const unit = (s: string) => aliases[tidy(s)] ?? tidy(s)
const round = (n: number) => Math.round(n * 1000) / 1000
// Preserve a stable material/finish reference through supplier and library name changes.
// The visible note stays editable. No new database columns are required.
const reference = /\n\[order-sheet:((?:mat|fin):[a-zA-Z0-9-]+)\]$/
export const orderNote = (notes: string) => notes.replace(reference, '')
export const orderTag = (notes: string) => notes.match(reference)?.[0] ?? ''

export function sheetRequest(job: string, line: OrderLine, quantity: number): RequestInput {
  return {
    bid_id: job, title: line.name.trim(), quantity, unit: unit(line.unit),
    notes: 'Order sheet · ' + line.supplier + '\n[order-sheet:' + line.key + ']',
  }
}

// Old manual checkmarks do not carry a quantity. Keep these for review, never
// assume how many units someone bought before quantity tracking was introduced.
export interface OrderCheck { item_key: string; checked_at: string }
export function sheetChecks(keys: OrderCheck[]) {
  const checks = new Map<string, { key: string; qty: number | null; at: number }>()
  for (const { item_key: key, checked_at } of keys) {
    const [id, qty] = key.split('@')
    checks.set(id, { key, at: Date.parse(checked_at), qty: qty && Number.isFinite(+qty) ? +qty : null })
  }
  return checks
}

export function orderCoverage(job: string, lines: OrderLine[], orders: Order[], stock: Stock[], keys: OrderCheck[]) {
  const checks = sheetChecks(keys)
  return lines.map(line => {
    const same = (title: string, u: string) => tidy(line.name) === tidy(title) && unit(line.unit) === unit(u)
    const unique = !lines.some(l => l.key !== line.key && same(l.name, l.unit))
    const check = checks.get(line.key)
    let additional = 0, additionalPurchased = 0, requested = 0, ordered = 0, delivered = 0, shopPending = 0, review = false
    for (const row of orders) {
      if (row.status === 'cancelled') continue
      if (!row.bid_id && same(row.title, row.unit) && row.status !== 'delivered') shopPending += Number(row.quantity)
      if (row.bid_id !== job) continue
      const source = row.notes.match(reference)?.[1]
      if (source ? source !== line.key : tidy(row.title) !== tidy(line.name)) continue
      if ((!source && !unique) || unit(line.unit) !== unit(row.unit)) { review = true; continue }
      if (check && source && Date.parse(row.created_at) > check.at) {
        additional += Number(row.quantity)
        if (row.status !== 'requested') additionalPurchased += Number(row.quantity)
      }
      if (row.status === 'requested') requested += Number(row.quantity)
      if (row.status === 'ordered') ordered += Number(row.quantity)
      if (row.status === 'delivered') delivered += Number(row.quantity)
    }
    // Manual ticks may describe the same purchase as the order tracker.
    // Sheet requests submitted after a check are for additional units only.
    const accounted = Math.max(check?.qty ? round(check.qty + additional) : 0, round(requested + ordered + delivered))
    const remaining = Math.max(0, round(line.buyQty - accounted))
    const purchased = Math.max(check?.qty ? round(check.qty + additionalPurchased) : 0, round(ordered + delivered))
    const fullyOrdered = line.buyQty > 0 && purchased >= line.buyQty
    const matches = stock.filter(s => same(s.title, s.unit))
    if (matches.length > 1 || (!unique && matches.length)) review = true
    const inventory = unique && matches.length === 1 ? matches[0] : undefined
    const detail = [
      check?.qty === null ? 'Checked without quantity · verify before requesting' : check ? 'Checked ' + check.qty : '',
      requested && 'Requested ' + round(requested), ordered && 'Ordered ' + round(ordered), delivered && 'Delivered ' + round(delivered),
      accounted && remaining && 'Still needed ' + remaining,
      accounted > line.buyQty && 'Above need by ' + round(accounted - line.buyQty),
      inventory && 'Shop ' + inventory.on_hand + ' on hand (min ' + inventory.minimum + ')',
      shopPending && 'Shop pending ' + round(shopPending),
      review && 'Check item or unit match manually',
    ].filter(Boolean).join(' · ')
    return { ...line, remaining, detail, fullyOrdered, review: review || check?.qty === null, checkedShort: !!check && !fullyOrdered }
  })
}
