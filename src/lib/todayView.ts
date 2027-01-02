import { daysUntil, type AgendaDay, type Todo } from './todo'
import { parseDay, toDay } from './schedule'
import type { JobDate } from './projectProgress'
import type { Bid } from './types'

/** The big sentence at the top of Today: what is happening, then how much is waiting. */
export function todayHeadline(today: AgendaDay | undefined, waiting: number): [string, string] {
  const entries = today?.entries ?? []
  const [only] = entries
  const lead = !only ? 'Nothing booked today.'
    : entries.length > 1 ? `${entries.length} things on the calendar today.`
    : only.kind === 'install' ? `Installing ${only.name} today.`
    : only.kind === 'build' ? `${only.name} ships today.`
    : `${only.name} today.`
  return [lead, waiting === 0 ? 'You are caught up.' : `${waiting} ${waiting === 1 ? 'thing needs' : 'things need'} you.`]
}

/** Today's list in two groups. Follow-ups are left out: they sit on the bids waiting on customers. */
export function splitTodos(todos: Todo[]) {
  const pricing = (t: Todo) => t.kind === 'price' || t.kind === 'send' || t.kind === 'returned'
  return { pricing: todos.filter(pricing), rest: todos.filter(t => !pricing(t) && t.kind !== 'follow-up') }
}

/** Two letters for the round badge beside a name. */
export function initials(name: string): string {
  const words = name.replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/).filter(Boolean)
  return ((words[0]?.[0] ?? '') + (words[1]?.[0] ?? '')).toUpperCase()
}

export interface Clock { label: string; parts: [number | string, string][]; late?: boolean }
const HOUR = 3_600_000

/** The one big figure on a project's heading: time left on a bid, days waiting on
 * an answer, or days until a job ships or installs. Null when no date says. */
export function projectClock(bid: Pick<Bid, 'status' | 'due_at' | 'sent_at' | 'completed_at'>, dates: JobDate[], now: Date): Clock | null {
  if (bid.status === 'received' || bid.status === 'working') {
    if (!bid.due_at) return null
    const left = Date.parse(bid.due_at) - now.getTime()
    const hours = Math.floor(Math.abs(left) / HOUR)
    const parts: Clock['parts'] = hours >= 24 ? [[Math.floor(hours / 24), 'd'], [hours % 24, 'h']] : [[hours, 'h'], [Math.floor(Math.abs(left) % HOUR / 60_000), 'm']]
    return left < 0 ? { label: 'Overdue by', parts, late: true } : { label: 'Due in', parts }
  }
  if (bid.status === 'sent' && bid.sent_at) {
    const days = Math.max(0, -daysUntil(new Date(bid.sent_at), now))
    return { label: 'Waiting on an answer', parts: [[days, days === 1 ? 'day' : 'days']] }
  }
  if (bid.status !== 'won' || bid.completed_at) return null
  const day = toDay(now)
  const [next] = dates.filter(d => d.kind !== 'custom' && (d.end_date ?? d.event_date) >= day).sort((a, b) => a.event_date.localeCompare(b.event_date))
  if (!next) return null
  const days = daysUntil(parseDay(next.event_date), now)
  const install = next.kind === 'install'
  if (days <= 0) return { label: install ? 'Installing' : 'Ready to ship', parts: [['Today', '']] }
  return { label: install ? 'Installs in' : 'Ready to ship in', parts: [[days, days === 1 ? 'day' : 'days']] }
}
