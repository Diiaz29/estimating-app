import RollingMoney from '../components/RollingMoney'
import Loading from '../components/Loading'
import { useEffect, useMemo, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { FollowUpDialog, HistoryError, LastContact } from '../components/FollowUps'
import UiIcon from '../components/UiIcon'
import JobDateReminder from '../components/JobDateReminder'
import NewBidForm from '../components/NewBidForm'
import { useAuth } from '../lib/auth'
import { usePhone } from '../lib/phone'
import { useChargesToPlace } from '../lib/useChargeJobs'
import { loadBidArchives } from '../lib/bidArchives'
import { canReviewEstimate, reviewBelongsTo, reviewStageLabel, type ReviewQueueItem } from '../lib/bidReview'
import { fmtMoney } from '../lib/format'
import { jobSummary } from '../lib/jobReporting'
import { followUpSummary } from '../lib/proposalFollowUps'
import { setReviewDismissed } from '../lib/reviewDismissals'
import { useReviewNotifications } from '../lib/reviewNotificationsContext'
import { parseDay, toDay } from '../lib/schedule'
import { supabase } from '../lib/supabase'
import { buildAgenda, buildTodos, jobsWithoutUpcomingDates, type Todo } from '../lib/todo'
import type { Bid, Customer } from '../lib/types'
import { useProposalFollowUps } from '../lib/useProposalFollowUps'
import { initials, splitTodos, todayHeadline } from '../lib/todayView'
import { useToday } from '../lib/useToday'
import { useWonJobContracts } from '../lib/useWonJobContracts'
import { loadWorkingEstimateTotals } from '../lib/workingEstimates'
import Headline from '../components/Headline'
import '../today.css'

interface GcLink { bid_id: string; won_through: boolean; customer: { company: string } | null }
const FIRST_ROWS = 6
const TODO_ICON = { review: 'register', returned: 'pen', send: 'right', 'follow-up': 'phone', price: 'pen', order: 'cart', award: 'briefcase', receipt: 'receipt', purchase: 'cart' } as const
const dollars = (n: number) => `$${Math.round(n).toLocaleString()}`

export default function Dashboard() {
  const { session, isAdmin, canEdit, canManageBids, canSchedule, isOffice, seesMoney } = useAuth()
  const phone = usePhone()
  const userId = session?.user.id
  const navigate = useNavigate()
  const [archivedIds, setArchivedIds] = useState(new Set<string>())
  const [bids, setBids] = useState<Bid[] | null>(null)
  const [contactBid, setContactBid] = useState<Bid | null>(null)
  const [followupDays, setFollowupDays] = useState(7)
  const [gcLinks, setGcLinks] = useState<GcLink[]>([])
  const [customers, setCustomers] = useState<Customer[]>([])
  const [showNew, setShowNew] = useState(false)
  const [showAll, setShowAll] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [prices, setPrices] = useState(new Map<string, number>())
  const [dismissed, setDismissed] = useState<ReviewQueueItem | null>(null)
  const [dismissBusy, setDismissBusy] = useState(false)
  const [dismissError, setDismissError] = useState<string | null>(null)

  const [day, setDay] = useState(() => toDay(new Date()))
  useEffect(() => {
    // A tab left open overnight moves on to the new day when it is used again.
    const refresh = () => setDay(toDay(new Date()))
    window.addEventListener('focus', refresh)
    return () => window.removeEventListener('focus', refresh)
  }, [])
  const today = useMemo(() => parseDay(day), [day])
  const weekEnd = toDay(new Date(today.getFullYear(), today.getMonth(), today.getDate() + 6))

  useEffect(() => {
    Promise.all([supabase!.from('bids').select('*'), loadBidArchives()])
      .then(([{ data, error }, archives]) => {
        if (error) setError(error.message)
        else { setBids(data as Bid[]); setArchivedIds(archives.ids) }
      }).catch(() => setError('Refresh the page to try again.'))
    void supabase!.from('settings').select('value').eq('key', 'followup_days').single()
      .then(({ data }) => { if (data) setFollowupDays(Number(data.value)) })
    void supabase!.from('bid_customers').select('bid_id, won_through, customer:customers(company)')
      .then(({ data }) => { if (data) setGcLinks(data as unknown as GcLink[]) })
    void supabase!.from('customers').select('*').order('company')
      .then(({ data }) => { if (data) setCustomers(data as Customer[]) })
  }, [])

  const reviews = useReviewNotifications()
  const purchases = useChargesToPlace(isAdmin)
  const records = useToday(day, weekEnd, { canEdit, canSchedule, canDate: canSchedule || isOffice, canFile: canSchedule || isOffice })
  const sent = useMemo(() => (bids ?? []).filter(b => b.status === 'sent' && !archivedIds.has(b.id)), [bids, archivedIds])
  const feed = useProposalFollowUps(canManageBids ? sent.map(b => b.id) : [])
  const awards = useWonJobContracts(bids, seesMoney)

  // Same live totals as the Bids page, so one bid never shows two prices.
  useEffect(() => {
    if (!seesMoney || !canManageBids || !sent.length) return
    let current = true
    void loadWorkingEstimateTotals(sent).then(totals => { if (current) setPrices(totals) }).catch(() => { /* rows still work without a price */ })
    return () => { current = false }
  }, [sent, seesMoney, canManageBids])

  if (error) return <p className="today-notice" role="alert">Your bids could not be loaded. {error}</p>
  if (!bids) return <Loading />

  const jobs = bids.filter(b => b.status === 'won' && !b.completed_at)
  const awardsReady = seesMoney && !awards.loading && !awards.error
  const loading = records.loading || feed.loading || (canEdit && reviews.loading) || (seesMoney && awards.loading)
  const todos = buildTodos({
    today, userId, role: { isAdmin, canEdit, canManageBids, canSchedule },
    bids, archived: archivedIds, estimators: records.estimators, reviews: reviews.items, stages: records.stages,
    // Reminder dates come from the history, so don't guess them when it is missing.
    history: feed.history, followupDays, requests: records.requests, charges: records.charges, purchases,
    unconfirmed: awardsReady ? jobs.filter(j => !awards.contracts.has(j.id)) : [],
  }).filter(t => t.kind !== 'follow-up' || !feed.error)
  const firstRows = phone ? 4 : FIRST_ROWS
  const { pricing, rest } = splitTodos(todos)
  const visible = showAll ? rest : rest.slice(0, firstRows)
  const dueCount = todos.filter(t => t.due).length

  // An estimator can see where their submitted bids are; an admin has them in the list.
  const inReview = canEdit && !isAdmin
    ? reviews.items.filter(r => r.bid && canReviewEstimate(r.bid) && reviewBelongsTo(r, userId) && (r.stage === 'ready' || r.stage === 'approved')) : []

  const agenda = buildAgenda(today, records.events, new Map(jobs.map(j => [j.id, j.name])), records.holidays)
  const undated = records.jobDates ? jobsWithoutUpcomingDates(jobs.filter(j => !archivedIds.has(j.id)), records.jobDates, today) : []
  const summary = jobSummary(jobs, awards.contracts, awards.valueFor)
  const won = bids.filter(b => b.status === 'won').length
  const lost = bids.filter(b => b.status === 'lost').length

  // "won through" GC first; otherwise the first one attached; +N when bidding to several
  const contractor = (bidId: string) => {
    const links = gcLinks.filter(l => l.bid_id === bidId && l.customer)
    if (!links.length) return null
    const primary = links.find(l => l.won_through) ?? links[0]
    return `${primary.customer!.company}${links.length > 1 ? ` +${links.length - 1}` : ''}`
  }
  function detail(todo: Todo) {
    const bid = todo.bidId ? bids!.find(b => b.id === todo.bidId) : undefined
    const price = todo.kind === 'follow-up' && todo.bidId ? prices.get(todo.bidId) : undefined
    const sentOn = todo.kind === 'follow-up' && bid?.sent_at ? `sent ${new Date(bid.sent_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : null
    return [bid?.job_number, bid && contractor(bid.id), sentOn, price != null ? fmtMoney(price) : null, todo.detail].filter(Boolean).join(', ')
  }

  async function dismiss(item: ReviewQueueItem, value: boolean) {
    if (!userId || dismissBusy) return
    setDismissBusy(true); setDismissError(null)
    try { await setReviewDismissed(userId, item, value); setDismissed(value ? item : null) }
    catch (e) { setDismissError(e instanceof Error ? e.message : 'The notification could not be updated. Try again.') }
    finally { setDismissBusy(false) }
  }

  const contactNext = contactBid && followUpSummary(contactBid, feed.history.get(contactBid.id) ?? [], followupDays).next
  const [lead, more] = todayHeadline(agenda.find(d => d.day === day), dueCount)
  const first = todos.find(t => t.due)
  const firstName = first && (first.bidId ? bids.find(b => b.id === first.bidId)?.name : first.kind === 'receipt' ? 'receipts' : first.kind === 'purchase' ? 'your purchases' : 'the shop order')
  const followUp = new Map(todos.filter(t => t.kind === 'follow-up').map(t => [t.bidId, t]))
  // Overdue follow-ups first, then the ones that have waited longest.
  const waiting = [...sent].sort((a, b) => Number(followUp.has(b.id)) - Number(followUp.has(a.id)) || (a.sent_at ?? '').localeCompare(b.sent_at ?? ''))
  const waitingTotal = sent.every(b => prices.has(b.id)) ? sent.reduce((sum, b) => sum + prices.get(b.id)!, 0) : null
  const booked = new Set(agenda.flatMap(d => d.entries.map(e => e.bidId)))
  const bars = jobs.map(job => ({ job, value: awards.valueFor(job) })).filter((b): b is { job: Bid; value: number } => !!b.value).sort((a, b) => b.value - a.value).slice(0, 4)
  const tallest = Math.max(1, ...bars.map(b => b.value))

  const todoRow = (todo: Todo) => {
    const review = todo.kind === 'review' ? reviews.items.find(r => r.bid_id === todo.bidId) : undefined
    const bid = bids.find(b => b.id === todo.bidId)
    return <li key={todo.key}>
      <span className="dash-icon" aria-hidden="true"><UiIcon name={TODO_ICON[todo.kind]} /></span>
      <div className="dash-what">
        <Link to={todo.to}>{todo.kind === 'price' && bid ? bid.name : todo.title}</Link>
        <p>{detail(todo)}</p>
        <p><span className={todo.due ? 'dash-when is-due' : 'dash-when'}>{todo.kind === 'price' && !todo.due && todo.when !== 'No due date' ? `Due ${todo.when}` : todo.when}</span></p>
      </div>
      <div className="dash-do">
        <Link className="index-secondary" aria-label={`${todo.action}: ${todo.title}`} to={todo.to}>{todo.action.replace(/ (estimate|orders|proposal|bid)$/, '')}</Link>
        {review && <button className="today-dismiss" disabled={dismissBusy} aria-label={`Dismiss ${todo.title}`} title="Hide this for your account. A new review update will appear again." onClick={() => void dismiss(review, true)}>Dismiss</button>}
      </div>
    </li>
  }

  return (
    <div className="today dash">
      <header className="dash-head">
        <div>
          <p className="dash-date">{today.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
          <Headline lead={lead} loading={loading}>{loading ? 'Checking the rest…' : more}</Headline>
        </div>
        <div className="dash-actions">
          {canManageBids && <button className="index-secondary" onClick={() => setShowNew(true)}>New bid</button>}
          {first && !loading && (first.kind === 'follow-up'
            ? <button className="index-primary" onClick={() => setContactBid(bids.find(b => b.id === first.bidId)!)}><span>Start with {firstName}</span></button>
            : <Link className="index-primary" to={first.to}><span>Start with {firstName}</span></Link>)}
        </div>
      </header>

      {feed.error && <HistoryError retry={feed.retry} />}
      {canEdit && reviews.error && <p className="today-notice" role="alert">{reviews.error} <button className="index-secondary" onClick={reviews.reload}>Retry</button></p>}
      {records.failed.length > 0 && <p className="today-notice" role="alert">Could not load {records.failed.join(', ')}. This page may be missing something. <button className="index-secondary" onClick={records.retry}>Retry</button></p>}
      {seesMoney && awards.error && <p className="today-notice" role="alert">Contract values could not be loaded. Refresh to try again.</p>}
      {dismissError && <p className="today-notice" role="alert">{dismissError}</p>}
      {dismissed && <p className="today-notice" role="status">Notification dismissed. <button className="index-secondary" disabled={dismissBusy} onClick={() => void dismiss(dismissed, false)}>Undo</button></p>}

      <section className="dash-week-card" aria-label="This week on the calendar">
        <ol className="dash-week">{(phone ? agenda.filter(d => d.day === day || d.entries.length) : agenda).map(({ day: date, entries }) => <li key={date} className={date === day ? 'is-today' : undefined}>
          <h3>{parseDay(date).toLocaleDateString(undefined, { weekday: 'short' })} <b>{parseDay(date).getDate()}</b>{date === day && <small>Today</small>}</h3>
          {entries.slice(0, 4).map(e => <Link key={e.key} to={e.to}><strong>{e.name}</strong><span>{e.what ?? 'Shop calendar'}</span></Link>)}
          {entries.length > 4 && <Link to="/schedule"><span>{entries.length - 4} more</span></Link>}
          {!entries.length && <p>Nothing booked</p>}
        </li>)}</ol>
      </section>

      <JobDateReminder jobs={undated} detail={id => [bids.find(b => b.id === id)?.job_number, contractor(id)].filter(Boolean).join(', ')} />

      <div className="dash-columns">
        {(canEdit || canManageBids) && <section aria-labelledby="dash-pricing">
          <div className="dash-title"><h2 id="dash-pricing">To price</h2><Link to="/bids">All bids</Link></div>
          {pricing.length ? <ul className="dash-list">{pricing.slice(0, 6).map(todoRow)}</ul> : <p className="today-empty">{loading ? 'Checking…' : 'Nothing to price.'}</p>}
          {inReview.length > 0 && <><div className="dash-title"><h2>Waiting on review</h2></div>
            <ul className="dash-list">{inReview.map(r => <li key={r.bid_id}>
              <span className="dash-icon" aria-hidden="true"><UiIcon name="clock" /></span>
              <div className="dash-what"><Link to={`/bids/${r.bid_id}/estimate`}>{r.bid!.name}</Link><p><span className="code-text">{r.bid!.job_number}</span></p><p>{reviewStageLabel[r.stage]}</p></div>
            </li>)}</ul></>}
        </section>}

        {(seesMoney || canManageBids) && <section aria-labelledby={seesMoney ? 'dash-money' : 'dash-waiting'}>
          {seesMoney && <>
            <div className="dash-title"><h2 id="dash-money">Active contracts</h2><Link to="/jobs">{jobs.length} {jobs.length === 1 ? 'job' : 'jobs'}</Link></div>
            <div className="dash-money">
              <p><strong><RollingMoney>{summary.confirmedCount ? dollars(summary.confirmedValue) : '—'}</RollingMoney></strong><span>{awards.loading ? 'Loading contracts…' : summary.estimateCount ? `plus ${dollars(summary.estimateValue)} estimated` : summary.unavailable ? `${summary.unavailable} without a value` : 'confirmed'}</span></p>
              {bars.length > 1 && <ul className="dash-bars" aria-label="Largest active contracts">{bars.map(({ job, value }) => <li key={job.id} className={booked.has(job.id) ? 'is-booked' : undefined}>
                <Link to={`/bids/${job.id}`} title={job.name} aria-label={`${job.name}, ${dollars(value)}${booked.has(job.id) ? ', on the calendar this week' : ''}`}>
                  <span>${Math.round(value / 1000)}k</span><i style={{ height: `${Math.max(6, value / tallest * 72)}px` }} /><small className="code-text">{job.job_number}</small>
                </Link></li>)}</ul>}
              {bars.length > 1 && bars.some(b => booked.has(b.job.id)) && <p className="dash-key"><i /> On the calendar this week</p>}
            </div>
          </>}
          {canManageBids && <>
            <div className="dash-title"><h2 id="dash-waiting">Waiting on customers</h2><Link to="/bids?status=sent">{seesMoney && waitingTotal != null && sent.length ? dollars(waitingTotal) : `${sent.length} sent`}</Link></div>
            {waiting.length ? <ul className="dash-list">{waiting.slice(0, 5).map(bid => {
              const due = followUp.get(bid.id)
              const who = contractor(bid.id)
              return <li key={bid.id}>
                <span className="dash-avatar" aria-hidden="true">{initials(who ?? bid.name)}</span>
                <div className="dash-what"><Link to={`/bids/${bid.id}`}>{bid.name}</Link>
                  <p>{[who, bid.sent_at && `sent ${new Date(bid.sent_at).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`].filter(Boolean).join(', ')}</p>
                  {due && <p><span className="dash-when is-due">{due.when}</span></p>}
                  <LastContact last={followUpSummary(bid, feed.history.get(bid.id) ?? [], followupDays).last} /></div>
                <div className="dash-do">{prices.has(bid.id) && <b>{dollars(prices.get(bid.id)!)}</b>}
                  {due && <button className="index-secondary" aria-label={`Log follow-up for ${bid.name}`} onClick={() => setContactBid(bid)}>Log follow-up</button>}</div>
              </li>
            })}</ul> : <p className="today-empty">No bids are waiting on an answer.</p>}
          </>}
        </section>}

        <section aria-labelledby="dash-next">
          <div className="dash-title"><h2 id="dash-next">Do these next</h2></div>
          {!rest.length ? <p className="today-empty">{loading ? 'Checking…' : 'Nothing else needs you right now.'}</p> : <ul className="dash-list">{visible.map(todoRow)}</ul>}
          {rest.length > firstRows && <button className="index-secondary today-more" onClick={() => setShowAll(!showAll)}>{showAll ? 'Show fewer' : `Show ${rest.length - firstRows} more`}</button>}
          {won + lost > 0 && <p className="dash-rate"><strong>{Math.round(won / (won + lost) * 100)}%</strong> of answered bids won <Link to="/bids?status=lost">{lost} lost</Link></p>}
        </section>
      </div>

      {contactBid && <FollowUpDialog mode="log" bid={contactBid} next={contactNext}
        onClose={() => setContactBid(null)}
        onSaved={({ entry }) => { feed.add(entry); setContactBid(null) }} />}
      {showNew && <NewBidForm customers={customers} existingNumbers={bids.map(b => b.job_number)}
        onClose={() => setShowNew(false)} onCreated={newId => navigate(`/bids/${newId}`)} />}
    </div>
  )
}
