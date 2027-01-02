import { expect, it } from 'vitest'
import { bookkeeperSheet, guessJobs, listCharges, pairReceipts, rankReceipts, receiptsFor, type FiledReceipt } from './chargeJobs'
import type { Books } from './finances'
const nothingDue = { asOf: '2026-12-31', year: 2026, banks: [], cards: [], months: [], invoices: [], payments: [], quotes: [], spending: [] }

const charge = (id: string, amount: number, note = '', account = 'Materials') => ({ id, date: '2026-12-10', vendor: 'SUPPLY', note, amount, account })
const jobs = [{ id: 'kettle', name: 'Copper Kettle', job_number: '26-01', status: 'won' }, { id: 'oak', name: 'Oak Hill School', job_number: '26-02', status: 'won' }]
const books: Books = { ...nothingDue, jobs: [{ id: '7', name: 'KETTLE REMODEL', customer: 'NORTH', income: 0, profit: 0, invoiced: 0, paid: 0, costs: [] }],
  charges: [charge('a', 84.1), charge('b', 50), charge('c', 20, 'kettle hinges'), charge('d', 9, '', 'Insurance'), charge('e', 12), charge('f', 33)] }
const links = [{ quickbooks_job_id: '7', bid_id: 'kettle' }]
const receipt = (amount: number, bid_id: string | null, receipt_date = '2026-12-12'): FiledReceipt => ({ id: `${amount}-${bid_id}`, file_path: 'x.pdf', note: null, quickbooks_charge_id: null, amount, bid_id, receipt_date, is_overhead: !bid_id })
const receipts = [receipt(84.1, 'oak'), receipt(50, 'oak'), receipt(50, 'kettle'), receipt(12, null), receipt(33, 'oak', '2026-12-25')]
const guesses = guessJobs(books, receipts, jobs, links)

it('suggests the job from a receipt or the note, and nothing when it could be two', () => {
  expect(Object.fromEntries(guesses)).toEqual({
    a: { bid_id: 'oak', from: 'receipt' }, c: { bid_id: 'kettle', from: 'note' }, e: { bid_id: null, from: 'receipt' },
  })
})
it('asks about job costs, and moves each one once it is answered', () => {
  const where = (answers: Parameters<typeof listCharges>[1]) => listCharges(books, answers, guesses).map(c => `${c.id} ${c.list}`)
  expect(where([])).toEqual(['a ask', 'b ask', 'c ask', 'd overhead', 'e ask', 'f ask'])
  expect(where([{ charge_id: 'a', bid_id: 'oak' }, { charge_id: 'b', bid_id: null }])).toEqual(['a tell', 'b overhead', 'c ask', 'd overhead', 'e ask', 'f ask'])
})
it('writes the bookkeeper a list with the name QuickBooks uses', () => {
  const told = [{ ...charge('x', 5, '=1+1, "two"'), answer: { charge_id: 'x', bid_id: 'kettle' } }, { ...charge('y', 6), answer: { charge_id: 'y', bid_id: null } }]
  expect(bookkeeperSheet(told, jobs, books, links).split('\r\n')).toEqual([
    '\uFEFFDate,Paid to,Amount,Account,Note,Job,Job in QuickBooks',
    `"2026-12-10","SUPPLY",5.00,"Materials","'=1+1, ""two""","26-01 Copper Kettle","NORTH: KETTLE REMODEL"`,
  ])
})

it('shows a corrected category and note, and remembers what QuickBooks has', () => {
  const categories = [{ quickbooks_id: '9', name: 'Lodging', job_cost: 'travel' as const, usually_overhead: false, sort_order: 0 }]
  const [fixed, plain] = listCharges(books, [{ charge_id: 'b', bid_id: 'oak' }], guesses, [{ charge_id: 'a', category_id: '9', note: 'hotel' }, { charge_id: 'b', category_id: null, note: null }], categories)
  expect([fixed.list, fixed.account, fixed.note, fixed.was]).toEqual(['ask', 'Lodging', 'hotel', { account: 'Materials', note: '' }])
  expect([plain.account, plain.was]).toEqual(['Materials', undefined])
})

it('finds the receipt on a purchase, or the one that is probably it', () => {
  const [a, b] = books.charges, added = { ...receipt(1, null), id: 'added', quickbooks_charge_id: 'b' }
  expect(receiptsFor(receipts, a)).toEqual({ mine: undefined, likely: receipts[0] })
  expect(receiptsFor(receipts, b)).toEqual({ mine: undefined, likely: undefined })
  expect(receiptsFor([...receipts, added], b)).toEqual({ mine: added, likely: undefined })
  // One that belongs to another purchase says nothing about this one.
  const taken = [{ ...receipts[0], quickbooks_charge_id: 'z' }]
  expect(receiptsFor(taken, a).likely).toBeUndefined()
  expect(guessJobs(books, taken, jobs, links).has('a')).toBe(false)
})

it('pairs receipts with purchases only when there is one answer, and lists the rest by how close they are', () => {
  const [a, b] = books.charges, near = { ...receipts[0], id: 'near' }
  const only = pairReceipts([near], [a, b])
  expect(only.map(p => [p.charge.id, p.receipt.id])).toEqual([['a', 'near']])
  expect(pairReceipts([near, { ...near, id: 'twin' }], [a, b])).toEqual([])
  expect(pairReceipts([near], [a, { ...a, id: 'a2' }])).toEqual([])
  expect(pairReceipts([{ ...near, quickbooks_charge_id: 'a' }], [a])).toEqual([])
  expect(pairReceipts([near], [{ ...a, answer: { charge_id: 'a', bid_id: 'someone else' } }])).toEqual([])
  const far = { ...near, id: 'far', amount: a.amount + 50 }, later = { ...near, id: 'later', receipt_date: '2026-01-01' }, blank = { ...near, id: 'blank', amount: null, receipt_date: null }
  expect(rankReceipts([blank, far, later, near, { ...near, id: 'gone', quickbooks_charge_id: 'b' }], a).map(r => r.id)).toEqual(['near', 'later', 'far', 'blank'])
})
