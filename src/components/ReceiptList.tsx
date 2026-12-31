import { Fragment, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { fmtMoney } from '../lib/format'
import { categoryName, groupReceipts, receiptName, type Receipt, type ReceiptGrouping } from '../lib/receiptList'
import { parseDay } from '../lib/schedule'

export interface ReceiptJob { id: string; job_number: string | null; name: string }

/** Receipts as plain rows. Pressing a name opens it, so nothing on the list itself needs a box around it. */
export default function ReceiptList({ rows, by, jobs, cards, cardName, personName, checkbox, onOpen, onView }: {
  rows: Receipt[]
  by: ReceiptGrouping
  jobs: Map<string, ReceiptJob>
  /** card ids in the order the shop keeps them */
  cards: string[]
  cardName: (id: string | null) => string | null
  /** empty for people who only see their own receipts */
  personName: (r: Receipt) => string | null
  /** the QuickBooks checkmark, for the people who keep the books */
  checkbox?: (r: Receipt) => ReactNode
  onOpen: (r: Receipt) => void
  onView: (r: Receipt) => void
}) {
  const jobOrder = [...jobs.values()].sort((a, b) => (a.job_number ?? '').localeCompare(b.job_number ?? '')).map(j => j.id)
  const groups = groupReceipts(rows, by, by === 'card' ? cards : jobOrder)
  const title = (key: string) => {
    if (by === 'card') return cardName(key) ?? 'No card'
    const job = jobs.get(key)
    return job ? <Link to={`/bids/${key}/actuals`}>{job.name}</Link> : 'Overhead'
  }
  const place = (r: Receipt) => r.is_overhead ? 'Overhead' : jobs.get(r.bid_id ?? '')?.name ?? 'No job'
  const year = new Date().getFullYear()
  const day = (iso: string) => parseDay(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(parseDay(iso).getFullYear() !== year && { year: 'numeric' }) })

  return <table className="receipts-table">
    <thead><tr><th>Date</th><th>Receipt</th><th className="is-extra">Category</th><th>Paid with</th><th className="is-number">Amount</th>{checkbox && <th className="is-check">In QuickBooks</th>}<th><span className="sr-only">File</span></th></tr></thead>
    <tbody>{groups.map(group => <Fragment key={group.key}>
      {by !== 'date' && <tr className="records-group"><th colSpan={7} scope="rowgroup">{title(group.key)}<span>{fmtMoney(group.total)}</span></th></tr>}
      {group.rows.map(r => {
        const name = receiptName(r), person = personName(r)
        return <tr key={r.id}>
          <td className="is-day">{r.receipt_date ? day(r.receipt_date) : 'No date'}</td>
          <td className="is-name"><button type="button" onClick={() => onOpen(r)}>{name}</button>{by !== 'job' && <small>{place(r)}</small>}</td>
          <td className="is-extra">{categoryName(r)}</td>
          <td>{cardName(r.payment_method_id) ?? <span className="is-muted">No card</span>}{person && <small>{person}</small>}</td>
          <td className="is-number is-end">{r.amount == null ? 'No amount' : <strong>{fmtMoney(Number(r.amount))}</strong>}</td>
          {checkbox && <td className="is-check" data-label="In QuickBooks">{checkbox(r)}</td>}
          <td className="is-action"><button type="button" className="records-quiet" aria-label={`View the file: ${name}`} onClick={() => onView(r)}>View</button></td>
        </tr>
      })}
    </Fragment>)}</tbody>
  </table>
}
