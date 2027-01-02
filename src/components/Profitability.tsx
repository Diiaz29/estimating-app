import RollingMoney from './RollingMoney'
import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { fmtMoney } from '../lib/format'
import { winningContractors } from '../lib/jobReporting'
import { errorMessage } from '../lib/loadResults'
import { loadProfitability } from '../lib/profitability'
import { groupProfit, overHours, reportTotals, type CompletedJob, type Grouping } from '../lib/profitReport'
import { parseDay } from '../lib/schedule'
import { supabase } from '../lib/supabase'
import type { Bid } from '../lib/types'
import Loading from './Loading'
import LoadError from './LoadError'
import UiIcon from './UiIcon'

async function completedJobs() {
  const jobs: Bid[] = []
  const names = new Map<string, string>()
  const winners = new Map<string, string>()
  for (let start = 0; ; start += 500) {
    const { data, error } = await supabase!.from('bids')
      .select('*, bid_customers(customer_id, won_through, customer:customers(company))')
      .eq('status', 'won').not('completed_at', 'is', null)
      .order('completed_at', { ascending: false }).order('id').range(start, start + 499)
    if (error) throw new Error(error.message)
    for (const { bid_customers, ...bid } of data) {
      const links = bid_customers.map((l: {customer_id:string; won_through:boolean; customer:{company:string} | null}) => {
        if (l.customer?.company) names.set(l.customer_id, l.customer.company)
        return { bid_id: bid.id, customer_id: l.customer_id, won_through: l.won_through }
      })
      const winner = winningContractors(links).get(bid.id)
      if (winner) winners.set(bid.id, winner)
      jobs.push(bid as Bid)
    }
    if (data.length < 500) break
  }
  const rows = await loadProfitability(jobs)
  return rows.map(row => {
    const contractorId = winners.get(row.bid.id) ?? 'unassigned'
    return { ...row, contractorId, contractor: names.get(contractorId) ?? 'No winning contractor' }
  }).sort((a,b) => b.completedOn.localeCompare(a.completedOn) || a.bid.job_number.localeCompare(b.bid.job_number))
}

const percent = (value: number | null) => value == null ? '—' : (value * 100).toFixed(1) + '%'
const hours = (value: number | null) => value == null ? '—' : value.toLocaleString(undefined, { maximumFractionDigits: 2 }) + ' h'
const dateLabel = (day: string) => parseDay(day).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const emptyFilters = { search: '', contractor: '', from: '', to: '', min: '', max: '', status: '' }
const views = { jobs: 'Jobs', contractor: 'Contractors', trends: 'Trends' } as const

function Difference({ estimate, actual, expense = false }: {estimate:number | null; actual:number | null; expense?:boolean}) {
  if (estimate == null || actual == null) return <>—</>
  const delta = Number(((actual - estimate) * (expense ? 1 : 100)).toFixed(expense ? 2 : 1))
  const good = expense ? delta < 0 : delta > 0
  return <span className={delta === 0 ? '' : good ? 'text-gain' : 'plan-negative'}>
    {delta > 0 && '+'}{expense ? fmtMoney(delta) : delta.toFixed(1) + ' pts'}
  </span>
}

