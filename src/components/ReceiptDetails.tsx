import type { ReactNode } from 'react'
import { CATEGORIES, CATEGORY_LABEL, parseMoney, receiptName, type Receipt } from '../lib/receiptList'
import Modal from './Modal'

const shown = (amount: number | null) => amount == null ? '' : Number(amount).toFixed(2)

/** One filed receipt. Every field saves by itself, like the rest of the app. */
export default function ReceiptDetails({ receipt: r, place, overheadCategories, cards, people, personId, status, canDelete, onChange, onView, onDownload, onDelete, onClose }: {
  receipt: Receipt
  /** the job or overhead it is filed under */
  place: ReactNode
  overheadCategories: string[]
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
    <p className="receipt-place">{place}</p>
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
      <label>Category{r.is_overhead
        ? <select className="input" value={r.overhead_category ?? 'other'} onChange={e => onChange({ overhead_category: e.target.value })}>
          {[...new Set([...overheadCategories, r.overhead_category ?? 'other'])].map(c => <option key={c} value={c}>{c.charAt(0).toUpperCase() + c.slice(1)}</option>)}</select>
        : <select className="input" value={r.category} onChange={e => onChange({ category: e.target.value as Receipt['category'] })}>
          {CATEGORIES.map(c => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select>}</label>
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
