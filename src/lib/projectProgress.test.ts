import { describe, expect, it } from 'vitest'
import { projectNextStep, projectStage, stageMove, type ProjectStepInput } from './projectProgress'
import type { ReviewQueueItem, ReviewStage } from './bidReview'
import type { Bid } from './types'

const today = new Date(2026, 11, 23, 9)
const bid = (fields: Partial<Bid> = {}) => ({ id: 'b', name: 'Library', status: 'working', due_at: null, sent_at: null, followup_days: null, completed_at: null, ...fields }) as Bid
const roles = {
  admin: { isAdmin: true, canEdit: true, canManageBids: true, canSchedule: true },
  estimator: { isAdmin: false, canEdit: true, canManageBids: true, canSchedule: true },
  office: { isAdmin: false, canEdit: false, canManageBids: true, canSchedule: false },
  viewer: { isAdmin: false, canEdit: false, canManageBids: false, canSchedule: false },
}
const step = (role: keyof typeof roles, b: Bid, input: Partial<ProjectStepInput> = {}) => projectNextStep({
  today, userId: 'me', role: roles[role], bid: b, archived: false, estimators: new Map(), reviews: [], stages: new Map(),
  history: new Map(), followupDays: 7, requests: [], awardMissing: false, dates: [], ...input })
const inReview = (stage: ReviewStage) => ({ stages: new Map([['b', stage]]), reviews: [{ bid_id: 'b', stage, reviewed_by: 'boss', submitted_by: 'me', submitted_at: '2026-12-21T12:00:00Z',
  bid: { id: 'b', name: 'Library', status: 'working', assignment: { estimator_id: 'me' } }, submitter: null } as unknown as ReviewQueueItem] })

describe('project stage', () => {
  it('follows the bid from received to complete', () => {
    expect([projectStage(bid({ status: 'received' }), null), projectStage(bid(), null), projectStage(bid(), 'changes_requested'), projectStage(bid(), 'ready'),
      projectStage(bid({ status: 'sent' }), 'signed'), projectStage(bid({ status: 'lost' }), null), projectStage(bid({ status: 'won' }), 'signed'),
      projectStage(bid({ status: 'won', completed_at: '2026-12-01' }), null)]).toEqual([0, 1, 1, 2, 3, 3, 4, 5])
  })
})

describe('moving a project along the stage bar', () => {
  const moves = (b: Bid, review: ReviewStage | null = null, archived = false) => [0, 1, 2, 3, 4, 5].map(target => {
    const move = stageMove(b, review, archived, target)
    return move?.kind === 'status' ? move.status : move?.kind ?? null
  })
  it('sets what is a status and explains what is not', () => {
    expect(moves(bid())).toEqual(['received', null, 'blocked', 'sent', 'win', 'blocked'])
    expect(moves(bid({ status: 'lost' }))).toEqual(['received', 'working', 'blocked', null, 'win', 'blocked'])
    expect(moves(bid(), null, true)[4]).toBe('blocked')
  })
  it('never offers a move the review would undo', () => {
    expect(moves(bid(), 'ready')).toEqual(['blocked', 'blocked', null, 'sent', 'win', 'blocked'])
    expect(moves(bid({ status: 'sent' }), 'signed')).toEqual(['blocked', 'blocked', 'working', null, 'win', 'blocked'])
    expect(moves(bid(), 'changes_requested')[0]).toBe('blocked')
  })
  it('completes and reopens a job', () => {
    expect(moves(bid({ status: 'won' }))).toEqual(['received', 'working', 'blocked', 'sent', null, 'complete'])
    expect(moves(bid({ status: 'won', completed_at: '2026-12-01' }))).toEqual(['blocked', 'blocked', 'blocked', 'blocked', 'reopen', null])
  })
})

describe('next step', () => {
  it('gives each role a step it can take, or says who it is waiting on', () => {
    expect(step('admin', bid({ status: 'received' }))).toMatchObject({ text: 'Start pricing', to: '/bids/b/estimate' })
    expect(step('office', bid())).toEqual({ text: 'Waiting on the estimate' })
    expect(step('admin', bid(), inReview('ready'))).toMatchObject({ text: 'Review the submitted estimate' })
    expect(step('estimator', bid(), inReview('ready'))).toEqual({ text: 'Waiting for an admin to review the estimate' })
    expect(step('estimator', bid(), inReview('changes_requested'))).toMatchObject({ text: 'Make the requested changes' })
    expect(step('estimator', bid(), inReview('signed'))).toMatchObject({ text: 'Send the signed proposal', to: '/bids/b/proposal' })
  })
  it('switches from waiting to following up on the reminder date', () => {
    expect(step('office', bid({ status: 'sent', sent_at: new Date(2026, 11, 20).toISOString() }))).toMatchObject({ text: 'Waiting on the customer', when: 'Follow up Sun', action: 'Record the answer' })
    expect(step('viewer', bid({ status: 'sent', sent_at: new Date(2026, 11, 20).toISOString() }))?.to).toBeUndefined()
    expect(step('office', bid({ status: 'sent', sent_at: new Date(2026, 11, 1).toISOString() }))).toMatchObject({ text: 'Follow up with the customer', to: '/bids/b#follow-ups', due: true })
  })
  it('takes a won job from its contract to its next calendar date', () => {
    const won = bid({ status: 'won' })
    const ship = { kind: 'build' as const, event_date: '2026-12-28', end_date: '2026-12-28' }
    const install = { kind: 'install' as const, event_date: '2027-01-05', end_date: '2027-01-07' }
    expect(step('admin', won, { awardMissing: true, dates: [ship] })).toMatchObject({ text: 'Record the accepted contract' })
    expect(step('admin', won, { requests: [{ id: 'r', bid_id: 'b', title: 'Oak laminate', quantity: 14, unit: 'sheets', created_at: new Date(2026, 11, 20).toISOString() }] }))
      .toMatchObject({ text: 'Order materials', detail: 'Oak laminate (14 sheets)', due: true })
    expect(step('admin', won, { dates: [install, ship] })).toEqual({ text: 'Ready to ship', when: 'Mon', to: '/schedule', action: 'Open calendar' })
    expect(step('viewer', won, { dates: [{ ...ship, event_date: '2026-12-20', end_date: '2026-12-20' }, install] })).toMatchObject({ text: 'Install', when: 'Jan 5' })
  })
  it('says when dates running now finish', () => {
    const install = (event_date: string, end_date: string) => step('admin', bid({ status: 'won' }), { dates: [{ kind: 'install', event_date, end_date }] })
    expect(install('2026-12-23', '2026-12-23')).toMatchObject({ when: 'Today' })
    expect(install('2026-12-21', '2026-12-23')).toMatchObject({ when: 'Today' })
    expect(install('2026-12-21', '2026-12-28')).toMatchObject({ when: 'Through Mon' })
  })
  it('stays quiet on a job with nothing coming up', () => {
    const won = bid({ status: 'won' })
    expect(step('admin', won)).toBeNull()
    expect(step('admin', won, { dates: [{ kind: 'install', event_date: '2026-12-20', end_date: '2026-12-22' }, { kind: 'custom', event_date: '2026-12-28', end_date: '2026-12-28' }] })).toBeNull()
  })
  it('has nothing to push on finished, lost or archived projects', () => {
    expect(step('admin', bid({ status: 'lost' }))).toBeNull()
    expect(step('admin', bid({ status: 'won', completed_at: '2026-12-01' }))).toBeNull()
    expect(step('admin', bid(), { archived: true })?.to).toBeUndefined()
  })
})
