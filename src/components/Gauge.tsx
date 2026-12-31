import type { CSSProperties, ReactNode } from 'react'
import { gaugeArcs, gaugePercent } from '../lib/gauge'
import '../gauge.css'

const RING = 'M40.6 159.4A84 84 0 1 1 159.4 159.4'

/** A ring, open at the bottom, with the percent in the middle. With `limit`, a second piece after 100% turns red once it is passed. */
export default function Gauge({ label, share, limit = false, children }: { label: string; share: number | null; limit?: boolean; children?: ReactNode }) {
  const { main, past, pastFrom, fill, over } = gaugeArcs(share, limit)
  const piece = (name: string, length: number, from = 0) =>
    <path className={name} d={RING} pathLength={100} strokeDashoffset={-from} style={{ '--length': length } as CSSProperties} />
  return <div className={over != null ? 'gauge is-over' : 'gauge'}>
    <p className="gauge-label">{label}</p>
    <div className="gauge-ring">
      <svg viewBox="0 0 200 172" aria-hidden="true">
        {piece('gauge-track', main)}
        {limit && piece('gauge-past', past, pastFrom)}
        {fill > 0 && piece('gauge-fill', fill)}
        {over != null && piece('gauge-extra', over, pastFrom)}
      </svg>
      <strong>{gaugePercent(share)}</strong>
    </div>
    <div className="gauge-note">{children}</div>
  </div>
}
