import { describe, expect, it } from 'vitest'
import { projectNextStep, projectStage, type ProjectStepInput } from './projectProgress'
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
  history: new Map(), followupDays: 7, requests: [], awardMissing: false, tasks: [], ...input })
const inReview = (stage: ReviewStage) => ({ stages: new Map([['b', stage]]), reviews: [{ bid_id: 'b', stage, reviewed_by: 'boss', submitted_by: 'me', submitted_at: '2026-12-21T12:00:00Z',
  bid: { id: 'b', name: 'Library', status: 'working', assignment: { estimator_id: 'me' } }, submitter: null } as unknown as ReviewQueueItem] })

describe('project stage', () => {
  it('follows the bid from received to complete', () => {
    expect([projectStage(bid({ status: 'received' }), null), projectStage(bid(), null), projectStage(bid(), 'changes_requested'), projectStage(bid(), 'ready'),
      projectStage(bid({ status: 'sent' }), 'signed'), projectStage(bid({ status: 'lost' }), null), projectStage(bid({ status: 'won' }), 'signed'),
      projectStage(bid({ status: 'won', completed_at: '2026-12-01' }), null)]).toEqual([0, 1, 1, 2, 3, 3, 4, 5])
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
  it('walks a won job through contract, schedule and completion', () => {
    const won = bid({ status: 'won' })
    const task = (name: string, start_date: string, done = false) => ({ name, start_date, done })
    expect(step('admin', won, { awardMissing: true })).toMatchObject({ text: 'Record the accepted contract' })
    expect(step('admin', won)).toMatchObject({ text: 'Plan the job schedule' })
    expect(step('viewer', won)).toEqual({ text: 'Waiting on a job schedule' })
    expect(step('admin', won, { tasks: [task('Install', '2027-01-05'), task('Measure', '2026-12-01', true), task('Build', '2026-12-28')] })).toMatchObject({ text: 'Next up: Build', when: 'Starts Mon' })
    expect(step('admin', won, { tasks: [task('Measure', '2026-12-01', true), task('Build', '2026-12-22')] })).toMatchObject({ text: 'Under way: Build', when: '1 of 2 tasks done' })
    expect(step('admin', won, { tasks: [task('Build', '2026-12-01', true)] })).toMatchObject({ action: 'Mark job complete' })
  })
  it('does not send office to a schedule it has no tab for', () => {
    expect(step('office', bid({ status: 'won' }), { tasks: [{ name: 'Build', start_date: '2026-12-28', done: false }] })?.to).toBeUndefined()
  })
  it('has nothing to push on finished, lost or archived projects', () => {
    expect(step('admin', bid({ status: 'lost' }))).toBeNull()
    expect(step('admin', bid({ status: 'won', completed_at: '2026-12-01' }))).toBeNull()
    expect(step('admin', bid(), { archived: true })?.to).toBeUndefined()
  })
})
