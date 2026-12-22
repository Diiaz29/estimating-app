import { describe, expect, it } from 'vitest'
import { parseDay, toDay } from './schedule'
import { followUpHistory, wasSent, activityLabel, followUpSummary, reminderLabel, sortReminders, type FollowUp } from './proposalFollowUps'

const bid = { id: 'one', status: 'sent' as const, sent_at: '2026-12-10T12:00:00-06:00', followup_days: null }
const sent: FollowUp = { id: 'a', bid_id: bid.id, created_at: bid.sent_at, kind: 'sent', note: null, next_on: '2026-12-17', revision_number: 1 }
const call: FollowUp = { ...sent, id: 'b', kind: 'call', created_at: '2026-12-12T12:00:00-06:00', next_on: '2026-12-18', note: 'Try Friday.', revision_number: null }
const schedule: FollowUp = { ...call, id: 'c', kind: 'schedule', created_at: '2026-12-13T12:00:00-06:00', note: null, next_on: '2026-12-21' }

describe('proposal follow-ups', () => {
  it('keeps the existing bid interval or company interval for previous sends', () => {
    expect(toDay(followUpSummary(bid, [], 7).next!)).toBe('2026-12-17')
    expect(toDay(followUpSummary({ ...bid, followup_days: 3 }, [], 7).next!)).toBe('2026-12-13')
  })
  it('lets an explicit reminder override the last call without hiding the conversation', () => {
    const result = followUpSummary(bid, [schedule, call, sent], 7)
    expect(toDay(result.next!)).toBe('2026-12-21')
    expect(result.last).toBe(call)
    expect(activityLabel(result.sent!)).toBe('R1 sent')
  })
  it('retains the next appointment on a note without a date', () => {
    const note: FollowUp = { ...schedule, kind: 'note', note: 'Waiting on owner', next_on: null }
    const result = followUpSummary(bid, [note, call, sent], 7)
    expect(result.last).toBe(note)
    expect(toDay(result.next!)).toBe('2026-12-18')
  })
  it('ignores a previous proposal cycle and other bids when a new revision is sent', () => {
    const future = { ...bid, sent_at: '2026-12-20T12:00:00-06:00' }
    const result = followUpSummary(future, [{ ...call, created_at: future.sent_at, bid_id: 'other' }, schedule, call, sent], 7)
    expect(result.last).toBeUndefined()
    expect(result.sent).toBeUndefined()
    expect(toDay(result.next!)).toBe('2026-12-27')
  })
  it('recognizes legacy sends, but allows a newly signed revision to be marked sent', () => {
    const revision = { number: 1, signedAt: '2026-12-09T10:00:00-06:00' }
    expect(wasSent(bid, revision)).toBe(true)
    expect(wasSent(bid, revision, sent)).toBe(true)
    expect(wasSent(bid, { ...revision, number: 2 }, sent)).toBe(false)
    expect(wasSent(bid, { ...revision, signedAt: call.created_at })).toBe(false)
    expect(wasSent({ ...bid, status: 'working' }, revision)).toBe(false)
  })
  it('places a legacy sent date in chronological order without duplicating sends', () => {
    expect(followUpHistory(bid, [schedule, call]).map(activityLabel)).toEqual(['Follow-up scheduled', 'Call', 'Marked sent'])
    expect(followUpHistory(bid, [schedule, call, sent])).toEqual([schedule, call, sent])
  })
  it('removes reminders from closed bids', () => {
    expect(followUpSummary({ ...bid, status: 'won' }, [schedule], 7).next).toBeNull()
    expect(followUpSummary({ ...bid, status: 'lost' }, [call, sent], 7).next).toBeNull()
  })
  it('treats a date as a calendar day, even before the original sending time', () => {
    const today = parseDay('2026-12-17')
    expect(reminderLabel(followUpSummary(bid, [], 7).next, today).text).toBe('Due today')
    expect(reminderLabel(parseDay('2026-12-16'), today).text).toContain('Overdue')
    expect(reminderLabel(parseDay('2026-12-18'), today).due).toBe(false)
  })
  it('orders by the latest reminder, placing undated bids last', () => {
    const rows = [bid, { ...bid, id: 'none', sent_at: null }, { ...bid, id: 'other' }]
    const sorted = sortReminders(rows, new Map([[bid.id, [schedule]]]), 7)
    expect(sorted.map(row => row.id)).toEqual(['other', 'one', 'none'])
    expect(rows[0]).toBe(bid)
  })
})
