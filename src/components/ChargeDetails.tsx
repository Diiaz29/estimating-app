import { useRef } from 'react'
import type { BookCategory } from '../lib/bookCategories'
import type { ChargeEdit, FiledReceipt, ListedCharge } from '../lib/chargeJobs'
import { fmtMoney } from '../lib/format'
import { parseDay } from '../lib/schedule'
import CategorySelect from './CategorySelect'
import Modal from './Modal'
import PurchaseReceipt from './PurchaseReceipt'
import '../receipts.css'

const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim()

/** Correcting a purchase before it goes to QuickBooks. Each field saves by itself; nothing reaches QuickBooks until Send. */
export default function ChargeDetails({ charge: c, categories, receipts, placeName, onChange, onAdd, onUse, onDrop, onClose }: {
  charge: ListedCharge; categories: BookCategory[]; receipts: { mine?: FiledReceipt; likely?: FiledReceipt; others: FiledReceipt[] }; placeName: (receipt: FiledReceipt) => string
  onAdd: (file: File) => Promise<void>; onUse: (receipt: FiledReceipt) => Promise<void>; onDrop: (receipt: FiledReceipt) => Promise<void>
  onChange: (fields: Partial<Omit<ChargeEdit, 'charge_id'>>) => void; onClose: () => void
}) {
  // Overhead is never sent, so only its receipt can change.
  const fixed = c.list === 'overhead'
  const note = useRef<HTMLTextAreaElement>(null)
  const books = { account: c.was?.account ?? c.account, note: c.was?.note ?? c.note }
  function saveNote() {
    if (!note.current) return
    const text = oneLine(note.current.value)
    // Left empty, the purchase keeps the note QuickBooks has.
    const next = text && text !== oneLine(books.note) ? text : null
    note.current.value = next ?? books.note
    if (next !== (c.edit?.note ?? null)) onChange({ note: next })
  }
  // Escape closes without leaving the field first, which is what saves it.
  const close = () => { saveNote(); onClose() }
  return <Modal title={fixed ? 'Receipt for this purchase' : 'Edit details'} className="receipt-details charge-details" onClose={close}
    description={`${c.vendor || 'No vendor name'}, ${fmtMoney(c.amount)} on ${parseDay(c.date).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })}.${fixed ? '' : ' Changes go to QuickBooks when you send it with its job.'}`}>
    {!fixed && <div className="receipt-fields">
      <label className="is-wide">Category
        <CategorySelect categories={categories} value={c.account} onPick={name => onChange({ category_id: name === books.account ? null : categories.find(k => k.name === name)?.quickbooks_id ?? null })} />
        {c.was?.account && <small>QuickBooks has {books.account}</small>}</label>
      <label className="is-wide">What it was
        <textarea ref={note} className="input" rows={3} maxLength={1000} defaultValue={c.note} onBlur={saveNote} />
        {c.was?.note != null && <small>QuickBooks has {books.note || 'no note'}</small>}</label>
    </div>}
    <PurchaseReceipt {...receipts} placeName={placeName} onAdd={onAdd} onUse={onUse} onDrop={onDrop} />
    {!fixed && <p className="fin-quiet">The amount, date and vendor stay as they are, so they still match your bank.</p>}
    <div className="app-modal-actions">
      {c.was && !fixed && <button type="button" className="records-quiet receipt-delete" onClick={() => { note.current!.value = books.note; onChange({ category_id: null, note: null }) }}>Undo changes</button>}
      <button type="button" className="index-primary" onClick={close}>Done</button></div>
  </Modal>
}