function JobDetail({ job }: {job: CompletedJob}) {
  const { bid } = job
  const path = '/bids/' + bid.id
  return <div className="profit-job-detail">
    <div>
      <h3>Cost breakdown</h3>
      <table className="profit-costs">
        <thead><tr><th>Expense</th><th>Estimate</th><th>Actual</th><th>Over / under</th></tr></thead>
        <tbody>
          {job.costs.map(cost => <tr key={cost.key}>
            <th>{cost.label}</th><td>{fmtMoney(cost.estimated)}</td><td>{fmtMoney(cost.actual)}</td>
            <td><Difference estimate={cost.estimated} actual={cost.actual} expense /></td>
          </tr>)}
          <tr className="profit-total"><th>Total cost</th><td>{fmtMoney(job.estimatedCost)}</td>
            <td>{fmtMoney(job.actualCost)}</td><td><Difference estimate={job.estimatedCost} actual={job.actualCost} expense /></td></tr>
        </tbody>
      </table>
      <p className="plan-note">{job.receiptCount} {job.receiptCount === 1 ? 'receipt' : 'receipts'}{job.recordedCost != null && !job.costsComplete && ' · ' + fmtMoney(job.recordedCost) + ' recorded so far'}. A dash means no figure is available.</p>
      <table className="profit-costs profit-labor">
        <thead><tr><th>Labor</th><th>Estimate</th><th>Actual</th><th>Source</th></tr></thead>
        <tbody>{job.hours.map(h => <tr key={h.key}><th>{h.label}</th><td>{hours(h.estimated)}</td>
          <td className={overHours(job).includes(h) ? 'plan-negative' : ''}>{hours(h.actual)}</td>
          <td>{h.manual ? 'Manual' : h.actual != null ? 'Time log' : '—'}</td></tr>)}</tbody>
      </table>
      {job.rate != null && <p className="plan-note">{job.rateSource === 'snapshot' ? 'Saved' : 'Current'} labor cost · {fmtMoney(job.rate)}/hr</p>}
    </div>
    <div>
      <h3>Job results</h3>
      <dl className="profit-facts">
        <div><dt>Proposal {job.revision != null && 'R' + job.revision}</dt><dd>{fmtMoney(job.estimatedRevenue)}</dd></div>
        <div><dt>{job.accepted ? 'Accepted contract' : 'Provisional value'}</dt><dd>{fmtMoney(job.original)}</dd></div>
        <div><dt>Approved changes ({job.changeCount})</dt><dd>{fmtMoney(job.changes)}</dd></div>
        <div><dt>Value before tax</dt><dd>{fmtMoney(job.revenue)}</dd></div>
        <div><dt>Margin change</dt><dd><Difference estimate={job.estimatedMargin} actual={job.actualMargin} /></dd></div>
        <div><dt>Estimated profit</dt><dd>{fmtMoney(job.estimatedProfit)}</dd></div>
        <div><dt>{job.complete ? 'Actual profit' : 'Provisional profit'}</dt><dd>{fmtMoney(job.actualProfit)}</dd></div>
      </dl>
      {job.issues.length > 0 && <ul className="profit-issues">{job.issues.map(issue => <li key={issue}>{issue}</li>)}</ul>}
      {job.notes.length > 0 && <details className="plan-help"><summary>How this was calculated</summary>
        {job.notes.map(note => <p key={note}>{note}</p>)}</details>}
      <div className="plan-actions">
        <Link className="index-primary" to={path + '/actuals'}>Open Costs</Link>
        <Link className="index-secondary" to={path + '#awarded-contract'}>Open the contract</Link>
      </div>
    </div>
  </div>
}

function JobRow({ job }: {job: CompletedJob}) {
  const [expanded, setExpanded] = useState(false)
  const comparable = job.actualProfit != null
  return <div className="profit-item">
    <button className="profit-job-row" type="button" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      <span className="profit-project">
        <UiIcon name={expanded ? 'down' : 'right'} />
        <span><strong>{job.bid.name}</strong><small><span className="code-text">{job.bid.job_number}</span> · {job.contractor} · {dateLabel(job.completedOn)}</small>
          {!comparable && job.issues.length > 0 && <small className="profit-gap">{job.issues.at(-1)}{job.issues.length > 1 && ` And ${job.issues.length - 1} more.`}</small>}</span>
      </span>
      <span data-label="Job value">{fmtMoney(job.revenue)}</span>
      <span data-label="Costs recorded">{fmtMoney(job.recordedCost)}</span>
      <span data-label="Est. margin">{percent(job.estimatedMargin)}</span>
      <span data-label="Actual margin">{percent(job.actualMargin)}</span>
      <span data-label="Profit">{fmtMoney(job.actualProfit)}</span>
      <span className="profit-state"><span className={'plan-tag ' + (job.complete ? 'good' : comparable ? 'maybe' : 'neutral')}>
        {job.complete ? 'Confirmed' : comparable ? 'Provisional' : 'Missing data'}
      </span></span>
    </button>
    {expanded && <JobDetail job={job} />}
  </div>
}

function Jobs({ rows }: { rows: CompletedJob[] }) {
  return <div className="profit-list">
    <div className="profit-job-row plan-headrow" aria-hidden="true">
      <span>Completed job</span><span>Job value</span><span>Costs recorded</span><span>Est. margin</span>
      <span>Actual margin</span><span>Profit</span><span>Record</span>
    </div>
    {rows.map(job => <JobRow key={job.bid.id} job={job} />)}
  </div>
}

