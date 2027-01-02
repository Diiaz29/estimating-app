import { needsAdminReview, reviewBelongsTo, canReviewEstimate, type ReviewQueueItem, type ReviewStage } from './bidReview'
import { followUpSummary, type FollowUp } from './proposalFollowUps'
import { eventOnDay, EVENT_KINDS, type CalendarEvent } from './calendar'
import { isWorkday, toDay } from './schedule'
import { profileName } from './profileName'
import { chargesFor, chargeSummary, type CardCharge } from './cardCharges'
import type { Bid } from './types'

export interface OpenRequest { id: string; bid_id: string | null; title: string; quantity: number; unit: string; created_at: string }
export type TodoKind = 'review' | 'returned' | 'send' | 'follow-up' | 'price' | 'order' | 'award' | 'receipt' | 'purchase'
export interface Todo {
  key: string
  kind: TodoKind
  title: string
  /** what the button says */
  action: string
  to: string
  when: string
  /** due today or earlier */
  due: boolean
  /** sort position, milliseconds; Infinity = no date */
  at: number
  bidId: string | null
  detail?: string
}

const dayNumber = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86_400_000
export const daysUntil = (date: Date, today: Date) => dayNumber(date) - dayNumber(today)

/** "2 days late", "Today", "Mon, 2:00 PM", "Jan 5" */
export function whenLabel(date: Date, today: Date, withTime = false): string {
  const days = daysUntil(date, today)
  if (days < 0) return `${-days} ${days === -1 ? 'day' : 'days'} late`
  const time = withTime ? `, ${date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}` : ''
  if (days === 0) return `Today${time}`
  if (days < 7) return date.toLocaleDateString(undefined, { weekday: 'short' }) + time
  return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
}

const shortDay = (iso: string) => new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

export interface TodoInput {
  today: Date
  userId?: string
  role: { isAdmin: boolean; canEdit: boolean; canManageBids: boolean; canSchedule: boolean }
  bids: Bid[]
  archived: ReadonlySet<string>
  /** bid id → assigned estimator, where one is recorded */
  estimators: ReadonlyMap<string, string | null>
  reviews: ReviewQueueItem[]
  /** every bid's review stage, including reviews this admin dismissed */
  stages: ReadonlyMap<string, ReviewStage>
  history: Map<string, FollowUp[]>
  followupDays: number
  requests: OpenRequest[]
  /** card charges with no receipt yet */
  charges: CardCharge[]
  /** charges in QuickBooks that nobody has said a job for */
  purchases?: { id: string; vendor: string; amount: number; date: string }[]
  /** active jobs with no recorded contract */
  unconfirmed: Bid[]
}

