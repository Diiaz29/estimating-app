import type { ReactNode } from 'react'
import { filedUnder, movedTo, type BookCategory } from '../lib/bookCategories'
import { categoryName, parseMoney, receiptName, type Receipt } from '../lib/receiptList'
import CategorySelect from './CategorySelect'
import Modal from './Modal'

const shown = (amount: number | null) => amount == null ? '' : Number(amount).toFixed(2)

/** One filed receipt. Every field saves by itself, like the rest of the app. */
export default function ReceiptDetails({ receipt: r, place, jobs, categories, cards, people, personId, status, canDelete, onChange, onView, onDownload, onDelete, onClose }: {
  receipt: Receipt
  /** a line about where it is filed */
  place: ReactNode
  /** the jobs it can move to; left out when it follows a QuickBooks purchase, which has its own job */
  jobs?: { id: string; name: string }[]
  categories: BookCategory[]
  /** the cards to choose from; left out for people who can't change it */
  cards?: { id: string; name: string }[]
  people?: { id: string; name: string }[]
  personId: string
  status: ReactNode
  canDelete: boolean
  onChange: (fields: Partial<Receipt>) => void
  onView: () => void
  onDownload: () => void
  onDelete: () => void
  onClose: () => void
}) {
  const close = () => {
    // Escape closes without leaving the field first, which is what saves it
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur()
    onClose()
  }
  return <Modal title={receiptName(r)} className="receipt-details" onClose={close}>
    {place && <p className="receipt-place">{place}</p>}
    <div className="receipt-fields">
      <label className="is-wide">What it is
        <input className="input" defaultValue={r.note ?? ''} onBlur={e => { const note = e.target.value.trim() || null; if (note !== r.note) onChange({ note }) }} /></label>
      <label>Amount
        <input className="input" type="text" inputMode="decimal" placeholder="0.00" defaultValue={shown(r.amount)} onBlur={e => {
          const amount = parseMoney(e.target.value)
          if (amount !== null && Number.isNaN(amount)) { e.target.value = shown(r.amount); return }
          e.target.value = shown(amount)
          if (amount !== (r.amount == null ? null : Number(r.amount))) onChange({ amount })
        }} /></label>
      <label>Date
        <input className="input" type="date" defaultValue={r.receipt_date ?? ''} onBlur={e => { const day = e.target.value || null; if (day !== r.receipt_date) onChange({ receipt_date: day }) }} /></label>
      {jobs && <label className="is-wide">Job
        <select className="input" value={r.is_overhead ? 'overhead' : r.bid_id ?? ''} onChange={e => onChange(movedTo(categories, r, e.target.value === 'overhead' ? null : e.target.value))}>
          {!r.is_overhead && !r.bid_id && <option value="" disabled>Choose the job</option>}
          {r.bid_id && !jobs.some(j => j.id === r.bid_id) && <option value={r.bid_id} disabled>Another job</option>}
          <option value="overhead">Overhead, not for a job</option>{jobs.map(j => <option key={j.id} value={j.id}>{j.name}</option>)}</select></label>}
      <label>Category
        <CategorySelect categories={categories} value={r.quickbooks_category ?? ''} old={categoryName(r)} onPick={name => onChange(filedUnder(categories, name, r.is_overhead))} /></label>
      {cards && <label>Paid with
        <select className="input" value={r.payment_method_id ?? ''} onChange={e => onChange({ payment_method_id: e.target.value || null, needs_card_review: false })}>
          <option value="">No card</option>{cards.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>}
      {people && <label>Who it is for
        <select className="input" value={personId} onChange={e => onChange({ purchased_by: e.target.value })}>
          {!personId && <option value="">Choose a person</option>}{people.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label>}
    </div>
    {r.needs_card_review && <p className="receipt-hint">This came from someone with no card on file. Choose the card here, or give them one on the Team page.</p>}
    <div className="receipt-status">{status}</div>
    <div className="app-modal-actions">
      <button type="button" className="records-quiet receipt-delete" disabled={!canDelete} onClick={onDelete}>Delete</button>
      <button type="button" className="index-secondary" onClick={onDownload}>Download</button>
      <button type="button" className="index-secondary" onClick={onView}>View file</button>
      <button type="button" className="index-primary" onClick={close}>Done</button>
    </div>
  </Modal>
}
