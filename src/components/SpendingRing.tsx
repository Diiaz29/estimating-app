import { useId, useState } from 'react'
import RollingMoney from './RollingMoney'
import { wholeDollars, type SpendingPart } from '../lib/finances'
import { RING_LINE, ringPieces } from '../lib/ring'
import '../spending.css'

const percent = (share: number) => share < .01 ? 'Under 1%' : `${Math.round(share * 100)}%`

/** The circle alone, for a page whose own list names the categories. */
export function Ring({ parts, total, amount, label, part, onPick }: { parts: SpendingPart[]; total: number; /** The total to the cent, where it has to be exact */ amount?: string; label: string; part?: SpendingPart; onPick: (part: SpendingPart) => void }) {
  const wipe = useId()
  const pieces = ringPieces(parts.map(p => p.amount))
  return <div className={part ? 'spending-ring has-pick' : 'spending-ring'}>
    <svg viewBox="0 0 200 172" aria-hidden="true">
      <mask id={wipe} maskUnits="userSpaceOnUse" x="0" y="0" width="200" height="172"><path className="spending-wipe" d={RING_LINE} pathLength={100} /></mask>
      <g mask={`url(#${wipe})`}>{pieces.map(({ path, corner }, i) => <path key={parts[i].name} className={parts[i] === part ? 'is-picked' : undefined} d={path}
        style={{ color: `var(--shade-${i + 1})`, strokeWidth: corner * 2 }} onClick={() => onPick(parts[i])} />)}</g>
    </svg>
    <p role="status"><strong><RollingMoney>{part ? wholeDollars(part.amount) : amount ?? wholeDollars(total)}</RollingMoney></strong><span>{part?.name ?? label}</span></p>
  </div>
}

/** Every category with its share. Pressing one picks it out in the ring. */
export function PartList({ parts, part, onPick }: { parts: SpendingPart[]; part?: SpendingPart; onPick: (name: string) => void }) {
  return <ul>{parts.map((p, i) => <li key={p.name}><button type="button" aria-pressed={p === part} onClick={() => onPick(p.name)}>
    <i style={{ background: `var(--shade-${i + 1})` }} /><span>{p.name}</span><b>{wholeDollars(p.amount)}</b><em>{percent(p.share)}</em></button></li>)}</ul>
}

/** What an amount is made of: a ring with one shade per category. Pressing a category puts its figures in the middle. */
export default function SpendingRing({ parts, total, label }: { parts: SpendingPart[]; total: number; label: string }) {
  const [picked, setPicked] = useState<string | null>(null)
  const part = parts.find(p => p.name === picked)
  const pick = (name: string) => setPicked(picked === name ? null : name)
  return <div className="spending">
    <Ring parts={parts} total={total} label={label} part={part} onPick={p => pick(p.name)} />
    <PartList parts={parts} part={part} onPick={pick} />
    {part?.inside && <p className="spending-inside">{part.inside.map(x => `${x.name} ${wholeDollars(x.amount)}`).join(', ')}</p>}
  </div>
}
