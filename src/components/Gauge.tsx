import type { CSSProperties, ReactNode } from 'react'
import { PAST_LIMIT, gaugePercent, gaugePoint, needleAngle } from '../lib/gauge'
import '../gauge.css'

const ARC = 'M20 100A80 80 0 0 1 180 100'

/** A speedometer. With `limit`, 100% is a line near the end of the dial and the part past it turns red. */
export default function Gauge({ label, share, limit = false, children }: { label: string; share: number | null; limit?: boolean; children?: ReactNode }) {
  const point = gaugePoint(share, limit)
  const line = 100 / PAST_LIMIT
  const over = limit && share != null && share > 1 + 1e-6
  const ticks = limit ? [0, 20, 40, 60, line, 100] : [0, 25, 50, 75, 100]
  return <div className={over ? 'gauge is-over' : 'gauge'} style={{ '--point': limit ? Math.min(point, line) : point, '--turn': `${needleAngle(point)}deg`, '--extra': Math.max(0, point - line) } as CSSProperties}>
    <p className="gauge-label">{label}</p>
    <svg viewBox="0 0 200 112" aria-hidden="true">
      <path className="gauge-track" d={ARC} />
      {limit && <path className="gauge-past" d={ARC} pathLength={100} strokeDasharray={`${100 - line} 200`} strokeDashoffset={-line} />}
      {share != null && point > 0 && <path className="gauge-fill" d={ARC} pathLength={100} />}
      {over && <path className="gauge-extra" d={ARC} pathLength={100} strokeDashoffset={-line} />}
      {ticks.map(t => <line key={t} className={limit && t === line ? 'gauge-tick is-limit' : 'gauge-tick'} x1={limit && t === line ? 10 : 34} x2={limit && t === line ? 38 : 40} y1="100" y2="100" transform={`rotate(${t * 1.8} 100 100)`} />)}
      <path className="gauge-needle" d="M96.5 100L99 44a1 1 0 0 1 2 0L103.5 100z" />
      <circle className="gauge-hub" cx="100" cy="100" r="8" />
    </svg>
    <strong>{gaugePercent(share)}</strong>
    <div className="gauge-note">{children}</div>
  </div>
}
