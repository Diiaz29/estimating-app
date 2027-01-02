import { useEffect, useState } from 'react'
import { costRateBreakdown } from '../lib/costAllocation'
import { hourlyCostRateValues } from '../lib/hourlyCostRates'
import { fmtMoney } from '../lib/format'
import Panel from './Panel'
import { useAutosave } from '../lib/useAutosave'

interface Rates { labor: string; overhead: string }

export default function HourlyCostRates({ settings, onSave }: {
  settings: Record<string, number>
  onSave: (labor: string, overhead: string) => Promise<void>
}) {
  const rates = costRateBreakdown(settings)
  const initialLabor = rates ? rates.labor.toFixed(2) : ''
  const initialOverhead = rates ? rates.overhead.toFixed(2) : ''
  const saved = { labor: initialLabor, overhead: initialOverhead }
  // The two rates are stored together, so they are one draft.
  const { saver, invalid, status } = useAutosave('hourly-cost-rates', {
    label: 'Hourly job costs',
    delay: null,
    check: (_field, value) => {
      const { labor, overhead } = value as Rates
      try { hourlyCostRateValues(labor, overhead); return null }
      catch (cause) { return cause instanceof Error ? cause.message : 'Check both rates.' }
    },
    write: ({ rates }) => onSave((rates as Rates).labor, (rates as Rates).overhead),
    onDiscard: () => setValues(saved),
  })
  const [{ labor, overhead }, setValues] = useState<Rates>(() => (saver.drafts().rates as Rates | undefined) ?? saved)
  useEffect(() => {
    if (!saver.hasDrafts()) setValues({ labor: initialLabor, overhead: initialOverhead })
  }, [initialLabor, initialOverhead, saver])
  function change(fields: Partial<Rates>) {
    const next = { labor, overhead, ...fields }
    setValues(next)
    saver.edit({ rates: next })
  }
  let preview: number | null = null
  try { preview = hourlyCostRateValues(labor, overhead).combined } catch { /* Keep incomplete drafts editable. */ }
  return <Panel title="Hourly job costs">
    <p className="panel-text">What an hour costs you. Jobs use the two together for shop and installation hours.</p>
    <form className="space-y-3" onSubmit={event => { event.preventDefault(); void saver.flush() }}
      onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) saver.leave() }}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="panel-field">Labor cost ($/hr)
          <input className="input mt-1" type="number" min="0" step="0.01" aria-invalid={!!invalid.rates} value={labor}
            onChange={event => change({ labor: event.target.value })} />
        </label>
        <label className="panel-field">Overhead cost ($/hr)
          <input className="input mt-1" type="number" min="0" step="0.01" aria-invalid={!!invalid.rates} value={overhead}
            onChange={event => change({ overhead: event.target.value })} />
        </label>
      </div>
      <div className="flex justify-between gap-3 border-t border-slate-200 pt-3 text-sm font-semibold"><span>Combined cost</span><span className="tabular-nums">{preview == null ? '—' : `${fmtMoney(preview)}/hr`}</span></div>
      <p className="text-xs text-slate-500">Saves when you leave this box, and changes the cost and profit shown on jobs. Customer prices and saved revisions stay the same.</p>
      {invalid.rates && <p role="alert" className="detail-field-error">{invalid.rates}</p>}
      {status === 'saved' && <p className="text-sm text-emerald-700">Hourly rates saved.</p>}
    </form>
  </Panel>
}
