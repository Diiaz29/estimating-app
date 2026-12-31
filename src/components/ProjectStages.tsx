import { useEffect, useRef, useState, type CSSProperties, type PointerEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { hasUnsavedEdits, savesSettled } from '../lib/autosave'
import { notifyProjectChanged } from '../lib/projectEvents'
import { PROJECT_STAGES, stageMove, type StageMove } from '../lib/projectProgress'
import { checkedWrite } from '../lib/saveQueue'
import { supabase } from '../lib/supabase'
import type { Bid } from '../lib/types'
import type { ProjectSummary } from '../lib/useProjectSummary'
import ConfirmDialog from './ConfirmDialog'
import { useProjectNavigation } from './ProjectNavigation'
import UiIcon from './UiIcon'

const LAST = PROJECT_STAGES.length - 1
/** Half the dot: it sits just inside the start of its stage. */
const DOT = 7

type Asked = Exclude<StageMove, { kind: 'win' | 'blocked' }>

function question(bid: Bid, move: Asked, target: number) {
  if (move.kind === 'complete') return { title: 'Mark this job complete?', message: `${bid.name} will move from Active to Completed. You can reopen it later.`, confirmLabel: 'Mark complete' }
  if (move.kind === 'reopen') return { title: 'Reopen this job?', message: `${bid.name} will move from Completed back to Active.`, confirmLabel: 'Reopen job' }
  const alert = 'Your team’s phone alerts will mention the change.'
  if (bid.status === 'won') return { title: 'Move this job back to a bid?', message: `${bid.name} will leave your Jobs list and change to ${PROJECT_STAGES[target]}. You can mark it won again later. ${alert}`, confirmLabel: 'Change status' }
  if (move.status === 'sent') return { title: 'Mark this bid as sent?', message: `${bid.name} will change to Sent, with today as the sent date. ${alert}`, confirmLabel: 'Mark as sent' }
  return { title: `Move this bid to ${PROJECT_STAGES[target]}?`, message: `${bid.name} will change from ${bid.status === 'lost' ? 'Lost' : bid.status === 'sent' ? 'Sent' : PROJECT_STAGES[bid.status === 'working' ? 1 : 0]} to ${PROJECT_STAGES[target]}. ${alert}`, confirmLabel: 'Change status' }
}

/** How far along a bid or job is. Anyone who can change its status can drag the
 * dot, or click a stage, and is asked before anything is saved. */
export default function ProjectStages({ summary, onMoved }: { summary: ProjectSummary; onMoved: () => void }) {
  const { bid, stage, review, archived = false } = summary
  const { canManageBids } = useAuth()
  const { setProjectStatus } = useProjectNavigation()
  const navigate = useNavigate()
  const bar = useRef<HTMLDivElement>(null)
  const [drag, setDrag] = useState<number | null>(null)
  const [dropped, setDropped] = useState<{ target: number; move: Asked; step: 'ask' | 'saving' | 'saved' } | null>(null)
  const [note, setNote] = useState<{ text: string; proposal?: boolean; failed?: boolean } | null>(null)
  // Without the review there is no telling where a move would land.
  const canMove = canManageBids && review !== undefined
  const lost = bid.status === 'lost'

  // Hold the dot where it was dropped until the saved project comes back.
  useEffect(() => { setDropped(current => current?.step === 'saved' ? null : current) }, [summary])
  useEffect(() => { setDrag(null); setDropped(null); setNote(null) }, [bid.id])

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

  async function save() {
    if (dropped?.step !== 'ask') return
    const { move } = dropped
    setDropped({ ...dropped, step: 'saving' })
    try {
      // The open page is about to reload, so its own edits have to be in first.
      await savesSettled()
      if (hasUnsavedEdits()) throw new Error('Finish or fix the unsaved changes on this page first.')
      const now = new Date().toISOString()
      const fields: Partial<Bid> = move.kind === 'complete' ? { completed_at: now } : move.kind === 'reopen' ? { completed_at: null }
        : { status: move.status, ...(move.status === 'sent' ? { sent_at: now } : {}) }
      await checkedWrite(supabase!.from('bids').update(fields).eq('id', bid.id).select('id').single())
      if (fields.status) setProjectStatus(bid.id, fields.status)
      setDropped(current => current && { ...current, step: 'saved' })
      notifyProjectChanged()
      onMoved()
    } catch (e) {
      setDropped(null)
      setNote({ failed: true, text: `The status was not changed. ${e instanceof Error ? e.message : 'Please try again.'}` })
    }
  }

  function follow(e: PointerEvent) {
    const box = bar.current!.getBoundingClientRect()
    setDrag(Math.min(LAST, Math.max(0, (e.clientX - box.left - DOT) / (box.width / PROJECT_STAGES.length))))
  }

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
        onPointerDown={e => { if (dropped || e.button !== 0) return; e.preventDefault(); e.currentTarget.setPointerCapture(e.pointerId); setNote(null); setDrag(stage) }}
        onPointerMove={e => { if (drag !== null) follow(e) }}
        onPointerUp={() => { if (drag === null) return; setDrag(null); propose(Math.round(drag)) }}
        onPointerCancel={() => setDrag(null)} />}
    </div>
    {note && <p className="project-stage-note" role={note.failed ? 'alert' : 'status'}>{note.text}{note.proposal && <> <Link to={`/bids/${bid.id}/proposal`}>Open the proposal</Link></>}</p>}
    {dropped?.step === 'ask' && <ConfirmDialog {...question(bid, dropped.move, dropped.target)} onConfirm={() => void save()} onCancel={() => setDropped(null)} />}
  </>
}
