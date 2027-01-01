import { describe, expect, it } from 'vitest'
import { initials, projectClock, splitTodos, todayHeadline } from './todayView'
import type { AgendaDay, Todo } from './todo'

const now = new Date(2026, 11, 31, 9, 0)
const entry = (kind: 'install' | 'build' | 'custom', name = 'Library') => ({ key: name, text: name, to: '/schedule', name, what: null, kind, bidId: null })
const day = (...entries: AgendaDay['entries']): AgendaDay => ({ day: '2026-12-31', entries })
const bid = (fields: object) => ({ status: 'working', due_at: null, sent_at: null, completed_at: null, ...fields }) as Parameters<typeof projectClock>[0]

describe('today headline', () => {
  it('says what is happening, then what is waiting', () => {
    expect(todayHeadline(day(entry('install')), 2)).toEqual(['Installing Library today.', '2 things need you.'])
    expect(todayHeadline(day(entry('build')), 1)).toEqual(['Library ships today.', '1 thing needs you.'])
    expect(todayHeadline(day(entry('install'), entry('custom')), 0)).toEqual(['2 things on the calendar today.', 'You are caught up.'])
    expect(todayHeadline(undefined, 0)[0]).toBe('Nothing booked today.')
  })
  it('puts every to-do in one group, except follow-ups', () => {
    const todos = (['price', 'send', 'returned', 'order', 'review', 'receipt', 'award', 'follow-up'] as const).map(kind => ({ kind }) as Todo)
    const { pricing, rest } = splitTodos(todos)
    expect(pricing.map(t => t.kind)).toEqual(['price', 'send', 'returned'])
    expect(rest.map(t => t.kind)).toEqual(['order', 'review', 'receipt', 'award'])
  })
  it('makes initials', () => {
    expect([initials('Cedar & Main Construction'), initials('Lakeline'), initials('')]).toEqual(['CM', 'L', ''])
  })
})

describe('project clock', () => {
  it('counts down to the due date, and up once it is past', () => {
    expect(projectClock(bid({ due_at: new Date(2027, 0, 2, 12, 0).toISOString() }), [], now)).toEqual({ label: 'Due in', parts: [[2, 'd'], [3, 'h']] })
    expect(projectClock(bid({ due_at: new Date(2026, 11, 31, 11, 30).toISOString() }), [], now)).toEqual({ label: 'Due in', parts: [[2, 'h'], [30, 'm']] })
    expect(projectClock(bid({ due_at: new Date(2026, 11, 30, 8, 0).toISOString() }), [], now)).toMatchObject({ label: 'Overdue by', late: true, parts: [[1, 'd'], [1, 'h']] })
    expect(projectClock(bid({}), [], now)).toBeNull()
  })
  it('counts days since a bid was sent and days to a job date', () => {
    expect(projectClock(bid({ status: 'sent', sent_at: new Date(2026, 11, 15).toISOString() }), [], now)?.parts).toEqual([[16, 'days']])
    const dates = [{ kind: 'install' as const, event_date: '2027-01-05', end_date: '2027-01-07' }, { kind: 'build' as const, event_date: '2027-01-01' }]
    expect(projectClock(bid({ status: 'won' }), dates, now)).toEqual({ label: 'Ready to ship in', parts: [[1, 'day']] })
    expect(projectClock(bid({ status: 'won' }), [{ kind: 'install', event_date: '2026-12-30', end_date: '2027-01-02' }], now)).toEqual({ label: 'Installing', parts: [['Today', '']] })
    expect(projectClock(bid({ status: 'won' }), [], now)).toBeNull()
  })
})
