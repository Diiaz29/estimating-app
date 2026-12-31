import Loading from '../components/Loading'
import { BidFollowUps } from '../components/FollowUps'
import UiIcon from '../components/UiIcon'
import CopyAddress from '../components/CopyAddress'
import { useSaveQueue } from '../lib/useSaveQueue'
import { useAutosave } from '../lib/useAutosave'
import { useBidReview } from '../lib/useBidReview'
import { checkedWrite } from '../lib/saveQueue'
import SaveFeedback from '../components/SaveFeedback'
import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { savesSettled } from '../lib/autosave'
import { useAuth } from '../lib/auth'
import type { Bid, BidCustomer, BidStatus, Customer } from '../lib/types'
import { STATUSES, fmtFollowUp, followUpAt } from '../lib/format'
import ConfirmDialog from '../components/ConfirmDialog'
import ViewOnlyBanner from '../components/ViewOnlyBanner'
import Modal from '../components/Modal'
import { suggestedWinner, winnerRows } from '../lib/jobWinner'
import type { BidAward } from '../lib/awardedContract'
import AwardedContractSection from '../components/AwardedContractSection'
import PlansSection from '../components/PlansSection'
import BidEstimatorAssignment from '../components/BidEstimatorAssignment'
import BidContractors from '../components/BidContractors'
import { loadBidArchives, setBidArchived } from '../lib/bidArchives'
import { duplicateBid } from '../lib/duplicateBid'
import { notifyProjectChanged } from '../lib/projectEvents'
import { projectTabs } from '../lib/navigation'
import { usePhone } from '../lib/phone'
import { useProjectNavigation } from '../components/ProjectNavigation'
import '../details.css'

