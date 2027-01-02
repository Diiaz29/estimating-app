import { describe, expect, it } from 'vitest'
import { dueDays, gridLines, invoiceHeadline, jobInNote, jobProfits, nextSteps, openInvoices, reminder, sortCharges, spendingParts, standing, type Books } from './finances'

const today = '2026-12-31'
const books: Books = {
  asOf: today, year: 2026,
  banks: [{ name: 'Operating', last4: '0001', amount: 9000, operating: true }, { name: 'Payroll', last4: '0002', amount: 20000 }],
  cards: [{ name: 'Card', last4: '0003', amount: 12000 }],
  months: [{ month: '2026-11', income: 40000, profit: -2000 }, { month: '2026-12', income: 60000, profit: 14000 }],
  jobs: [{ id: 'a', name: 'Copper Kettle Cafe', customer: 'North', income: 75000, profit: 70000, invoiced: 75000, paid: 0, costs: [] }, { id: 'b', name: 'Oak Park Library', customer: 'South', income: 25000, profit: 25000, invoiced: 25000, paid: 0, costs: [] }, { id: 'c', name: 'Oak Hill School', customer: 'South', income: 0, profit: 0, invoiced: 0, paid: 0, costs: [] }],
  invoices: [{ number: '2', job: 'Oak Park Library', customer: 'South', amount: 500, due: '2027-01-05' }, { number: '1', job: 'Copper Kettle Cafe', customer: 'North', amount: 1000, due: '2026-12-21' }],
  payments: [{ date: '2026-12-04', customer: 'North', amount: 300 }, { date: '2026-11-04', customer: 'North', amount: 200 }, { date: '2025-12-04', customer: 'North', amount: 999 }],
  quotes: [],
  spending: [{ name: 'Materials', amount: 25 }, { name: 'Payroll', amount: 75 }, { name: 'Refunds', amount: -10 }],
  charges: [
    { id: '1', date: '2026-12-01', vendor: 'Supply', note: 'hinges copper', amount: 8000, account: 'Materials' },
    { id: '2', date: '2026-12-02', vendor: 'Supply', note: '', amount: 2000, account: 'Materials' },
    { id: '3', date: '2026-12-03', vendor: '', note: 'All pay runs', amount: 10000, account: 'Payroll expenses' },
  ],
}

describe('invoices', () => {
  const open = openInvoices(books, today)
  it('puts the most overdue first and counts days across the new year', () => {
    expect(open.map(i => [i.number, i.days])).toEqual([['1', -10], ['2', 5]])
    expect(dueDays(open, today).filter(d => d.amount)).toEqual([{ day: '2027-01-05', amount: 500 }])
    expect(dueDays(open, today)).toHaveLength(14)
  })
  it('names the late one', () => {
    expect(invoiceHeadline(open)).toEqual(['The Copper Kettle Cafe invoice is 10 days late.', '$1,500 is owed to you.'])
    expect(invoiceHeadline(open.slice(1))[0]).toBe('Nothing is late today.')
    expect(invoiceHeadline([])[0]).toBe('Everyone has paid.')
  })
  it('writes a reminder', () => expect(reminder(open[0], 'Shop')).toContain('invoice 1 for Copper Kettle Cafe, $1,000.00, was due on December 21'))
})

it('shares untagged costs by income, so the estimates add up to the real profit', () => {
  const { jobs, taggedShare } = jobProfits(books)
  expect(jobs.map(j => [j.cost, j.estimate])).toEqual([[5000, 55000], [0, 20000]])
  expect(taggedShare).toBe(.2)
  expect(jobProfits({ ...books, jobs: [], charges: [] }).taggedShare).toBe(1)
})

it('reads a job from a note only when it can be just one', () => {
  expect(jobInNote('Hinges for COPPER', books.jobs)).toBe('Copper Kettle Cafe')
  expect(jobInNote('oak veneer', books.jobs)).toBeUndefined()
  expect(jobInNote('oak hill doors', books.jobs)).toBe('Oak Hill School')
  expect(sortCharges(books).map(c => c.group)).toEqual(['named', 'unclear', 'overhead'])
})

it('adds up where the shop stands', () => {
  expect(standing(books, today)).toMatchObject({ cash: 29000, short: 3000, paid: 300, paidLast: 200, profit: 12000 })
  expect(standing(books, '2027-01-02')).toMatchObject({ paid: 0, paidLast: 300 })
  expect(nextSteps(books, today).map(s => s.key)).toEqual(['card'])
  expect(nextSteps(books, today, books.charges.slice(0, 1))[1]).toMatchObject({ key: 'ask', title: 'Say which job 1 purchase was for' })
})

it('draws round grid lines around every value', () => {
  expect(gridLines([47000, -8000])).toEqual([-20000, 0, 20000, 40000, 60000])
  expect(gridLines([])).toEqual([0, 1])
})

it('sorts spending biggest first and folds the small ones together', () => {
  expect(spendingParts(books.spending)).toEqual({ total: 100, parts: [{ name: 'Payroll', amount: 75, share: .75 }, { name: 'Materials', amount: 25, share: .25 }] })
  const { parts } = spendingParts([5, 4, 3, 2, 1].map(n => ({ name: `c${n}`, amount: n })), 3)
  expect(parts.map(p => [p.name, p.amount])).toEqual([['c5', 5], ['c4', 4], ['Everything else', 6]])
  expect(parts[2].inside).toHaveLength(3)
  expect(spendingParts([]).parts).toEqual([])
})
