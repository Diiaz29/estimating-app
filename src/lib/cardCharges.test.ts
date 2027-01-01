import { describe, expect, it } from 'vitest'
import { categoryValue, chargeCategoryName, chargeSummary, fromCategoryValue, likelyReceipt, type CardCharge } from './cardCharges'

const charge = (fields: Partial<CardCharge> = {}): CardCharge => ({ id: 'c', payment_method_id: 'amex', charged_on: '2026-12-20', merchant: 'Home Depot', amount: 84.1, note: null, assigned_to: null, category: null, overhead_category: null, created_at: '2026-12-21T12:00:00Z', ...fields })
const receipt = (id: string, fields = {}) => ({ id, amount: 84.1 as number | null, receipt_date: '2026-12-19' as string | null, payment_method_id: null as string | null, charge_id: null as string | null, ...fields })

describe('card charges', () => {
  it('finds a filed receipt with the same amount near the same day', () => {
    expect(likelyReceipt(charge(), [receipt('far', { receipt_date: '2026-12-15' }), receipt('near')])?.id).toBe('near')
  })
  it('ignores receipts that cannot be the one', () => {
    expect(likelyReceipt(charge(), [
      receipt('used', { charge_id: 'x' }), receipt('other amount', { amount: 84.11 }), receipt('no amount', { amount: null }),
      receipt('undated', { receipt_date: null }), receipt('last month', { receipt_date: '2026-11-20' }), receipt('other card', { payment_method_id: 'visa' }),
    ])).toBeNull()
  })
  it('keeps a job category and an overhead one of the same name apart', () => {
    for (const c of [{ category: 'travel' as const, overhead_category: null }, { category: null, overhead_category: 'travel' }, { category: null, overhead_category: null }])
      expect(fromCategoryValue(categoryValue(c))).toEqual(c)
    expect(chargeCategoryName(charge({ category: 'subs' }))).toBe('Subcontractors')
    expect(chargeCategoryName(charge({ overhead_category: 'office' }))).toBe('Office (overhead)')
    expect(chargeCategoryName(charge())).toBeNull()
  })
  it('names the charges and counts the rest', () => {
    expect(chargeSummary([charge(), charge({ merchant: 'Uline', amount: -5 }), charge()], 1)).toBe('Home Depot $84.10 on Dec 20; and 2 more')
  })
})
