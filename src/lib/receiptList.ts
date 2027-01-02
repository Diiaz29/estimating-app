import { fmtMoney } from './format'
import { parseDay, toDay } from './schedule'

export type ReceiptCategory = 'materials' | 'delivery' | 'travel' | 'subs' | 'other'
export interface Receipt {
  id: string
  bid_id: string | null
  file_path: string
  amount: number | null
  /** the line of the job's estimate it counts against */
  category: ReceiptCategory
  note: string | null
  receipt_date: string | null
  is_overhead: boolean
  /** the shop's own overhead name, on receipts from before QuickBooks' names */
  overhead_category: string | null
  /** QuickBooks' name, every word capitalized; older receipts have none */
  quickbooks_category?: string | null
  payment_method_id: string | null
  needs_card_review: boolean
  uploaded_by: string | null
  charge_id?: string | null
  /** the QuickBooks purchase it belongs to, when it was added on Accounting */
  quickbooks_charge_id?: string | null
  /** who it is for; empty = whoever uploaded it */
  purchased_by?: string | null
  created_at: string
}

const CATEGORY_LABEL: Record<ReceiptCategory, string> = {
  materials: 'Materials', delivery: 'Delivery', travel: 'Travel', subs: 'Subcontractors', other: 'Other',
}

/** "$1,234.5" → 1234.5; "" → null; junk → NaN */
export const parseMoney = (s: string): number | null => {
  const clean = s.replace(/[^0-9.-]/g, '')
  return clean === '' ? null : Number(clean)
}

export type ReceiptView = 'all' | 'unchecked' | 'card' | 'amount'
export type ReceiptGrouping = 'date' | 'job' | 'card'

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)
export const categoryName = (r: Pick<Receipt, 'category'> & Partial<Receipt>) => r.quickbooks_category ? r.quickbooks_category : r.is_overhead ? capital(r.overhead_category ?? 'other') : CATEGORY_LABEL[r.category]
/** What it is, or the uploaded file's own name when nobody said. */
export const receiptName = (r: Receipt) => r.note || r.file_path.split('/').pop()?.replace(/^\d+_/, '') || 'Receipt'
export const sumReceipts = (rows: Receipt[]) => rows.reduce((sum, r) => sum + Number(r.amount ?? 0), 0)

/** `checked` holds the receipts this person marked as entered in QuickBooks. */
export function inReceiptView(r: Receipt, view: ReceiptView, checked: ReadonlySet<string>) {
  if (view === 'unchecked') return !checked.has(r.id)
  if (view === 'card') return !r.payment_method_id || r.needs_card_review
  if (view === 'amount') return r.amount == null
  return true
}

export const newestFirst = (a: Receipt, b: Receipt) =>
  (b.receipt_date ?? '').localeCompare(a.receipt_date ?? '') || b.created_at.localeCompare(a.created_at)

/** Every word typed has to be somewhere in the receipt; amounts match with or without the $ and commas. */
export function matchesReceipt(r: Receipt, query: string, extra: (string | null | undefined)[]) {
  const amount = r.amount == null ? [] : [Number(r.amount).toFixed(2), fmtMoney(Number(r.amount))]
  const text = [receiptName(r), categoryName(r), ...amount, ...extra].filter(Boolean).join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every(word => text.includes(word))
}

/** The Sunday a day's week starts on, or the first of its month. */
export function periodStart(day: string, span: 'week' | 'month') {
  if (span === 'month') return `${day.slice(0, 7)}-01`
  const date = parseDay(day)
  date.setDate(date.getDate() - date.getDay())
  return toDay(date)
}
/** Keeps the order given. Receipts without a date share the group "none". */
function groupByTime(rows: Receipt[], span: 'week' | 'month'): ReceiptGroup[] {
  const groups = new Map<string, Receipt[]>()
  for (const r of rows) {
    const key = r.receipt_date ? periodStart(r.receipt_date, span) : 'none'
    groups.set(key, [...groups.get(key) ?? [], r])
  }
  return [...groups].map(([key, list]) => ({ key, rows: list, total: sumReceipts(list) }))
}

export interface ReceiptGroup { key: string; rows: Receipt[]; total: number }
/** One group per job or card. Receipts without one ("overhead", "none") come last, the rest in the order given. */
export function groupReceipts(rows: Receipt[], by: ReceiptGrouping, order: string[], span: 'week' | 'month' = 'month'): ReceiptGroup[] {
  if (by === 'date') return groupByTime(rows, span)
  const groups = new Map<string, Receipt[]>()
  for (const r of rows) {
    const key = by === 'card' ? r.payment_method_id ?? 'none' : r.is_overhead ? 'overhead' : r.bid_id ?? 'none'
    groups.set(key, [...groups.get(key) ?? [], r])
  }
  const place = (key: string) => { const at = order.indexOf(key); return at < 0 ? order.length : at }
  return [...groups].sort((a, b) => place(a[0]) - place(b[0])).map(([key, list]) => ({ key, rows: list, total: sumReceipts(list) }))
}