function GroupReport({ rows, type, include }: { rows:CompletedJob[]; type:Grouping; include:boolean }) {
  const groups = groupProfit(rows, type, include)
  return <div className="profit-list">
    <div className="profit-group plan-headrow" aria-hidden="true">
      <span>{type === 'contractor' ? 'Contractor' : 'Completed'}</span><span>Revenue</span><span>Costs recorded</span>
      <span>Avg. estimate</span><span>Avg. actual</span><span>Labor over</span><span>Profit</span>
    </div>
    {groups.map(g => <details key={g.key} className="profit-item profit-group-details">
      <summary className="profit-group">
        <span className="profit-project"><UiIcon name="right" /><span><strong>{g.label}</strong>
          <small>{g.count} of {g.rows.length} {g.rows.length === 1 ? 'job' : 'jobs'} counted</small></span>
        </span>
        <span data-label="Revenue">{fmtMoney(g.revenue)}</span>
        <span data-label="Costs recorded">{fmtMoney(g.recordedCosts)}</span>
        <span data-label="Avg. estimate">{percent(g.pairedEstimate)}</span>
        <span data-label="Avg. actual">{percent(g.pairedActual)}</span>
        <span data-label="Labor over">{g.laborCount ? g.laborOver + ' of ' + g.laborCount : '—'}</span>
        <span data-label="Profit" className={(g.profit ?? 0) < 0 ? 'plan-negative' : ''}>{fmtMoney(g.profit)}</span>
      </summary>
      <Jobs rows={g.rows} />
    </details>)}
  </div>
}

