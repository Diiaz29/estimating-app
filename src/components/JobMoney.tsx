import { useState } from 'react'
import { Link } from 'react-router-dom'
import RollingMoney from './RollingMoney'
import { jobBooks, suggestLinks } from '../lib/bookLinks'
import type { ContractRow } from '../lib/contractBreakdown'
import { count, openInvoices, wholeDollars } from '../lib/finances'
import { fmtMoney } from '../lib/format'
import { parseDay, toDay } from '../lib/schedule'
import { useBooks } from '../lib/useBooks'
import { useJobLinks } from '../lib/useJobLinks'
import ContractBreakdown from './ContractBreakdown'
import MatchJob from './MatchJob'
import '../finances.css'
import '../job-costs.css'

const day = (d: string) => parseDay(d).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const percent = (share: number | null) => share == null ? null : `${Math.round(share * 100)}%`

/** This job in QuickBooks. Admins only; empty until QuickBooks is connected. */
export function useJobBooks(bidId: string | undefined, enabled: boolean) {
  const { books, loading } = useBooks(enabled)
  const links = useJobLinks(enabled)
  const job = books?.jobs.find(j => j.id === links.links?.find(l => l.bid_id === bidId)?.quickbooks_job_id)
  const guess = books && links.links && !job ? books.jobs.find(j => suggestLinks(books.jobs, links.bids, links.links!).get(j.id)?.id === bidId) : undefined
  return { ...links, books, job, guess, loading: enabled && (loading || (!!books && !links.links && !links.error)), money: books && job ? jobBooks(books, job) : null }
}
export type JobBooks = ReturnType<typeof useJobBooks>

interface Side { cost: number; profit: number | null; margin: number | null }
/** The whole job in one line: what it is worth, what has been paid, what it has cost and what is left. */
export default function JobMoney({ bidId, contract, loading, note, estimated, soFar, rows, facts, qb }: {
  bidId: string; contract: number | null; loading: boolean
  /** Said only when the contract is a stand-in for one that isn't recorded. */
  note?: string
  estimated: Side; soFar: Side | null; rows: ContractRow[]; facts: string; qb: JobBooks
}) {
  const [choosing, setChoosing] = useState(false)
  const { books, job, guess, money, links, bids, saving, error, match, unmatch } = qb
  const left = money && contract != null ? contract - money.invoiced : null
  const next = books && job && openInvoices(books, toDay(new Date())).find(i => i.job === job.name)
  const due = next && (next.days < 0 ? `${count(-next.days, 'day')} late` : next.days === 0 ? 'due today' : `due ${day(next.due)}`)
  const takenBy = (id: string) => { const other = links?.find(l => l.quickbooks_job_id === id && l.bid_id && l.bid_id !== bidId); return other && (bids.find(b => b.id === other.bid_id)?.name ?? 'another job') }
  const figure = (label: string, amount: string, about: string) => <div><dt>{label}</dt><dd><strong><RollingMoney>{amount}</RollingMoney></strong>{about}</dd></div>

  return <section className="job-card job-money" aria-label="Money on this job">
    <dl>
      {figure('Contract', loading ? '…' : contract == null ? 'Not known' : wholeDollars(contract), !money ? 'Before tax' : left == null ? `${wholeDollars(money.invoiced)} invoiced`
        : left > .5 ? `${wholeDollars(left)} left to invoice` : left < -.5 ? `Invoiced ${wholeDollars(-left)} over` : 'All invoiced')}
      {(money || qb.loading) && figure('Paid', money ? wholeDollars(money.paid) : '…', !money ? 'Checking QuickBooks' : money.owed > 0 ? `${wholeDollars(money.owed)} owed${due ? `, ${due}` : ''}` : money.invoiced ? 'Nothing owed' : 'Nothing invoiced yet')}
      {soFar ? figure('Spent so far', wholeDollars(soFar.cost), `${wholeDollars(estimated.cost)} estimated`) : figure('Estimated cost', wholeDollars(estimated.cost), 'Nothing spent yet')}
      {soFar ? figure('Profit so far', soFar.profit == null ? 'Not known' : wholeDollars(soFar.profit), soFar.margin == null ? 'No contract amount yet' : `${percent(soFar.margin)} margin, ${percent(estimated.margin)} estimated`)
        : figure('Estimated profit', estimated.profit == null ? 'Not known' : wholeDollars(estimated.profit), estimated.margin == null ? 'No contract amount yet' : `${percent(estimated.margin)} margin`)}
    </dl>
    {note && <p className="job-quiet">{note} <Link to={`/bids/${bidId}#awarded-contract`}>Review awarded contract</Link></p>}
    {books && links && !job && <div className="job-match"><p>{guess ? <>In QuickBooks this looks like <b>{guess.name}</b> for {guess.customer}. Same job?</> : 'Match this job to QuickBooks to see what has been invoiced and paid.'}</p>
      <div className="fin-match-do"><button type="button" className="index-secondary" disabled={saving} onClick={() => setChoosing(true)}>{guess ? 'Choose another' : 'Choose the job'}</button>
        {guess && <button type="button" className="index-primary" disabled={saving} onClick={() => void match(guess.id, bidId)}>Yes, match</button>}</div></div>}
    {error && !choosing && <p className="job-quiet" role="alert">{error}</p>}
    <div className="job-money-foot">
      {rows.length > 0 && <details><summary>What makes up the contract</summary><ContractBreakdown rows={rows} facts={facts} /></details>}
      {job && <p className="job-quiet">Matched to <b>{job.name}</b> in QuickBooks <button type="button" className="records-quiet" onClick={() => setChoosing(true)}>Change</button></p>}
    </div>
    {choosing && books && <MatchJob title="Match to QuickBooks" description="Choose the QuickBooks job that is this one." current={job?.id} saving={saving} error={error}
      choices={books.jobs.map(j => ({ id: j.id, name: j.name, about: j.customer, taken: takenBy(j.id) })).sort((a, b) => a.name.localeCompare(b.name))}
      onPick={id => void match(id, bidId).then(ok => ok && setChoosing(false))} noneLabel="Remove the match" onNone={job && (() => void unmatch(job.id).then(ok => ok && setChoosing(false)))} onClose={() => setChoosing(false)} />}
  </section>
}

/** What QuickBooks has as costs, held against the receipts. They are often the same purchases, so they are never added together. */
export function BookCosts({ qb, receipts }: { qb: JobBooks; receipts: number }) {
  const money = qb.money
  if (!money || (!money.cost && !money.untagged.length)) return null
  const more = money.cost - receipts, few = money.untagged.length === 1
  return <details className="job-books">
    <summary>QuickBooks has {wholeDollars(money.cost)} of costs on this job{Math.abs(more) < .5 ? ', the same as the receipts here' : `, ${wholeDollars(Math.abs(more))} ${more > 0 ? 'more' : 'less'} than the receipts here`}</summary>
    <p className="job-quiet">These may be the same purchases as the receipts, so they aren’t added to the total above.</p>
    {money.costs.length > 0 && <ul>{money.costs.map(c => <li key={c.id}><span>{day(c.date)}</span><b>{c.vendor || 'No vendor name'}</b><span>{c.note || c.account}</span><b>{fmtMoney(c.amount)}</b></li>)}</ul>}
    {money.untagged.length > 0 && <p className="job-quiet">{count(money.untagged.length, 'more charge')} for {fmtMoney(money.untaggedAmount)} {few ? 'mentions' : 'mention'} this job but {few ? 'isn’t' : 'aren’t'} on it in QuickBooks. <Link to="/finances?view=charges&group=named">See {few ? 'it' : 'them'}</Link></p>}
  </details>
}
