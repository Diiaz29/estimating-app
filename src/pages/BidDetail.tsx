import Loading from '../components/Loading'
import { BidFollowUps } from '../components/FollowUps'
import UiIcon from '../components/UiIcon'
import CopyAddress from '../components/CopyAddress'
import { useSaveQueue, useUnsavedWarning } from '../lib/useSaveQueue'
import { checkedWrite } from '../lib/saveQueue'
import SaveFeedback from '../components/SaveFeedback'
import { useEffect, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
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
import { loadBidArchives, setBidArchived } from '../lib/bidArchives'
import { duplicateBid } from '../lib/duplicateBid'
import { notifyProjectChanged } from '../lib/projectEvents'
import { projectTabs } from '../lib/navigation'
import { useProjectNavigation } from '../components/ProjectNavigation'

export default function BidDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  const { setProjectStatus } = useProjectNavigation()
  const { isAdmin, isOffice, canManageBids: canEdit, canEdit: canAward } = useAuth()
  const [bid, setBid] = useState<Bid | null>(null)
  const [gcs, setGcs] = useState<BidCustomer[]>([])
  const [allCustomers, setAllCustomers] = useState<Customer[]>([])
  const [error, setError] = useState<string | null>(null)
  const saves = useSaveQueue(false)
  const [contractorsReady, setContractorsReady] = useState(false)
  const [winner, setWinner] = useState<string | null>(null)
  const [conversionError, setConversionError] = useState<string | null>(null)
  const [dirty, setDirty] = useState(false)
  const editVersion = useRef(0)
  const pendingDetails = useRef<Partial<Bid>>({})
  const [saved, setSaved] = useState(false)
  const [busy, setBusy] = useState(false)
  const [archiveState, setArchiveState] = useState({ archived: false, available: false })
  const [confirmArchive, setConfirmArchive] = useState(false)
  const [archiveBusy, setArchiveBusy] = useState(false)
  const [archiveError, setArchiveError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmDuplicate, setConfirmDuplicate] = useState(false)
  const [duplicating, setDuplicating] = useState(false)
  const [followupDefault, setFollowupDefault] = useState(7)

  // The confirmation clears itself once it has been seen.
  useEffect(() => {
    if (!saved) return
    const timer = setTimeout(() => setSaved(false), 4000)
    return () => clearTimeout(timer)
  }, [saved])

  useUnsavedWarning(dirty || busy || winner !== null || saves.pending > 0)

  async function load() {
    const [bidRes, gcRes, custRes, setRes] = await Promise.all([
      supabase!.from('bids').select('*').eq('id', id!).single(),
      supabase!.from('bid_customers').select('*, customer:customers(*)').eq('bid_id', id!),
      supabase!.from('customers').select('*').order('company'),
      supabase!.from('settings').select('value').eq('key', 'followup_days').single(),
    ])
    if (bidRes.error) setError(bidRes.error.message)
    else { setBid(bidRes.data as Bid); setProjectStatus(bidRes.data.id, bidRes.data.status) }
    setContractorsReady(!gcRes.error && !custRes.error)
    if (gcRes.error || custRes.error) setError('Contractors could not load. Refresh before marking this bid won.')
    if (gcRes.data) setGcs(gcRes.data as BidCustomer[])
    if (custRes.data) setAllCustomers(custRes.data as Customer[])
    if (setRes.data) setFollowupDefault(Number(setRes.data.value))
  }

  useEffect(() => {
    setBid(null)
    setContractorsReady(false)
    pendingDetails.current = {}
    setWinner(null)
    setConversionError(null)
    setDirty(false)
    setSaved(false)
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

  async function changeArchive() {
    if (!id || archiveBusy || !canEdit || dirty || busy || saves.pending > 0) return
    setArchiveBusy(true)
    setArchiveError(null)
    try {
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
    Object.assign(pendingDetails.current, fields)
    setBid((b) => (b ? { ...b, ...fields } : b))
    setSaved(false)
    setDirty(true)
    editVersion.current += 1
  }

  async function discard() {
    pendingDetails.current = {}
    editVersion.current += 1
    setDirty(false)
    setError(null)
    await load()
  }

  async function save() {
    if (!bid || busy) return
    const version = editVersion.current
    setBusy(true)
    setError(null)
    try {
      const { id: _id, created_at: _createdAt, updated_at: _updatedAt, ...fields } = bid
      await checkedWrite(supabase!.from('bids').update(fields).eq('id', bid.id).select('id').single())
      setProjectStatus(bid.id, bid.status)
      notifyProjectChanged()
      if (version === editVersion.current) { pendingDetails.current = {}; setDirty(false); setSaved(true) }
    } catch (e) { setError(e instanceof Error ? e.message : 'The server did not confirm your changes.') }
    finally { setBusy(false) }
  }

  // Refresh only the GC links — never the bid itself, so unsaved edits
  // (like a status change waiting on Save) don't get wiped.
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
        const fields = { ...pendingDetails.current, status: 'won' }
        await checkedWrite(supabase!.from('bids').update(fields).eq('id', bid.id).select('id').single())
        won = true
        pendingDetails.current = {}
        setBid({ ...bid, status: 'won' })
        setProjectStatus(bid.id, 'won')
        setDirty(false)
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
      setSaved(true)
      setWinner(null)
      notifyProjectChanged()
    } catch (e) {
      setConversionError((won ? 'The job is marked Won. ' : '') + 'Could not confirm the ' + step + '. ' + (e instanceof Error ? e.message : 'Try again.'))
    } finally { setBusy(false) }
  }

  async function remove() {
    try {
      await checkedWrite(supabase!.from('bids').delete().eq('id', bid!.id))
      setDirty(false)
      navigate('/bids')
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not delete this bid.') }
  }

  async function duplicate() {
    setConfirmDuplicate(false)
    setDuplicating(true)
    try {
      const newId = await duplicateBid(bid!)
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
    <div className="zaid-page zaid-biddetail space-y-5">
      {error && <div className="save-feedback save-failed" role="alert"><div><strong>This action did not complete.</strong><p>Your edits are still here. {dirty ? 'Use Retry save to save them.' : 'Check the action before trying again.'}</p><details><summary>Error details</summary>{error}</details></div>{dirty && <button className="index-secondary" disabled={busy} onClick={() => void save()}>Retry save</button>}<button className="index-secondary" onClick={() => setError(null)}>Dismiss message</button></div>}
      {saves.pending > 0 || saves.saved ? <SaveFeedback state={saves} retry={saves.queue.retry} explanation="" savedMessage="Contractor selections saved." /> : null}
      {!canEdit && <ViewOnlyBanner />}

      <div className="grid gap-4 sm:grid-cols-3" id="project-status">
        <div className="sm:col-span-2">
          <Field label="Project name">
            <input value={bid.name} readOnly={!canEdit} onChange={(e) => patch({ name: e.target.value })} className="input" />
          </Field>
        </div>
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
              patch({
                status,
                // Moving to Sent (re)starts the follow-up clock.
                ...(status === 'sent' ? { sent_at: new Date().toISOString() } : {}),
              })
            }}
          >
            {STATUSES.map(s => <option key={s.value} value={s.value} disabled={s.value === 'won' && (!contractorsReady || archiveState.archived)}>{s.label}</option>)}
          </select>
        </Field>
      </div>

      {archiveState.archived && bid.status !== 'won' && <p className="text-sm">Restore this archived bid before marking it won.</p>}
      {winner !== null && <Modal title="Mark bid as won" onClose={closeConversion}>
        <div className="space-y-4 p-5">
          <p className="font-semibold break-words">{bid.job_number} / {bid.name}</p>
          {dirty && <p className="text-sm">Confirming also saves your pending project details.</p>}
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
        <AwardedContractSection key={bid.id} bidId={bid.id} blocked={dirty || busy} />
        <PlansSection bidId={bid.id} kind="document" />
      </div>}

      {canEdit && <BidFollowUps key={bid.id} bid={bid} defaultDays={followupDefault}
        blocked={dirty || busy || archiveBusy} archived={archiveState.archived} />}

      {bid.status === 'sent' && (
        <div className="flex flex-wrap items-end gap-4">
          <Field label={canEdit ? "Default follow-up interval (days)" : "Follow up after (days)"}>
            <input
              type="number"
              min="1"
              value={bid.followup_days ?? ''}
              placeholder={String(followupDefault)}
              onChange={(e) => patch({ followup_days: e.target.value ? Number(e.target.value) : null })}
              className="input w-32"
            />
          </Field>
          {!canEdit && (() => {
            const f = followUpAt(bid, followupDefault)
            if (!f) return null
            const due = f.getTime() <= Date.now()
            return (
              <span className={`pb-2 text-sm ${due ? 'font-semibold text-amber-600' : 'text-slate-500'}`}>
                {due ? '☎︎ Follow up now' : `Follow up ${fmtFollowUp(f)}`}
              </span>
            )
          })()}
        </div>
      )}

      {bid.status === 'lost' && (
        <Field label="Why did we lose it?">
          <input
            value={bid.lost_reason ?? ''}
            onChange={(e) => patch({ lost_reason: e.target.value })}
            placeholder="price / schedule / went with incumbent…"
            className="input"
          />
        </Field>
      )}

      {/* GC chips */}
      <div>
        <div className="mb-1 font-mono text-[11px] uppercase tracking-widest text-slate-500">
          Bidding to{' '}
          {bid.status === 'won' && gcs.length > 1
            ? '(tap the star to mark who we won through)'
            : bid.status === 'won' && gcs.length === 1
              ? '(star = won through)'
              : ''}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {allCustomers.length === 0 && (
            <span className="text-xs text-slate-500">
              Add contractors on the <Link to="/contractors" className="underline">Contractors</Link> page first.
            </span>
          )}
          {allCustomers.map((c) => {
            const link = gcs.find((g) => g.customer_id === c.id)
            return (
              <span key={c.id} className="inline-flex items-center">
                <button
                  aria-pressed={!!link}
                  disabled={saves.pending > 0}
                  onClick={() => void toggleGC(c.id)}
                  className={`rounded-l-full border px-3 py-1 text-xs font-medium ${
                    link
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-600 hover:border-slate-500'
                  } ${link && bid.status === 'won' ? '' : 'rounded-r-full'}`}
                >
                  {c.company}
                </button>
                {link && bid.status === 'won' && (
                  <button
                    disabled={saves.pending > 0}
                    onClick={() => void setWonThrough(c.id)}
                    title="Won through this GC"
                    aria-pressed={link.won_through}
                    className={`rounded-r-full border border-l-0 px-2 py-1 text-xs ${
                      link.won_through
                        ? 'border-amber-500 bg-amber-400 text-slate-900'
                        : 'border-slate-900 bg-slate-700 text-slate-300 hover:bg-slate-600'
                    }`}
                  >
                    <UiIcon name="star" />
                  </button>
                )}
              </span>
            )
          })}
        </div>
      </div>

      {/* Details grid */}
      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3">
        <BidEstimatorAssignment bidId={bid.id} />
        <Field label="Due date">
          <input
            type="date"
            value={dueDate}
            onChange={(e) => patch({ due_at: combineDue(e.target.value, dueTime || '14:00') })}
            className="input"
          />
        </Field>
        <Field label="Due time">
          <input
            type="time"
            value={dueTime}
            onChange={(e) => patch({ due_at: dueDate ? combineDue(dueDate, e.target.value) : bid.due_at })}
            className="input"
          />
        </Field>
        <Field label="Est. value ($)">
          <input
            type="number"
            min="0"
            value={bid.bid_value ?? ''}
            onChange={(e) => patch({ bid_value: e.target.value ? Number(e.target.value) : null })}
            className="input"
          />
        </Field>
        <div className="col-span-2">
          <Field label="Job address">
            <input
              value={bid.address ?? ''}
              onChange={(e) => patch({ address: e.target.value || null })}
              className="input"
            />
          </Field>
          <CopyAddress address={bid.address} />
        </div>
        <Field label="Distance (mi)">
          <input
            type="number"
            min="0"
            value={bid.distance_miles ?? ''}
            onChange={(e) => patch({ distance_miles: e.target.value ? Number(e.target.value) : null })}
            className="input"
          />
        </Field>
        <Field label="Shop heads">
          <input
            type="number"
            min="0"
            value={bid.labor_heads ?? ''}
            onChange={(e) => patch({ labor_heads: e.target.value ? Number(e.target.value) : null })}
            className="input"
          />
        </Field>
        <Field label="Install heads">
          <input
            type="number"
            min="0"
            value={bid.install_heads ?? ''}
            onChange={(e) => patch({ install_heads: e.target.value ? Number(e.target.value) : null })}
            className="input"
          />
        </Field>
        <Field label="Tax exempt">
          <div className="mt-1">
            <button
              aria-pressed={bid.tax_exempt}
              onClick={() => patch({ tax_exempt: !bid.tax_exempt })}
              className={`rounded-md border px-3 py-2 text-sm font-medium w-full ${
                bid.tax_exempt
                  ? 'border-emerald-600 bg-emerald-50 text-emerald-800'
                  : 'border-slate-300 bg-white text-slate-500'
              }`}
            >
              {bid.tax_exempt ? 'Yes — exempt' : 'No'}
            </button>
          </div>
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Inclusions">
          <textarea
            rows={4}
            value={bid.inclusions ?? ''}
            onChange={(e) => patch({ inclusions: e.target.value || null })}
            className="input"
          />
        </Field>
        <Field label="Exclusions">
          <textarea
            rows={4}
            value={bid.exclusions ?? ''}
            onChange={(e) => patch({ exclusions: e.target.value || null })}
            className="input"
          />
        </Field>
      </div>
      <Field label="Notes">
        <textarea
          rows={3}
          value={bid.notes ?? ''}
          onChange={(e) => patch({ notes: e.target.value || null })}
          className="input"
        />
      </Field>

      {bid.status !== "won" && <PlansSection bidId={bid.id} kind="document" />}

      {early.length > 0 && <p className="project-early">Need these before the job is won?{early.map(page => <span key={page.to}>{' '}<Link to={page.to}>{page.label}</Link></span>)}</p>}

      {canEdit && (
        <div className="border-t border-slate-200 pt-4">
          <div className="flex flex-wrap items-center gap-4">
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
              disabled={!archiveState.available || archiveBusy || dirty || busy || saves.pending > 0}
              title={!archiveState.available ? 'Available after publishing this update' : dirty || busy || saves.pending > 0 ? 'Save your changes before archiving or restoring this bid' : undefined}
              onClick={() => { setArchiveError(null); setConfirmArchive(true) }}
            >{archiveState.archived ? 'Restore bid' : 'Archive bid'}</button>}
            {isAdmin && <button onClick={() => setConfirmDelete(true)} className="index-secondary" style={{ color: '#ef4444' }}>
              Delete Bid
            </button>}
          </div>
          {archiveState.archived && <p className="mt-2 text-sm">Archived. Restore this bid to return it to your regular bid list.</p>}
          {archiveError && <p role="alert" className="mt-2 text-sm">{archiveError}</p>}
        </div>
      )}
      {canEdit && (dirty || busy || saved) && <div className="save-bar">
        <span role="status">{busy ? 'Saving…' : dirty ? 'You have unsaved changes' : 'Changes saved'}</span>
        {dirty && <button className="index-secondary" disabled={busy} onClick={() => void discard()}>Discard</button>}
        {dirty && <button className="index-primary" disabled={busy} onClick={() => void save()}>Save changes</button>}
      </div>}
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
          message={`Copy "${bid.name}" into a new bid? You get the same rooms, line items, finishes, and hardware picks under a new job number, starting at Received. Revisions, plans, receipts, time, and change orders stay with the original.`}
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

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">{label}</span>
      {children}
    </label>
  )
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
