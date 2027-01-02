import { expect, it } from 'vitest'
import type { QbTxn } from '../../supabase/functions/_shared/books'
import { partsOf, putJobs, sameMoney } from '../../supabase/functions/_shared/tagging'

const line = (Id: string, Amount: number, job?: string) => ({ Id, Amount, DetailType: 'AccountBasedExpenseLineDetail', AccountBasedExpenseLineDetail: { AccountRef: { value: '10' }, ...(job ? { CustomerRef: { value: job }, BillableStatus: 'Billable' } : {}) } })
const txn = { Id: '200', SyncToken: '3', PaymentType: 'CreditCard', TxnDate: '2026-11-05', TotalAmt: 60, Line: [line('1', 10), line('2', 20, '7'), line('3', 30)] } as QbTxn

it('reads a charge id, and leaves journal entries to the bookkeeper', () => {
  expect(partsOf('purchase-200-2')).toEqual({ kind: 'purchase', txn: '200', line: '2' })
  expect(partsOf('credit-9-1')?.kind).toBe('vendorcredit')
  for (const id of ['journal-1-0', 'rest', 'purchase-200', 'purchase-2/0-1']) expect(partsOf(id)).toBeNull()
})

it('adds the job and changes nothing else', () => {
  const copy = structuredClone(txn)
  const put = putJobs(txn, new Map([['1', '5'], ['2', '5'], ['8', '5']]))
  expect(Object.fromEntries(put.lines)).toEqual({ 1: 'ready', 2: 'taken', 8: 'gone' })
  expect(txn).toEqual(copy)
  const wanted = structuredClone(txn)
  Object.assign(wanted.Line![0].AccountBasedExpenseLineDetail!, { CustomerRef: { value: '5' }, BillableStatus: 'NotBillable' })
  expect(put.txn).toEqual(wanted)
  expect(putJobs(put.txn, new Map([['1', '5']])).lines.get('1')).toBe('there')
})

it('notices when more than the job changed', () => {
  expect(sameMoney(txn, putJobs(txn, new Map([['1', '5']])).txn)).toBe(true)
  expect(sameMoney(txn, { ...txn, TotalAmt: 61 })).toBe(false)
  expect(sameMoney(txn, { ...txn, Line: txn.Line!.slice(1) })).toBe(false)
})
