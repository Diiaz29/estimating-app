import type { MouseEvent, ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { fmtMoney } from '../lib/format'
import { categoryName, groupReceipts, periodStart, receiptName, type Receipt, type ReceiptGrouping } from '../lib/receiptList'
import { parseDay, toDay } from '../lib/schedule'
import { ListGroup } from './ListBits'
import Found from './Found'

export interface ReceiptJob { id: string; job_number: string | null; name: string }

/** Receipts as plain rows. Pressing a row opens it to edit. */
export default function ReceiptList({ query, rows, by, span, jobs, cards, cardName, personName, checkbox, onOpen, onView }: {
  rows: Receipt[]
  by: ReceiptGrouping
  /** how the newest-first list is split: weeks inside one month, months across all of them */
  span: 'week' | 'month'
  jobs: Map<string, ReceiptJob>
  /** card ids in the order the shop keeps them */
  cards: string[]
  cardName: (id: string | null) => string | null
  /** empty for people who only see their own receipts */
  personName: (r: Receipt) => string | null
  /** the QuickBooks checkmark, for the people who keep the books */
  checkbox?: (r: Receipt) => ReactNode
  /** what was searched for, to highlight */
  query: string
  onOpen: (r: Receipt) => void
  onView: (r: Receipt) => void
}) {
  const jobOrder = [...jobs.values()].sort((a, b) => (a.job_number ?? '').localeCompare(b.job_number ?? '')).map(j => j.id)
  const groups = groupReceipts(rows, by, by === 'card' ? cards : jobOrder, span)
  const today = toDay(new Date())
  const lastWeek = parseDay(periodStart(today, 'week'))
  lastWeek.setDate(lastWeek.getDate() - 7)
  const title = (key: string) => {
    if (by === 'date') {
      if (key === 'none') return 'No date'
      if (span === 'month') return parseDay(key).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      return key === periodStart(today, 'week') ? 'This week' : key === toDay(lastWeek) ? 'Last week' : `Week of ${parseDay(key).toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}`
    }
    if (by === 'card') return cardName(key) ?? 'No card'
    const job = jobs.get(key)
    return job ? <Link to={`/bids/${key}/actuals`}>{job.name}</Link> : key === 'none' ? 'No job yet' : 'Overhead'
  }
  const place = (r: Receipt) => r.is_overhead ? 'Overhead' : jobs.get(r.bid_id ?? '')?.name ?? 'No job yet'
  const mark = (text: string | null | undefined) => text ? <Found query={query} words>{text}</Found> : null
  const year = new Date().getFullYear()
  const day = (iso: string) => parseDay(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric', ...(parseDay(iso).getFullYear() !== year && { year: 'numeric' }) })

  function openRow(event: MouseEvent<HTMLTableRowElement>, r: Receipt) {
    if ((event.target as HTMLElement).closest('a,button,input,label') || window.getSelection()?.toString()) return
    onOpen(r)
  }

  return <table className="receipts-table">
    <thead><tr><th>Date</th><th>Receipt</th><th className="is-extra">Category</th><th>Paid with</th><th className="is-number">Amount</th>{checkbox && <th className="is-check">In QuickBooks</th>}<th><span className="sr-only">Edit or view</span></th></tr></thead>
    {groups.map(group => <ListGroup key={group.key} columns={checkbox ? 7 : 6} title={title(group.key)} note={fmtMoney(group.total)}>
      {group.rows.map(r => {
        const name = receiptName(r), person = personName(r)
        return <tr key={r.id} className="is-link" onClick={event => openRow(event, r)}>
          <td className="is-day">{r.receipt_date ? day(r.receipt_date) : 'No date'}</td>
          <td className="is-name"><button type="button" onClick={() => onOpen(r)}>{mark(name)}</button>{by !== 'job' && <small>{mark(place(r))}</small>}</td>
          <td className="is-extra">{mark(categoryName(r))}</td>
          <td>{mark(cardName(r.payment_method_id)) ?? <span className="is-muted">No card</span>}{person && <small>{mark(person)}</small>}</td>
          <td className="is-number is-end">{r.amount == null ? 'No amount' : <strong>{mark(fmtMoney(Number(r.amount)))}</strong>}</td>
          {checkbox && <td className="is-check" data-label="In QuickBooks">{checkbox(r)}</td>}
          <td className="is-action"><div className="receipt-buttons">
            <button type="button" className="index-secondary" aria-label={`Edit ${name}`} onClick={() => onOpen(r)}>Edit</button>
            <button type="button" className="index-secondary" aria-label={`View the file: ${name}`} onClick={() => onView(r)}>View</button>
          </div></td>
        </tr>
      })}
    </ListGroup>)}
  </table>
}
