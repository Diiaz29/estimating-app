import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { parseDay, toDay } from '../lib/schedule'
import { useReviewNotifications } from '../lib/reviewNotificationsContext'
import { fmtDueDate, fmtFollowUp, followUpAt } from '../lib/format'
import { followUpHistory, wasSent, activityLabel, followUpKinds, followUpSummary, reminderLabel, type FollowUp, type FollowUpKind } from '../lib/proposalFollowUps'
import { recordFollowUp, useProposalFollowUps } from '../lib/useProposalFollowUps'
import type { Bid } from '../lib/types'
import Modal from './Modal'
import UiIcon from './UiIcon'
import '../follow-ups.css'

type Mode = 'log' | 'schedule' | 'sent'
type Revision = { id: string; number: number; signedAt: string | null }
type Result = Awaited<ReturnType<typeof recordFollowUp>>

export function FollowUpDialog({ bid, mode, revision, next, onSaved, onClose }: {
  bid: Bid; mode: Mode; revision?: Revision; next: Date | null
  onSaved: (result: Result) => void; onClose: () => void
}) {
  const [kind, setKind] = useState<FollowUpKind>(mode === 'log' ? 'call' : mode)
  const [note, setNote] = useState('')
  const [date, setDate] = useState(mode !== 'log' && next ? toDay(next) : '')
  const [id] = useState(() => crypto.randomUUID())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const sent = kind === 'sent'
  const conversation = !sent && kind !== 'schedule'
  const title = sent ? 'Mark R' + revision?.number + ' as sent' : mode === 'schedule' ? 'Schedule next follow-up' : 'Log follow-up'
  const close = () => { if (!busy) onClose() }
  async function save() {
    if (busy || (conversation && !note.trim())) return
    setBusy(true)
    setError('')
    try {
      const result = await recordFollowUp(bid, { id, kind, note: conversation ? note : '', next: date, revisionId: revision?.id })
      onSaved(result)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save the follow-up. Please try again.')
      setBusy(false)
    }
  }
  return <Modal title={title} onClose={close} className="follow-up-dialog print:hidden">
    <form onSubmit={event => { event.preventDefault(); void save() }}>
      <div className="follow-up-form">
        <strong><span className="code-text">{bid.job_number}</span> · {bid.name}</strong>
        {sent && <p>Record that you sent this signed proposal. This starts a new follow-up period and does not send an email.</p>}
        {mode === 'log' && <label>Activity
          <select className="input" disabled={busy} value={kind} onChange={e => setKind(e.target.value as FollowUpKind)}>
            {(['call', 'email', 'note', 'schedule'] as const).map(k => <option value={k} key={k}>{followUpKinds[k]}</option>)}
          </select>
        </label>}
        {conversation && <label>Notes
          <textarea className="input" required maxLength={2000} rows={3} data-modal-autofocus
            placeholder="Who did you speak with? What’s next?" value={note} disabled={busy} onChange={e => setNote(e.target.value)} />
        </label>}
        <label>Next follow-up{conversation && <span> (optional)</span>}
          <input className="input" type="date" data-modal-autofocus={!conversation || undefined} required={!conversation}
            value={date} disabled={busy} onChange={e => setDate(e.target.value)} />
        </label>
        {conversation && !date && next && <small>Leave blank to keep {fmtFollowUp(next)}.</small>}
        {error && <p role="alert">{error}</p>}
      </div>
      <div className="app-modal-actions">
        <button type="button" className="index-secondary" disabled={busy} onClick={close}>Cancel</button>
        <button type="submit" className="index-primary" disabled={busy || (conversation ? !note.trim() : !date)}>
          {busy ? 'Saving…' : sent ? 'Mark as sent' : conversation ? 'Save follow-up' : 'Save date'}
        </button>
      </div>
    </form>
  </Modal>
}

export function HistoryError({ retry }: { retry: () => void }) {
  return <p role="alert" className="follow-up-error">Could not load follow-ups. <button type="button" className="index-secondary" onClick={retry}>Retry</button></p>
}

export function Reminder({ next }: { next: Date | null }) {
  const { due, text } = reminderLabel(next)
  return <span className={'follow-up-reminder' + (due ? ' is-due' : '')}><UiIcon name={due ? 'phone' : 'calendar'} /> {text}</span>
}

export function LastContact({ last }: { last?: FollowUp }) {
  if (!last?.note) return null
  return <p className="follow-up-last"><span>{fmtFollowUp(new Date(last.created_at))} · {activityLabel(last)}</span> {last.note}</p>
}

