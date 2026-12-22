import { FollowUpDialog, HistoryError, LastContact, Reminder } from '../components/FollowUps'
import { followUpSummary, sortReminders } from '../lib/proposalFollowUps'
import { useProposalFollowUps } from '../lib/useProposalFollowUps'
import { useWonJobContracts } from '../lib/useWonJobContracts'
import { jobSummary } from '../lib/jobReporting'
import ContractSummary from '../components/ContractSummary'
import { loadBidArchives } from '../lib/bidArchives'
import UiIcon from '../components/UiIcon'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { Bid, Customer } from '../lib/types'
import { ACTIVE_STATUSES, STATUSES, fmtDueDate, fmtMoney, isOverdue } from '../lib/format'
import StatusBadge from '../components/StatusBadge'
import NewBidForm from '../components/NewBidForm'
import { DashboardReviewNotifications } from '../components/BidReviewNotifications'

interface GcLink {
  bid_id: string
  won_through: boolean
  customer: { company: string } | null
}

export default function Dashboard() {
  const { canManageBids: canEdit, seesMoney } = useAuth()
  const navigate = useNavigate()
  const [archivedIds, setArchivedIds] = useState(new Set<string>())
  const [bids, setBids] = useState<Bid[] | null>(null)
  const [contactBid, setContactBid] = useState<Bid | null>(null)
  const feed = useProposalFollowUps(canEdit ? (bids ?? []).filter(b => b.status === 'sent' && !archivedIds.has(b.id)).map(b => b.id) : [])
  const [followupDays, setFollowupDays] = useState(7)
  const [gcLinks, setGcLinks] = useState<GcLink[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [showNew, setShowNew] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    Promise.all([supabase!.from('bids').select('*'), loadBidArchives()])
      .then(([{ data, error }, archives]) => {
        if (error) setError(error.message)
        else { setBids(data as Bid[]); setArchivedIds(archives.ids) }
      }).catch(() => setError('Could not load the dashboard. Please refresh.'))
    supabase!
      .from('settings')
      .select('value')
      .eq('key', 'followup_days')
      .single()
      .then(({ data }) => {
        if (data) setFollowupDays(Number(data.value))
      })
    supabase!
      .from('bid_customers')
      .select('bid_id, won_through, customer:customers(company)')
      .then(({ data }) => {
        if (data) setGcLinks(data as unknown as GcLink[])
      })
    supabase!
      .from('customers')
      .select('*')
      .order('company')
      .then(({ data }) => {
        if (data) setCustomers(data as Customer[])
      })
  }, [])

  const { loading: contractLoading, error: contractError, draftError, contracts, valueFor: jobValue, valueNote, isWorkingValue } = useWonJobContracts(bids, seesMoney)

  if (error) return <ErrorNote message={error} />
  if (!bids) return <p className="text-sm text-slate-500">Loading…</p>

  const active = bids.filter((b) => ACTIVE_STATUSES.includes(b.status) && !archivedIds.has(b.id))
  // dated bids first (soonest on top), then the ones with no due date so nothing hides
  const dueList = active
    .filter((b) => b.status !== 'sent')
    .sort((a, b) => {
      if (!a.due_at && !b.due_at) return 0
      if (!a.due_at) return 1
      if (!b.due_at) return -1
      return new Date(a.due_at).getTime() - new Date(b.due_at).getTime()
    })
    .slice(0, 8)
  const sentList = sortReminders(active.filter(b => b.status === 'sent'), feed.history, followupDays)

  const jobs = bids
    .filter((b) => b.status === 'won' && !b.completed_at)
    .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
  const summary = jobSummary(jobs, contracts, jobValue)

  // "won through" GC first; otherwise the first one attached; +N when bidding to several
  const gcLabel = (bidId: string) => {
    const links = gcLinks.filter((l) => l.bid_id === bidId && l.customer)
    if (links.length === 0) return null
    const primary = links.find((l) => l.won_through) ?? links[0]
    return `${primary.customer!.company}${links.length > 1 ? ` +${links.length - 1}` : ''}`
  }

  const won = bids.filter((b) => b.status === 'won').length
  const lost = bids.filter((b) => b.status === 'lost').length
  const winRate = won + lost > 0 ? Math.round((won / (won + lost)) * 100) : null

  return (
    <div className="zaid-page zaid-dashboard space-y-6">
      <div className="construction-page-heading"><div><h1>Dashboard</h1><p>Bids to finish, proposals to follow up, and work in the shop.</p></div><div className="construction-heading-actions"><Link className="index-secondary" to="/bids">Bid register</Link>{canEdit && <button className="index-primary" onClick={() => setShowNew(true)}>+ New bid</button>}</div></div>
      <DashboardReviewNotifications />
      {seesMoney && contractError && <p role="alert">Contract values could not be loaded. Refresh to retry.</p>}
      {draftError && <p role="status">Working estimates are unavailable. Refresh to retry.</p>}
      <div className="construction-overview">
      {/* Pipeline counts */}
      <section className="zaid-pipeline">
        <SectionTitle>Pipeline</SectionTitle>
        <div className="grid grid-cols-3 gap-2">
          {STATUSES.filter((s) => ACTIVE_STATUSES.includes(s.value)).map((s) => {
            const inStage = active.filter((b) => b.status === s.value)
            const value = inStage.reduce((sum, b) => sum + (b.bid_value ?? 0), 0)
            return (
              <Link
                key={s.value}
                to={`/bids?status=${s.value}`}
                className="rounded-lg border-2 border-slate-800 bg-white p-3 shadow-[3px_3px_0_0_rgba(15,23,42,0.12)] hover:-translate-y-0.5 transition-transform"
              >
                <div className="font-mono text-[11px] uppercase tracking-widest text-slate-500">
                  {s.label}
                </div>
                <div className="mt-1 flex items-baseline gap-2">
                  <span className="text-2xl font-semibold tabular-nums">{inStage.length}</span>
                  <span className="min-w-0 truncate text-xs text-slate-500 tabular-nums">
                  {value > 0 && seesMoney ? fmtMoney(value) : ' '}
                  </span>
                </div>
              </Link>
            )
          })}
        </div>
      </section>

      <div className="construction-overview-column">
      {/* Due soon */}
      <section className="zaid-due-index">
        <div className="mb-2 flex items-center">
          <SectionTitle>Bids</SectionTitle>
          {canEdit && (
            <button
              onClick={() => setShowNew(true)}
              className="ml-auto rounded-md bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-slate-700"
            >
              + New bid
            </button>
          )}
        </div>
        {dueList.length === 0 ? (
          <EmptyNote>
            Nothing in the pipeline.{' '}
            <Link to="/bids" className="underline">
              Add a bid
            </Link>
            .
          </EmptyNote>
        ) : (
          <div className="overflow-hidden rounded-lg border-2 border-slate-800 bg-white">
            {dueList.map((b, i) => {
              const overdue = isOverdue(b)
              return (
                <div
                  key={b.id}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 ${
                    i > 0 ? 'border-t border-slate-200' : ''
                  }`}
                >
                  <Link to={`/bids/${b.id}`} className="flex min-w-0 flex-1 basis-48 items-center gap-3 hover:underline">
                    <span className="whitespace-nowrap font-mono text-xs text-slate-500">{b.job_number}</span>
                    <span className="min-w-0 truncate text-sm font-medium">{b.name}</span>
                    {gcLabel(b.id) && (
                      <span className="hidden min-w-0 truncate text-xs text-slate-400 sm:block">{gcLabel(b.id)}</span>
                    )}
                  </Link>
                  <StatusBadge status={b.status} />
                  <span
                    className={`whitespace-nowrap text-xs tabular-nums ${
                      overdue ? 'font-semibold text-red-600' : 'text-slate-500'
                    }`}
                  >
                    {overdue ? '⚠︎ ' : ''}
                    {b.due_at ? fmtDueDate(b.due_at) : 'no due date'}
                  </span>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Active jobs (won work) */}
      {jobs.length > 0 && (
        <section className="zaid-job-index">
          <div className="mb-2 flex items-baseline">
            <SectionTitle>Jobs</SectionTitle>
            {seesMoney && <div className="ml-3 flex flex-col text-sm">
              <ContractSummary summary={summary} loading={contractLoading} error={contractError} />
              {!contractLoading && !contractError && summary.unconfirmedCount > 0 &&
                <Link className="text-xs underline underline-offset-2" to="/jobs?view=unconfirmed">{summary.unconfirmedCount} unconfirmed</Link>}
            </div>}
            <Link to="/jobs" className="ml-auto text-xs text-slate-500 underline hover:text-slate-900">
              All jobs <UiIcon name="right" />
            </Link>
          </div>
          <div className="overflow-hidden rounded-lg border-2 border-slate-800 bg-white">
            {jobs.map((b, i) => (
              <div
                key={b.id}
                className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 ${
                  i > 0 ? 'border-t border-slate-200' : ''
                }`}
              >
                <Link to={`/bids/${b.id}`} className="order-1 flex min-w-0 flex-1 basis-48 items-center gap-3 hover:underline">
                  <span className="whitespace-nowrap font-mono text-xs text-slate-500">{b.job_number}</span>
                  <span className="min-w-0 truncate text-sm font-medium">{b.name}</span>
                  {gcLabel(b.id) && (
                    <span className="hidden min-w-0 truncate text-xs text-slate-400 sm:block">{gcLabel(b.id)}</span>
                  )}
                </Link>
                {seesMoney && (
                  <span className="order-2 ml-auto text-sm font-semibold tabular-nums sm:order-3 sm:ml-0">
                    {contractLoading ? 'Loading…' : jobValue(b) != null ? fmtMoney(jobValue(b)) : '—'}
                    {isWorkingValue(b) && <small className="block font-normal">Estimate</small>}
                    {valueNote(b) && <small className="block font-normal text-slate-500">{valueNote(b)}</small>}
                  </span>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      

      </div>
      <div className="construction-overview-column">
      {/* Sent — waiting on an answer */}
      {sentList.length > 0 && (
        <section className="zaid-followups">
          <div className="follow-up-title"><SectionTitle>Sent — follow up</SectionTitle>
            {sentList.length > 8 && <Link to="/bids?status=sent">All {sentList.length} sent bids <UiIcon name="right" /></Link>}
          </div>
          {feed.error && <HistoryError retry={feed.retry} />}
          <div className="overflow-hidden rounded-lg border-2 border-slate-800 bg-white">
            {sentList.slice(0, 8).map((b, i) => {
              const { next, last } = followUpSummary(b, feed.history.get(b.id) ?? [], followupDays)
              return (
                <div
                  key={b.id}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 ${
                    i > 0 ? 'border-t border-slate-200' : ''
                  }`}
                >
                  <Link to={`/bids/${b.id}`} className="order-1 flex min-w-0 flex-1 basis-48 items-center gap-3 hover:underline">
                    <span className="whitespace-nowrap font-mono text-xs text-slate-500">{b.job_number}</span>
                    <span className="min-w-0 truncate text-sm font-medium">{b.name}</span>
                    {gcLabel(b.id) && (
                      <span className="hidden min-w-0 truncate text-xs text-slate-400 sm:block">{gcLabel(b.id)}</span>
                    )}
                  </Link>
                  {seesMoney && b.bid_value != null && (
                    <span className="order-2 ml-auto text-xs tabular-nums text-slate-500 sm:order-3 sm:ml-0">
                      {fmtMoney(b.bid_value)}
                    </span>
                  )}
                  {!feed.error && !feed.loading && <>
                    <LastContact last={last} />
                    <div className="dashboard-reminder">
                      <Reminder next={next} />
                      {canEdit && <button type="button" className="index-secondary" aria-label={'Log follow-up for ' + b.name} onClick={() => setContactBid(b)}>Log follow-up</button>}
                    </div>
                  </>}
                </div>
              )
            })}
          </div>
        </section>
      )}

      {contactBid && <FollowUpDialog mode="log" bid={contactBid}
        next={followUpSummary(contactBid, feed.history.get(contactBid.id) ?? [], followupDays).next}
        onClose={() => setContactBid(null)}
        onSaved={({ entry }) => { feed.add(entry); setContactBid(null) }} />}

      {/* Win rate */}
      <section className="zaid-track-record">
        <SectionTitle>Track record</SectionTitle>
        <div className="grid grid-cols-3 gap-2">
          <Stat label="Won" value={String(won)} to="/jobs" />
          <Stat label="Lost" value={String(lost)} to="/bids?status=lost" />
          <Stat label="Win rate" value={winRate === null ? '—' : `${winRate}%`} />
        </div>
      </section>
      </div>
      </div>
      {showNew && (
        <NewBidForm
          customers={customers}
          existingNumbers={bids.map((b) => b.job_number)}
          onClose={() => setShowNew(false)}
          onCreated={(newId) => navigate(`/bids/${newId}`)}
        />
      )}
    </div>
  )
}

function SectionTitle({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-2 font-mono text-[11px] uppercase tracking-widest text-slate-500">
      {children}
    </h2>
  )
}

function Stat({ label, value, to }: { label: string; value: string; to?: string }) {
  const inner = (
    <>
      <div className="font-mono text-[11px] uppercase tracking-widest text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-semibold tabular-nums">{value}</div>
    </>
  )
  const cls =
    'flex-1 rounded-lg border-2 border-slate-800 bg-white p-3 shadow-[3px_3px_0_0_rgba(15,23,42,0.12)]'
  if (to) {
    return (
      <Link to={to} className={`${cls} hover:-translate-y-0.5 transition-transform`}>
        {inner}
      </Link>
    )
  }
  return <div className={cls}>{inner}</div>
}

function EmptyNote({ children }: { children: React.ReactNode }) {
  return (
    <p className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-4 text-sm text-slate-500">
      {children}
    </p>
  )
}

function ErrorNote({ message }: { message: string }) {
  return (
    <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">
      Couldn't load data: {message}
      <br />
      <span className="text-xs">
        If this says a table doesn't exist, the database setup step hasn't run yet.
      </span>
    </p>
  )
}
