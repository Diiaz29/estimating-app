import { useState } from 'react'
import { Link } from 'react-router-dom'
import { jobBooks, suggestLinks } from '../lib/bookLinks'
import { count, openInvoices, wholeDollars } from '../lib/finances'
import { fmtMoney } from '../lib/format'
import { parseDay, toDay } from '../lib/schedule'
import { useBooks } from '../lib/useBooks'
import { useJobLinks } from '../lib/useJobLinks'
import MatchJob from './MatchJob'
import '../finances.css'

const FIRST = 5
const day = (d: string) => parseDay(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/** What QuickBooks holds for this job, on its Costs page. Admins only. Nothing shows until QuickBooks is connected. */
export default function JobBooks({ bidId, contract, receipts }: { bidId: string; contract: number | null; receipts: number }) {
  const { books, loading } = useBooks()
  const { links, bids, error, saving, match, unmatch } = useJobLinks()
  const [choosing, setChoosing] = useState(false)
  const [all, setAll] = useState(false)
  if (!books) return loading ? <section className="job-books" aria-labelledby="job-books"><h2 id="job-books">In QuickBooks</h2><p className="fin-quiet">Checking QuickBooks…</p></section> : null
  if (!links) return error ? <p className="fin-quiet" role="alert">{error}</p> : null

  const linked = links.find(l => l.bid_id === bidId)
  const job = books.jobs.find(j => j.id === linked?.quickbooks_job_id)
  const guess = books.jobs.find(j => suggestLinks(books.jobs, bids, links).get(j.id)?.id === bidId)
  const takenBy = (id: string) => { const other = links.find(l => l.quickbooks_job_id === id && l.bid_id && l.bid_id !== bidId); return other && (bids.find(b => b.id === other.bid_id)?.name ?? 'another job') }
  const picker = choosing && <MatchJob title="Match to QuickBooks" description="Choose the QuickBooks job that is this one." current={job?.id} saving={saving} error={error}
    choices={books.jobs.map(j => ({ id: j.id, name: j.name, about: j.customer, taken: takenBy(j.id) })).sort((a, b) => a.name.localeCompare(b.name))}
    onPick={id => void match(id, bidId).then(ok => ok && setChoosing(false))} noneLabel="Remove the match" onNone={job && (() => void unmatch(job.id).then(ok => ok && setChoosing(false)))} onClose={() => setChoosing(false)} />

  if (!job) return <section className="job-books" aria-labelledby="job-books">
    <div className="job-books-head"><div><h2 id="job-books">In QuickBooks</h2>
      <p className="fin-quiet">{guess ? <>This looks like <b>{guess.name}</b> for {guess.customer}. Is it the same job?</> : 'This job isn’t matched to one in QuickBooks yet.'}</p></div>
      <div className="fin-match-do"><button type="button" className="index-secondary" disabled={saving} onClick={() => setChoosing(true)}>{guess ? 'Choose another' : 'Choose the job'}</button>
        {guess && <button type="button" className="index-primary" disabled={saving} onClick={() => void match(guess.id, bidId)}>Yes, match</button>}</div></div>
    {error && !choosing && <p className="fin-quiet" role="alert">{error}</p>}
    {picker}
  </section>

  const b = jobBooks(books, job)
  const left = contract == null ? null : contract - b.invoiced
  const next = openInvoices(books, toDay(new Date())).find(i => i.job === job.name)
  const due = next && (next.days < 0 ? `${count(-next.days, 'day')} late` : next.days === 0 ? 'due today' : `due ${day(next.due)}`)
  const shown = all ? b.costs : b.costs.slice(0, FIRST)
  return <section className="job-books" aria-labelledby="job-books">
    <div className="job-books-head"><div><h2 id="job-books">In QuickBooks</h2><p className="fin-quiet">Matched to <b>{job.name}</b> <button type="button" className="records-quiet" onClick={() => setChoosing(true)}>Change</button></p></div></div>
    <dl>
      <div><dt>Invoiced</dt><dd><strong>{wholeDollars(b.invoiced)}</strong>{left == null ? 'So far' : left > .5 ? `${wholeDollars(left)} of the contract left` : left < -.5 ? `${wholeDollars(-left)} over the contract` : 'The whole contract'}</dd></div>
      <div><dt>Paid</dt><dd><strong>{wholeDollars(b.paid)}</strong>{b.owed > 0 ? `${wholeDollars(b.owed)} owed${due ? `, ${due}` : ''}` : b.invoiced ? 'Paid in full' : 'Nothing to pay yet'}</dd></div>
      <div><dt>Costs on this job</dt><dd><strong>{wholeDollars(b.cost)}</strong>{wholeDollars(receipts)} in receipts here</dd></div>
    </dl>
    {shown.length > 0 && <table><thead><tr><th scope="col">Paid to</th><th scope="col">For</th><th scope="col">Amount</th></tr></thead>
      <tbody>{shown.map(c => <tr key={c.id}><td><b>{c.vendor || 'No vendor name'}</b><small>{day(c.date)}</small></td><td>{c.note || c.account}</td><td>{fmtMoney(c.amount)}</td></tr>)}</tbody></table>}
    {b.costs.length > FIRST && <button type="button" className="index-secondary" onClick={() => setAll(!all)}>{all ? `Show the newest ${FIRST}` : `Show all ${b.costs.length} costs`}</button>}
    {b.untagged.length > 0 && <p className="fin-note">{count(b.untagged.length, 'charge')} for {fmtMoney(b.untaggedAmount)} {b.untagged.length === 1 ? 'mentions' : 'mention'} this job but {b.untagged.length === 1 ? 'isn’t' : 'aren’t'} on it in QuickBooks, so {b.untagged.length === 1 ? 'it isn’t' : 'they aren’t'} counted here. <Link to="/finances?view=charges&group=named">See {b.untagged.length === 1 ? 'it' : 'them'}</Link></p>}
    <p className="fin-quiet">These costs are kept apart from the receipts added in SpotOn, so nothing is counted twice.</p>
    {picker}
  </section>
}
