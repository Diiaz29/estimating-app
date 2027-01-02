// Putting a job on a purchase that is already in QuickBooks. Plain functions with no network, tested in src/lib/tagging.test.ts.
// The job is the only thing that changes: QuickBooks gets back exactly what it gave, with the job added.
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

/** `taken`: QuickBooks already has another job on it, which is never replaced. `gone`: the purchase was changed or deleted. */
export type Put = 'ready' | 'there' | 'taken' | 'gone'
/** The purchase with each job added, and what happened to each line. The purchase passed in is left alone. */
export function putJobs(txn: QbTxn, jobs: Map<string, string>): { txn: QbTxn; lines: Map<string, Put> } {
  const lines = new Map<string, Put>([...jobs.keys()].map(id => [id, 'gone']))
  const next = structuredClone(txn)
  for (const line of next.Line ?? []) {
    const job = jobs.get(line.Id ?? '')
    const detail = line.AccountBasedExpenseLineDetail ?? line.ItemBasedExpenseLineDetail
    if (!job || !detail) continue
    const now = detail.CustomerRef?.value
    lines.set(line.Id!, !now ? 'ready' : now === job ? 'there' : 'taken')
    // Without this QuickBooks could offer to bill the customer for it.
    if (!now) { detail.CustomerRef = { value: job }; detail.BillableStatus = 'NotBillable' }
  }
  return { txn: next, lines }
}

/** Whether nothing but the jobs moved: the same total, date and lines, each with its amount and account. */
export function sameMoney(before: QbTxn, after: QbTxn): boolean {
  const money = (t: QbTxn) => JSON.stringify([t.TotalAmt ?? 0, t.TxnDate, (t.Line ?? []).map(l =>
    [l.Id, l.Amount ?? 0, (l.AccountBasedExpenseLineDetail?.AccountRef ?? l.ItemBasedExpenseLineDetail?.ItemRef)?.value ?? ''])])
  return money(before) === money(after)
}
