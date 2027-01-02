import { expect, it } from 'vitest'
import type { QbTxn } from '../../supabase/functions/_shared/books'
import { lineSays, partsOf, putJobs, sameMoney } from '../../supabase/functions/_shared/tagging'

const line = (Id: string, Amount: number, job?: string) => ({ Id, Amount, DetailType: 'AccountBasedExpenseLineDetail', AccountBasedExpenseLineDetail: { AccountRef: { value: '10' }, ...(job ? { CustomerRef: { value: job }, BillableStatus: 'Billable' } : {}) } })
const txn = { Id: '200', SyncToken: '3', PaymentType: 'CreditCard', TxnDate: '2026-11-05', TotalAmt: 60, Line: [line('1', 10), line('2', 20, '7'), line('3', 30)] } as QbTxn

it('reads a charge id, and leaves journal entries to the bookkeeper', () => {
  expect(partsOf('purchase-200-2')).toEqual({ kind: 'purchase', txn: '200', line: '2' })
  expect(partsOf('credit-9-1')?.kind).toBe('vendorcredit')
  for (const id of ['journal-1-0', 'rest', 'purchase-200', 'purchase-2/0-1']) expect(partsOf(id)).toBeNull()
})

it('adds the job and changes nothing else', () => {
  const copy = structuredClone(txn)
  const put = putJobs(txn, new Map([['1', { job: '5' }], ['2', { job: '5' }], ['8', { job: '5' }]]))
  expect(Object.fromEntries(put.lines)).toEqual({ 1: 'ready', 2: 'taken', 8: 'gone' })
  expect(txn).toEqual(copy)
  const wanted = structuredClone(txn)
  Object.assign(wanted.Line![0].AccountBasedExpenseLineDetail!, { CustomerRef: { value: '5' }, BillableStatus: 'NotBillable' })
  expect(put.txn).toEqual(wanted)
  expect(putJobs(put.txn, new Map([['1', { job: '5' }]])).lines.get('1')).toBe('there')
})

it('notices when more than the job changed', () => {
  expect(sameMoney(txn, putJobs(txn, new Map([['1', { job: '5' }]])).txn)).toBe(true)
  expect(sameMoney(txn, putJobs(txn, new Map([['1', { job: '5', category: '11' }]])).txn)).toBe(false)
  expect(sameMoney(txn, { ...txn, TotalAmt: 61 })).toBe(false)
  expect(sameMoney(txn, { ...txn, Line: txn.Line!.slice(1) })).toBe(false)
})

it('corrects the category and note along with the job', () => {
  const want = new Map([['1', { job: '5', category: '11', note: 'hinges' }]])
  const put = putJobs(txn, want)
  expect(put.txn.Line![0]).toMatchObject({ Id: '1', Amount: 10, Description: 'hinges', AccountBasedExpenseLineDetail: { AccountRef: { value: '11' }, CustomerRef: { value: '5' } } })
  expect(put.txn.Line!.slice(1)).toEqual(txn.Line!.slice(1))
  expect(putJobs(put.txn, want).lines.get('1')).toBe('there')
  expect(lineSays(txn, '1')).toEqual({ category: '10', note: null })
  // never on a line someone already put on another job
  expect(putJobs(txn, new Map([['2', { job: '5', category: '11' }]])).txn).toEqual(txn)
})

it('leaves a product or service line alone when its category was corrected', () => {
  const item = { ...txn, Line: [{ Id: '1', Amount: 5, ItemBasedExpenseLineDetail: { ItemRef: { value: '50' } } }] } as QbTxn
  const put = putJobs(item, new Map([['1', { job: '5', category: '11' }]]))
  expect([put.lines.get('1'), put.txn]).toEqual(['item', item])
  expect(putJobs(item, new Map([['1', { job: '5' }]])).lines.get('1')).toBe('ready')
})
