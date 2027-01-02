import { describe, expect, it } from 'vitest'
import type { ReviewQueueItem, ReviewStage } from './bidReview'
import type { CalendarEvent } from './calendar'
import { buildAgenda, buildTodos, jobsWithoutUpcomingDates, whenLabel, type ScheduledDate, type TodoInput } from './todo'
import type { Bid } from './types'

const today = new Date(2026, 11, 23)
const at = (day: number, hour = 14) => new Date(2026, 11, day, hour).toISOString()
const bid = (id: string, fields: Partial<Bid> = {}) => ({ id, name: id, status: 'working', due_at: null, sent_at: null, followup_days: null, ...fields }) as Bid
const review = (bid_id: string, stage: ReviewStage, fields: Partial<ReviewQueueItem> = {}) => ({ bid_id, stage, revision_id: null, submitted_by: 'me', submitted_at: at(22), reviewed_by: null, reviewed_at: null, note: null,
  bid: { id: bid_id, job_number: '1', name: bid_id, status: 'working', assignment: { estimator_id: 'me' } }, submitter: null, revision: null, ...fields }) as ReviewQueueItem
const roles = {
  admin: { isAdmin: true, canEdit: true, canManageBids: true, canSchedule: true },
  estimator: { isAdmin: false, canEdit: true, canManageBids: true, canSchedule: true },
  pm: { isAdmin: false, canEdit: false, canManageBids: false, canSchedule: true },
  office: { isAdmin: false, canEdit: false, canManageBids: true, canSchedule: false },
  viewer: { isAdmin: false, canEdit: false, canManageBids: false, canSchedule: false },
}
const list = (role: keyof typeof roles, fields: Partial<TodoInput>) => buildTodos({ today, userId: 'me', role: roles[role], bids: [], archived: new Set(), estimators: new Map(), reviews: [], stages: new Map(), history: new Map(), followupDays: 7, requests: [], charges: [], unconfirmed: [], ...fields })
const titles = (...args: Parameters<typeof list>) => list(...args).map(t => t.title)

describe('today list', () => {
  it('puts the most overdue first and undated work last', () => {
    const bids = [bid('undated'), bid('next week', { due_at: at(28) }), bid('late', { due_at: at(21, 15) }), bid('sent', { status: 'sent', sent_at: at(14) })]
    const todos = list('admin', { bids })
    expect(todos.map(t => [t.title, t.when.split(',')[0], t.due])).toEqual([
      ['Follow up on sent', '2 days late', true], ['Finish pricing late', '2 days late', true],
      ['Finish pricing next week', 'Mon', false], ['Finish pricing undated', 'No due date', false],
    ])
  })
  it('waits until a follow-up is due and respects a rescheduled date', () => {
    const sent = bid('sent', { status: 'sent', sent_at: at(20) })
    expect(titles('admin', { bids: [sent] })).toEqual([])
    const history = new Map([['sent', [{ id: '1', bid_id: 'sent', kind: 'call' as const, note: 'x', next_on: '2026-12-23', revision_number: null, created_at: at(21) }]]])
    expect(titles('admin', { bids: [sent], history })).toEqual(['Follow up on sent'])
  })
  it('leaves out archived, won and lost bids', () => {
    expect(titles('admin', { bids: [bid('a'), bid('won', { status: 'won' }), bid('lost', { status: 'lost' })], archived: new Set(['a']) })).toEqual([])
  })
  it('shows estimators their own and unassigned bids only', () => {
    const input = { bids: [bid('mine'), bid('theirs'), bid('open', { status: 'received' })], estimators: new Map([['mine', 'me'], ['theirs', 'other']]) }
    expect(titles('estimator', input)).toEqual(['Finish pricing mine', 'Start pricing open'])
    expect(titles('admin', input)).toHaveLength(3)
  })
  it('follows a bid through review without listing it twice', () => {
    const at_ = (stage: ReviewStage, fields = {}) => ({ bids: [bid('b')], reviews: [review('b', stage, fields)], stages: new Map([['b', stage]]) })
    expect(titles('admin', at_('ready'))).toEqual(['Review the estimate for b'])
    expect(titles('estimator', at_('ready'))).toEqual([])
    expect(titles('admin', at_('approved'))).toEqual(['Sign the proposal for b'])
    expect(titles('estimator', at_('changes_requested', { reviewed_by: 'boss' }))).toEqual(['Make the requested changes to b'])
    expect(titles('estimator', at_('signed'))).toEqual(['Send the proposal for b'])
    // An admin who dismissed the notification doesn't get told to price it instead.
    expect(titles('admin', { ...at_('ready'), reviews: [] })).toEqual([])
  })
  it('asks for missing receipts in one line, and only from whoever has them', () => {
    const charge = (id: string, assigned_to: string | null, day = 21) => ({ id, assigned_to, merchant: id, amount: 84.1, charged_on: '2026-12-20', note: null, payment_method_id: null, quickbooks_category: null, created_at: at(day) })
    const charges = [charge('Uline', 'me'), charge('Lowes', 'other'), charge('Nobody', null, 20)]
    expect(titles('pm', { charges })).toEqual(['Upload the receipt for Uline'])
    const [todo] = list('admin', { charges })
    expect(todo).toMatchObject({ title: 'Upload 2 missing receipts', due: true, when: 'Waiting since Dec 20', to: '/receipts#card-charges' })
    expect(todo.detail).toBe('Uline $84.10 on Dec 20; Nobody $84.10 on Dec 20')
    expect(titles('admin', { charges: [charge('Lowes', 'other')] })).toEqual([])
    expect(titles('admin', { purchases: [{ id: '1', vendor: 'Glass', amount: 5, date: '2026-12-20' }], charges: [charge('Uline', 'me')], bids: [bid('late', { due_at: at(1) })] })).toEqual(['Upload the receipt for Uline', 'Say which job a purchase was for', 'Finish pricing late'])
    expect(titles('admin', { charges: [charge('Uline', 'me')], bids: [bid('late', { due_at: at(1) })] })).toEqual(['Upload the receipt for Uline', 'Finish pricing late'])
  })
  it('groups material requests by job, for people who can order', () => {
    const request = (id: string, bid_id: string | null) => ({ id, bid_id, title: id, quantity: 2, unit: 'each', created_at: at(21) })
    const input = { bids: [bid('job', { status: 'won' })], requests: [request('a', 'job'), request('b', 'job'), request('c', 'job'), request('d', null)] }
    const todos = list('pm', input)
    expect(todos.map(t => t.title)).toEqual(['Order materials for job', 'Order materials for the shop'])
    expect(todos[0].detail).toBe('a (2 each), b (2 each), and 1 more')
    expect(titles('office', input)).toEqual([])
    expect(titles('viewer', input)).toEqual([])
  })
  it('never sends office to an estimate', () => {
    expect(list('office', { bids: [bid('b')] }).map(t => [t.title, t.to])).toEqual([['Bid due for b', '/bids/b']])
  })
  it('labels days across the year end', () => {
    expect(whenLabel(new Date(2026, 11, 22), today)).toBe('1 day late')
    expect(whenLabel(new Date(2026, 11, 23, 9), today)).toBe('Today')
    expect(whenLabel(new Date(2027, 0, 5), today)).toBe('Jan 5')
  })
})

