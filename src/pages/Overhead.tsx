import RollingMoney from '../components/RollingMoney'
import Loading from '../components/Loading'
import Panel from '../components/Panel'
import UiIcon from '../components/UiIcon'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { OverheadItem, Setting } from '../lib/types'
import { fmtMoney } from '../lib/format'
import ConfirmDialog from '../components/ConfirmDialog'
import ActionError from '../components/ActionError'
import { annualCostAllocation, costRateBreakdown } from '../lib/costAllocation'

export default function Overhead({ embedded = false, onRateApplied }: {
  embedded?: boolean
  onRateApplied?: (rate: number, share: number) => void
} = {}) {
  const { isAdmin } = useAuth()
  const [items, setItems] = useState<OverheadItem[] | null>(null)
  const [settings, setSettings] = useState<Record<string, number>>({})
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<OverheadItem | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [applied, setApplied] = useState(false)
  const [busy, setBusy] = useState(false)

  async function load() {
    const [itemRes, setRes] = await Promise.all([
      supabase!.from('overhead_items').select('*').order('sort_order').order('created_at'),
      supabase!.from('settings').select('*'),
    ])
    if (itemRes.error) setError(itemRes.error.message)
    else setItems(itemRes.data as OverheadItem[])
    if (setRes.error) setError(setRes.error.message)
    if (setRes.data) {
      setSettings(Object.fromEntries((setRes.data as Setting[]).map((s) => [s.key, Number(s.value)])))
    }
  }

  useEffect(() => {
    void load()
  }, [])

  if (!isAdmin) {
    return (
      <p className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
        Admins only — this page holds salaries.
      </p>
    )
  }
  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!items) return <Loading />

  const allocation = annualCostAllocation(items)
  const annualTotal = allocation.total
  const heads = settings.overhead_heads ?? 4
  const paidHours = settings.overhead_paid_hours ?? 2080
  const utilization = settings.overhead_utilization ?? 0.7
  const billableHours = heads * paidHours * utilization
  const rate = billableHours > 0 ? annualTotal / billableHours : 0
  const currentRate = settings.cost_shop_rate ?? 0
  const currentSplit = costRateBreakdown(settings)

  async function addItem() {
    const { data, error } = await supabase!
      .from('overhead_items')
      .insert({ name: '', amount: 0, period: 'monthly', sort_order: items!.length })
      .select('*')
      .single()
    if (error) setError(error.message)
    else setItems((prev) => [...(prev ?? []), data as OverheadItem])
  }

  async function patchItem(item: OverheadItem, fields: Partial<OverheadItem>) {
    setBusy(true)
    const { error } = await supabase!.from('overhead_items').update(fields).eq('id', item.id)
    if (error) setError(error.message)
    else setItems((prev) => prev!.map((i) => (i.id === item.id ? { ...i, ...fields } : i)))
    setBusy(false)
  }

  async function removeItem(item: OverheadItem) {
    setRemoving(null)
    setProblem(null)
    const { error } = await supabase!.from('overhead_items').delete().eq('id', item.id).select('id').single()
    if (error) setProblem(error.message)
    else setItems((prev) => prev!.filter((i) => i.id !== item.id))
  }

  async function patchSetting(key: string, value: number) {
    setSettings((prev) => ({ ...prev, [key]: value }))
    const { error } = await supabase!.from('settings').update({ value }).eq('key', key)
    if (error) setError(error.message)
  }

  async function applyRate(updateCombined = false) {
    setBusy(true)
    const rounded = updateCombined ? Math.round(rate * 100) / 100 : currentRate
    const rows = [{ key: 'cost_labor_share', label: 'Labor share of combined cost', group_name: 'Overhead', value: allocation.share, format: 'factor', sort_order: 40 }]
    if (updateCombined) rows.push({ key: 'cost_shop_rate', label: 'Labor + overhead cost ($/hr)', group_name: 'Labor', value: rounded, format: 'money', sort_order: 20 })
    const { error } = await supabase!.from('settings').upsert(rows, { onConflict: 'key' })
    if (error) { setError(error.message); setBusy(false); return }
    setSettings(previous => ({ ...previous, cost_shop_rate: rounded, cost_labor_share: allocation.share }))
    onRateApplied?.(rounded, allocation.share)
    setApplied(true)
    setBusy(false)
    setTimeout(() => setApplied(false), 3000)
  }

  return (
    <div className={`${embedded ? '' : 'zaid-page'} zaid-overhead space-y-5`}>
      {!embedded && <Link to="/settings" className="page-back"><UiIcon name="left" /> Settings</Link>}
      <div>
        {embedded ? <h2 className="sr-only">Labor and overhead</h2> : <h1 className="text-xl font-semibold tracking-tight">Labor and overhead</h1>}
        <p className="panel-text">List what the company pays in a year and this works out what an hour of work really costs. To type the hourly rates yourself, use Hourly job costs under Prices and rates.</p>
      </div>

      {problem && <ActionError title="This cost was not deleted." detail={problem} onDismiss={() => setProblem(null)} />}

      <div className="split overhead-split">
        <div className="split-main">
          <Panel title="What the company pays" action={<button type="button" className="index-primary" onClick={() => void addItem()}>+ Add cost</button>}>
            {items.length === 0 ? <p className="panel-text">Add each real cost: salaries (yours too), rent, insurance, trucks, fuel, utilities, software, phones.</p> : <>
              <div className="panel-rows">
                {items.map(item => <ItemRow key={item.id} item={item} disabled={busy} onPatch={(f) => void patchItem(item, f)} onRemove={() => setRemoving(item)} />)}
              </div>
              <dl className="panel-figures panel-foot">
                <div><dt>Labor</dt><dd>{fmtMoney(allocation.labor)}</dd></div>
                <div><dt>Overhead</dt><dd>{fmtMoney(allocation.overhead)}</dd></div>
                <div className="is-total"><dt>Total per year</dt><dd><RollingMoney>{fmtMoney(annualTotal)}</RollingMoney></dd></div>
              </dl>
            </>}
          </Panel>

          <Panel title="Hours that land on jobs">
            <div className="panel-fields">
              <NumberField label="Workers building and installing" value={heads} onChange={(v) => void patchSetting('overhead_heads', v)} />
              <NumberField label="Paid hours a person a year" value={paidHours} onChange={(v) => void patchSetting('overhead_paid_hours', v)} />
              <NumberField label="% of hours on jobs" value={Math.round(utilization * 100)} onChange={(v) => void patchSetting('overhead_utilization', v / 100)} />
            </div>
            <p className="panel-text panel-foot">Nobody is on jobs all the time. There is cleanup, deliveries and slow weeks, so 70% is a good starting guess.</p>
          </Panel>
        </div>

        <div className="split-side is-kept">
          <Panel title="Cost of an hour">
            <dl className="panel-figures">
              <div><dt>Costs in a year</dt><dd>{fmtMoney(annualTotal)}</dd></div>
              <div><dt>Hours on jobs in a year</dt><dd>{Math.round(billableHours).toLocaleString()}</dd></div>
              <div className="is-total"><dt>Worked out from these</dt><dd><RollingMoney>{annualTotal > 0 ? `${fmtMoney(rate)}/hr` : '—'}</RollingMoney></dd></div>
            </dl>
            {applied ? <p role="status" className="panel-foot">Saved. Jobs now use this.</p>
              : <button type="button" className="index-primary panel-foot" disabled={busy || annualTotal <= 0 || billableHours <= 0} onClick={() => void applyRate(true)}>Use this rate</button>}
          </Panel>
          <Panel title="What jobs use now">
            <dl className="panel-figures">
              <div><dt>Labor</dt><dd>{currentSplit ? `${fmtMoney(currentSplit.labor)}/hr` : 'Not split yet'}</dd></div>
              <div><dt>Overhead</dt><dd>{currentSplit ? `${fmtMoney(currentSplit.overhead)}/hr` : 'Not split yet'}</dd></div>
              <div className="is-total"><dt>Together</dt><dd><RollingMoney>{`${fmtMoney(currentRate)}/hr`}</RollingMoney></dd></div>
            </dl>
            {annualTotal > 0 && <p className="panel-text panel-foot">Your list splits {(allocation.share * 100).toFixed(1)}% labor and {((1 - allocation.share) * 100).toFixed(1)}% overhead.</p>}
            <button type="button" className="index-secondary panel-foot" disabled={busy || annualTotal <= 0} onClick={() => void applyRate()}>Use only the split</button>
          </Panel>
          <p className="panel-text">Either button changes the cost and profit shown on jobs. Customer prices stay the same.</p>
        </div>
      </div>

      {removing && (
        <ConfirmDialog
          title="Remove cost"
          message={`Remove ${removing.name || 'this cost'} from the list?`}
          confirmLabel="Remove"
          onConfirm={() => void removeItem(removing)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  )
}

function ItemRow({
  item,
  onPatch,
  onRemove,
  disabled,
}: {
  item: OverheadItem
  onPatch: (fields: Partial<OverheadItem>) => void
  onRemove: () => void
  disabled: boolean
}) {
  const [name, setName] = useState(item.name)
  const [amount, setAmount] = useState(item.amount === 0 ? '' : String(Number(item.amount)))

  return (
    <div className="panel-row overhead-row">
      <input
        disabled={disabled}
        aria-label={`Expense name: ${item.name || 'new cost'}`}
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={() => name !== item.name && onPatch({ name })}
        placeholder="Rent / Brandon salary / Trucks…"
        autoFocus={item.name === ''}
        className="input is-main"
      />
      <div className="flex items-center gap-1">
        <span className="text-xs text-slate-400">$</span>
        <input
          disabled={disabled}
          aria-label={`Amount for ${item.name || 'new cost'}`}
          type="number"
          step="any"
          min="0"
          value={amount}
          onChange={(e) => setAmount(e.target.value)}
          onBlur={() => Number(amount || 0) !== Number(item.amount) && onPatch({ amount: Number(amount || 0) })}
          className="input is-amount"
        />
      </div>
      <select disabled={disabled} aria-label={`How often ${item.name || 'new cost'} is paid`} value={item.period} onChange={e => onPatch({ period: e.target.value as OverheadItem['period'] })}>
        <option value="monthly">a month</option><option value="yearly">a year</option>
      </select>
      <label className="flex items-center gap-1 text-xs">
        <span className="sr-only">Allocation for {item.name || 'new cost'}</span>
        <select disabled={disabled} className="input" value={Number(item.labor_pct) === 100 ? 'labor' : !Number(item.labor_pct) ? 'overhead' : 'mixed'} onChange={e => onPatch({ labor_pct: e.target.value === 'labor' ? 100 : e.target.value === 'overhead' ? 0 : 50 })}>
          <option value="labor">Labor</option><option value="overhead">Overhead</option><option value="mixed">Split</option>
        </select>
      </label>
      {Number(item.labor_pct) > 0 && Number(item.labor_pct) < 100 && <label className="flex items-center gap-1 text-xs"><input aria-label={`Labor percentage for ${item.name}`} className="input is-share" type="number" min="0" max="100" defaultValue={item.labor_pct} onBlur={e => { const value = Number(e.target.value); if (Number.isFinite(value) && value >= 0 && value <= 100) onPatch({ labor_pct: value }) }} />% labor</label>}
      <span className="w-24 text-right text-xs text-slate-500 tabular-nums">
        {fmtMoney(Number(item.amount) * (item.period === 'monthly' ? 12 : 1))}/yr
      </span>
      <button disabled={disabled} aria-label={`Remove ${item.name || 'cost'}`} onClick={onRemove} className="panel-remove">×</button>
    </div>
  )
}

function NumberField({
  label,
  value,
  onChange,
}: {
  label: string
  value: number
  onChange: (v: number) => void
}) {
  const [draft, setDraft] = useState(String(value))
  useEffect(() => setDraft(String(value)), [value])
  return (
    <label>{label}
      <input
        type="number"
        step="any"
        min="0"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          const v = Number(draft)
          if (!Number.isNaN(v) && v !== value) onChange(v)
        }}
        className="input"
      />
    </label>
  )
}
