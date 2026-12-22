import { HistoryError, LastContact, Reminder } from './FollowUps'
import { followUpSummary, sortReminders } from '../lib/proposalFollowUps'
import { useProposalFollowUps } from '../lib/useProposalFollowUps'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import type { Bid, BidStatus } from '../lib/types'
import { fmtDueDate, fmtMoney, isOverdue } from '../lib/format'
import StatusBadge from './StatusBadge'
import ProjectEstimatePreview from './ProjectEstimatePreview'
import UiIcon from './UiIcon'

function matchesBidStatus(bid: Bid, status: BidStatus | null) {
  return status === null ? bid.status !== 'won' && bid.status !== 'lost' : bid.status === status
}

export default function ProjectIndex({ bids, contractor, valueFor, isWorkingValue, valueNote, valuesLoading = false, onNew, title = 'Your projects', followupDays = 7, statusFilter, onStatusFilter, jobControls, archiveControls }: {
  bids: Bid[]
  contractor: (id: string) => string | null
  isWorkingValue?: (bid: Bid) => boolean
  valueFor: (bid: Bid) => number | null
  valueNote?: (bid: Bid) => string | undefined
  valuesLoading?: boolean
  onNew?: () => void
  title?: string
  followupDays?: number
  statusFilter?: BidStatus | null
  onStatusFilter?: (status: BidStatus | null) => void
  archiveControls?: {
    showArchived: boolean
    count: number
    onShowArchived: (archived: boolean) => void
  }
  jobControls?: {
    showCompleted: boolean
    onShowCompleted: (completed: boolean) => void
    onToggleComplete?: (bid: Bid) => void
    summary: ReturnType<typeof jobSummary>
    contractError: string | null
    onlyUnconfirmed: boolean
    isUnconfirmed: (id: string) => boolean
    showUnconfirmed: () => void
  }
}) {
  const navigate = useNavigate()
  const { isOffice, isAdmin, seesMoney, canEdit, canManageBids } = useAuth()
  const [filter, setFilter] = useState('bids')
  const [query, setQuery] = useState('')
  const [jobNumber, setJobNumber] = useState('')
  const [contractorFilter, setContractorFilter] = useState('')
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [showPreview, setShowPreview] = useState(false)
  const [sort, setSort] = useState<{ key: 'name' | 'number' | 'contractor' | 'due' | 'status'; descending: boolean } | null>(null)
  const matches = (b: Bid, key: string) => key === 'all' || (key === 'bids' ? b.status === 'received' || b.status === 'working' : key === 'jobs' ? b.status === 'won' : b.status === 'sent')
  const contractors = [...new Set(bids.map(b => contractor(b.id)).filter((name): name is string => !!name))].sort((a, b) => a.localeCompare(b))
  const matchesDetails = (b: Bid) =>
    `${b.name} ${b.job_number} ${contractor(b.id) ?? ''}`.toLowerCase().includes(query.trim().toLowerCase()) &&
    b.job_number.toLowerCase().includes(jobNumber.trim().toLowerCase()) &&
    (!contractorFilter || (contractorFilter === '__unassigned__' ? !contractor(b.id) : contractor(b.id) === contractorFilter))
  const visible = bids.filter(b => (archiveControls?.showArchived ? true : jobControls ? !!b.completed_at === jobControls.showCompleted && (!jobControls.onlyUnconfirmed || jobControls.isUnconfirmed(b.id)) : statusFilter !== undefined ? matchesBidStatus(b, statusFilter) : matches(b, filter)) && matchesDetails(b))
  const hasDetailFilters = !!(query || jobNumber || contractorFilter)
  function clearDetailFilters() { setQuery(''); setJobNumber(''); setContractorFilter('') }
  if (!jobControls && (statusFilter === null || statusFilter === 'received' || statusFilter === 'working' || (statusFilter === undefined && filter === 'bids'))) {
    visible.sort((a, b) => !a.due_at ? !b.due_at ? 0 : 1 : !b.due_at ? -1 : new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
  }
  if (sort) visible.sort((a, b) => {
    const first = sort.key === 'name' ? a.name : sort.key === 'number' ? a.job_number : sort.key === 'contractor' ? contractor(a.id) ?? '' : sort.key === 'due' ? a.due_at ?? '9999' : a.status
    const second = sort.key === 'name' ? b.name : sort.key === 'number' ? b.job_number : sort.key === 'contractor' ? contractor(b.id) ?? '' : sort.key === 'due' ? b.due_at ?? '9999' : b.status
    return first.localeCompare(second, undefined, { numeric: sort.key === 'number' }) * (sort.descending ? -1 : 1)
  })
  const selected = visible.find(b => b.id === selectedId) ?? visible[0]
  function sortBy(key: 'name' | 'number' | 'contractor' | 'due' | 'status') { setSort(current => ({ key, descending: current?.key === key ? !current.descending : false })) }
  const sent = bids.filter(b => b.status === 'sent')
  const feed = useProposalFollowUps(canManageBids && !jobControls && !archiveControls?.showArchived ? sent.map(b => b.id) : [])
  const filteredSent = sortReminders(sent.filter(matchesDetails), feed.history, followupDays)
  return (
    <section className="project-index">
      <div className="project-heading">
        <div><h1>{title}</h1><p>{archiveControls?.showArchived ? 'Set aside for now. Your estimates, notes, and files are kept here.' : jobControls ? 'Won work — this is what the shop builds.' : <>{bids.filter(b => b.status === 'received' || b.status === 'working').length} bids in progress. {sent.length} proposals awaiting a reply.</>}</p></div>
        {jobControls && <div className="construction-jobs-total"><span>{bids.filter(b => !b.completed_at).length} active jobs</span>{seesMoney && <ContractSummary summary={jobControls.summary} loading={valuesLoading} error={jobControls.contractError} />}</div>}
        {onNew && <button className="index-primary" onClick={onNew}>+ New bid</button>}
      </div>
      <div className={`project-workspace construction-register ${showPreview ? 'construction-preview-open' : ''}`}>
        <div className="project-index-column">
          <div className="project-index-tools">
            <nav className="index-tabs" aria-label="Project filters">
              {archiveControls?.showArchived ? <button onClick={() => { clearDetailFilters(); archiveControls.onShowArchived(false) }}>← Back to bids</button> : jobControls ? ([false, true] as const).map(completed => <button key={String(completed)} aria-pressed={!jobControls.onlyUnconfirmed && jobControls.showCompleted === completed} onClick={() => jobControls.onShowCompleted(completed)}>{completed ? 'Completed' : 'Active'}<span>{bids.filter(b => !!b.completed_at === completed).length}</span></button>) : onStatusFilter ? ([null, 'received', 'working', 'sent', 'lost', 'won'] as const).map(key => <button key={key ?? 'all'} aria-pressed={statusFilter === key} onClick={() => onStatusFilter(key)}>{key == null ? 'Open bids' : ({ received: 'Received', working: 'Working', sent: 'Sent', lost: 'Lost', won: 'Jobs' })[key]}<span>{bids.filter(b => matchesBidStatus(b, key)).length}</span></button>) : (['bids', 'sent', 'jobs', 'all'] as const).map(key => <button key={key} aria-pressed={filter === key} onClick={() => setFilter(key)}>{({ bids: 'Bids', sent: 'Sent', jobs: 'Jobs', all: 'All' })[key]} <span>{bids.filter(b => matches(b, key)).length}</span></button>)}
              {jobControls && seesMoney && <button disabled={valuesLoading || !!jobControls.contractError}
                aria-pressed={jobControls.onlyUnconfirmed} onClick={jobControls.showUnconfirmed}>
                Unconfirmed <span>{valuesLoading || jobControls.contractError ? '—' : jobControls.summary.unconfirmedCount}</span>
              </button>}
              {archiveControls && <button style={{ marginLeft: 'auto' }} aria-pressed={archiveControls.showArchived} onClick={() => { clearDetailFilters(); archiveControls.onShowArchived(!archiveControls.showArchived) }}>Archived <span>{archiveControls.count}</span></button>}
            </nav>
            <div className="construction-register-filters">
              <label className="construction-register-filter"><span>Search</span><span className="index-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg><input type="search" aria-label={jobControls ? 'Search jobs' : 'Search projects'} placeholder={jobControls ? 'Find a job' : 'Find a project'} value={query} onChange={e => setQuery(e.target.value)} /></span></label>
              <label className="construction-register-filter"><span>Job number</span><input type="search" placeholder="e.g. 26-004" value={jobNumber} onChange={e => setJobNumber(e.target.value)} /></label>
              <label className="construction-register-filter"><span>Contractor</span><select aria-label="Contractor" value={contractorFilter} onChange={e => setContractorFilter(e.target.value)}><option value="">All contractors</option>{contractors.map(name => <option key={name} value={name}>{name}</option>)}{bids.some(b => !contractor(b.id)) && <option value="__unassigned__">No contractor assigned</option>}</select></label>
              {hasDetailFilters && <button className="index-secondary construction-clear-filters" onClick={clearDetailFilters}>Clear filters</button>}
            </div>
          </div>
          <div className="construction-register-caption"><span>{visible.length} {visible.length === 1 ? jobControls ? 'job' : 'project' : jobControls ? 'jobs' : 'projects'}</span><button className="index-secondary" aria-pressed={showPreview} onClick={() => setShowPreview(!showPreview)}>{showPreview ? 'Hide project overview' : 'Show project overview'}</button></div>
          <label className="mobile-record-sort">Sort by <select value={sort ? `${sort.key}:${sort.descending ? 'desc' : 'asc'}` : ''} onChange={e => { const [key, direction] = e.target.value.split(':'); setSort(key ? { key: key as 'name' | 'number' | 'contractor' | 'due' | 'status', descending: direction === 'desc' } : null) }}><option value="">Default order</option>{(['number', 'name', 'contractor', 'due', 'status'] as const).filter(key => !jobControls || key !== 'due').flatMap(key => [<option key={`${key}:asc`} value={`${key}:asc`}>{({number:'Job number',name:'Project',contractor:'Contractor',due:'Due date',status:'Status'})[key]} ↑</option>, <option key={`${key}:desc`} value={`${key}:desc`}>{({number:'Job number',name:'Project',contractor:'Contractor',due:'Due date',status:'Status'})[key]} ↓</option>])}</select></label>
          <div className="construction-table-scroll">
          <table className={`responsive-record-table construction-register-table${jobControls ? ' construction-job-register' : ''}`}><thead><tr>
            <th scope="col" aria-sort={sort?.key === 'number' ? sort.descending ? 'descending' : 'ascending' : 'none'}><button onClick={() => sortBy('number')}>Job number <UiIcon name={sort?.key === 'number' ? sort.descending ? 'down' : 'up' : 'sort'} /></button></th>
            <th scope="col" aria-sort={sort?.key === 'name' ? sort.descending ? 'descending' : 'ascending' : 'none'}><button onClick={() => sortBy('name')}>Project <UiIcon name={sort?.key === 'name' ? sort.descending ? 'down' : 'up' : 'sort'} /></button></th>
            <th scope="col" aria-sort={sort?.key === 'contractor' ? sort.descending ? 'descending' : 'ascending' : 'none'}><button onClick={() => sortBy('contractor')}>Contractor <UiIcon name={sort?.key === 'contractor' ? sort.descending ? 'down' : 'up' : 'sort'} /></button></th>
            {!jobControls && <th scope="col" aria-sort={sort?.key === 'due' ? sort.descending ? 'descending' : 'ascending' : 'none'}><button onClick={() => sortBy('due')}>Due date <UiIcon name={sort?.key === 'due' ? sort.descending ? 'down' : 'up' : 'sort'} /></button></th>}
            <th scope="col" aria-sort={sort?.key === 'status' ? sort.descending ? 'descending' : 'ascending' : 'none'}><button onClick={() => sortBy('status')}>Status <UiIcon name={sort?.key === 'status' ? sort.descending ? 'down' : 'up' : 'sort'} /></button></th>{seesMoney && <th scope="col" style={{ whiteSpace: 'nowrap' }}>{jobControls || statusFilter === 'won' ? 'Contract value' : 'Estimate total'}</th>}{jobControls?.onToggleComplete && <th scope="col" aria-label="Job completion" style={{ width: 1 }} />}
          </tr></thead><tbody>
            {visible.map(b => <tr key={b.id} className={showPreview && selected?.id === b.id ? 'construction-selected-row' : undefined}>
              <td data-label="Job number" className="construction-job-number">{b.job_number}</td>
              <td data-label="Project"><button className="construction-project-select" aria-label={`${showPreview && selected?.id === b.id ? 'Open details for' : 'Show overview for'} ${b.name}`} aria-pressed={showPreview && selected?.id === b.id} onClick={() => { if (showPreview && selected?.id === b.id) navigate(`/bids/${b.id}`); else { setSelectedId(b.id); setShowPreview(true) } }}><strong>{b.name}</strong></button></td>
              <td data-label="Contractor">{contractor(b.id) ?? '—'}</td>{!jobControls && <td data-label="Due date"><span className={isOverdue(b) ? 'construction-overdue' : undefined}>{isOverdue(b) && 'Overdue · '}{b.due_at ? fmtDueDate(b.due_at) : 'Not set'}</span></td>}<td data-label="Status"><div className="flex items-center gap-3"><span>{jobControls ? b.completed_at ? 'Completed' : 'Active' : <StatusBadge status={b.status} />}</span></div></td>{seesMoney && <td data-label={jobControls || statusFilter === 'won' ? 'Contract value' : 'Estimate total'} className="construction-money">{valueFor(b) == null ? valuesLoading ? 'Loading…' : '—' : <>{fmtMoney(valueFor(b)!)}{(isWorkingValue?.(b) || jobControls?.isUnconfirmed(b.id)) && <small className="block font-normal">Estimate</small>}</>}{jobControls?.isUnconfirmed(b.id) && canEdit
                ? <Link className="block text-xs font-normal underline underline-offset-2" to={`/bids/${b.id}#awarded-contract`}>Record award</Link>
                : valueNote?.(b) && <small className="block font-normal">{valueNote(b)}</small>}</td>}
              {jobControls?.onToggleComplete && <td data-label="" style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{jobControls?.onToggleComplete && <button className="index-secondary construction-complete-job" onClick={() => jobControls.onToggleComplete?.(b)}>{b.completed_at ? 'Reopen' : <><UiIcon name="check" /> Complete</>}</button>}</td>}
            </tr>)}
          </tbody></table>
            {!visible.length && jobControls?.onlyUnconfirmed && !hasDetailFilters
            ? <div className="index-empty">{valuesLoading ? 'Loading contracts…' : jobControls.contractError ? 'Cannot check awards.' : 'All active jobs have a recorded award.'}</div>
            : !visible.length && <div className="index-empty"><h2>{archiveControls?.showArchived && !hasDetailFilters ? 'No archived bids' : jobControls ? hasDetailFilters ? 'No matching jobs' : jobControls.showCompleted ? 'Nothing completed yet' : 'No active jobs' : 'No matching projects'}</h2><p>{archiveControls?.showArchived && !hasDetailFilters ? 'To set a bid aside, open its Details page and choose Archive bid.' : jobControls && !hasDetailFilters ? jobControls.showCompleted ? 'Completed jobs will appear here. You can reopen them later.' : 'When a bid is marked Won, it moves here.' : 'Try another project name, number, or contractor.'}</p>{(!archiveControls?.showArchived || hasDetailFilters) && (!jobControls || hasDetailFilters) && <button onClick={() => { clearDetailFilters(); setFilter('all'); onStatusFilter?.(null) }}>{jobControls ? 'Clear filters' : onStatusFilter ? 'Show all bids' : 'Show all projects'}</button>}</div>}
          </div>
          <div className="index-list-foot">{visible.length} {visible.length === 1 ? jobControls ? 'job' : 'project' : jobControls ? 'jobs' : 'projects'}</div>
          {!archiveControls?.showArchived && !!filteredSent.length && <section className="index-followups">
            <div className="index-section-line"><h2>Follow up</h2><span>Proposals awaiting a reply</span></div>
            {feed.error && <HistoryError retry={feed.retry} />}
            {filteredSent.map(b => {
              const { next, last } = followUpSummary(b, feed.history.get(b.id) ?? [], followupDays)
              return <div className="index-follow-row" key={b.id}>
                <div><strong>{b.name}</strong>
                  <p>{contractor(b.id)}{seesMoney && valueFor(b) != null ? ` · ${fmtMoney(valueFor(b)!)}` : ''}</p>
                  {!feed.loading && !feed.error && <><LastContact last={last} /><Reminder next={next} /></>}
                </div>
                <Link className="index-secondary" to={`/bids/${b.id}#follow-ups`}>Open bid</Link>
              </div>
            })}
          </section>}
        </div>
        {selected && showPreview && <aside className="index-preview" aria-label="Selected project">
          <StatusBadge status={selected.status} />{archiveControls?.showArchived && <p className="index-preview-note">Archived · not counted as a lost bid unless its status is Lost.</p>}
          <h2>{selected.name}</h2><p className="index-contractor">{contractor(selected.id)}</p>
          <Link className="index-primary" to={`/bids/${selected.id}${isOffice ? '' : '/estimate'}`}>{isOffice ? 'Open project' : 'Open estimate'}<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6" /></svg></Link>
          <dl className="index-detail-grid"><div><dt>Project number</dt><dd>{selected.job_number}</dd></div><div><dt>Due</dt><dd>{selected.due_at ? fmtDueDate(selected.due_at) : 'Not set'}</dd></div><div><dt>Drawings</dt><dd>{selected.drawings_date ? fmtDueDate(selected.drawings_date) : 'Not set'}</dd></div><div><dt>Tax</dt><dd>{selected.tax_exempt ? 'Exempt' : 'Taxable'}</dd></div></dl>
          {!isOffice && seesMoney ? <ProjectEstimatePreview bid={selected} /> : <h3>Project overview</h3>}
          {selected.address && <div className="index-address"><p>{selected.address}</p><CopyAddress address={selected.address} /></div>}
          {seesMoney && <div className="index-preview-total"><span>{isWorkingValue?.(selected) ? 'Working estimate' : jobControls || statusFilter === 'won' ? 'Contract value' : 'Estimate total'}</span><strong className={valueFor(selected) == null ? 'index-recorded-empty' : undefined}>{valueFor(selected) == null ? valuesLoading ? 'Loading…' : 'Unavailable' : fmtMoney(valueFor(selected)!)}</strong>{valueNote?.(selected) && <small>{valueNote(selected)}</small>}</div>}

          <div className="index-preview-links"><Link to={`/bids/${selected.id}`}>Details</Link><Link to={`/bids/${selected.id}/proposal`}>Proposal</Link>{!isOffice && <><Link to={`/bids/${selected.id}/order`}>Order sheet</Link><Link to={`/bids/${selected.id}/schedule`}>Schedule</Link></>}{(isAdmin || isOffice) && <Link to={`/bids/${selected.id}/actuals`}>Actuals</Link>}</div>
        </aside>}
      </div>
    </section>
  )
}
import CopyAddress from './CopyAddress'
import ContractSummary from './ContractSummary'
import type { jobSummary } from '../lib/jobReporting'
