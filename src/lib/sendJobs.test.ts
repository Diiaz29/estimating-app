import { expect, it } from 'vitest'
import type { ListedCharge } from './chargeJobs'
import type { Books } from './finances'
import { editLine, sendBatches, sendPlan, sendProblems } from './sendJobs'

const charge = (id: string, amount: number, bid_id: string | null, list = bid_id ? 'tell' : 'overhead') => ({ id, amount, list, answer: { charge_id: id, bid_id } }) as ListedCharge
const jobs = [{ id: 'a', name: 'Oak Hill', job_number: null, status: 'won' }, { id: 'b', name: 'Copper Kettle', job_number: null, status: 'won' }]
const books = { jobs: [{ id: '2', name: 'OAK HILL', customer: 'NORTHSIDE CO.' }], quietJobs: [{ id: '4', name: 'COPPER KETTLE', customer: 'COPPER KETTLE' }] } as unknown as Books

it('groups by job and only sends where the jobs are matched', () => {
  const { groups, byHand } = sendPlan([charge('purchase-1-1', 10, 'a'), charge('bill-2-1', 5, 'a'), charge('purchase-3-1', 90, 'b'), charge('journal-4-0', 7, 'a'), charge('purchase-5-1', 1, null)], jobs, books, [{ quickbooks_job_id: '2', bid_id: 'a' }])
  expect(groups.map(g => [g.job.id, g.book?.id, g.guess?.id, g.ids, g.amount])).toEqual([['b', undefined, '4', ['purchase-3-1'], 90], ['a', '2', undefined, ['bill-2-1', 'purchase-1-1'], 15]])
  expect(byHand).toBe(1)
})

it('keeps the lines of one purchase in one batch', () => {
  const ids = Array.from({ length: 45 }, (_, n) => `purchase-${Math.floor(n / 3)}-${n}`)
  const batches = sendBatches(ids)
  expect(batches.map(b => b.length)).toEqual([39, 6])
  expect(batches.flat()).toEqual(ids)
})

it('says what went wrong in plain words', () => {
  expect(sendProblems({ a: 'sent' })).toEqual([])
  expect(sendProblems({ a: 'taken', b: 'taken', c: 'closed' })).toEqual(['2 purchases: already had a different job in QuickBooks, so they were left alone.', '1 purchase: is in a month your bookkeeper has closed.'])
})

it('says what was corrected on a purchase', () => {
  const c = { vendor: 'SUPPLY', amount: 30, account: 'Lodging', note: 'hotel' } as ListedCharge
  expect(editLine(c)).toBeNull()
  expect(editLine({ ...c, was: { account: 'Materials', note: '' } })).toBe('SUPPLY, $30.00: category Lodging instead of Materials, note “hotel”')
})