describe('jobs with nothing ahead on the calendar', () => {
  const job = (id: string, fields: Partial<Bid> = {}) => bid(id, { status: 'won', completed_at: null, ...fields })
  const date = (bid_id: string, kind: ScheduledDate['kind'], event_date: string, end_date = event_date): ScheduledDate => ({ id: `${bid_id}-${kind}`, bid_id, kind, event_date, end_date })
  const found = (jobs: Bid[], dates: ScheduledDate[]) => jobsWithoutUpcomingDates(jobs, dates, today).map(u => [u.job.id, u.last?.id ?? null])
  it('counts today and an install still under way as upcoming', () => {
    expect(found([job('today'), job('running'), job('ended')], [date('today', 'build', '2026-12-23'), date('running', 'install', '2026-12-21', '2026-12-24'), date('ended', 'install', '2026-12-21', '2026-12-22')])).toEqual([['ended', 'ended-install']])
  })
  it('lists passed dates first, oldest at the top, then jobs never dated', () => {
    expect(found([job('b none'), job('a none'), job('recent'), job('old')], [date('recent', 'install', '2026-12-20'), date('old', 'build', '2026-11-02'), date('old', 'install', '2026-11-02')]))
      .toEqual([['old', 'old-install'], ['recent', 'recent-install'], ['a none', null], ['b none', null]])
  })
  it('ignores custom events, finished jobs and bids', () => {
    expect(found([job('meeting'), job('done', { completed_at: at(1) }), bid('bidding')], [date('meeting', 'custom', '2026-12-30')])).toEqual([['meeting', null]])
  })
})

describe('week ahead', () => {
  const jobs = new Map([['j', 'Library']])
  const event = (fields: Partial<CalendarEvent> = {}): CalendarEvent => ({ id: 'e', bid_id: 'j', kind: 'install', title: 'Install', event_date: '2026-12-26', end_date: '2026-12-26', event_time: null, notes: '', ...fields })
  it('skips holidays and quiet weekends', () => {
    expect(buildAgenda(today, [], jobs, new Set(['2026-12-25'])).map(d => d.day)).toEqual(['2026-12-23', '2026-12-24', '2026-12-28', '2026-12-29'])
  })
  it('keeps weekend dates and names the job', () => {
    const days = buildAgenda(today, [event(), event({ id: 'm', bid_id: null, kind: 'custom', title: 'Shop meeting', event_date: '2026-12-28', end_date: '2026-12-29' })], jobs, new Set())
    expect(days.flatMap(d => d.entries.map(e => [d.day, e.text]))).toEqual([['2026-12-26', 'Library: Install'], ['2026-12-28', 'Shop meeting'], ['2026-12-29', 'Shop meeting']])
  })
})
