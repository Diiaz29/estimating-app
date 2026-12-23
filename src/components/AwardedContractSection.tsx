import { notifyProjectChanged } from '../lib/projectEvents'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { readRevisions } from '../lib/protectedCosts'
import { useAuth } from '../lib/auth'
import { awardedTotal, cents, proposalOptions, contractBeforeChange, type AcceptedOption, type AwardRevision, type BidAward } from '../lib/awardedContract'
import { loadApprovedChanges } from '../lib/loadApprovedChanges'
import type { ChangeOrder } from '../lib/types'
import { loadBidAward } from '../lib/loadBidAward'
import { fmtMoney } from '../lib/format'
import ConfirmDialog from './ConfirmDialog'

interface Conversion {
  ready: boolean
  retry: boolean
  onSave: (row: BidAward) => Promise<void>
  onCancel: () => void
}

export default function AwardedContractSection({ bidId, blocked, conversion }: { bidId: string; blocked: boolean; conversion?: Conversion }) {
  const { canEdit, seesMoney } = useAuth()
  const [revisions, setRevisions] = useState<AwardRevision[]>([])
  const [approvedChanges, setApprovedChanges] = useState<Pick<ChangeOrder, "id" | "status" | "amount">[] | null>(null)
  const [award, setAward] = useState<BidAward | null>(null)
  const [source, setSource] = useState('')
  const [base, setBase] = useState('')
  const [options, setOptions] = useState<AcceptedOption[]>([])
  const [selected, setSelected] = useState<AcceptedOption[]>([])
  const [custom, setCustom] = useState('')
  const [loading, setLoading] = useState(true)
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [confirm, setConfirm] = useState(false)
  const [saved, setSaved] = useState(false)

  useEffect(() => {
    if (!seesMoney) return
    let canceled = false
    setLoading(true)
    setLoaded(false)
    setError(null)
    setApprovedChanges(null)
    void loadApprovedChanges(bidId).then(rows => { if (!canceled) setApprovedChanges(rows) }).catch(() => {})
    void Promise.all([
      loadBidAward(bidId),
      readRevisions(table => supabase!.from(table).select('id, rev_number, contract_amount, snapshot').eq('bid_id', bidId).not('rev_number', 'is', null).order('rev_number', { ascending: false })),
    ]).then(([existing, result]) => {
      if (canceled) return
      if (result.error) throw new Error(result.error.message)
      const rows = (result.data ?? []) as AwardRevision[]
      setLoaded(true)
      setRevisions(rows)
      setAward(existing)
      const rev = existing ? rows.find(r => r.rev_number === existing.revision_number) : rows[0]
      setSource(rev?.id ?? (existing?.revision_number != null ? 'recorded' : 'manual'))
      setBase(existing ? String(existing.proposal_amount) : rev ? String(cents(Number(rev.contract_amount))) : '')
      setOptions(rev ? proposalOptions(rev) : existing?.selected_options ?? [])
      setSelected(existing?.selected_options ?? [])
      setCustom(existing && cents(Number(existing.contract_amount)) !== awardedTotal(Number(existing.proposal_amount), existing.selected_options) ? String(existing.contract_amount) : '')
      setSaved(false)
    }).catch(e => { if (!canceled) setError(e instanceof Error ? e.message : String(e)) })
      .finally(() => { if (!canceled) setLoading(false) })
    return () => { canceled = true }
  }, [bidId, seesMoney])

  if (!seesMoney) return null
  const currentContract = approvedChanges == null ? null : contractBeforeChange(award, approvedChanges)
  const computed = base === '' ? null : awardedTotal(Number(base), selected)
  const total = custom.trim() ? cents(Number(custom)) : computed
  const valid = computed != null && Number.isFinite(computed) && Number(base) >= 0 && total != null && Number.isFinite(total) && total >= 0 && total < 1e12 && Number(base) < 1e12
  function choose(value: string) {
    setSource(value); setSelected([]); setCustom(''); setSaved(false)
    const rev = revisions.find(r => r.id === value)
    setBase(rev ? String(cents(Number(rev.contract_amount))) : '')
    setOptions(rev ? proposalOptions(rev) : [])
  }
  async function save() {
    if (!valid || !loaded || total == null || busy || blocked || !canEdit || conversion?.ready === false) return
    setConfirm(false); setBusy(true); setError(null); setSaved(false)
    try {
      const row: BidAward = { bid_id: bidId, revision_number: revisions.find(r => r.id === source)?.rev_number ?? (source === 'recorded' ? award?.revision_number ?? null : null), proposal_amount: cents(Number(base)), selected_options: selected, contract_amount: total, updated_at: new Date().toISOString() }
      if (conversion) { await conversion.onSave(row); return }
      const { data, error } = await supabase!.from('bid_awards').upsert(row).select('*').single()
      if (error) throw new Error(error.message)
      setAward(data as BidAward); setSaved(true); notifyProjectChanged()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }

  return <section id={conversion ? undefined : 'awarded-contract'} className={conversion ? 'space-y-3' : 'rounded-lg border-2 border-slate-800 bg-white p-4 space-y-3 scroll-mt-4'}>
    {!conversion && <>
      <div className="flex flex-wrap justify-between items-start gap-3"><div><h2 className="text-lg font-semibold">Awarded contract</h2><p className="text-sm text-slate-500">Record the proposal the customer accepted, including any selected options. Change orders use this locked amount, not today’s estimate. Accepted option rooms are included automatically in production budget, labor, and purchasing.</p></div>
      {award && <div className="text-right"><p className="text-xs text-slate-500">Accepted contract · before tax</p><strong className="text-lg tabular-nums">{fmtMoney(Number(award.contract_amount))}</strong></div>}</div>
      {award && <div className="flex flex-wrap items-center gap-x-6 gap-y-2 border-t border-slate-200 pt-3">
        <div><p className="text-xs text-slate-500">Approved COs / credits</p><strong>{fmtMoney(currentContract == null ? null : cents(currentContract - Number(award.contract_amount)))}</strong></div>
        <div><p className="text-xs text-slate-500">Current contract · before tax</p><strong className="text-lg tabular-nums">{fmtMoney(currentContract)}</strong></div>
        {currentContract == null && <p className="text-xs text-slate-500">Approved change order total unavailable.</p>}
      </div>}
    </>}
    {conversion && award && <p className="text-sm">Previously recorded contract: {fmtMoney(Number(award.contract_amount))} before tax. Confirming will update the accepted scope and amount.</p>}
    {loading ? <p>Loading accepted contract…</p> : <>
      {!conversion && !award && <p className="text-sm text-amber-800">No accepted contract recorded. Select and save the agreed proposal before issuing a change order.</p>}
      {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
      {!loaded && conversion && <button className="index-secondary" onClick={conversion.onCancel}>{conversion.retry ? 'Close' : 'Cancel'}</button>}
      {canEdit && loaded ? <fieldset disabled={blocked || busy || loading} className="space-y-3">
        <label className="block text-sm">Accepted proposal<select className="input w-full" value={source} onChange={e => choose(e.target.value)}>
          {revisions.map(r => <option key={r.id} value={r.id}>Revision R{r.rev_number} — {fmtMoney(Number(r.contract_amount))}</option>)}
          {source === 'recorded' && <option value="recorded">Recorded revision R{award?.revision_number} (snapshot unavailable)</option>}
          <option value="manual">Manual contract (no saved proposal)</option>
        </select></label>
        {source === 'manual' && <label className="block text-sm">Base contract amount before tax<input type="number" min="0" step="0.01" className="input" value={base} onChange={e => { setBase(e.target.value); setSaved(false) }} /></label>}
        {options.length > 0 && <div className="space-y-2"><h3 className="font-medium">Accepted options</h3>{options.map(o => <label key={o.key} className="flex items-center gap-3 text-sm"><input type="checkbox" checked={selected.some(s => s.key === o.key)} onChange={e => { setSelected(prev => e.target.checked ? [...prev,o] : prev.filter(s => s.key !== o.key)); setSaved(false) }} /><span className="flex-1">{o.label}</span><span>{fmtMoney(o.amount)}</span></label>)}</div>}
        {(!conversion || custom.trim()) && <div className="flex items-center justify-between border-t border-slate-200 pt-2 text-sm"><span>Proposal + accepted options</span><strong>{computed == null ? '—' : fmtMoney(computed)}</strong></div>}
        <label className="block text-sm">Negotiated contract total (optional, before tax)<input className="input" type="number" min="0" step="0.01" placeholder={computed == null ? 'Agreed amount' : String(computed)} value={custom} onChange={e => { setCustom(e.target.value); setSaved(false) }} /></label>
        {conversion ? <>
          <div className="flex items-center justify-between border-t border-slate-200 pt-3"><span className="text-sm">Accepted total before tax</span><strong>{valid ? fmtMoney(total) : '—'}</strong></div>
          <div className="flex flex-wrap justify-end gap-3 pt-2">
            <button className="index-secondary" onClick={conversion.onCancel}>{conversion.retry ? 'Close' : 'Cancel'}</button>
            <button className="index-primary" disabled={!valid || !conversion.ready} onClick={() => void save()}>{busy ? 'Saving…' : conversion.retry ? 'Retry save' : 'Confirm and mark won'}</button>
          </div>
        </> : <div className="flex flex-wrap items-center gap-3"><button className="index-primary" disabled={!valid || blocked || busy} onClick={() => award ? setConfirm(true) : void save()}>{busy ? 'Saving…' : 'Save accepted contract'}</button>{total != null && Number.isFinite(total) && <strong>{fmtMoney(total)} before tax</strong>}{saved && <span role="status" className="text-emerald-700">Accepted contract saved.</span>}</div>}
        {!conversion && blocked && <p className="text-xs text-slate-500">Save the job status as Won before recording the contract.</p>}
      </fieldset> : award && <p className="text-sm">{award.revision_number != null ? `Revision R${award.revision_number}` : 'Manual contract'}{award.selected_options.length ? ` · ${award.selected_options.map(o => o.label).join(', ')}` : ''}</p>}
    </>}
    {confirm && <ConfirmDialog title="Update the accepted contract?" message="This changes the basis of future and draft change orders and the included production scope. Previously approved change orders retain their locked amounts; existing scheduled tasks and order checks are not changed automatically." confirmLabel="Save accepted contract" onCancel={() => setConfirm(false)} onConfirm={() => void save()} />}
  </section>
}