export function BidFollowUps({ bid, defaultDays, archived, blocked }: {
  bid: Bid; defaultDays: number; archived: boolean; blocked: boolean
}) {
  const feed = useProposalFollowUps([bid.id])
  const [mode, setMode] = useState<Mode | null>(null)
  const entries = feed.history.get(bid.id) ?? []
  const { next, last, sent } = followUpSummary(bid, entries, defaultDays)
  const active = bid.status === 'sent' && !archived
  useEffect(() => {
    if (window.location.hash === '#follow-ups' && !feed.loading) {
      document.getElementById('follow-ups')?.scrollIntoView({ block: 'center' })
    }
  }, [feed.loading, bid.id])
  if (feed.error) return <HistoryError retry={feed.retry} />
  if (feed.loading || (!active && !entries.length && !bid.sent_at)) return null
  const timeline = followUpHistory(bid, entries)
  return <section className="bid-follow-ups print:hidden" id="follow-ups" aria-label="Proposal follow-ups">
    {active && <>
      <div className="follow-up-head">
        <div><h2>Proposal follow-up</h2><Reminder next={next} /></div>
        <div className="follow-up-actions">
          <button type="button" className="index-secondary" disabled={blocked} onClick={() => setMode('schedule')}>Schedule next follow-up</button>
          <button type="button" className="index-primary" disabled={blocked} onClick={() => setMode('log')}>Log follow-up</button>
        </div>
      </div>
      {blocked && <p className="text-sm">Available once your changes above are saved.</p>}
      <LastContact last={last} />
    </>}
    {timeline.length > 0 && <details>
      <summary>Follow-up history{active && sent && <span> · R{sent.revision_number} sent {fmtFollowUp(new Date(sent.created_at))}</span>}</summary>
      <ol>
        {timeline.map(e => <li key={e.id}>
          <time dateTime={e.created_at}>{fmtDueDate(e.created_at)}</time>
          <div><strong>{activityLabel(e)}</strong>{e.note && <p>{e.note}</p>}
            {e.next_on && <small>Next follow-up · {parseDay(e.next_on).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })}</small>}
          </div>
        </li>)}
      </ol>
    </details>}
    {mode && <FollowUpDialog bid={bid} mode={mode} next={next} onClose={() => setMode(null)}
      onSaved={({ entry }) => { feed.add(entry); setMode(null) }} />}
  </section>
}

export function MarkProposalSent({ bid, revision, defaultDays, onSent, primary = true }: {
  bid: Bid; revision: Revision; defaultDays: number; onSent: (sentAt: string) => void; primary?: boolean
}) {
  const feed = useProposalFollowUps([bid.id])
  const { archivedIds } = useReviewNotifications()
  const { sent, next } = followUpSummary(bid, feed.history.get(bid.id) ?? [], defaultDays)
  if (feed.error) return <HistoryError retry={feed.retry} />
  if (feed.loading) return null
  if (wasSent(bid, revision, sent)) {
    return <Link className="index-secondary" to={'/bids/' + bid.id + '#follow-ups'}>
      <UiIcon name="check" /> Sent{next && ' · Follow up ' + fmtFollowUp(next)}
    </Link>
  }
  // Archiving keeps the signed revision. Only offer sending once we know the bid is active.
  if (!archivedIds || archivedIds.has(bid.id)) return null
  return <SendAction bid={bid} revision={revision} defaultDays={defaultDays} primary={primary}
    onSaved={({ entry, sent_at }) => { feed.add(entry); onSent(sent_at!) }} />
}

function SendAction({ bid, revision, defaultDays, primary, onSaved }: {
  bid: Bid; revision: Revision; defaultDays: number; primary: boolean; onSaved: (result: Result) => void
}) {
  const [proposedDate, setProposedDate] = useState<Date | null>(null)
  return <>
    <button className={primary ? 'index-primary' : 'index-secondary'} type="button" onClick={() => {
      setProposedDate(followUpAt({ ...bid, status: 'sent', sent_at: new Date().toISOString() }, defaultDays))
    }}>Mark as sent</button>
    {proposedDate && <FollowUpDialog bid={bid} revision={revision} mode="sent"
      next={proposedDate} onClose={() => setProposedDate(null)}
      onSaved={result => { onSaved(result); setProposedDate(null) }} />}
  </>
}