/** Everything waiting on this person: missing receipts, then the most overdue first. */
export function buildTodos(input: TodoInput): Todo[] {
  const { today, role, userId, stages } = input
  const todos: Todo[] = []
  const open = input.bids.filter(b => !input.archived.has(b.id))

  if (role.canEdit) for (const review of input.reviews) {
    if (!review.bid || !canReviewEstimate(review.bid)) continue
    const base = { bidId: review.bid_id, at: Date.parse(review.submitted_at), due: true, detail: review.note ?? undefined }
    if (role.isAdmin && needsAdminReview(review)) {
      const sign = review.stage === 'approved'
      const returned = review.stage === 'changes_requested'
      todos.push({ ...base, key: `review-${review.bid_id}`, kind: 'review',
        title: `${sign ? 'Sign the proposal for' : 'Review the estimate for'} ${review.bid.name}`,
        action: sign ? 'Open proposal' : 'Review estimate',
        to: `/bids/${review.bid_id}/${sign ? 'proposal' : review.revision_id ? `revisions/${review.revision_id}` : 'estimate'}`,
        detail: [review.submitter && `submitted by ${profileName(review.submitter)}`, returned && review.note].filter(Boolean).join(', '), when: `Waiting since ${shortDay(review.submitted_at)}` })
    } else if (review.stage === 'changes_requested' && review.reviewed_by !== null && reviewBelongsTo(review, userId)) {
      todos.push({ ...base, key: `returned-${review.bid_id}`, kind: 'returned', title: `Make the requested changes to ${review.bid.name}`,
        action: 'Open estimate', to: `/bids/${review.bid_id}/estimate`,
        at: Date.parse(review.reviewed_at ?? review.submitted_at), when: `Waiting since ${shortDay(review.reviewed_at ?? review.submitted_at)}` })
    }
  }
  const listed = new Set(todos.map(t => t.bidId))

  if (role.canManageBids) for (const bid of open) {
    if (bid.status === 'sent') {
      const { next } = followUpSummary(bid, input.history.get(bid.id) ?? [], input.followupDays)
      if (next && daysUntil(next, today) <= 0) todos.push({ key: `follow-${bid.id}`, kind: 'follow-up', title: `Follow up on ${bid.name}`,
        action: 'Log follow-up', to: `/bids/${bid.id}#follow-ups`, when: whenLabel(next, today), due: true, at: next.getTime(), bidId: bid.id })
      continue
    }
    if ((bid.status !== 'received' && bid.status !== 'working') || listed.has(bid.id)) continue
    const due = bid.due_at ? new Date(bid.due_at) : null
    const timing = { when: due ? whenLabel(due, today, true) : 'No due date', due: !!due && daysUntil(due, today) <= 0, at: due?.getTime() ?? Infinity, bidId: bid.id }
    const stage = stages.get(bid.id)
    if (stage === 'signed' && role.canEdit) {
      todos.push({ ...timing, key: `send-${bid.id}`, kind: 'send', title: `Send the proposal for ${bid.name}`, action: 'Open proposal', to: `/bids/${bid.id}/proposal` })
    }
    // Already with the reviewer
    if (stage === 'signed' || stage === 'ready' || stage === 'approved') continue
    // An estimator's list holds their own bids and the ones nobody has picked up.
    const estimator = input.estimators.get(bid.id) ?? null
    if (role.canEdit && !role.isAdmin && estimator && estimator !== userId) continue
    todos.push({ ...timing, key: `price-${bid.id}`, kind: 'price', title: `${!role.canEdit ? 'Bid due for' : bid.status === 'received' ? 'Start pricing' : 'Finish pricing'} ${bid.name}`,
      action: role.canEdit ? 'Open estimate' : 'Open bid', to: `/bids/${bid.id}${role.canEdit ? '/estimate' : ''}` })
  }

  if (role.canSchedule) {
    const groups = new Map<string | null, OpenRequest[]>()
    for (const request of input.requests) groups.set(request.bid_id, [...groups.get(request.bid_id) ?? [], request])
    for (const [bidId, items] of groups) {
      const name = bidId ? input.bids.find(b => b.id === bidId)?.name ?? 'a job' : 'the shop'
      const oldest = items.reduce((min, i) => i.created_at < min ? i.created_at : min, items[0].created_at)
      todos.push({ key: `order-${bidId ?? 'shop'}`, kind: 'order', title: `Order materials for ${name}`,
        detail: items.slice(0, 2).map(i => `${i.title} (${i.quantity} ${i.unit})`).join(', ') + (items.length > 2 ? `, and ${items.length - 2} more` : ''),
        action: 'Open orders', to: `/material-orders?job=${bidId ?? 'shop'}`, when: `Waiting since ${shortDay(oldest)}`, due: true, at: Date.parse(oldest), bidId })
    }
  }

  // One line for all of them: a full statement would otherwise bury everything else.
  const charges = chargesFor(input.charges, userId, role.isAdmin)
  if (charges.length) {
    const oldest = charges.reduce((min, c) => c.created_at < min ? c.created_at : min, charges[0].created_at)
    todos.push({ key: 'receipts', kind: 'receipt', bidId: null, title: charges.length === 1 ? `Upload the receipt for ${charges[0].merchant}` : `Upload ${charges.length} missing receipts`,
      detail: chargeSummary(charges), action: charges.length === 1 ? 'Upload receipt' : 'Upload receipts', to: '/receipts#card-charges',
      when: `Waiting since ${shortDay(oldest)}`, due: true, at: Date.parse(oldest) })
  }

  const purchases = input.purchases ?? []
  if (purchases.length) {
    const newest = [...purchases].sort((a, b) => b.date.localeCompare(a.date))
    todos.push({ key: 'purchases', kind: 'purchase', bidId: null, title: purchases.length === 1 ? 'Say which job a purchase was for' : `Say which job ${purchases.length} purchases were for`,
      detail: chargeSummary(newest.map(c => ({ merchant: c.vendor || 'No vendor name', amount: c.amount, charged_on: c.date })), 2), action: 'Pick jobs', to: '/finances?view=charges',
      when: 'From QuickBooks', due: false, at: 0 })
  }

  if (role.canEdit) for (const job of input.unconfirmed) {
    todos.push({ key: `award-${job.id}`, kind: 'award', title: `Record the contract for ${job.name}`, action: 'Record contract',
      to: `/bids/${job.id}#awarded-contract`, when: 'No due date', due: false, at: Infinity, bidId: job.id })
  }

  // Missing receipts and purchases with no job lead, so a long list of late bids never hides them.
  const first = (t: Todo) => t.kind === 'receipt' ? 2 : Number(t.kind === 'purchase')
  return todos.sort((a, b) => first(b) - first(a) || Number(b.due) - Number(a.due) || (a.at === b.at ? a.title.localeCompare(b.title) : a.at - b.at))
}

