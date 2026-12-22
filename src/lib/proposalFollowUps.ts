import { fmtFollowUp, followUpAt } from './format'
import { parseDay, toDay } from './schedule'
import type { Bid } from './types'

export const followUpKinds = { call: 'Call', email: 'Email', note: 'Note', schedule: 'Schedule only', sent: 'Proposal sent' }
export type FollowUpKind = keyof typeof followUpKinds
export interface FollowUp {
  id: string
  bid_id: string
  kind: FollowUpKind
  note: string | null
  next_on: string | null
  revision_number: number | null
  created_at: string
}
type FollowUpBid = Pick<Bid, 'id' | 'status' | 'sent_at' | 'followup_days'>

// History comes newest first. Only the current sending cycle controls reminders.
export function followUpSummary(bid: FollowUpBid, entries: readonly FollowUp[], defaultDays: number) {
  const sentAt = bid.sent_at ? Date.parse(bid.sent_at) : 0
  const current = bid.status !== 'sent' ? [] : entries.filter(e => e.bid_id === bid.id && Date.parse(e.created_at) >= sentAt)
  const scheduled = current.find(e => e.next_on != null)
  const next = scheduled?.next_on ? parseDay(scheduled.next_on) : followUpAt(bid, defaultDays)
  const last = current.find(e => e.note && e.kind !== 'schedule' && e.kind !== 'sent')
  const sent = current.find(e => e.kind === 'sent')
  return { next, last, sent }
}

// Bids marked Sent through Details or before tracking began have a timestamp
// but no revision event. Never restart their reminder for an older signature.
export function wasSent(bid: FollowUpBid, revision: { number: number; signedAt: string | null }, sent?: FollowUp) {
  if (bid.status !== 'sent' || !bid.sent_at) return false
  if (revision.signedAt && Date.parse(revision.signedAt) > Date.parse(bid.sent_at)) return false
  return !sent || sent.revision_number === revision.number
}

export function followUpHistory(bid: FollowUpBid, entries: FollowUp[]) {
  const time = bid.sent_at
  if (!time || entries.some(e => e.kind === 'sent' && Date.parse(e.created_at) === Date.parse(time))) return entries
  const sent: FollowUp = {
    id: 'legacy', bid_id: bid.id, created_at: time, kind: 'sent', note: null, next_on: null, revision_number: null,
  }
  return [...entries, sent].sort((a,b) => Date.parse(b.created_at) - Date.parse(a.created_at))
}

export function reminderLabel(date: Date | null, today = new Date()) {
  if (!date) return { text: 'No follow-up date', due: false }
  const day = toDay(date)
  const now = toDay(today)
  if (day < now) return { text: 'Overdue · ' + fmtFollowUp(date), due: true }
  if (day === now) return { text: 'Due today', due: true }
  return { text: 'Follow up ' + fmtFollowUp(date), due: false }
}

export function sortReminders<T extends FollowUpBid>(bids: T[], entries: Map<string, FollowUp[]>, defaultDays: number) {
  const due = (bid: T) => followUpSummary(bid, entries.get(bid.id) ?? [], defaultDays).next?.getTime() ?? Infinity
  return bids.slice().sort((a, b) => due(a) - due(b))
}

export function activityLabel(row: FollowUp) {
  if (row.kind === 'sent') return row.revision_number == null ? 'Marked sent' : 'R' + row.revision_number + ' sent'
  return row.kind === 'schedule' ? 'Follow-up scheduled' : followUpKinds[row.kind]
}
