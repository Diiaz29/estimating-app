import { useEffect, useState, type MouseEvent, type ReactNode } from 'react'
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { usePhone } from '../lib/phone'
import { fmtDueDate, fmtFollowUp, fmtMoney, isOverdue } from '../lib/format'
import { SORT_LABELS, contractorLabel, matchesSearch, parseSort, rememberList, sortParam, sortProjects, type ProjectGroup, type SortKey } from '../lib/projectList'
import type { NextStep } from '../lib/projectProgress'
import type { Bid } from '../lib/types'
import type { useNextSteps } from '../lib/useNextSteps'
import { LastContact } from './FollowUps'
import { ListGroup } from './ListBits'
import StatusBadge from './StatusBadge'
import UiIcon from './UiIcon'
import Found from './Found'
import '../project-list.css'

export interface ListTab { label: string; count: number | null; active: boolean; params: { status?: string; view?: string }; disabled?: boolean }

const NO_CONTRACTOR = 'none'
const NONE: string[] = []

/** The Bids and Jobs lists: find a project, see what it needs next, open it.
 * Filters live in the page address, so Back returns to the same list. */
export default function ProjectList({ kind, title, intro, action, tabs, bids, contractors, next, value, empty, rowAction, groups }: {
  kind: 'bid' | 'job'
  title: string
  intro: ReactNode
  action?: ReactNode
  tabs: ListTab[]
  /** the projects on the current tab, in their usual order */
  bids: Bid[]
  contractors: ReadonlyMap<string, string[]>
  next: ReturnType<typeof useNextSteps>
  value: { label: string; loading: boolean; of: (bid: Bid) => number | null; note?: (bid: Bid) => ReactNode }
  empty: { title: string; text: string }
  rowAction?: (bid: Bid) => ReactNode
  /** splits the list into cards while it is in its usual order */
  groups?: (bids: Bid[]) => ProjectGroup[]
}) {
  const { seesMoney } = useAuth()
  const phone = usePhone()
  const navigate = useNavigate()
  const { pathname, search } = useLocation()
  const [params, setParams] = useSearchParams()
  // The box keeps its own text so fast typing never waits on the address. The
  // live address is compared, since `search` can be a keystroke behind it.
  const [query, setQuery] = useState(params.get('q') ?? '')
  useEffect(() => {
    rememberList(pathname, search)
    setQuery(new URLSearchParams(window.location.search).get('q') ?? '')
  }, [pathname, search])

  const contractor = params.get('contractor') ?? ''
  const keys: SortKey[] = ['number', 'name', 'contractor', ...(kind === 'bid' ? ['status', 'due'] as const : []), ...(seesMoney ? ['value'] as const : [])]
  const sort = parseSort(params.get('sort'), keys)
  const namesFor = (id: string) => contractors.get(id) ?? NONE
  const labelFor = (id: string) => contractorLabel(namesFor(id))

  function change(fields: Record<string, string | undefined>, replace = true) {
    const updated = new URLSearchParams(window.location.search)
    for (const [key, text] of Object.entries(fields)) { if (text) updated.set(key, text); else updated.delete(key) }
    setParams(updated, { replace })
  }
  const clear = () => { setQuery(''); change({ q: undefined, contractor: undefined }) }
  const filtered = !!query.trim() || !!contractor

  const found = bids.filter(b => matchesSearch(b, namesFor(b.id), query) && (!contractor || (contractor === NO_CONTRACTOR ? !namesFor(b.id).length : namesFor(b.id).includes(contractor))))
  const shown = sort ? sortProjects(found, sort, labelFor, value.of) : found
  const choices = [...new Set([...bids.flatMap(b => namesFor(b.id)), ...(contractor && contractor !== NO_CONTRACTOR ? [contractor] : [])])].sort((a, b) => a.localeCompare(b))
  const cards: ProjectGroup[] = sort || !groups ? [{ bids: shown }] : groups(shown)
  const columns = 5 + (kind === 'bid' ? 2 : 0) + (seesMoney ? 1 : 0) - (rowAction ? 0 : 1)
  const total = (list: Bid[]) => seesMoney && !value.loading ? list.reduce((sum, b) => sum + (value.of(b) ?? 0), 0) : 0
  const noun = (count: number) => `${count} ${kind}${count === 1 ? '' : 's'}`

  function openRow(event: MouseEvent<HTMLTableRowElement>, id: string) {
    if ((event.target as HTMLElement).closest('a,button') || window.getSelection()?.toString()) return
    navigate(`/bids/${id}`)
  }
  const heading = (key: SortKey, label: string = SORT_LABELS[key], className?: string) => {
    const on = sort?.key === key
    return <th scope="col" className={className} aria-sort={on ? sort.descending ? 'descending' : 'ascending' : 'none'}>
      <button type="button" onClick={() => change({ sort: sortParam({ key, descending: on && !sort.descending }) })}>{label} <UiIcon name={on ? sort.descending ? 'down' : 'up' : 'sort'} /></button>
    </th>
  }

  return <section className={`project-list is-${kind}s`}>
    <div className="project-heading">
      <div><h1>{title}</h1><div className="project-list-intro">{intro}</div></div>
      {action}
    </div>
    <div className="project-list-card open-list">
      <nav className="index-tabs" aria-label={`Which ${kind}s to show`}>
        {tabs.map(tab => <button key={tab.label} type="button" aria-pressed={tab.active} disabled={tab.disabled}
          onClick={() => change({ status: tab.params.status, view: tab.params.view }, false)}>{tab.label}<span>{tab.count ?? '—'}</span></button>)}
      </nav>
      <div className="project-list-tools">
        <label className="index-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
          <input type="search" aria-label={`Search ${kind}s`} placeholder="Name, number or contractor" value={query} onChange={e => { setQuery(e.target.value); change({ q: e.target.value }) }} /></label>
        {/* A filter that is already on stays visible, so the list is never short without a reason. */}
        {(!phone || contractor) && <select aria-label="Contractor" value={contractor} onChange={e => change({ contractor: e.target.value })}>
          <option value="">All contractors</option>
          {choices.map(name => <option key={name} value={name}>{name}</option>)}
          {(contractor === NO_CONTRACTOR || bids.some(b => !namesFor(b.id).length)) && <option value={NO_CONTRACTOR}>No contractor yet</option>}
        </select>}
        {(!phone || sort) && <select className="project-list-sort" aria-label="Sort by" value={sort ? sortParam(sort) : ''} onChange={e => change({ sort: e.target.value })}>
          <option value="">Usual order</option>
          {keys.flatMap(key => [false, true].map(descending => <option key={`${key}${descending}`} value={sortParam({ key, descending })}>{SORT_LABELS[key]}, {key === 'due' ? descending ? 'latest first' : 'soonest first' : key === 'value' ? descending ? 'highest first' : 'lowest first' : descending ? 'last to first' : 'first to last'}</option>))}
        </select>}
        {filtered && <button type="button" className="index-secondary" onClick={clear}>Clear</button>}
        <p role="status" className={filtered ? undefined : 'sr-only'}>{filtered ? `${found.length} of ${noun(bids.length)}` : noun(bids.length)}</p>
      </div>
      {next.failed && <p className="project-list-alert" role="alert">The next steps could not load. <button type="button" className="index-secondary" onClick={next.retry}>Try again</button></p>}
      {shown.length > 0 ? <table>
        <thead><tr>
          {heading('number', 'Number')}{heading('name')}{heading('contractor')}
          {kind === 'bid' && <>{heading('status')}{heading('due')}</>}
          <th scope="col">Next step</th>
          {seesMoney && heading('value', value.label, 'is-money')}
          {rowAction && <th scope="col"><span className="sr-only">Actions</span></th>}
        </tr></thead>
        {cards.map(card => <ListGroup key={card.title ?? ''} columns={columns} title={card.title} note={<>{noun(card.bids.length)}{total(card.bids) > 0 && `, ${fmtMoney(total(card.bids))}`}</>}>{card.bids.map(b => {
          const step = next.steps.get(b.id)
          const last = next.lastContact.get(b.id)
          return <tr key={b.id} className="is-link" onClick={event => openRow(event, b.id)}>
            <td className="is-number"><span className="code-text"><Found query={query} words>{b.job_number}</Found></span></td>
            <td className="is-name"><Link to={`/bids/${b.id}`}><Found query={query} words>{b.name}</Found></Link></td>
            <td className="is-contractor">{labelFor(b.id) ? <Found query={query} words>{labelFor(b.id)}</Found> : <span className="is-muted">No contractor yet</span>}</td>
            {kind === 'bid' && <><td className="is-status"><StatusBadge status={b.status} /></td><td className="is-due"><DueDate bid={b} /></td></>}
            <td className="is-next">{next.loading ? <i className="project-list-wait" aria-label="Loading" /> : <Step step={step} bid={b} />}{last && <LastContact last={last} />}</td>
            {seesMoney && <td className="is-money">{value.of(b) == null ? value.loading ? <i className="project-list-wait" aria-label="Loading" /> : '—' : fmtMoney(value.of(b))}{value.note?.(b)}</td>}
            {rowAction && <td className="is-action">{rowAction(b)}</td>}
          </tr>
        })}</ListGroup>)}
      </table> : <div className="project-list-empty">
        <h2>{filtered ? `No ${kind}s match` : empty.title}</h2>
        <p>{filtered ? 'Check the spelling, or look under another tab above.' : empty.text}</p>
        {filtered && <button type="button" className="index-secondary" onClick={clear}>Clear search and filters</button>}
      </div>}
    </div>
  </section>
}