export type ScheduledDate = Pick<CalendarEvent, 'id' | 'bid_id' | 'kind' | 'event_date' | 'end_date'>
/** `last` is the job's most recent date, when it had one that has passed */
export interface UndatedJob { job: Bid; last: ScheduledDate | null }

/** Active jobs with no ready-to-ship or install date today or later. Jobs whose
 * dates have passed come first, longest ago at the top. */
export function jobsWithoutUpcomingDates(jobs: Bid[], dates: ScheduledDate[], today: Date): UndatedJob[] {
  const day = toDay(today)
  const end = (d: ScheduledDate) => d.end_date ?? d.event_date
  const found: UndatedJob[] = []
  for (const job of jobs) {
    if (job.status !== 'won' || job.completed_at) continue
    const own = dates.filter(d => d.bid_id === job.id && d.kind !== 'custom')
    if (own.some(d => end(d) >= day)) continue
    // On the same day, install is the later milestone.
    const last = own.reduce<ScheduledDate | null>((a, b) => !a || end(b) > end(a) || (end(b) === end(a) && b.kind === 'install') ? b : a, null)
    found.push({ job, last })
  }
  return found.sort((a, b) => Number(!a.last) - Number(!b.last)
    || (a.last && b.last ? end(a.last).localeCompare(end(b.last)) : 0) || a.job.name.localeCompare(b.job.name))
}

export interface AgendaDay { day: string; entries: { key: string; text: string; to: string; name: string; what: string | null; kind: CalendarEvent['kind']; bidId: string | null }[] }

/** The next seven days on the shared calendar. Quiet days off are left out. */
export function buildAgenda(today: Date, events: CalendarEvent[], jobs: ReadonlyMap<string, string>, holidays: Set<string>): AgendaDay[] {
  const days: AgendaDay[] = []
  for (let i = 0; i < 7; i++) {
    const date = new Date(today.getFullYear(), today.getMonth(), today.getDate() + i)
    const day = toDay(date)
    const working = isWorkday(date, holidays)
    const entries = events.filter(e => eventOnDay(e, day)).map(e => {
      const job = e.bid_id ? jobs.get(e.bid_id) : undefined
      const what = e.kind === 'custom' ? e.title : EVENT_KINDS[e.kind]
      return { key: e.id, text: job ? `${job}: ${what}` : e.title, to: '/schedule', name: job ?? e.title, what: job ? what : null, kind: e.kind, bidId: e.bid_id }
    })
    if (working || entries.length || i === 0) days.push({ day, entries })
  }
  return days
}
