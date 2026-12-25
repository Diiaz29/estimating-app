import { useState, type FormEvent } from 'react'
import { orderNote, orderTag } from '../lib/orderCoverage'
import { errorMessage } from '../lib/loadResults'
import { ORDER_STATUSES, type MaterialRequest, type OrderStatus, type RequestInput, type RequestUpdate } from '../lib/materialRequests'
import Modal from './Modal'
import '../material-orders.css'

export interface OrderJob { id: string; name: string; job_number: string; status: string; completed_at: string | null }
export const jobLabel = (job: Pick<OrderJob, 'job_number' | 'name'>) => `${job.job_number} · ${job.name}`

const UNITS = ['each', 'case', 'gal', 'ft']

/** Ask for materials, or change an order that is already on the list. */
export default function RequestForm({ existing, initial, job = '', jobs, onClose, onSave }: {
  existing?: MaterialRequest
  initial?: RequestInput
  /** the job or "shop" already being looked at */
  job?: string
  jobs: OrderJob[]
  onClose: () => void
  onSave: (input: RequestInput | RequestUpdate) => Promise<void>
}) {
  const values = existing ?? initial
  const [title, setTitle] = useState(values?.title ?? '')
  const [quantity, setQuantity] = useState(String(values?.quantity ?? 1))
  const [unit, setUnit] = useState(values?.unit ?? 'each')
  const [bidId, setBidId] = useState(values ? values.bid_id ?? 'shop' : job)
  const tag = orderTag(values?.notes ?? '')
  const [notes, setNotes] = useState(orderNote(values?.notes ?? ''))
  const [status, setStatus] = useState<OrderStatus>(existing?.status ?? 'requested')
  const [expected, setExpected] = useState(existing?.expected_on ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!title.trim() || !unit.trim() || !bidId || !Number.isFinite(Number(quantity)) || Number(quantity) <= 0 || Number(quantity) > 1000000) { setError('Enter an item, a valid quantity, a unit, and a job or Shop.'); return }
    setSaving(true); setError('')
    try {
      const input: RequestInput = { title: title.trim(), quantity: Number(quantity), unit: unit.trim(), bid_id: bidId === 'shop' ? null : bidId, notes: notes.trim() + (title.trim() === existing?.title && bidId === existing.bid_id ? tag : '') }
      const expectedOn = String(new FormData(e.currentTarget).get('expected_on') ?? '') || null
      await onSave(existing ? { ...input, status, expected_on: status === 'requested' ? null : expectedOn } : input)
    } catch (e) { setError(errorMessage(e)); setSaving(false) }
  }
  return <Modal title={existing ? 'Update material order' : 'Request materials'} onClose={() => { if (!saving) onClose() }} className="material-order-modal">
    <form onSubmit={e => void submit(e)} className="material-order-form">
      <fieldset disabled={saving}>
        <label>Item or material<input data-modal-autofocus className="input" required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /></label>
        <div className="material-order-form-pair"><label>Quantity<input className="input" type="number" required min="0.001" max="1000000" step="any" value={quantity} onChange={e => setQuantity(e.target.value)} /></label><label>Unit<select className="input" required value={unit} onChange={e => setUnit(e.target.value)}>{!UNITS.includes(unit) && <option value={unit}>{unit} (current)</option>}{UNITS.map(option => <option key={option} value={option}>{option}</option>)}</select></label></div>
        <label>For job or shop<select className="input" required value={bidId} onChange={e => setBidId(e.target.value)}><option value="" disabled>Choose a job or Shop</option><option value="shop">Shop</option>{jobs.filter(job => (job.status === 'won' && !job.completed_at) || job.id === existing?.bid_id).map(job => <option key={job.id} value={job.id}>{jobLabel(job)}</option>)}</select></label>
        <label>Details (optional)<textarea className="input" rows={3} maxLength={4000 - tag.length} placeholder="Size, supplier, product link, or other details" value={notes} onChange={e => setNotes(e.target.value)} /></label>
        {existing && <div className="material-order-form-pair"><label>Status<select className="input" value={status} onChange={e => setStatus(e.target.value as OrderStatus)}>{Object.entries(ORDER_STATUSES).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select></label><label>Expected arrival<input className="input" type="date" name="expected_on" disabled={status === 'requested'} value={status === 'requested' ? '' : expected} onInput={e => setExpected(e.currentTarget.value)} onChange={e => setExpected(e.target.value)} /></label></div>}
      </fieldset>
      {error && <p role="alert" className="material-orders-error">{error}</p>}
      <div className="app-modal-actions"><button type="button" className="index-secondary" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="index-primary" disabled={saving}>{saving ? 'Saving…' : existing ? 'Save order' : 'Add request'}</button></div>
    </form>
  </Modal>
}
