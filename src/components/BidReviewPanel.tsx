import { useState, type ReactNode } from 'react'
import Modal from './Modal'
import { Link } from 'react-router-dom'
import type { BidReview, BidReviewNote, ReviewAction, ReviewEstimator } from '../lib/bidReview'
import { canReviewAction, reviewStageLabel } from '../lib/bidReview'

export default function BidReviewPanel({ bidId, review, history = [], assignedEstimatorId, estimators = [], admin, editor, busy, blocked, stuck = blocked, error, available, onAction, onRetry, missingPrices = 0, children }: {
  missingPrices?: number
  /** the page's own steps after the review; replaces the link to the proposal */
  children?: ReactNode
  bidId: string; review: BidReview | null; admin: boolean; editor: boolean; busy: boolean; blocked: boolean
  /** Edits failed to save. A save that is only under way says so elsewhere, so the page doesn't jump on every edit. */
  stuck?: boolean
  history?: BidReviewNote[]
  assignedEstimatorId?: string | null; estimators?: ReviewEstimator[]
  error: string | null; available: boolean; onAction: (action: ReviewAction, note?: string, estimatorId?: string) => Promise<void>; onRetry: () => void
}) {
  const standaloneNote = review?.note && !history.some(entry => entry.review_version === review.version) ? review.note : null
  const noteCount = history.length + (standaloneNote ? 1 : 0)
  const [returning, setReturning] = useState(false)
  const [confirmSubmit, setConfirmSubmit] = useState(false)
  const [note, setNote] = useState('')
  const [recipient, setRecipient] = useState('')
  async function run(action: ReviewAction) {
    if (action === 'return' && !recipient) return
    try { await onAction(action, action === 'return' ? note.trim() : undefined, action === 'return' ? recipient : undefined); setReturning(false); setNote('') } catch { /* parent shows the server error */ }
  }
  return <section className="bid-review-panel print:hidden" aria-label="Bid review">
    <div className="review-panel-summary"><strong>{review ? reviewStageLabel[review.stage] : 'Not submitted for review yet'}</strong>{review && <p>{review?.stage === 'ready' ? 'An internal review copy is waiting for an admin to review.' : review?.stage === 'approved' ? 'Review is complete. An admin must sign the approved proposal.' : review?.stage === 'signed' ? 'The approved revision has been signed.' : admin && review?.stage === 'changes_requested' ? 'Review the submitted estimate and send feedback below.' : 'Save your work, then submit for internal review. This does not create a client revision.'}</p>}{review?.revision_id && <Link to={`/bids/${bidId}/revisions/${review.revision_id}`} className="review-revision-link">View submitted estimate</Link>}</div>
    <div className="review-panel-actions">
      {canReviewAction('submit', review?.stage ?? null, admin, editor) && <>
        <button className="index-primary" disabled={!available || busy || blocked} onClick={() => missingPrices ? setConfirmSubmit(true) : void run('submit')}>{busy ? 'Submitting…' : review ? 'Resubmit for review' : 'Submit for review'}</button>
        {confirmSubmit && <Modal title="Submit with missing pricing?" onClose={() => setConfirmSubmit(false)}
          description={`${missingPrices} pricing ${missingPrices === 1 ? 'issue remains' : 'issues remain'}. Missing amounts can make this estimate too low. Check the pricing warnings or continue with an incomplete estimate for internal review.`}>
          <div className="app-modal-actions">
            <button type="button" data-modal-autofocus className="index-secondary" onClick={() => setConfirmSubmit(false)}>Cancel</button>
            <button type="button" className="index-primary" disabled={!available || busy || blocked} onClick={() => { setConfirmSubmit(false); void run('submit') }}>{review ? 'Resubmit anyway' : 'Submit anyway'}</button>
          </div>
        </Modal>}
      </>}
      {canReviewAction('approve', review?.stage ?? null, admin, editor) && <button className="index-primary" disabled={busy || blocked} onClick={() => void run('approve')}>Approve for signature</button>}
      {children === undefined && admin && review?.stage === 'approved' && <Link className="index-primary" to={`/bids/${bidId}/proposal`}>Open proposal to sign</Link>}
      {canReviewAction('return', review?.stage ?? null, admin, editor) && <button className="index-secondary" disabled={busy || blocked} onClick={() => { if (!returning) setRecipient(estimators.some(p => p.id === assignedEstimatorId) ? (assignedEstimatorId ?? '') : ''); setReturning(!returning) }}>Return for changes</button>}
      {children}
    </div>
    {noteCount > 0 && <details key={bidId} className="review-note-history">
      <summary>Review notes <span className="review-count">{noteCount}</span></summary>
      {standaloneNote && <p className="review-history-note quoted">{standaloneNote}</p>}
      <p>Check these earlier requests against the current submission.</p>
      <ol>{history.map(entry => <li key={entry.review_version}>
        <div className="review-note-meta"><strong>{entry.revision_number !== null ? `Returned R${entry.revision_number}` : 'Internal review — changes requested'}</strong><span>{entry.reviewer_name} · <time dateTime={entry.reviewed_at}>{new Date(entry.reviewed_at).toLocaleString(undefined, { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' })}</time></span>{entry.revision_id && <Link className="review-revision-link" to={`/bids/${bidId}/revisions/${entry.revision_id}`}>View reviewed estimate</Link>}</div>
        <p className="review-history-note quoted">{entry.note}</p>
      </li>)}</ol>
    </details>}
    {admin && review?.stage === 'changes_requested' && <p role="status">You can send review notes without resubmitting. A new submission is required before approval or signing.</p>}
    {returning && <form className="review-return-form" onSubmit={e => { e.preventDefault(); void run('return') }}>
      <div className="review-recipient-field"><label>Assigned estimator<select required className="input" value={recipient} onChange={e => setRecipient(e.target.value)} disabled={busy || !estimators.length}><option value="">Choose an estimator</option>{estimators.map(p => <option key={p.id} value={p.id}>{p.name}</option>)}</select></label><p className="review-recipient-help">These notes will go to this person when you send the estimate back.</p></div>
      {!estimators.length && <p role="status">No eligible estimators are available. <button type="button" className="index-secondary" onClick={onRetry} disabled={busy}>Reload estimators</button></p>}
      <label>What needs to change?<textarea required maxLength={4000} value={note} onChange={e => setNote(e.target.value)} className="input" disabled={busy} /></label><div><button className="index-primary" disabled={busy || blocked || !note.trim() || !recipient}>Send back to estimator</button><button type="button" className="index-secondary" onClick={() => setReturning(false)} disabled={busy}>Cancel</button></div></form>}
    {stuck && <p role="status">Finish saving or retry failed edits before submitting or reviewing.</p>}
    {error && <p role="alert">{error} <button className="index-secondary" onClick={onRetry} disabled={busy}>Reload review status</button></p>}
  </section>
}
