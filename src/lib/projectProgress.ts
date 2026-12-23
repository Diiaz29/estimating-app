import type { ReviewStage } from './bidReview'
import { followUpSummary } from './proposalFollowUps'
import { parseDay, type JobTask } from './schedule'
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

export interface NextStep {
  text: string
  /** "Since Dec 22", "2 days late", "Starts Mon" */
  when?: string
  due?: boolean
  to?: string
  action?: string
}

const STEP_TEXT: Record<Exclude<TodoKind, 'order' | 'price' | 'review'>, string> = {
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
    return { to: step.to, action: step.action, text: bid.status === 'received' ? 'Start pricing' : 'Finish the estimate and submit it for review' }
  }
  if (todo.kind === 'review') return { ...step, text: todo.action === 'Open proposal' ? 'Sign the approved proposal' : 'Review the submitted estimate' }
  if (todo.kind === 'order') return { ...step, text: `Order materials: ${todo.detail}` }
  return { ...step, text: STEP_TEXT[todo.kind] }
}

export interface ProjectStepInput extends Omit<TodoInput, 'bids' | 'archived' | 'unconfirmed'> {
  bid: Bid
  archived: boolean
  awardMissing: boolean
  tasks: Pick<JobTask, 'name' | 'start_date' | 'done'>[]
}

/** The one thing to do next on a project. Uses the same rules as the Today
 * screen, so the two never disagree, then says who or what it is waiting on. */
export function projectNextStep(input: ProjectStepInput): NextStep | null {
  const { bid, role, today, tasks } = input
  if (input.archived) return { text: 'Archived. Restore it from Details to work on it again.' }
  if (bid.status === 'lost' || bid.completed_at) return null
  const [todo] = buildTodos({ ...input, bids: [bid], archived: new Set(), unconfirmed: bid.status === 'won' && input.awardMissing ? [bid] : [] })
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
      ...(role.canManageBids ? { to: `/bids/${bid.id}#project-status`, action: 'Record the answer' } : {}) }
  }
  const schedule = `/bids/${bid.id}/schedule`
  if (!tasks.length) return role.canSchedule ? { text: 'Plan the job schedule', to: schedule, action: 'Open schedule' } : { text: 'Waiting on a job schedule' }
  const open = tasks.filter(t => !t.done).sort((a, b) => (a.start_date ?? '9999').localeCompare(b.start_date ?? '9999'))
  if (!open.length) return { text: 'Every scheduled task is done', ...(role.canEdit ? { to: '/jobs', action: 'Mark job complete' } : {}) }
  const start = open[0].start_date ? parseDay(open[0].start_date) : null
  const started = !!start && daysUntil(start, today) <= 0
  return { text: `${started ? 'Under way' : 'Next up'}: ${open[0].name}`, when: start && !started ? `Starts ${whenLabel(start, today)}` : `${tasks.length - open.length} of ${tasks.length} tasks done`,
    ...(role.canSchedule ? { to: schedule, action: 'Open schedule' } : {}) }
}
