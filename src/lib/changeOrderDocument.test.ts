import { describe, expect, it } from 'vitest'
import { CHANGE_ORDER_STEPS, changeOrderStep, changeWording, contractBeforeLabel } from './changeOrderDocument'

describe('changeOrderStep', () => {
  it('walks from pricing to approval', () => {
    expect(changeOrderStep({ approved: false, priced: false, saved: true })).toBe(0)
    expect(changeOrderStep({ approved: false, priced: true, saved: false })).toBe(1)
    expect(changeOrderStep({ approved: false, priced: true, saved: true })).toBe(2)
    expect(changeOrderStep({ approved: true, priced: true, saved: false })).toBe(CHANGE_ORDER_STEPS.length)
  })
})

describe('contractBeforeLabel', () => {
  const draft = { id: 'a', status: 'draft' as const, approved_at: null }
  const first = { id: 'b', status: 'approved' as const, approved_at: '2026-01-01' }
  const second = { id: 'c', status: 'approved' as const, approved_at: '2026-02-01' }
  it('says original only when nothing came before', () => {
    expect(contractBeforeLabel(draft, [draft])).toBe('Original contract amount')
    expect(contractBeforeLabel(first, [first, second, draft])).toBe('Original contract amount')
    expect(contractBeforeLabel(second, [first, second])).toBe('Contract amount before this change order')
    expect(contractBeforeLabel(draft, [draft, first])).toBe('Contract amount before this change order')
  })
})

describe('changeWording', () => {
  it('names a credit as a credit', () => {
    expect(changeWording(-5)).toBe('This change deducts')
    expect(changeWording(5)).toBe('This change adds')
    expect(changeWording(0)).toBe('No change in price')
  })
})
