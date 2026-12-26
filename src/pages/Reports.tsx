import Loading from '../components/Loading'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import BuildTimes from '../components/BuildTimes'
import Profitability from '../components/Profitability'
import UiIcon from '../components/UiIcon'
import '../planning.css'
import '../records.css'
import '../reports.css'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { Bid, Customer } from '../lib/types'
import { useWonJobContracts } from '../lib/useWonJobContracts'
import { jobSummary, winRate, winningContractors } from '../lib/jobReporting'
import { fmtMoney } from '../lib/format'
import { ListEmpty } from '../components/ListBits'
import LoadError from '../components/LoadError'
import { requireLoaded, errorMessage } from '../lib/loadResults'

type SortKey = 'company' | 'total' | 'won' | 'lost' | 'rate' | 'value'
const percent = (share: number, digits = 0) => `${(share * 100).toFixed(digits)}%`

interface BidCustomerRow {
  bid_id: string
  customer_id: string
  won_through: boolean
}

export default function Reports() {
  const { isAdmin } = useAuth()
  const [search, setSearch] = useSearchParams()
  const view = search.get('view')
  if (!isAdmin) {
    return (
      <p className="records-alert">Reports show what each job earned, so only admins can open them.</p>
    )
  }
  const tabs = <nav className="index-tabs analysis-tabs print:hidden" aria-label="Reports">
    <button aria-pressed={view !== 'profitability' && view !== 'build-times'} onClick={() => setSearch({})}>Bid results</button>
    <button aria-pressed={view === 'profitability'} onClick={() => setSearch({ view: 'profitability' })}>Profitability</button>
    <button aria-pressed={view === 'build-times'} onClick={() => setSearch({ view: 'build-times' })}>Build times</button>
  </nav>
  return <>{tabs}{view === 'profitability' ? <Profitability /> : view === 'build-times' ? <BuildTimes /> : <BidResults />}</>
}

