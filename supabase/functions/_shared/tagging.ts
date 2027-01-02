// Putting a job on a purchase that is already in QuickBooks, and its category or note if an admin corrected them.
// Plain functions with no network, tested in src/lib/tagging.test.ts. QuickBooks gets back exactly what it gave, with only those changed.
import type { QbTxn } from './books.ts'

export type Kind = 'purchase' | 'bill' | 'vendorcredit'
const KINDS: Record<string, Kind> = { purchase: 'purchase', bill: 'bill', credit: 'vendorcredit' }
/** How QuickBooks spells each kind in its answers. */
export const ENTITY: Record<Kind, string> = { purchase: 'Purchase', bill: 'Bill', vendorcredit: 'VendorCredit' }

/** The purchase and line in a charge's id, as books.ts writes it. Null for journal entries and payroll, which are done by hand. */
export function partsOf(chargeId: string): { kind: Kind; txn: string; line: string } | null {
  const [, kind, txn, line] = chargeId.match(/^(purchase|bill|credit)-(\d+)-(\d+)$/) ?? []
  return kind ? { kind: KINDS[kind], txn, line } : null
}

/** What a line should say. A category or note left out stays as it is. */
export interface Want { job: string; category?: string | null; note?: string | null }
/** `taken`: QuickBooks already has another job on it, which is never replaced. `gone`: the purchase was changed or deleted.
 *  `item`: the line is a product or service, which has its category from there. */
export type Put = 'ready' | 'there' | 'taken' | 'gone' | 'item'
/** The purchase with each line changed, and what happened to each. The purchase passed in is left alone. */
export function putJobs(txn: QbTxn, jobs: Map<string, Want>): { txn: QbTxn; lines: Map<string, Put> } {
  const lines = new Map<string, Put>([...jobs.keys()].map(id => [id, 'gone']))
  const next = structuredClone(txn)
  for (const line of next.Line ?? []) {
    const want = jobs.get(line.Id ?? '')
    const detail = line.AccountBasedExpenseLineDetail ?? line.ItemBasedExpenseLineDetail
    if (!want || !detail) continue
    const now = detail.CustomerRef?.value
    if (now && now !== want.job) { lines.set(line.Id!, 'taken'); continue }
    if (want.category && !line.AccountBasedExpenseLineDetail) { lines.set(line.Id!, 'item'); continue }
    const moves = Boolean(want.category && detail.AccountRef?.value !== want.category), says = Boolean(want.note && line.Description?.trim() !== want.note)
    lines.set(line.Id!, now && !moves && !says ? 'there' : 'ready')
    if (moves) detail.AccountRef = { value: want.category! }
    if (says) line.Description = want.note!
    // Without this QuickBooks could offer to bill the customer for it.
    if (!now) { detail.CustomerRef = { value: want.job }; detail.BillableStatus = 'NotBillable' }
  }
  return { txn: next, lines }
}

/** A line's category and note, for the record of what was there before. */
export function lineSays(txn: QbTxn, id: string) {
  const line = txn.Line?.find(l => l.Id === id)
  return { category: line?.AccountBasedExpenseLineDetail?.AccountRef?.value ?? null, note: line?.Description ?? null }
}

/** Whether QuickBooks saved what it was sent: the same total, date and lines, each with its amount and account. */
export function sameMoney(sent: QbTxn, after: QbTxn): boolean {
  const money = (t: QbTxn) => JSON.stringify([t.TotalAmt ?? 0, t.TxnDate, (t.Line ?? []).map(l =>
    [l.Id, l.Amount ?? 0, (l.AccountBasedExpenseLineDetail?.AccountRef ?? l.ItemBasedExpenseLineDetail?.ItemRef)?.value ?? ''])])
  return money(sent) === money(after)
}
