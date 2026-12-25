import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from './calendar'
import { dayOfEvent, nextEventDay, weekLanes } from './calendarLanes'

const week = ['2026-12-20', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26']
const event = (id: string, from: string, to = from, bid = 'job'): CalendarEvent =>
  ({ id, bid_id: bid, kind: 'install', title: id, event_date: from, end_date: to, event_time: null, notes: '' })
const lanes = (events: CalendarEvent[]) => Object.fromEntries(weekLanes(week, events).map(p => [p.event.id, [p.start, p.days, p.lane, p.begins, p.ends]]))

describe('calendar weeks', () => {
  it('draws one bar per event and clips it to the week', () => {
    expect(lanes([event('a', '2026-12-18', '2026-12-21'), event('b', '2026-12-25', '2026-12-29'), event('away', '2027-01-02')]))
      .toEqual({ a: [0, 2, 0, false, true], b: [5, 2, 0, true, false] })
  })

  it('never puts overlapping events in the same row, and reuses a free one', () => {
    expect(lanes([event('short', '2026-12-21'), event('long', '2026-12-21', '2026-12-23'), event('after', '2026-12-22', '2026-12-24'), event('later', '2026-12-24')]))
      .toEqual({ long: [1, 3, 0, true, true], short: [1, 1, 1, true, true], after: [2, 3, 1, true, true], later: [4, 1, 0, true, true] })
  })

  it('says which day of a longer event it is, across a clock change', () => {
    expect(dayOfEvent(event('a', '2026-03-07', '2026-03-09'), '2026-03-09')).toBe('Day 3 of 3')
    expect(dayOfEvent(event('a', '2026-03-07'), '2026-03-07')).toBe('')
  })

  it('finds a job’s next day', () => {
    const events = [event('old', '2026-12-01'), event('now', '2026-12-20', '2026-12-28'), event('next', '2027-01-05'), event('other', '2026-12-26', '2026-12-26', 'x')]
    expect(nextEventDay(events, 'job', '2026-12-25')).toBe('2026-12-25')
    expect(nextEventDay(events.slice(2), 'job', '2026-12-25')).toBe('2027-01-05')
    expect(nextEventDay(events, 'none', '2026-12-25')).toBeNull()
  })
})