function BidResults() {
  const { isAdmin } = useAuth()
  const [bids, setBids] = useState<Bid[] | null>(null)
  const [customers, setCustomers] = useState<Customer[]>([])
  const [links, setLinks] = useState<BidCustomerRow[]>([])
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)

  useEffect(() => {
    let cancelled = false
    if (!isAdmin) return
    setError(null)
    setBids(null)
    ;(async () => {
      try {
        const [bidRes, custRes, linkRes] = await Promise.all([
          supabase!.from('bids').select('*'),
          supabase!.from('customers').select('*'),
          supabase!.from('bid_customers').select('bid_id, customer_id, won_through'),
        ])
        requireLoaded({ Bids: bidRes, Contractors: custRes, 'Contractor assignments': linkRes })
        if (cancelled) return
        setBids(bidRes.data as Bid[])
        setCustomers((custRes.data ?? []) as Customer[])
        setLinks((linkRes.data ?? []) as BidCustomerRow[])
      } catch (error) { if (!cancelled) setError(errorMessage(error)) }
    })()
    return () => { cancelled = true }
  }, [reload, isAdmin])

  const [sort, setSort] = useState<{ key: SortKey; descending: boolean }>({ key: 'value', descending: true })
  const { loading: contractLoading, error: contractError, draftError, contracts, valueFor: bidValue, valueNote, isWorkingValue, proposalRevision } = useWonJobContracts(bids, isAdmin, reload, true)

  const winners = useMemo(() => winningContractors(links), [links])
  const byGC = useMemo(() => {
    if (!bids || contractLoading) return []
    const bidById = new Map(bids.map((b) => [b.id, b]))
    const rows = customers.map((c) => {
      const myLinks = links.filter((l) => l.customer_id === c.id)
      const myBids = myLinks.map((l) => bidById.get(l.bid_id)).filter(Boolean) as Bid[]
      const won = myBids.filter(b => b.status === 'won' && winners.get(b.id) === c.id)
      const lost = myBids.filter((b) => b.status === 'lost')
      const totals = jobSummary(won, contracts, bidValue)
      return {
        customer: c,
        total: myBids.length,
        won: won.length,
        lost: lost.length,
        winRate: winRate(won.length, lost.length),
        ...totals,
      }
    })
    return rows.filter((r) => r.total > 0)
  }, [bids, customers, links, bidValue, contracts, contractLoading, winners])

  if (error || contractError)
    return <LoadError subject="report data" error={error || contractError!} retry={() => setReload(n => n + 1)} />
  if (!bids || contractLoading) return <Loading />

  const wonBids = bids
    .filter((b) => b.status === 'won')
    .sort((a, b) => (b.updated_at > a.updated_at ? 1 : -1))
  const lostBids = bids.filter((b) => b.status === 'lost')

  const totals = jobSummary(wonBids, contracts, bidValue)
  const noWinner = wonBids.filter(b => !winners.has(b.id))
  const margins = wonBids
    .map((b) => proposalRevision(b)?.margin_pct)
    .filter((m): m is number => m != null)
    .map(Number)
  const avgMargin = margins.length > 0 ? margins.reduce((s, m) => s + m, 0) / margins.length : null

  const waiting = bids.filter(b => b.status === 'sent').length
  const rate = winRate(wonBids.length, lostBids.length)

  const sortValue = (r: (typeof byGC)[number]) => sort.key === 'rate' ? r.winRate ?? -1 : sort.key === 'value' ? r.confirmedValue : r[sort.key as 'total' | 'won' | 'lost']
  const contractors = [...byGC].sort((a, b) => {
    const order = sort.key === 'company' ? a.customer.company.localeCompare(b.customer.company) : sortValue(a) - sortValue(b)
    return (sort.descending ? -order : order) || a.customer.company.localeCompare(b.customer.company)
  })
  // Numbers are most useful biggest first, names from A.
  const heading = (key: SortKey, label: string) => {
    const on = sort.key === key
    return <th scope="col" className={key === 'company' ? undefined : 'is-number'} aria-sort={on ? sort.descending ? 'descending' : 'ascending' : 'none'}>
      <button type="button" onClick={() => setSort({ key, descending: on ? !sort.descending : key !== 'company' })}>{label} <UiIcon name={on ? sort.descending ? 'down' : 'up' : 'sort'} /></button>
    </th>
  }

  return (
    <div className="reports">
      <section className="records" aria-label="Bid results">
        <dl className="report-figures">
          <div><dt>Bids won</dt><dd>{rate == null ? '—' : percent(rate)}</dd><small>{rate == null ? 'No answers yet' : `${wonBids.length} won, ${lostBids.length} lost`}</small></div>
          <div><dt>Waiting for an answer</dt><dd>{waiting}</dd><small>{waiting === 1 ? 'Bid sent to a contractor' : 'Bids sent to contractors'}</small></div>
          <div><dt>Confirmed value</dt><dd>{totals.confirmedCount ? fmtMoney(totals.confirmedValue) : '—'}</dd>
            <small>{totals.confirmedCount} of {wonBids.length} won {wonBids.length === 1 ? 'job' : 'jobs'}{totals.estimateCount > 0 && <>, plus {fmtMoney(totals.estimateValue)} not confirmed</>}</small></div>
          <div><dt>Average margin when won</dt><dd>{avgMargin == null ? '—' : percent(avgMargin, 1)}</dd><small>{margins.length ? `From ${margins.length} saved ${margins.length === 1 ? 'proposal' : 'proposals'}` : 'No saved proposals'}</small></div>
        </dl>
        {totals.unavailable > 0 && <p className="report-note" role="status">{totals.unavailable} won {totals.unavailable === 1 ? 'job has' : 'jobs have'} no value recorded, so {totals.unavailable === 1 ? 'it is' : 'they are'} left out of the totals.</p>}
        {draftError && <p className="report-note" role="status">Estimates that aren’t confirmed couldn’t be loaded. Refresh to try again.</p>}
        <details className="records-more"><summary>How this is counted</summary>
          <p>Confirmed value is the signed contracts plus approved change orders, before tax. Jobs without a recorded award show their latest proposal or estimate instead, and never count as confirmed.</p>
          <p>Margins come from the saved proposal and don’t change when a change order is approved.</p>
          <p>Only the winning contractor gets credit for a job. When you win a job through someone else, it doesn’t count against the others who asked for the price.</p>
        </details>
      </section>

      <section className="records" aria-labelledby="report-contractors">
        <div className="report-title"><h2 id="report-contractors">Contractors</h2></div>
        {noWinner.length > 0 && <p className="report-note">These won jobs don’t say who won them, so no contractor gets the credit: {noWinner.map((b, i) => <span key={b.id}>{i > 0 && ', '}<Link to={`/bids/${b.id}`}>{b.name}</Link></span>)}.</p>}
        {contractors.length === 0 ? <ListEmpty title="No contractors yet">Add a contractor to a bid and their results show up here.</ListEmpty> : <table>
          <thead><tr>{heading('company', 'Contractor')}{heading('rate', 'Win rate')}{heading('total', 'Bids')}{heading('won', 'Won')}{heading('lost', 'Lost')}{heading('value', 'Confirmed value')}</tr></thead>
          <tbody>{contractors.map(r => <tr key={r.customer.id}>
            <td className="is-name"><Link to={`/contractors/${r.customer.id}`}>{r.customer.company}</Link></td>
            <td data-label="Win rate" className="is-number">{r.winRate == null ? <span className="is-muted">No answers yet</span> : <span className="report-rate"><span aria-hidden="true"><i style={{ width: percent(r.winRate) }} /></span>{percent(r.winRate)}</span>}</td>
            <td data-label="Bids" className="is-number">{r.total}</td>
            <td data-label="Won" className="is-number">{r.won}</td>
            <td data-label="Lost" className="is-number">{r.lost}</td>
            <td data-label="Confirmed" className="is-number">{r.confirmedCount > 0 ? fmtMoney(r.confirmedValue) : <span className="is-muted">{r.won ? 'Not confirmed' : '—'}</span>}{r.estimateCount > 0 && <small>{fmtMoney(r.estimateValue)} not confirmed</small>}{r.unavailable > 0 && <small>{r.unavailable} without a value</small>}</td>
          </tr>)}</tbody>
        </table>}
      </section>

      <section className="records" aria-labelledby="report-won">
        <div className="report-title"><h2 id="report-won">Won jobs</h2></div>
        {wonBids.length === 0 ? <ListEmpty title="Nothing won yet">Mark a bid as won and it shows up here with its value and margin.</ListEmpty> : <table>
          <thead><tr><th scope="col">Job</th><th scope="col">Contractor</th><th scope="col" className="is-number">Value</th><th scope="col" className="is-number">Proposal margin</th></tr></thead>
          <tbody>{wonBids.map(b => {
            const rev = proposalRevision(b)
            const value = bidValue(b)
            const winner = customers.find(c => c.id === winners.get(b.id))
            return <tr key={b.id}>
              <td className="is-name"><Link to={`/bids/${b.id}`}>{b.name}</Link><small className="code-text">{b.job_number}</small></td>
              <td data-label="Contractor">{winner?.company ?? <span className="is-muted">Not chosen</span>}</td>
              <td data-label="Value" className="is-number">{value == null ? '—' : fmtMoney(value)}{(isWorkingValue(b) || valueNote(b)) && <small>{isWorkingValue(b) ? 'Estimate, award not recorded' : valueNote(b)}</small>}</td>
              <td data-label="Margin" className="is-number">{rev?.margin_pct == null ? '—' : percent(Number(rev.margin_pct), 1)}</td>
            </tr>
          })}</tbody>
        </table>}
      </section>
    </div>
  )
}
