import { useState } from 'react'
import { jobLabel } from '../lib/bookLinks'
import type { ListedCharge } from '../lib/chargeJobs'
import { count, total, wholeDollars, type Books } from '../lib/finances'
import { allQbJobs, qbName, sendBatches, sendPlan, sendProblems, type SendGroup, type SendResult } from '../lib/sendJobs'
import { supabase } from '../lib/supabase'
import type { useJobLinks } from '../lib/useJobLinks'
import MatchJob from './MatchJob'
import Modal from './Modal'

/** The look-over before answers go to QuickBooks, and what happened after. Nothing is sent until Send is pressed. */
export default function SendJobs({ books, charges, matches, onClose }: {
  books: Books; charges: ListedCharge[]; matches: ReturnType<typeof useJobLinks>; onClose: (sent: string[]) => void
}) {
  const [matching, setMatching] = useState<SendGroup | null>(null)
  const [going, setGoing] = useState<number | null>(null)
  const [results, setResults] = useState<Record<string, SendResult> | null>(null)
  const [stopped, setStopped] = useState('')
  const links = matches.links ?? []
  const { groups, byHand } = sendPlan(charges, matches.bids, books, links)
  const ready = groups.filter(g => g.book)
  const ids = ready.flatMap(g => g.ids)
  const waiting = total(groups.filter(g => !g.book), g => g.ids.length)
  const sent = Object.entries(results ?? {}).filter(([, r]) => r === 'sent' || r === 'check').map(([id]) => id)
  const close = () => { if (going == null) onClose(sent) }

  async function send() {
    const done: Record<string, SendResult> = {}
    setStopped('')
    for (const batch of sendBatches(ids)) {
      setGoing(Object.keys(done).length)
      const { data, error } = await supabase!.functions.invoke<{ status: string; results?: Record<string, SendResult> }>('send-jobs', { body: { charge_ids: batch } })
      if (error || !data?.results) {
        setStopped(data && data.status !== 'connected' ? 'QuickBooks needs you to sign in again. Close this, refresh the page and connect it.' : 'QuickBooks didn’t answer, so sending stopped. It’s safe to send the rest again.')
        break
      }
      Object.assign(done, data.results)
    }
    setResults(done)
    setGoing(null)
  }

  if (matching) {
    const taken = new Map(links.flatMap(l => { const job = l.bid_id && matches.bids.find(b => b.id === l.bid_id); return job && job.id !== matching.job.id ? [[l.quickbooks_job_id, jobLabel(job)]] : [] }))
    return <MatchJob title={`Match ${matching.job.name}`} description="Choose the same job in QuickBooks. You only do this once for each job." current={matching.book?.id} saving={matches.saving} error={matches.error}
      choices={allQbJobs(books).sort((a, b) => qbName(a).localeCompare(qbName(b))).map(j => ({ id: j.id, name: j.name, about: j.name === j.customer ? 'Customer' : j.customer, taken: taken.get(j.id) }))}
      onPick={id => void matches.match(id, matching.job.id).then(ok => { if (ok) setMatching(null) })} onClose={() => setMatching(null)} />
  }
  if (results) {
    const problems = sendProblems(results)
    return <Modal title={sent.length ? `${count(sent.length, 'purchase')} sent to QuickBooks` : 'Nothing was sent'} onClose={close} className="send-jobs">
      <div className="send-done" role="status">
        {sent.length > 0 && <p>Each one now has its job in QuickBooks, so your bookkeeper doesn’t need to add it.</p>}
        {stopped && <p>{stopped}</p>}
        {problems.length > 0 && <ul>{problems.map(p => <li key={p}>{p}</li>)}</ul>}
      </div>
      <div className="app-modal-actions"><button type="button" className="index-primary" data-modal-autofocus onClick={close}>Done</button></div>
    </Modal>
  }
  return <Modal title="Send jobs to QuickBooks" description="This adds the job to each purchase, and any details you changed. Amounts and dates stay the same." onClose={close} className="send-jobs">
    <ul>{groups.map(g => <li key={g.job.id}>
      <div><b>{jobLabel(g.job)}</b><span>{count(g.ids.length, 'purchase')}, {wholeDollars(g.amount)}</span></div>
      <div>{g.book ? <><span>Goes on <b>{qbName(g.book)}</b></span><button type="button" className="records-quiet" disabled={going != null} aria-label={`Change the QuickBooks job for ${g.job.name}`} onClick={() => setMatching(g)}>Change</button></>
        : g.guess ? <><span>Is this <b>{qbName(g.guess)}</b> in QuickBooks?</span><p><button type="button" className="index-secondary" disabled={matches.saving || going != null} aria-label={`Yes, ${g.job.name} is ${qbName(g.guess)}`} onClick={() => void matches.match(g.guess!.id, g.job.id)}>Yes</button><button type="button" className="index-secondary" disabled={going != null} aria-label={`Pick another QuickBooks job for ${g.job.name}`} onClick={() => setMatching(g)}>Something else</button></p></>
          : <><span>Not matched to QuickBooks yet</span><p><button type="button" className="index-secondary" disabled={going != null} aria-label={`Match ${g.job.name}`} onClick={() => setMatching(g)}>Match it</button></p></>}</div>
      {g.edits.length > 0 && <ul aria-label="Details you changed">{g.edits.map(e => <li key={e}>{e}</li>)}</ul>}</li>)}</ul>
    {waiting > 0 && <p className="fin-quiet">{count(waiting, 'purchase')} will wait until you match {groups.length - ready.length === 1 ? 'the job' : 'the jobs'}.</p>}
    {byHand > 0 && <p className="fin-quiet">{count(byHand, 'journal entry').replace('entrys', 'entries')} can’t be changed from here. Download the list for your bookkeeper.</p>}
    {matches.error && <p className="fin-quiet" role="alert">{matches.error}</p>}
    <div className="app-modal-actions"><button type="button" className="index-secondary" disabled={going != null} onClick={close}>Cancel</button>
      <button type="button" className="index-primary" disabled={!ids.length || going != null || matches.saving} onClick={() => void send()}>{going != null ? ids.length > 40 ? `Sending, ${going} of ${ids.length} done` : 'Sending…' : ids.length ? `Send ${count(ids.length, 'purchase')}` : 'Send'}</button></div>
  </Modal>
}
