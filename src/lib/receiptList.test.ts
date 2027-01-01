import { describe, expect, it } from 'vitest'
import { categoryName, groupReceipts, inReceiptView, matchesReceipt, parseMoney, receiptName, type Receipt } from './receiptList'

const receipt = (over: Partial<Receipt>): Receipt => ({
  id: 'a', bid_id: 'job1', file_path: 'job1/1767_scan.pdf', amount: 100, category: 'subs', note: 'Glass', receipt_date: '2026-12-01', is_overhead: false,
  overhead_category: null, payment_method_id: 'amex', needs_card_review: false, uploaded_by: null, created_at: '2026-12-01T00:00:00Z', ...over,
})

describe('receipt list', () => {
  it('names a receipt and its category', () => {
    expect(receiptName(receipt({ note: null }))).toBe('scan.pdf')
    expect(categoryName(receipt({}))).toBe('Subcontractors')
    expect(categoryName(receipt({ is_overhead: true, overhead_category: 'tools & supplies' }))).toBe('Tools & supplies')
    expect(categoryName(receipt({ quickbooks_category: 'Contract labor' }))).toBe('Contract labor')
  })
  it('reads typed amounts', () => {
    expect(parseMoney('$1,234.5')).toBe(1234.5)
    expect(parseMoney(' ')).toBeNull()
    expect(parseMoney('-')).toBeNaN()
  })
  it('finds what still needs doing', () => {
    expect(inReceiptView(receipt({}), 'unchecked', new Set(['a']))).toBe(false)
    expect(inReceiptView(receipt({}), 'unchecked', new Set())).toBe(true)
    expect(inReceiptView(receipt({ needs_card_review: true }), 'card', new Set())).toBe(true)
    expect(inReceiptView(receipt({}), 'card', new Set())).toBe(false)
    expect(inReceiptView(receipt({ amount: 0 }), 'amount', new Set())).toBe(false)
    expect(inReceiptView(receipt({ amount: null }), 'amount', new Set())).toBe(true)
  })
  it('searches every word, and amounts either way', () => {
    const r = receipt({ amount: 1240.5 })
    expect(matchesReceipt(r, 'glass willow', ['Willow Creek'])).toBe(true)
    expect(matchesReceipt(r, 'glass hotel', ['Willow Creek'])).toBe(false)
    expect(matchesReceipt(r, '1240.50', [])).toBe(true)
    expect(matchesReceipt(r, '$1,240', [])).toBe(true)
  })
  it('groups by week or month in the order given', () => {
    const rows = ['2027-01-01', '2026-12-28', '2026-12-26', null].map((receipt_date, i) => receipt({ id: String(i), receipt_date }))
    expect(groupReceipts(rows, 'date', [], 'week').map(g => [g.key, g.rows.length])).toEqual([['2026-12-27', 2], ['2026-12-20', 1], ['none', 1]])
    expect(groupReceipts(rows, 'date', [], 'month').map(g => g.key)).toEqual(['2027-01-01', '2026-12-01', 'none'])
  })
  it('groups with totals, leaving the ones without a job or card last', () => {
    const rows = [receipt({ id: 'o', bid_id: null, is_overhead: true, amount: 5 }), receipt({ id: 'b', bid_id: 'job2' }), receipt({ id: 'c' }), receipt({ id: 'd', amount: null, payment_method_id: null })]
    expect(groupReceipts(rows, 'job', ['job1', 'job2']).map(g => [g.key, g.rows.length, g.total])).toEqual([['job1', 2, 100], ['job2', 1, 100], ['overhead', 1, 5]])
    expect(groupReceipts(rows, 'card', ['amex']).map(g => g.key)).toEqual(['amex', 'none'])
    expect(groupReceipts([], 'date', [])).toEqual([])
  })
})
