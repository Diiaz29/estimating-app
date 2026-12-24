import type { ReactNode } from 'react'
import { Link } from 'react-router-dom'
import { slotLabel } from '../lib/cabinetLaminate'
import { fmtMoney } from '../lib/format'
import { setFullVersion } from '../lib/phone'
import { priceLine, type AdderBreakdown, type PricingContext } from '../lib/pricing'
import type { Area, BidFinish, ChangeOrder, LineItem } from '../lib/types'

export interface PhoneRoom { area: Area; price: number }

/** The estimate on a phone: what is in it and what it costs, with nothing to edit. */
export default function PhoneEstimate({ bidId, status, summary, rooms, linesByArea, ctx, finishes, slots, adders, changes, openChangeId, missing, canEdit }: {
  bidId: string
  /** messages, review steps and approvals, which do work on a phone */
  status: ReactNode
  summary: ReactNode
  rooms: PhoneRoom[]
  linesByArea: ReadonlyMap<string, LineItem[]>
  ctx: PricingContext
  finishes: BidFinish[]
  slots: string[]
  adders: AdderBreakdown[]
  changes: { co: ChangeOrder; amount: number; rooms: PhoneRoom[] }[]
  openChangeId: string | null
  missing: number
  canEdit: boolean
}) {
  const base = rooms.filter(room => !room.area.is_alternate)
  const options = rooms.filter(room => room.area.is_alternate)
  const included = adders.filter(adder => adder.enabled)
  const list = (items: PhoneRoom[]) => items.map(room => <Room key={room.area.id} room={room} lines={linesByArea.get(room.area.id) ?? []} ctx={ctx} />)

  return <div className="zaid-page zaid-estimate phone-estimate">
    <p className="phone-view-only">View only on a phone. {canEdit && <>Change prices on a computer, or <button type="button" onClick={() => setFullVersion(true)}>open the full version</button>.</>}</p>
    {status}
    {missing > 0 && <p className="phone-note" role="status"><span className="text-highlight">{missing} {missing === 1 ? 'price is' : 'prices are'} missing</span>, so the total may be too low.</p>}
    {summary}
    <section aria-labelledby="phone-rooms">
      <h2 id="phone-rooms">Rooms</h2>
      {base.length ? list(base) : <p className="phone-note">No rooms yet.</p>}
    </section>
    {options.length > 0 && <section aria-labelledby="phone-options">
      <h2 id="phone-options">Options, not in the total</h2>
      {list(options)}
    </section>}
    {included.length > 0 && <section aria-labelledby="phone-costs">
      <h2 id="phone-costs">Added costs</h2>
      <dl>{included.map(adder => <div key={adder.key}><dt>{adder.label}</dt><dd>{fmtMoney(adder.price)}</dd></div>)}</dl>
    </section>}
    {slots.length > 0 && <section aria-labelledby="phone-finishes">
      <h2 id="phone-finishes">Finishes</h2>
      <dl>{slots.map(slot => <div key={slot}><dt>{slotLabel(slot)}</dt><dd>{finishes.find(pick => pick.slot === slot)?.finish?.name ?? 'Not picked yet'}</dd></div>)}</dl>
    </section>}
    {changes.length > 0 && <section aria-labelledby="phone-changes">
      <h2 id="phone-changes">Change orders</h2>
      {changes.map(({ co, amount, rooms: work }) => <details key={co.id} className="phone-room" open={co.id === openChangeId || undefined}>
        <summary><span><strong>{co.title}</strong><small>Change order {co.co_number}, {co.status === 'approved' ? 'approved' : 'draft'}</small></span><b>{fmtMoney(amount)}</b></summary>
        {work.length ? list(work) : <p>No work added yet.</p>}
        <Link className="index-secondary" to={`/bids/${bidId}/co/${co.id}`}>View the document</Link>
      </details>)}
    </section>}
  </div>
}

function Room({ room: { area, price }, lines, ctx }: { room: PhoneRoom; lines: LineItem[]; ctx: PricingContext }) {
  const copies = Number(area.multiplier)
  return <details className="phone-room">
    <summary><span><strong>{area.name || 'Unnamed room'}</strong><small>{lines.length === 0 ? 'Empty' : `${lines.length} ${lines.length === 1 ? 'item' : 'items'}`}{copies > 1 && `, ${copies} the same`}</small></span><b>{fmtMoney(price)}</b></summary>
    {lines.length > 0 && <ul>{lines.map(line => {
      const assembly = line.assembly_id ? ctx.assemblies.get(line.assembly_id) : undefined
      const quantity = line.entry_mode === 'feet' ? `${line.entry_value} LF` : `${Number(line.quantity)} ${assembly?.pricing_unit ?? 'EA'}`
      return <li key={line.id}><span>{assembly?.name ?? (line.name || 'Item')}<small>{quantity}{copies > 1 && ' in each'}</small></span><span>{fmtMoney(priceLine(line, area, ctx).linePrice)}</span></li>
    })}</ul>}
    {area.inclusions && <p>Also includes: {area.inclusions}</p>}
    {area.exclusions && <p>Not included: {area.exclusions}</p>}
  </details>
}
