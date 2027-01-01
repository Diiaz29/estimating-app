import { useState, type ReactNode } from 'react'
import { Ring, PartList } from './SpendingRing'
import RollingMoney from './RollingMoney'
import UiIcon from './UiIcon'
import type { SpendingPart } from '../lib/finances'

export interface TotalRow { label: string; value: string; title?: string; tone?: 'bad' | 'warn' }

const Rows = ({ rows }: { rows: TotalRow[] }) => <dl className="estimate-total-rows">
  {rows.map(r => <div key={r.label} title={r.title} className={r.tone && `is-${r.tone}`}><dt>{r.label}</dt><dd>{r.value}</dd></div>)}
</dl>

/** The one place the price is said: the total inside the ring of what makes it up, a few lines under it, and the rest behind a button. */
export default function EstimateTotal({ heading, label, amount, parts, total, rows, privateRows, more, note, math, children }: {
  heading: string; label: string; amount: string
  /** Left empty on a won job, where the contract is settled */
  parts: SpendingPart[]; total: number
  rows: TotalRow[]
  /** Profit, for admins */
  privateRows: TotalRow[]
  more: TotalRow[]
  note: string | null
  math: ReactNode
  /** The review step, right under the price it is about */
  children?: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<string | null>(null)
  const part = parts.find(p => p.name === picked)
  const pick = (name: string) => setPicked(picked === name ? null : name)
  return <section id="estimate-summary" tabIndex={-1} className="estimate-total" aria-label={heading}>
    {parts.length > 0
      ? <div className="spending"><Ring parts={parts} total={total} amount={amount} label={label} part={part} onPick={p => pick(p.name)} /></div>
      : <p className="estimate-total-amount"><span>{label}</span><strong><RollingMoney>{amount}</RollingMoney></strong></p>}
    <Rows rows={rows} />
    {privateRows.length > 0 && <Rows rows={privateRows} />}
    {(parts.length > 0 || more.length > 0 || math) && <button type="button" className="estimate-total-more print:hidden" aria-expanded={open} aria-controls="estimate-breakdown" onClick={() => { setOpen(!open); setPicked(null) }}>
      {open ? 'Hide the breakdown' : 'See the breakdown'} <UiIcon name={open ? 'up' : 'down'} /></button>}
    <div id="estimate-breakdown" className="estimate-breakdown" hidden={!open}>
      {parts.length > 0 && <div className="spending"><PartList parts={parts} part={part} onPick={pick} /></div>}
      {note && <p>{note}</p>}
      {more.length > 0 && <Rows rows={more} />}
      {math}
    </div>
    {children}
  </section>
}