export default function Profitability() {
  const [jobs, setJobs] = useState<CompletedJob[] | null>(null)
  const [error, setError] = useState('')
  const [reload, setReload] = useState(0)
  const [filters, setFilters] = useState(emptyFilters)
  const [showFilters, setShowFilters] = useState(false)
  const [view, setView] = useState<keyof typeof views>('jobs')
  const [period, setPeriod] = useState<Exclude<Grouping, 'contractor'>>('month')
  const [include, setInclude] = useState(false)
  useEffect(() => {
    let cancelled = false
    void completedJobs().then(rows => {
      if (!cancelled) setJobs(rows)
    }).catch(e => { if (!cancelled) setError(errorMessage(e)) })
    return () => { cancelled = true }
  }, [reload])

  if (error) return <LoadError subject="job profitability" error={error} retry={() => { setError(''); setReload(n => n + 1) }} />
  if (!jobs) return <Loading label="Loading completed jobs" />

  function change(key: keyof typeof filters, value:string) { setFilters(current => ({ ...current, [key]: value })) }
  const { search, contractor, from, to, min, max, status } = filters
  const contractors = Array.from(new Map(jobs.map(j => [j.contractorId, j.contractor]))).sort((a,b) => a[1].localeCompare(b[1]))
  const rows = jobs.filter(j =>
    (!from || j.completedOn >= from) && (!to || j.completedOn <= to)
    && (!contractor || j.contractorId === contractor)
    && (!min || (j.revenue != null && j.revenue >= Number(min)))
    && (!max || (j.revenue != null && j.revenue <= Number(max)))
    && (!status || (status === 'over' ? overHours(j).length > 0 : status === 'complete' ? j.complete : !j.complete))
    && [j.bid.name, j.bid.job_number, j.contractor].join(' ').toLowerCase().includes(search.trim().toLowerCase()))
  const totals = reportTotals(rows, include)
  const provisional = rows.filter(j => !j.complete && j.actualProfit != null).length
  const missing = rows.filter(j => j.actualProfit == null).length
  const invalid = from && to && from > to ? 'Choose an end date on or after the start date.'
    : (min && max && Number(max) < Number(min)) ? 'Maximum value must be at least the minimum.' : ''
  const extra = [from, to, min, max].filter(Boolean).length
  return <div className="plan-page profit-page">
    <div className="plan-title">
      <div><h2>Completed jobs</h2><p>What each job was priced to make, and what it made.</p></div>
      <div className="plan-switch" role="group" aria-label="Group results">
        {(Object.keys(views) as (keyof typeof views)[]).map(key => <button key={key} aria-pressed={view === key} onClick={() => setView(key)}>{views[key]}</button>)}
      </div>
    </div>
    <section className="plan-panel" aria-label="Profitability report">
      <div className="profit-filters">
        <label>Search<input type="search" value={search} onChange={e => change('search', e.target.value)} placeholder="Job number or name" /></label>
        <label>Contractor<select value={contractor} onChange={e => change('contractor', e.target.value)}>
          <option value="">All contractors</option>{contractors.map(([id,name]) => <option key={id} value={id}>{name}</option>)}
        </select></label>
        <label>Show<select value={status} onChange={e => change('status', e.target.value)}>
          <option value="">All jobs</option><option value="review">Needs review</option>
          <option value="over">Over hours</option><option value="complete">Confirmed</option>
        </select></label>
        <button className="index-secondary" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
          Date and value{extra ? ' (' + extra + ')' : ''}<UiIcon name={showFilters ? 'up' : 'down'} />
        </button>
        {Object.values(filters).some(Boolean) && <button className="plan-link" onClick={() => setFilters(emptyFilters)}>Clear filters</button>}
      </div>
      {showFilters && <div className="profit-filters profit-extra">
        <label>Completed from<input type="date" value={from} onChange={e => change('from', e.target.value)} /></label>
        <label>Through<input type="date" value={to} onChange={e => change('to', e.target.value)} /></label>
        <label>Minimum value ($)<input type="number" min="0" value={min} onChange={e => change('min', e.target.value)} /></label>
        <label>Maximum value ($)<input type="number" min="0" value={max} onChange={e => change('max', e.target.value)} /></label>
      </div>}
      {invalid ? <p role="alert" className="plan-empty">{invalid}</p> : !rows.length ? <p className="plan-empty">{jobs.length ? 'No completed jobs match these filters.' : 'Complete a job to see it here.'}</p> : <>
        <dl className="plan-metrics">
          <div><dt>Completed jobs</dt><dd>{rows.length}</dd><small>{missing} with missing data</small></div>
          <div><dt>Avg. estimated margin</dt><dd>{percent(totals.averageEstimate)}</dd><small>Saved proposals</small></div>
          <div><dt>Costs recorded</dt><dd><RollingMoney>{fmtMoney(totals.recordedCosts)}</RollingMoney></dd><small>{rows.some(j => !j.costsComplete && j.recordedCost != null) ? 'Includes partial costs' : 'Labor and receipts'}</small></div>
          <div><dt>{totals.provisional ? 'Profit incl. provisional' : 'Confirmed profit'}</dt>
            <dd className={(totals.profit ?? 0) < 0 ? 'plan-negative' : ''}>{fmtMoney(totals.profit)}</dd>
            <small>{totals.count} of {rows.length} jobs counted</small>
          </div>
        </dl>
        <div className="profit-scope">
          <p>{totals.pairedCount > 0 ? 'Avg. margin on comparable jobs · ' + percent(totals.pairedEstimate) + ' estimated / ' + percent(totals.pairedActual) + ' actual. ' : ''}
            {missing > 0 && 'Missing records are excluded from profit totals. '}
            {rows.some(j => !j.accepted) && 'Job values without an award are provisional.'}</p>
          {(provisional > 0 || include) && <label><input type="checkbox" checked={include} onChange={e => setInclude(e.target.checked)} />Include provisional profit ({provisional})</label>}
        </div>
        {view !== 'jobs' && <div className="profit-scope">
          <p>{view === 'contractor' && 'Ranked by total profit. '}Revenue and profit use counted jobs. Costs include all records. Labor over shows overruns among jobs with comparable hours.</p>
          {view === 'trends' && <div className="plan-switch" role="group" aria-label="Time period">
            {(['month','quarter','year'] as const).map(p => <button key={p} aria-pressed={period === p} onClick={() => setPeriod(p)}>{p[0].toUpperCase() + p.slice(1)}</button>)}
          </div>}
        </div>}
        {view === 'jobs' ? <Jobs rows={rows} /> : <GroupReport rows={rows} type={view === 'contractor' ? view : period} include={include} />}
      </>}
    </section>
  </div>
}
