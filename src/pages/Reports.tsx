import Loading from '../components/Loading'
import { useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import Profitability from '../components/Profitability'
import '../planning.css'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { Bid, Customer } from '../lib/types'
import { useWonJobContracts } from '../lib/useWonJobContracts'
import { jobSummary, winningContractors } from '../lib/jobReporting'
import { fmtMoney } from '../lib/format'
import LoadError from '../components/LoadError'
import { requireLoaded, errorMessage } from '../lib/loadResults'

interface BidCustomerRow {
  bid_id: string
  customer_id: string
  won_through: boolean
}

export default function Reports() {
  const { isAdmin } = useAuth()
  const [search, setSearch] = useSearchParams()
  const showProfit = search.get('view') === 'profitability'
  if (!isAdmin) {
    return (
      <p className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
        Admins only.
      </p>
    )
  }
  const tabs = <nav className="index-tabs analysis-tabs print:hidden" aria-label="Reports">
    <button aria-pressed={!showProfit} onClick={() => setSearch({})}>Bid results</button>
    <button aria-pressed={showProfit} onClick={() => setSearch({ view: 'profitability' })}>Profitability</button>
  </nav>
  return <>{tabs}{showProfit ? <Profitability /> : <BidResults />}</>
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
      const decided = won.length + lost.length
      const totals = jobSummary(won, contracts, bidValue)
      return {
        customer: c,
        total: myBids.length,
        won: won.length,
        lost: lost.length,
        winRate: decided > 0 ? won.length / decided : null,
        ...totals,
      }
    })
    return rows.filter((r) => r.total > 0).sort((a, b) => b.confirmedValue - a.confirmedValue)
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

  return (
    <div className="zaid-page zaid-reports space-y-6">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">Reports</h1>
      </div>

      {/* Headline stats */}
      <div className="construction-report-summary">
        <div className="construction-report-summary-heading">
          <h2>Bid results</h2>
          <p>Confirmed value includes accepted contracts and approved changes before tax. Margins reflect saved proposals.</p>
          {totals.estimateCount > 0 && <p>{fmtMoney(totals.estimateValue)} in estimates across {totals.estimateCount} unconfirmed jobs, excluded from confirmed value.</p>}
          {totals.unavailable > 0 && <p role="status">{totals.unavailable} without a value</p>}
          {draftError && <p role="status">Working estimates unavailable. Refresh to retry.</p>}
        </div>
        <dl className="construction-report-metrics">
        <Stat label="Jobs won" value={String(wonBids.length)} />
        <Stat label="Jobs lost" value={String(lostBids.length)} />
        <Stat label="Confirmed value" value={totals.confirmedCount ? fmtMoney(totals.confirmedValue) : '—'} />
        <Stat label="Avg proposal margin (won)" value={avgMargin == null ? '—' : `${(avgMargin * 100).toFixed(1)}%`} />
        </dl>
      </div>

      {/* Win/loss by GC */}
      <section>
        <h2 className="mb-2 font-mono text-[11px] uppercase tracking-widest text-slate-500">
          Win / loss by contractor
        </h2>
        <p className="mb-3 text-sm">Only the winning contractor gets credit. Bids won through another contractor are excluded from the win rate.</p>
        {noWinner.length > 0 && <p className="mb-3 text-sm">Choose a winning contractor for {noWinner.map(b => <Link className="mr-2 underline" to={`/bids/${b.id}`} key={b.id}><span className="code-text">{b.job_number}</span></Link>)}</p>}
        {byGC.length === 0 ? (
          <p className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
            No bids linked to contractors yet.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-lg border-2 border-slate-800 bg-white">
            <table className="responsive-record-table w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left font-mono text-[10px] uppercase tracking-wider text-slate-400">
                  <th className="px-4 py-2 font-medium">Contractor</th>
                  <th className="px-2 py-2 font-medium text-right">Bids</th>
                  <th className="px-2 py-2 font-medium text-right">Won</th>
                  <th className="px-2 py-2 font-medium text-right">Lost</th>
                  <th className="px-2 py-2 font-medium text-right">Win rate</th>
                  <th className="px-4 py-2 font-medium text-right">Confirmed value</th>
                </tr>
              </thead>
              <tbody>
                {byGC.map((r) => (
                  <tr key={r.customer.id} className="border-t border-slate-100">
                    <td data-label="Contractor" className="px-4 py-2">
                      <Link to={`/contractors/${r.customer.id}`} className="hover:underline">
                        {r.customer.company}
                      </Link>
                    </td>
                    <td data-label="Bids" className="px-2 py-2 text-right tabular-nums">{r.total}</td>
                    <td data-label="Won" className="px-2 py-2 text-right tabular-nums text-emerald-700">{r.won}</td>
                    <td data-label="Lost" className="px-2 py-2 text-right tabular-nums">{r.lost}</td>
                    <td data-label="Win rate" className="px-2 py-2 text-right tabular-nums">
                      {r.winRate == null ? '—' : `${Math.round(r.winRate * 100)}%`}
                    </td>
                    <td data-label="Confirmed value" className="px-4 py-2 text-right tabular-nums">{r.confirmedCount || !r.won ? fmtMoney(r.confirmedValue) : '—'}{r.estimateCount > 0 && <small className="block font-normal">{fmtMoney(r.estimateValue)} estimated</small>}{r.unavailable > 0 && <small className="block font-normal">{r.unavailable} unavailable</small>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Won-job margins */}
      <section>
        <h2 className="mb-2 font-mono text-[11px] uppercase tracking-widest text-slate-500">
          Won jobs — contract & proposal margin
        </h2>
        {wonBids.length === 0 ? (
          <p className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-5 text-sm text-slate-500">
            Nothing won yet — get after it.
          </p>
        ) : (
          <div className="overflow-hidden rounded-lg border-2 border-slate-800 bg-white">
            {wonBids.map((b, i) => {
              const rev = proposalRevision(b)
              const value = bidValue(b)
              return (
                <Link
                  key={b.id}
                  to={`/bids/${b.id}`}
                  className={`flex flex-wrap items-center gap-x-3 px-4 py-2.5 hover:bg-slate-50 ${i > 0 ? 'border-t border-slate-100' : ''}`}
                >
                  <span className="code-text text-xs text-slate-500">{b.job_number}</span>
                  <span className="min-w-0 flex-1 truncate text-sm font-medium">{b.name}</span>
                  {!winners.has(b.id) && <span className="text-xs">No winning contractor</span>}
                  {isWorkingValue(b) && <span className="text-xs text-slate-500">Estimate</span>}{valueNote(b) && <span className="text-xs text-slate-500">{valueNote(b)}</span>}
                  <span className="text-sm font-semibold tabular-nums">{value == null ? '—' : fmtMoney(value)}</span>
                  <span className="w-14 text-right text-xs tabular-nums text-slate-500" title="Proposal margin, not recalculated for approved change orders">
                    {rev?.margin_pct == null ? '' : `${(Number(rev.margin_pct) * 100).toFixed(1)}%`}
                  </span>
                </Link>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="construction-report-metric">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  )
}