export default function BidDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { setProjectStatus } = useProjectNavigation()
  const phone = usePhone()
  const { isAdmin, isOffice, canManageBids: canEdit, canEdit: canAward } = useAuth()
  const [bid, setBid] = useState<Bid | null>(null)
  const [gcs, setGcs] = useState<BidCustomer[]>([])
  const [allCustomers, setAllCustomers] = useState<Customer[]>([])
  const [error, setError] = useState<string | null>(null)
  const saves = useSaveQueue()
  const [contractorsReady, setContractorsReady] = useState(false)
  const [winner, setWinner] = useState<string | null>(null)
  const [conversionError, setConversionError] = useState<string | null>(null)
  const [leavingWon, setLeavingWon] = useState<BidStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [archiveState, setArchiveState] = useState({ archived: false, available: false })
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [archiveBusy, setArchiveBusy] = useState(false)
  const [archiveError, setArchiveError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmDuplicate, setConfirmDuplicate] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [followupDefault, setFollowupDefault] = useState(7)

  const { saver: details, invalid, status: saveStatus } = useAutosave(`bid:${id}`, {
    label: 'Project details',
    delay: 800,
    check: checkDetail,
    write: async fields => {
      await checkedWrite(supabase!.from('bids').update(fields).eq('id', id!).select('id').single())
      if (fields.status) setProjectStatus(id!, fields.status as BidStatus)
      notifyProjectChanged()
    },
    onDiscard: () => void load().catch(e => setError(String(e))),
  })
  const notSaved = saveStatus === 'failed' || saveStatus === 'invalid'
  const reviewStage = useBidReview(id, canAward).context?.review?.stage

  async function load() {
    await savesSettled()
    const [bidRes, gcRes, custRes, setRes] = await Promise.all([
      supabase!.from('bids').select('*').eq('id', id!).single(),
      supabase!.from('bid_customers').select('*, customer:customers(*)').eq('bid_id', id!),
      supabase!.from('customers').select('*').order('company'),
      supabase!.from('settings').select('value').eq('key', 'followup_days').single(),
    ])
    if (bidRes.error) setError(bidRes.error.message)
    else { setBid({ ...bidRes.data as Bid, ...details.drafts() }); setProjectStatus(bidRes.data.id, bidRes.data.status) }
    setContractorsReady(!gcRes.error && !custRes.error)
    if (gcRes.error || custRes.error) setError('Contractors could not load. Refresh before marking this bid won.')
    if (gcRes.data) setGcs(gcRes.data as BidCustomer[])
    if (custRes.data) setAllCustomers(custRes.data as Customer[])
    if (setRes.data) setFollowupDefault(Number(setRes.data.value))
  }

  useEffect(() => {
    setBid(null)
    setContractorsReady(false)
    setWinner(null)
    setLeavingWon(null)
    setConversionError(null)
    setError(null)
    void load().catch(e => setError(String(e)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  useEffect(() => {
    let cancelled = false
    setArchiveState({ archived: false, available: false })
    setConfirmArchive(false)
    setArchiveError(null)
    void loadBidArchives().then(result => {
      if (!cancelled) setArchiveState({ archived: result.ids.has(id!), available: result.available })
    }).catch(() => {
      if (!cancelled) setArchiveError('Could not load archive status. Refresh to try again.')
    })
    return () => { cancelled = true }
  }, [id])

  useEffect(() => {
    if (bid?.status === 'won' && location.hash === '#awarded-contract') {
      document.getElementById('awarded-contract')?.scrollIntoView({ block: 'start' })
    }
  }, [bid?.status, location.hash])

  useEffect(() => {
    if (bid?.id && location.hash === '#project-status') document.getElementById('project-status')?.scrollIntoView({ block: 'center' })
  }, [bid?.id, location.hash])

  // Sliding the stage bar to Won opens the same window as the Status box.
  const markWon = !!(location.state as { markWon?: boolean } | null)?.markWon
  useEffect(() => {
    if (!markWon || !bid || !contractorsReady) return
    navigate(location.pathname, { replace: true, state: null })
    if (canEdit && bid.status !== 'won' && !archiveState.archived) setWinner(suggestedWinner(gcs))
  }, [markWon, bid, contractorsReady, canEdit, archiveState.archived, gcs, navigate, location.pathname])

  async function changeArchive() {
    if (!id || archiveBusy || !canEdit || busy || saves.pending > 0) return
    setArchiveBusy(true)
    setArchiveError(null)
    try {
      await details.flush()
      await setBidArchived(id, !archiveState.archived)
      setArchiveState(current => ({ ...current, archived: !current.archived }))
      setConfirmArchive(false)
    } catch { setArchiveError('The archive change could not be saved. Please try again.') }
    finally { setArchiveBusy(false) }
  }

  if (error && !bid)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!bid) return <Loading />

  function patch(fields: Partial<Bid>) {
    setBid((b) => (b ? { ...b, ...fields } : b))
    details.edit(fields)
  }

  function changeStatus(status: BidStatus) {
    patch({
      status,
      // Moving to Sent (re)starts the follow-up clock.
      ...(status === 'sent' ? { sent_at: new Date().toISOString() } : {}),
    })
    void details.flush()
  }

  // Refresh only the GC links, never the bid itself, so an edit that is still saving stays.
  async function loadGcs() {
    const { data, error: gcError } = await supabase!
      .from('bid_customers')
      .select('*, customer:customers(*)')
      .eq('bid_id', id!)
    if (gcError) throw new Error(gcError.message)
    if (data) setGcs(data as BidCustomer[])
    notifyProjectChanged()
  }

  async function toggleGC(customerId: string) {
    const existing = gcs.find(g => g.customer_id === customerId)
    saves.queue.enqueue('Contractor selection', async () => {
      await checkedWrite(existing
        ? supabase!.from('bid_customers').delete().eq('bid_id', bid!.id).eq('customer_id', customerId)
        : supabase!.from('bid_customers').upsert({ bid_id: bid!.id, customer_id: customerId }))
      await loadGcs()
    })
  }

  async function setWonThrough(customerId: string) {
    saves.queue.enqueue('Winning contractor', async () => {
      await checkedWrite(supabase!.from('bid_customers').update({ won_through: false }).eq('bid_id', bid!.id))
      await checkedWrite(supabase!.from('bid_customers').update({ won_through: true }).eq('bid_id', bid!.id).eq('customer_id', customerId).select('bid_id').single())
      await loadGcs()
    })
  }

  function closeConversion() {
    if (busy) return
    setWinner(null)
    if (conversionError) setError(conversionError)
    setConversionError(null)
  }

  async function convertToJob(award?: BidAward) {
    if (!bid || !winner || !canEdit || busy || saves.pending || canAward !== !!award) return
    setBusy(true)
    setConversionError(null)
    setError(null)
    let won = bid.status === 'won'
    let step = 'status'
    try {
      // Contract policies require a Won job. Keep the dialog and entered
      // numbers available for retry if a subsequent write fails.
      if (!won) {
        await details.flush()
        await checkedWrite(supabase!.from('bids').update({ status: 'won' }).eq('id', bid.id).select('id').single())
        won = true
        setBid(current => current && { ...current, status: 'won' })
        setProjectStatus(bid.id, 'won')
      }
      step = 'winning contractor'
      const links = winnerRows(bid.id, gcs, winner)
      const result = await supabase!.from('bid_customers').upsert(links, { onConflict: 'bid_id,customer_id' }).select('customer_id,won_through')
      if (result.error || result.data?.length !== links.length) throw new Error(result.error?.message ?? 'Contractor update was not confirmed.')
      setGcs(links.map(link => ({ ...link, customer: allCustomers.find(c => c.id === link.customer_id) })))
      if (award) {
        step = 'accepted contract'
        await checkedWrite(supabase!.from('bid_awards').upsert(award).select('*').single())
      }
      setWinner(null)
      notifyProjectChanged()
    } catch (e) {
      setConversionError((won ? 'The job is marked Won. ' : '') + 'Could not confirm the ' + step + '. ' + (e instanceof Error ? e.message : 'Try again.'))
    } finally { setBusy(false) }
  }

  async function remove() {
    try {
      await details.flush()
      await checkedWrite(supabase!.from('bids').delete().eq('id', bid!.id))
      navigate('/bids')
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete this bid.') }
  }

  async function duplicate() {
    setConfirmDuplicate(false)
    setDuplicating(true)
    try {
      await details.flush()
      const newId = await duplicateBid(bid!, isAdmin)
      navigate(`/bids/${newId}`)
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e))
      setDuplicating(false)
    }
  }

  const { early } = projectTabs({ base: `/bids/${bid.id}`, pathname: location.pathname, isJob: bid.status === 'won', isAdmin, isOffice })
  const dueDate = bid.due_at ? toLocalDate(bid.due_at) : ''
  const dueTime = bid.due_at ? toLocalTime(bid.due_at) : ''

  return (
    <div className="zaid-page zaid-biddetail space-y-5" onBlur={() => details.leave()}>
      {error && <div className="save-feedback save-failed" role="alert"><div><strong>This action did not complete.</strong><p>Check the action before trying again.</p><details><summary>Error details</summary>{error}</details></div><button className="index-secondary" onClick={() => setError(null)}>Dismiss message</button></div>}
      {!canEdit && <ViewOnlyBanner />}
      {canEdit && (reviewStage === 'ready' || reviewStage === 'approved' || reviewStage === 'signed') && <p className="detail-review-note">
        {reviewStage === 'ready' ? 'This bid is waiting for approval.' : 'This bid is approved.'} Changes here save right away. If you change the project name, job site, crew, tax, inclusions or exclusions, it needs to be reviewed again.
      </p>}

      <section className="detail-card" id="project-status" aria-label="Project">
        <div className="detail-fields is-project">
          <Field label="Project name" error={invalid.name}>
            <input value={bid.name} readOnly={!canEdit} aria-invalid={!!invalid.name} onChange={(e) => patch({ name: e.target.value })} className="input" />
          </Field>
        <Field label="Status">
          <select
            className="input"
            value={bid.status}
            disabled={!canEdit || busy || saves.pending > 0 || archiveBusy}
            onChange={(e) => {
              const status = e.target.value as BidStatus
              if (status === 'won') {
                setWinner(suggestedWinner(gcs))
                return
              }
              if (bid.status === 'won') setLeavingWon(status)
              else changeStatus(status)
            }}
          >
            {STATUSES.map(s => <option key={s.value} value={s.value} disabled={s.value === 'won' && (!contractorsReady || archiveState.archived)}>{s.label}</option>)}
          </select>
        </Field>
        {bid.status === 'lost' && (
          <Field label="Why did we lose it?" wide>
            <input
              value={bid.lost_reason ?? ''}
              readOnly={!canEdit}
              onChange={(e) => patch({ lost_reason: e.target.value })}
              placeholder="price / schedule / went with incumbent…"
              className="input"
            />
          </Field>
        )}
        </div>
      </section>

      {archiveState.archived && bid.status !== 'won' && <p className="text-sm">Restore this archived bid before marking it won.</p>}
      {winner !== null && <Modal title="Mark bid as won" onClose={closeConversion}>
        <div className="space-y-4 p-5">
          <p className="font-semibold break-words"><span className="code-text">{bid.job_number}</span> / {bid.name}</p>
          <label className="block text-sm">Winning contractor or client
            <select className="input w-full" value={winner} disabled={busy} onChange={e => setWinner(e.target.value)} data-modal-autofocus>
              <option value="">Choose a contractor</option>
              {gcs.map(g => <option key={g.customer_id} value={g.customer_id}>{g.customer?.company ?? allCustomers.find(c => c.id === g.customer_id)?.company}</option>)}
              {allCustomers.length > gcs.length && <optgroup label="Other contractors and clients">
                {allCustomers.filter(c => !gcs.some(g => g.customer_id === c.id)).map(c => <option key={c.id} value={c.id}>{c.company}</option>)}
              </optgroup>}
            </select>
          </label>
          {!gcs.length && !allCustomers.length && <p role="alert">Add a contractor or client on the Contractors page first.</p>}
          {winner && !gcs.some(g => g.customer_id === winner) && <p className="text-sm">This contractor will be added to the project.</p>}
          {canAward ? <AwardedContractSection bidId={bid.id} blocked={busy} conversion={{
            ready: !!winner, retry: bid.status === 'won', onSave: convertToJob, onCancel: closeConversion,
          }} /> : <>
            <p className="text-sm">An admin or estimator can confirm the contract value and accepted options in Job Details.</p>
            <div className="flex flex-wrap justify-end gap-3">
              <button className="index-secondary" disabled={busy} onClick={closeConversion}>{bid.status === 'won' ? 'Close' : 'Cancel'}</button>
              <button className="index-primary" disabled={!winner || busy} onClick={() => void convertToJob()}>{busy ? 'Saving…' : bid.status === 'won' ? 'Retry save' : 'Confirm and mark won'}</button>
            </div>
          </>}
          {conversionError && <p className="text-sm text-red-700" role="alert">{conversionError}</p>}
        </div>
      </Modal>}

      {bid.status === 'won' && winner === null && <div className="award-card">
        <AwardedContractSection key={bid.id} bidId={bid.id} blocked={notSaved || busy} />
        <PlansSection bidId={bid.id} kind="document" />
      </div>}

      {canEdit && <BidFollowUps key={bid.id} bid={bid} defaultDays={followupDefault}
        blocked={notSaved || busy || archiveBusy} archived={archiveState.archived} />}

      <div className="detail-pair">
        <BidContractors
          customers={allCustomers}
          links={gcs}
          isJob={bid.status === 'won'}
          ready={contractorsReady}
          canEdit={canEdit}
          busy={saves.pending > 0}
          onToggle={toggleGC}
          onWonThrough={setWonThrough}
          contacts={phone}
        >
          {(saves.pending > 0 || saves.saved) && <SaveFeedback state={saves} retry={saves.queue.retry} explanation="" savedMessage="Contractors saved." />}
        </BidContractors>

        <Fold phone={phone} id="detail-bid" title="Bid info">
          <div className="detail-fields is-two">
            <Field label="Bid due" error={invalid.due_at}>
              <input
                type="date"
                value={dueDate}
                readOnly={!canEdit}
                onChange={(e) => patch({ due_at: e.target.value ? combineDue(e.target.value, dueTime || '14:00') : null })}
                className="input"
              />
            </Field>
            <Field label="Time due">
              <input
                type="time"
                value={dueTime}
                readOnly={!canEdit}
                disabled={!dueDate}
                onChange={(e) => { if (dueDate && e.target.value) patch({ due_at: combineDue(dueDate, e.target.value) }) }}
                className="input"
              />
            </Field>
            <Field label="Rough value ($)" error={invalid.bid_value} hint="Your early guess, before the estimate is done.">
              <NumberInput value={bid.bid_value} readOnly={!canEdit} onChange={bid_value => patch({ bid_value })} />
            </Field>
            {bid.status === 'sent' && <Field label="Follow up every (days)" error={invalid.followup_days} hint={canEdit ? undefined : followUpText(bid, followupDefault)}>
              <NumberInput min={1} value={bid.followup_days} placeholder={String(followupDefault)} readOnly={!canEdit} onChange={followup_days => patch({ followup_days })} />
            </Field>}
            <BidEstimatorAssignment bidId={bid.id} />
          </div>
        </Fold>
      </div>

      <section className="detail-card" aria-labelledby="detail-site">
        <h2 id="detail-site">{phone ? 'Job site' : 'Job site and crew'}</h2>
        <p className="detail-note" hidden={phone}>Distance, crew size and tax are used to price the job.</p>
        <div className="detail-address">
          <Field label="Job address">
            <input value={bid.address ?? ''} readOnly={!canEdit} onChange={(e) => patch({ address: e.target.value || null })} className="input" />
          </Field>
          <CopyAddress address={bid.address} />
        </div>
        <div className="detail-fields is-three" hidden={phone}>
          <Field label="Distance (miles)" error={invalid.distance_miles}>
            <NumberInput value={bid.distance_miles} readOnly={!canEdit} onChange={distance_miles => patch({ distance_miles })} />
          </Field>
          <Field label="People in the shop" error={invalid.labor_heads}>
            <NumberInput value={bid.labor_heads} readOnly={!canEdit} onChange={labor_heads => patch({ labor_heads })} />
          </Field>
          <Field label="People installing" error={invalid.install_heads}>
            <NumberInput value={bid.install_heads} readOnly={!canEdit} onChange={install_heads => patch({ install_heads })} />
          </Field>
        </div>
        <label className="detail-check" hidden={phone}>
          <input type="checkbox" checked={bid.tax_exempt} disabled={!canEdit} onChange={(e) => patch({ tax_exempt: e.target.checked })} />
          This job is tax exempt
        </label>
      </section>

      <Fold phone={phone} id="detail-scope" title="Scope and notes">
        <div className="detail-fields is-two">
          <Field label="Inclusions" hint="Printed on the proposal.">
            <textarea rows={4} value={bid.inclusions ?? ''} readOnly={!canEdit} onChange={(e) => patch({ inclusions: e.target.value || null })} className="input" />
          </Field>
          <Field label="Exclusions" hint="Printed on the proposal.">
            <textarea rows={4} value={bid.exclusions ?? ''} readOnly={!canEdit} onChange={(e) => patch({ exclusions: e.target.value || null })} className="input" />
          </Field>
          <Field label="Notes" hint="Not printed on the proposal." wide>
            <textarea rows={3} value={bid.notes ?? ''} readOnly={!canEdit} onChange={(e) => patch({ notes: e.target.value || null })} className="input" />
          </Field>
        </div>
      </Fold>

      {bid.status !== 'won' && <div className="award-card"><PlansSection bidId={bid.id} kind="document" /></div>}

      {early.length > 0 && !phone && <p className="project-early">Need these before the job is won?{early.map(page => <span key={page.to}>{' '}<Link to={page.to}>{page.label}</Link></span>)}</p>}

      {canEdit && !phone && (
        <div className="detail-footer">
          <div>
            <button
              onClick={() => setConfirmDuplicate(true)}
              disabled={duplicating}
              className="index-secondary"
              title="Copy this bid — estimate, rooms, finishes, hardware picks — into a new bid"
            >
              {duplicating ? 'Copying…' : <><UiIcon name="copy" /> Duplicate</>}
            </button>
            {(bid.status !== 'won' || archiveState.archived) && <button
              className="index-secondary"
              disabled={!archiveState.available || archiveBusy || notSaved || busy || saves.pending > 0}
              title={!archiveState.available ? 'Available after publishing this update' : notSaved || busy || saves.pending > 0 ? 'Available once your changes are saved' : undefined}
              onClick={() => { setArchiveError(null); setConfirmArchive(true) }}
            >{archiveState.archived ? 'Restore bid' : 'Archive bid'}</button>}
            {isAdmin && <button onClick={() => setConfirmDelete(true)} className="index-secondary detail-delete">
              Delete bid
            </button>}
          </div>
          {archiveState.archived && <p className="mt-2 text-sm">Archived. Restore this bid to return it to your regular bid list.</p>}
          {archiveError && <p role="alert" className="mt-2 text-sm">{archiveError}</p>}
        </div>
      )}
      {leavingWon && <ConfirmDialog
        title="Move this job back to a bid?"
        message={`${bid.name} will leave your Jobs list and change to ${STATUSES.find(s => s.value === leavingWon)?.label}. You can mark it won again later.`}
        confirmLabel="Change status"
        onConfirm={() => { changeStatus(leavingWon); setLeavingWon(null) }}
        onCancel={() => setLeavingWon(null)}
      />}
      {confirmArchive && <ConfirmDialog
        title={archiveState.archived ? 'Restore bid' : 'Archive bid'}
        message={archiveBusy ? 'Saving…' : archiveError ?? (archiveState.archived
          ? 'Restore this bid to your regular bid list? Its original status and estimate will be kept.'
          : 'Archive this bid? It will leave your active list and reminders. Your estimate, notes, files, and status are kept, and you can restore it anytime.')}
        confirmLabel={archiveState.archived ? 'Restore bid' : 'Archive bid'}
        onConfirm={() => void changeArchive()}
        onCancel={() => { if (!archiveBusy) setConfirmArchive(false) }}
      />}

      {confirmDuplicate && (
        <ConfirmDialog
          title="Duplicate bid"
          message={`Copy "${bid.name}" into a new bid? You get the same rooms, line items, finishes, and hardware picks under a new job number, starting at Received. Revisions, plans, receipts, time, and change orders stay with the original.${bid.shop_rate_override != null && !isAdmin ? ' This bid has its own shop rate, which only an admin can set, so the copy is priced at the company rate.' : ''}`}
          confirmLabel="Duplicate"
          onConfirm={() => void duplicate()}
          onCancel={() => setConfirmDuplicate(false)}
        />
      )}
      {confirmDelete && (
        <ConfirmDialog
          title="Delete bid"
          message={`Delete bid ${bid.job_number} — ${bid.name}? This can't be undone.`}
          onConfirm={() => void remove()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  )
}

/** Database columns for people are whole numbers. */
function checkDetail(field: string, value: unknown): string | null {
  if (field === 'name' && !String(value ?? '').trim()) return 'Enter a project name to save this.'
  if (field === 'due_at' && value) {
    const year = new Date(String(value)).getFullYear()
    return year < 2000 || year > 2100 ? 'Check the year.' : null
  }
  if (typeof value !== 'number') return null
  if (field === 'followup_days' && value < 1) return 'Enter 1 or more.'
  if (value < 0) return 'Enter zero or more.'
  if (['followup_days', 'labor_heads', 'install_heads'].includes(field) && !Number.isInteger(value)) return 'Enter a whole number.'
  return null
}

function Field({ label, hint, error, wide, children }: { label: string; hint?: string; error?: string; wide?: boolean; children: React.ReactNode }) {
  return (
    <label className={wide ? 'detail-field is-wide' : 'detail-field'}>
      <span>{label}</span>
      {children}
      {error ? <small className="detail-field-error" role="alert">{error}</small> : hint && <small>{hint}</small>}
    </label>
  )
}

function NumberInput({ value, onChange, min = 0, ...rest }: {
  value: number | null; onChange: (value: number | null) => void; min?: number; readOnly?: boolean; placeholder?: string
}) {
  return <input type="number" min={min} value={value ?? ''} onChange={e => onChange(e.target.value ? Number(e.target.value) : null)} className="input" {...rest} />
}

function followUpText(bid: Bid, defaultDays: number): string | undefined {
  const at = followUpAt(bid, defaultDays)
  return at ? at.getTime() <= Date.now() ? 'Follow up now' : `Follow up ${fmtFollowUp(at)}` : undefined
}

function toLocalDate(iso: string): string {
  const d = new Date(iso)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function toLocalTime(iso: string): string {
  const d = new Date(iso)
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}
function combineDue(date: string, time: string): string {
  return new Date(`${date}T${time}`).toISOString()
}

/** A card that starts closed on a phone, so the page opens on what is used on site. */
function Fold({ phone, id, title, children }: { phone: boolean; id: string; title: string; children: React.ReactNode }) {
  return phone
    ? <details className="detail-card phone-fold"><summary>{title}</summary>{children}</details>
    : <section className="detail-card" aria-labelledby={id}><h2 id={id}>{title}</h2>{children}</section>
}
