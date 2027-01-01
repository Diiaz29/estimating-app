import { useState, type CSSProperties } from 'react'
import { gridLines, wholeDollars, type MonthTotals } from '../lib/finances'
import { parseDay } from '../lib/schedule'

const monthName = (month: string, style: 'long' | 'short') => parseDay(`${month}-01`).toLocaleDateString('en-US', { month: style })
const axis = (n: number) => `${n < 0 ? '\u2212' : ''}$${Math.abs(n) >= 1000 ? `${Math.abs(n) / 1000}k` : Math.abs(n)}`

/** Income and profit side by side for each month. Pressing a month reads out its figures above the graph. */
export default function MonthChart({ months }: { months: MonthTotals[] }) {
  const [picked, setPicked] = useState(months.at(-1)?.month)
  const shown = months.find(m => m.month === picked) ?? months.at(-1)
  if (!shown) return <p className="fin-quiet">No months recorded yet.</p>
  const lines = gridLines(months.flatMap(m => [m.income, m.profit]))
  const low = lines[0], high = lines[lines.length - 1]
  const at = (value: number) => (high - value) / (high - low) * 100
  const bar = (value: number, kind: string) => <i className={`${kind}${value < 0 ? ' is-loss' : ''}`} style={{ top: `${at(Math.max(0, value))}%`, height: value ? `max(3px, ${Math.abs(at(value) - at(0))}%)` : 0 }} />
  return <div className="month-chart">
    <p className="month-readout" aria-live="polite"><b>{monthName(shown.month, 'long')}</b>
      <span><i className="is-income" />Income <strong>{wholeDollars(shown.income)}</strong></span>
      <span><i className="is-profit" />{shown.profit < 0 ? 'Loss' : 'Profit'} <strong>{wholeDollars(Math.abs(shown.profit))}</strong></span></p>
    <div className="month-plot">
      <div className="month-lines" aria-hidden="true">{lines.map(v => <span key={v} className={v === 0 ? 'is-zero' : undefined} style={{ top: `${at(v)}%` }}>{axis(v)}</span>)}</div>
      <div className="month-bars" role="group" aria-label="Income and profit by month" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
        {months.map((m, i) => <button key={m.month} type="button" style={{ '--n': i } as CSSProperties} aria-pressed={m === shown} onClick={() => setPicked(m.month)}
          aria-label={`${monthName(m.month, 'long')}: income ${wholeDollars(m.income)}, ${m.profit < 0 ? 'loss' : 'profit'} ${wholeDollars(Math.abs(m.profit))}`}>
          <span className="month-pair">{bar(m.income, 'is-income')}{bar(m.profit, 'is-profit')}</span>
          <small>{monthName(m.month, 'short')[0]}<span>{monthName(m.month, 'short').slice(1)}</span></small>
        </button>)}
      </div>
    </div>
  </div>
}
