import RollingMoney from './RollingMoney'
import { notifyProjectChanged } from '../lib/projectEvents'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { readRevisions } from '../lib/protectedCosts'
import { useAuth } from '../lib/auth'
import { awardedTotal, cents, contractBreakdown, proposalOptions, type AcceptedOption, type AwardRevision, type BidAward } from '../lib/awardedContract'
import { loadApprovedChanges } from '../lib/loadApprovedChanges'
import type { ChangeOrder } from '../lib/types'
import { loadBidAward } from '../lib/loadBidAward'
import { fmtMoney } from '../lib/format'
import ConfirmDialog from './ConfirmDialog'
import UiIcon from './UiIcon'
import '../award.css'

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
  const [editing, setEditing] = useState(false)
  const [negotiating, setNegotiating] = useState(false)

  /** Fill the form from what is recorded, or from the latest proposal. */
  function reset(existing: BidAward | null, rows: AwardRevision[]) {
    const rev = existing ? rows.find(r => r.rev_number === existing.revision_number) : rows[0]
    const negotiated = !!existing && contractBreakdown(existing, null).negotiated !== 0
    setSource(rev?.id ?? (existing?.revision_number != null ? 'recorded' : 'manual'))
    setBase(existing ? String(existing.proposal_amount) : rev ? String(cents(Number(rev.contract_amount))) : '')
    setOptions(rev ? proposalOptions(rev) : existing?.selected_options ?? [])
    setSelected(existing?.selected_options ?? [])
    setCustom(negotiated ? String(existing.contract_amount) : '')
    setNegotiating(negotiated)
    setEditing(!existing)
    setSaved(false)
  }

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
      reset(existing, rows)
    }).catch(e => { if (!canceled) setError(e instanceof Error ? e.message : String(e)) })
      .finally(() => { if (!canceled) setLoading(false) })
    return () => { canceled = true }
  }, [bidId, seesMoney])

  if (!seesMoney) return null
  const breakdown = award && contractBreakdown(award, approvedChanges)
  const computed = base === '' ? null : awardedTotal(Number(base), selected)
  const total = custom.trim() ? cents(Number(custom)) : computed
  const valid = computed != null && Number.isFinite(computed) && Number(base) >= 0 && total != null && Number.isFinite(total) && total >= 0 && total < 1e12 && Number(base) < 1e12
  function choose(value: string) {
    setSource(value); setSelected([]); setCustom(''); setNegotiating(false); setSaved(false)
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
      setAward(data as BidAward); setEditing(false); setSaved(true); notifyProjectChanged()
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setBusy(false) }
  }

  const form = <fieldset disabled={blocked || busy} className="award-form">
    <label className="award-field">{conversion ? 'Accepted proposal' : 'Which proposal did the customer accept?'}<select className="input w-full" value={source} onChange={e => choose(e.target.value)}>
      {revisions.map(r => <option key={r.id} value={r.id}>Revision R{r.rev_number}: {fmtMoney(Number(r.contract_amount))}</option>)}
      {source === 'recorded' && <option value="recorded">Recorded revision R{award?.revision_number} (snapshot unavailable)</option>}
      <option value="manual">No saved proposal, enter the amount</option>
    </select></label>
    {source === 'manual' && <label className="award-field">Contract amount before tax<input type="number" min="0" step="0.01" className="input w-full" value={base} onChange={e => { setBase(e.target.value); setSaved(false) }} /></label>}
    {options.length > 0 && <fieldset className="award-options">
      <legend>Which options did they accept?</legend>
      {options.map(o => <label key={o.key}><input type="checkbox" checked={selected.some(s => s.key === o.key)} onChange={e => { setSelected(prev => e.target.checked ? [...prev,o] : prev.filter(s => s.key !== o.key)); setSaved(false) }} /><span>{o.label}</span><span className="tabular-nums">{fmtMoney(o.amount)}</span></label>)}
      <p>Accepted rooms are added to the job's budget, labor and purchasing.</p>
    </fieldset>}
    <div>
      <label className="award-check"><input type="checkbox" checked={negotiating} onChange={e => { setNegotiating(e.target.checked); setCustom(''); setSaved(false) }} />We agreed on a different total</label>
      {negotiating && <label className="award-field award-negotiated">Agreed total before tax<input className="input w-full" type="number" min="0" step="0.01" placeholder={computed == null ? undefined : String(computed)} value={custom} onChange={e => { setCustom(e.target.value); setSaved(false) }} /></label>}
    </div>
    <p className="award-total"><span>Accepted contract <small>before tax</small></span><strong><RollingMoney>{valid ? fmtMoney(total) : '—'}</RollingMoney></strong></p>
    <div className={`award-actions ${conversion ? 'justify-end' : ''}`}>
      {conversion ? <>
        <button type="button" className="index-secondary" onClick={conversion.onCancel}>{conversion.retry ? 'Close' : 'Cancel'}</button>
        <button type="button" className="index-primary" disabled={!valid || !conversion.ready} onClick={() => void save()}>{busy ? 'Saving…' : conversion.retry ? 'Retry save' : 'Confirm and mark won'}</button>
      </> : <>
        <button type="button" className="index-primary" disabled={!valid} onClick={() => award ? setConfirm(true) : void save()}>{busy ? 'Saving…' : 'Save contract'}</button>
        {award && <button type="button" className="index-secondary" onClick={() => { setError(null); reset(award, revisions) }}>Cancel</button>}
      </>}
    </div>
  </fieldset>
  const failed = error && <p role="alert" className="text-sm text-red-700">{error}</p>

  if (conversion) return <section className="space-y-3">
    {award && <p className="text-sm">Previously recorded contract: {fmtMoney(Number(award.contract_amount))} before tax. Confirming will update the accepted scope and amount.</p>}
    {loading ? <p>Loading accepted contract…</p> : <>
      {failed}
      {!loaded && <button className="index-secondary" onClick={conversion.onCancel}>{conversion.retry ? 'Close' : 'Cancel'}</button>}
      {canEdit && loaded && form}
    </>}
  </section>

  return <section id="awarded-contract" className="award-contract">
    <div className="award-head">
      <h2>Awarded contract</h2>
      {canEdit && loaded && award && !editing && <button type="button" className="index-secondary" onClick={() => { setSaved(false); setEditing(true) }}><UiIcon name="pen" /> Change</button>}
    </div>
    {loading ? <p className="award-note">Loading the contract…</p> : <>
      {failed}
      {loaded && !award && <p className="award-note">{canEdit ? 'Record what the customer accepted. Change orders build on this amount.' : 'The accepted contract has not been recorded yet.'}</p>}
      {award && breakdown && !editing && <>
        <p className="award-current"><strong><RollingMoney>{fmtMoney(breakdown.current ?? Number(award.contract_amount))}</RollingMoney></strong> {breakdown.current == null ? 'before tax and change orders' : 'before tax'}</p>
        <dl className="award-lines">
          <div><dt>{award.revision_number != null ? `Accepted proposal, R${award.revision_number}` : 'Contract amount'}</dt><dd>{fmtMoney(Number(award.proposal_amount))}</dd></div>
          {award.selected_options.map(o => <div key={o.key}><dt>Option: {o.label}</dt><dd>{fmtMoney(o.amount)}</dd></div>)}
          {breakdown.negotiated !== 0 && <div><dt>Negotiated change</dt><dd>{fmtMoney(breakdown.negotiated)}</dd></div>}
          <div><dt>Approved change orders{breakdown.changeCount > 0 && ` (${breakdown.changeCount})`}</dt><dd>{breakdown.changes == null ? 'Not available' : breakdown.changeCount ? fmtMoney(breakdown.changes) : 'None'}</dd></div>
        </dl>
        {saved && <p role="status" className="award-saved"><UiIcon name="check" /> Contract saved</p>}
      </>}
      {canEdit && loaded && editing && <>
        {blocked && <p className="award-note" role="status">Available once your other changes on this page are saved.</p>}
        {form}
      </>}
    </>}
    {confirm && <ConfirmDialog title="Update the accepted contract?" message="This changes the basis of future and draft change orders and the included production scope. Previously approved change orders retain their locked amounts; existing scheduled tasks and order checks are not changed automatically." confirmLabel="Save contract" onCancel={() => setConfirm(false)} onConfirm={() => void save()} />}
  </section>
}
