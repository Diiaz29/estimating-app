import { useState, type ReactNode } from 'react'
import { Link } from 'react-router-dom'
import type { BidCustomer, Customer } from '../lib/types'
import { splitContractors } from '../lib/jobWinner'
import ConfirmDialog from './ConfirmDialog'
import UiIcon from './UiIcon'

/** Who this project is bid to. Every change here saves right away. */
export default function BidContractors({ customers, links, isJob, ready, canEdit, busy, onToggle, onWonThrough, contacts = false, children }: {
  customers: Customer[]; links: BidCustomer[]; isJob: boolean; ready: boolean; canEdit: boolean; busy: boolean
  onToggle: (customerId: string) => void; onWonThrough: (customerId: string) => void; children?: ReactNode
  /** show tap-to-call and email links */
  contacts?: boolean
}) {
  const [adding, setAdding] = useState(false)
  const [choice, setChoice] = useState('')
  const [removing, setRemoving] = useState<{ id: string; company: string } | null>(null)
  const { linked, available } = splitContractors(customers, links)
  const picking = canEdit && ready && available.length > 0 && (adding || linked.length === 0)

  function add() {
    if (!choice || busy) return
    onToggle(choice)
    setChoice('')
    setAdding(false)
  }

  return <section className="detail-card detail-contractors" aria-labelledby="detail-contractors">
    <div className="detail-head">
      <h2 id="detail-contractors">{isJob ? 'Contractors' : 'Bidding to'}</h2>
      {canEdit && ready && available.length > 0 && linked.length > 0 && !adding &&
        <button type="button" className="index-secondary" disabled={busy} onClick={() => setAdding(true)}>Add contractor</button>}
    </div>
    {linked.length > 0 && <ul>
      {linked.map(c => <li key={c.id}>
        <Link to={`/contractors/${c.id}`}>{c.company}</Link>
        {contacts && <Reach customer={customers.find(row => row.id === c.id)} />}
        {isJob && (c.wonThrough
          ? <span className="detail-won"><UiIcon name="check" /> Won through</span>
          : canEdit && <button type="button" className="detail-quiet" disabled={busy} aria-label={`Mark ${c.company} as won through`} onClick={() => onWonThrough(c.id)}>Mark as won through</button>)}
        {canEdit && <button type="button" className="detail-quiet" disabled={busy} aria-label={`Remove ${c.company}`} onClick={() => isJob && c.wonThrough ? setRemoving(c) : onToggle(c.id)}>Remove</button>}
      </li>)}
    </ul>}
    {ready && linked.length === 0 && <p className="detail-note">No contractor yet.{customers.length === 0 && canEdit && <> Add one on the <Link to="/contractors">Contractors</Link> page first.</>}</p>}
    {picking && <form className="detail-add" onSubmit={e => { e.preventDefault(); add() }}>
      <label className="detail-field">
        <span>Contractor or client</span>
        <select className="input" value={choice} autoFocus={adding} disabled={busy} onChange={e => setChoice(e.target.value)}>
          <option value="">Choose one</option>
          {available.map(c => <option key={c.id} value={c.id}>{c.company}</option>)}
        </select>
      </label>
      <button className="index-primary" disabled={!choice || busy}>Add</button>
      {adding && linked.length > 0 && <button type="button" className="index-secondary" onClick={() => { setAdding(false); setChoice('') }}>Cancel</button>}
    </form>}
    {canEdit && ready && customers.length > 0 && <p className="detail-note">Changes here save right away.</p>}
    {children}
    {removing && <ConfirmDialog
      title="Remove contractor"
      message={`This job was won through ${removing.company}. Remove them from the job?`}
      confirmLabel="Remove"
      onConfirm={() => { onToggle(removing.id); setRemoving(null) }}
      onCancel={() => setRemoving(null)}
    />}
  </section>
}

function Reach({ customer }: { customer?: Customer }) {
  if (!customer?.phone && !customer?.email) return null
  return <span className="phone-reach">
    {customer.phone && <a href={`tel:${customer.phone.replace(/[^\d+]/g, '')}`}><UiIcon name="phone" /> {customer.phone}</a>}
    {customer.email && <a href={`mailto:${customer.email}`}>{customer.email}</a>}
  </span>
}
