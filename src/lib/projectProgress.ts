import type { ReviewStage } from './bidReview'
import { EVENT_KINDS, type CalendarEvent } from './calendar'
import { followUpSummary } from './proposalFollowUps'
import { parseDay, toDay } from './schedule'
import { buildTodos, daysUntil, whenLabel, type Todo, type TodoInput, type TodoKind } from './todo'
import type { Bid } from './types'

export const PROJECT_STAGES = ['Received', 'Pricing', 'Review', 'Sent', 'Won', 'Complete'] as const

/** Where a project is on the stage bar. A lost bid stopped at Sent. */
export function projectStage(bid: Pick<Bid, 'status' | 'completed_at'>, review: ReviewStage | null): number {
  if (bid.status === 'won') return bid.completed_at ? 5 : 4
  if (bid.status === 'sent' || bid.status === 'lost') return 3
  if (review === 'ready' || review === 'approved' || review === 'signed') return 2
  return bid.status === 'working' || review ? 1 : 0
}

/** What moving the dot on the stage bar to another stage would do. Review and
 * Complete are not statuses, so a stage that can't simply be set says why. */
export type StageMove =
  | { kind: 'status'; status: 'received' | 'working' | 'sent' }
  | { kind: 'win' }
  | { kind: 'complete' }
  | { kind: 'reopen' }
  | { kind: 'blocked'; why: string; proposal?: boolean }

export function stageMove(bid: Pick<Bid, 'status' | 'completed_at'>, review: ReviewStage | null, archived: boolean, target: number): StageMove | null {
  if (target === projectStage(bid, review)) return null
  if (bid.status === 'won' && bid.completed_at) {
    return target === 4 ? { kind: 'reopen' } : { kind: 'blocked', why: 'This job is complete. Move it back to Won first.' }
  }
  if (target === 5) return bid.status === 'won' ? { kind: 'complete' } : { kind: 'blocked', why: 'Mark this bid won before you complete it.' }
  if (target === 4) return archived ? { kind: 'blocked', why: 'Restore this archived bid before marking it won.' } : { kind: 'win' }
  if (target === 3) return { kind: 'status', status: 'sent' }
  const status = target === 0 ? 'received' : 'working'
  // The review decides the stage too, so only offer a move that would land where the dot was dropped.
  if (projectStage({ status, completed_at: null }, review) === target) return { kind: 'status', status }
  if (target === 2) return { kind: 'blocked', why: 'A bid moves to Review when its estimate is submitted.', proposal: true }
  if (target === 1) return { kind: 'blocked', why: 'This estimate was submitted for review. It goes back to Pricing when changes are requested.', proposal: true }
  return { kind: 'blocked', why: 'This estimate was already submitted for review, so the bid can’t go back to Received.' }
}

export interface NextStep {
  text: string
  /** what the step is about, such as the material to order */
  detail?: string
  /** "Since Dec 22", "2 days late", "Starts Mon" */
  when?: string
  due?: boolean
  to?: string
  action?: string
}

const STEP_TEXT: Record<Exclude<TodoKind, 'order' | 'price' | 'review' | 'receipt' | 'purchase'>, string> = {
  returned: 'Make the requested changes',
  send: 'Send the signed proposal',
  'follow-up': 'Follow up with the customer',
  award: 'Record the accepted contract',
}

function describe(todo: Todo, bid: Bid, canEdit: boolean): NextStep {
  const step = { to: todo.to, action: todo.action, due: todo.due, when: todo.at === Infinity ? undefined : todo.when }
  if (todo.kind === 'price') {
    // The heading already shows the due date.
    if (!canEdit) return { text: 'Waiting on the estimate' }
    return { to: step.to, action: step.action, text: bid.status === 'received' ? 'Start pricing' : 'Finish and submit for review' }
  }
  if (todo.kind === 'review') return { ...step, text: todo.action === 'Open proposal' ? 'Sign the approved proposal' : 'Review the submitted estimate' }
  if (todo.kind === 'receipt' || todo.kind === 'purchase') return { ...step, text: todo.title }
  if (todo.kind === 'order') return { ...step, text: 'Order materials', detail: todo.detail }
  return { ...step, text: STEP_TEXT[todo.kind] }
}

/** A job's place on the shared calendar */
export type JobDate = Pick<CalendarEvent, 'kind' | 'event_date' | 'end_date'>
const lastDay = (date: JobDate) => date.end_date ?? date.event_date

export interface ProjectStepInput extends Omit<TodoInput, 'bids' | 'archived' | 'unconfirmed' | 'charges'> {
  bid: Bid
  archived: boolean
  awardMissing: boolean
  dates: JobDate[]
}

/** The one thing to do next on a project. Uses the same rules as the Today
 * screen, so the two never disagree, then says who or what it is waiting on. */
export function projectNextStep(input: ProjectStepInput): NextStep | null {
  const { bid, role, today } = input
  if (input.archived) return { text: 'Archived. Restore it from Details to work on it again.' }
  if (bid.status === 'lost' || bid.completed_at) return null
  // a card charge has no job until its receipt is filed
  const [todo] = buildTodos({ ...input, charges: [], bids: [bid], archived: new Set(), unconfirmed: bid.status === 'won' && input.awardMissing ? [bid] : [] })
  if (todo) return describe(todo, bid, role.canEdit)

  if (bid.status === 'received' || bid.status === 'working') {
    const stage = input.stages.get(bid.id)
    if (stage === 'ready') return { text: 'Waiting for an admin to review the estimate' }
    if (stage === 'approved') return { text: 'Waiting for an admin to sign the proposal' }
    if (stage === 'signed') return { text: 'The signed proposal is ready to send' }
    return { text: 'Waiting on the estimate' }
  }
  if (bid.status === 'sent') {
    const { next } = followUpSummary(bid, input.history.get(bid.id) ?? [], input.followupDays)
    return { text: 'Waiting on the customer', when: next && daysUntil(next, today) > 0 ? `Follow up ${whenLabel(next, today)}` : undefined,
      ...(role.canManageBids ? { to: `/bids/${bid.id}#customer-answer`, action: 'Record the answer' } : {}) }
  }
  // Jobs run on the shared calendar. With nothing coming up there is no step to
  // show, because a past date says nothing about what is left to do.
  const day = toDay(today)
  const [date] = input.dates.filter(d => d.kind !== 'custom' && lastDay(d) >= day).sort((a, b) => a.event_date.localeCompare(b.event_date))
  if (!date) return null
  const when = date.event_date > day ? whenLabel(parseDay(date.event_date), today)
    : lastDay(date) === day ? 'Today' : `Through ${whenLabel(parseDay(lastDay(date)), today)}`
  return { text: EVENT_KINDS[date.kind], when, to: '/schedule', action: 'Open calendar' }
}
