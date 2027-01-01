import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { hasUnsavedEdits, savesSettled } from '../lib/autosave'
import { notifyProjectChanged } from '../lib/projectEvents'
import { PROJECT_STAGES, stageMove, type StageMove } from '../lib/projectProgress'
import { checkedWrite } from '../lib/saveQueue'
import { supabase } from '../lib/supabase'
import type { Bid } from '../lib/types'
import type { ProjectSummary } from '../lib/useProjectSummary'
import ConfirmDialog from './ConfirmDialog'
import Modal from './Modal'
import { useProjectNavigation } from './ProjectNavigation'
import UiIcon from './UiIcon'

const LAST = PROJECT_STAGES.length - 1

const ANSWER = '#customer-answer'

type Asked = Exclude<StageMove, { kind: 'win' | 'blocked' }>

function question(bid: Bid, move: Asked, target: number) {
  if (move.kind === 'complete') return { title: 'Mark this job complete?', message: `${bid.name} will move from Active to Completed. You can reopen it later.`, confirmLabel: 'Mark complete' }
  if (move.kind === 'reopen') return { title: 'Reopen this job?', message: `${bid.name} will move from Completed back to Active.`, confirmLabel: 'Reopen job' }
  const alert = 'Your team’s phone alerts will mention the change.'
  if (bid.status === 'won') return { title: 'Move this job back to a bid?', message: `${bid.name} will leave your Jobs list and change to ${PROJECT_STAGES[target]}. You can mark it won again later. ${alert}`, confirmLabel: 'Change status' }
  if (move.status === 'sent') return { title: 'Mark this bid as sent?', message: `${bid.name} will change to Sent, with today as the sent date. ${alert}`, confirmLabel: 'Mark as sent' }
  return { title: `Move this bid to ${PROJECT_STAGES[target]}?`, message: `${bid.name} will change from ${bid.status === 'lost' ? 'Lost' : bid.status === 'sent' ? 'Sent' : PROJECT_STAGES[bid.status === 'working' ? 1 : 0]} to ${PROJECT_STAGES[target]}. ${alert}`, confirmLabel: 'Change status' }
}

/** How far along a bid or job is, and the one place to change it. Anyone who can
 * change its status can drag the dot or click a stage, and is asked before
 * anything is saved. Lost is not a stage, so its button sits by the
 * status at the top of the heading (`lostSlot`). */