function DueDate({ bid }: { bid: Bid }) {
  // Once a bid is out, what matters is how long the customer has had it.
  if (bid.status === 'sent' && bid.sent_at) return <span className="is-muted">Sent {fmtFollowUp(new Date(bid.sent_at))}</span>
  if (!bid.due_at) return <span className="is-muted">No due date</span>
  const [date, time] = fmtDueDate(bid.due_at).split(' · ')
  return <span className={isOverdue(bid) ? 'is-late' : bid.status === 'lost' ? 'is-muted' : undefined}>{isOverdue(bid) ? 'Overdue, ' : ''}<span className="due-date">{date}</span><small>{time}</small></span>
}

function Step({ step, bid }: { step: NextStep | null | undefined; bid: Bid }) {
  if (bid.completed_at) return <span className="is-muted">Completed {fmtFollowUp(new Date(bid.completed_at))}</span>
  if (!step) return <span className="is-muted">{bid.status === 'lost' ? bid.lost_reason || 'Lost' : '—'}</span>
  return <div className="next-step">
    {step.to ? <Link to={step.to}>{step.text}</Link> : <span>{step.text}</span>}
    {step.when && <small className={step.due ? 'is-due' : undefined}>{step.when}</small>}
    {step.detail && <small className="next-step-detail">{step.detail.replace(/\((\S+) /g, '($1\u00a0')}</small>}
  </div>
}