export default function ProjectStages({ summary, onMoved, lostSlot }: { summary: ProjectSummary; onMoved: () => void; lostSlot: HTMLElement | null }) {
  const { bid, stage, review, archived = false } = summary
  const { canManageBids } = useAuth()
  const { setProjectStatus } = useProjectNavigation()
  const navigate = useNavigate()
  const { hash, pathname } = useLocation()
  const bar = useRef<HTMLDivElement>(null)
  const grabbedAt = useRef(0)
  const [losing, setLosing] = useState(false)
  const [answering, setAnswering] = useState(false)
  const [reason, setReason] = useState('')
  const [reopening, setReopening] = useState(false)
  const [saving, setSaving] = useState(false)
  const [drag, setDrag] = useState<number | null>(null)
  const [dropped, setDropped] = useState<{ target: number; move: Asked; step: 'ask' | 'saving' | 'saved' } | null>(null)
  const [note, setNote] = useState<{ text: string; proposal?: boolean; failed?: boolean } | null>(null)
  const canMove = canManageBids
  const lost = bid.status === 'lost'

  // Hold the dot where it was dropped until the saved project comes back.
  useEffect(() => { setDropped(current => current?.step === 'saved' ? null : current) }, [summary])
  useEffect(() => { setDrag(null); setDropped(null); setNote(null); setLosing(false); setAnswering(false) }, [bid.id])

  // "Record the answer" leads here from Today and from the heading's own button.
  useEffect(() => {
    if (hash !== ANSWER) return
    navigate(pathname, { replace: true })
    if (canMove && bid.status === 'sent') setAnswering(true)
  }, [hash, pathname, navigate, canMove, bid.status])

  const at = drag ?? dropped?.target ?? stage
  const shown = Math.round(at)
  const moving = shown !== stage

  function propose(target: number) {
    if (dropped) return
    setNote(null)
    const move = stageMove(bid, review ?? null, archived, target)
    if (!move) return
    if (move.kind === 'blocked') setNote({ text: move.why, proposal: move.proposal })
    else if (move.kind === 'win') navigate(`/bids/${bid.id}`, { state: { markWon: true } })
    else setDropped({ target, move, step: 'ask' })
  }

  /** Save a change to the bid, then reload the open page around it. */
  async function write(fields: Partial<Bid>) {
    setNote(null)
    setSaving(true)
    try {
      // The open page is about to reload, so its own edits have to be in first.
      await savesSettled()
      if (hasUnsavedEdits()) throw new Error('Finish or fix the unsaved changes on this page first.')
      await checkedWrite(supabase!.from('bids').update(fields).eq('id', bid.id).select('id').single())
      if (fields.status) setProjectStatus(bid.id, fields.status)
      notifyProjectChanged()
      onMoved()
      return true
    } catch (e) {
      setNote({ failed: true, text: `The status was not changed. ${e instanceof Error ? e.message : 'Please try again.'}` })
      return false
    } finally { setSaving(false) }
  }

  async function save() {
    if (dropped?.step !== 'ask') return
    const { move } = dropped
    setDropped({ ...dropped, step: 'saving' })
    const now = new Date().toISOString()
    const saved = await write(move.kind === 'complete' ? { completed_at: now } : move.kind === 'reopen' ? { completed_at: null }
      : { status: move.status, ...(move.status === 'sent' ? { sent_at: now } : {}) })
    setDropped(current => saved && current ? { ...current, step: 'saved' } : null)
  }

  function askLost() {
    setAnswering(false)
    setNote(null)
    setReason(bid.lost_reason ?? '')
    setLosing(true)
  }

  async function saveLost() {
    if (saving) return
    await write({ status: 'lost', lost_reason: reason.trim() || null })
    setLosing(false)
  }

  // A lost bid goes back to where it was, and keeps the day it was sent.
  const reopenAs = bid.sent_at ? 'sent' : 'working'

  function follow(e: PointerEvent) {
    const stageWidth = bar.current!.getBoundingClientRect().width / PROJECT_STAGES.length
    setDrag(Math.min(LAST, Math.max(0, stage + (e.clientX - grabbedAt.current) / stageWidth)))
  }

  const stageName = lost && !moving ? 'Lost' : PROJECT_STAGES[shown]

  return <>
    <div ref={bar} className={`stage-bar ${canMove ? 'can-move' : ''} ${drag !== null ? 'is-dragging' : ''}`} style={{ '--at': at } as CSSProperties}>
    <ol className="project-stages" aria-label="Progress">
      {PROJECT_STAGES.map((name, i) => {
        const current = i === shown
        const label = current && lost && !moving ? 'Lost' : name
        return <li key={name} className={current ? lost && !moving ? 'is-lost' : 'is-current' : i < shown ? 'is-done' : undefined} aria-current={i === stage ? 'step' : undefined}>
          <span>{i < shown && <span className="sr-only">Done: </span>}{label}{i < shown && <UiIcon name="check" />}</span>
          {canMove && i !== stage && <button type="button" className="stage-pick" aria-label={`Move to ${name}`} disabled={!!dropped} onClick={() => propose(i)} />}
        </li>
      })}
    </ol>
      {canMove && <span className={`stage-dot ${lost && !moving ? 'is-lost-dot' : ''}`} aria-hidden="true" title="Drag to change the status"
        onPointerDown={e => { if (dropped || e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setNote(null); grabbedAt.current = e.clientX; setDrag(stage) }}
        onPointerMove={e => { if (drag !== null) follow(e) }}
        onPointerUp={() => { if (drag === null) return; setDrag(null); propose(Math.round(drag)) }}
        onPointerCancel={() => setDrag(null)} />}
    </div>
    {lostSlot && canMove && bid.status !== 'won' && createPortal(
      <button type="button" className="index-secondary" disabled={!!dropped || saving} onClick={() => lost ? setReopening(true) : askLost()}>{lost ? 'Reopen' : 'Mark lost'}</button>, lostSlot)}
    <p className="project-stage-count" aria-hidden="true">{lost && !moving ? 'Lost' : `Step ${shown + 1} of ${PROJECT_STAGES.length}: ${stageName}`}</p>
    {note && <p className="project-stage-note" role={note.failed ? 'alert' : 'status'}>{note.text}{note.proposal && <> <Link to={`/bids/${bid.id}/proposal`}>Open the proposal</Link></>}</p>}
    {dropped?.step === 'ask' && <ConfirmDialog {...question(bid, dropped.move, dropped.target)} onConfirm={() => void save()} onCancel={() => setDropped(null)} />}
    {reopening && <ConfirmDialog title="Reopen this bid?" confirmLabel="Reopen bid" onCancel={() => setReopening(false)}
      message={`${bid.name} will change from Lost to ${reopenAs === 'sent' ? 'Sent, and keep the date it was sent' : 'Pricing'}. Your team’s phone alerts will mention the change.`}
      onConfirm={() => { setReopening(false); void write({ status: reopenAs }) }} />}
    {answering && <Modal title="What did the customer decide?" className="confirm-modal" onClose={() => setAnswering(false)} description={bid.name}>
      <div className="app-modal-actions">
        <button type="button" className="index-secondary" onClick={() => setAnswering(false)}>Still waiting</button>
        <button type="button" className="index-secondary" onClick={askLost}>We lost it</button>
        <button type="button" className="index-primary" data-modal-autofocus onClick={() => { setAnswering(false); propose(4) }}>We won it</button>
      </div>
    </Modal>}
    {losing && <Modal title="Mark this bid as lost?" className="confirm-modal" onClose={() => { if (!saving) setLosing(false) }}
      description={`${bid.name} will change to Lost. Your team’s phone alerts will mention the change.`}>
      <form onSubmit={e => { e.preventDefault(); void saveLost() }}>
        <label className="stage-lost-reason">Why did we lose it? (optional)
          <input className="input" value={reason} onChange={e => setReason(e.target.value)} placeholder="Price, schedule, another shop" data-modal-autofocus />
        </label>
        <div className="app-modal-actions">
          <button type="button" className="index-secondary" disabled={saving} onClick={() => setLosing(false)}>Cancel</button>
          <button type="submit" className="index-primary" disabled={saving}>{saving ? 'Saving…' : 'Mark as lost'}</button>
        </div>
      </form>
    </Modal>}
  </>
}
