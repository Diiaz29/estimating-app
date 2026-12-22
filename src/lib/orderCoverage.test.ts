import { describe, expect, it } from 'vitest'
import { orderCoverage, orderNote, orderTag, sheetRequest } from './orderCoverage'

const item = { key: 'mat:abc', name: 'Screws', supplier: 'Hardware', buyQty: 11, unit: 'EACH' }
const request = { ...sheetRequest('job', item, 8), status: 'ordered' as const, created_at: '2026-01-01' }
const checked = [{ item_key: 'mat:abc@8', checked_at: '2026-01-02' }]

describe('Order sheet handoff', () => {
  it('carries the job, quantity, supplier and unit with a hidden reference to the library item', () => {
    expect(request).toMatchObject({ bid_id: 'job', title: 'Screws', quantity: 8, unit: 'each' })
    expect(orderNote(request.notes)).toBe('Order sheet · Hardware')
    expect(orderNote(request.notes) + orderTag(request.notes)).toBe(request.notes)
    expect(orderCoverage('job', [{ ...item, name: 'Renamed' }], [request], [], [])[0].remaining).toBe(3)
  })
  it('counts delivered and pending, excluding cancelled and other jobs', () => {
    const [result] = orderCoverage('job', [item], [
      { ...request, status: 'delivered' }, { ...request, status: 'requested', quantity: 2 },
      { ...request, bid_id: 'other' }, { ...request, status: 'cancelled' },
    ], [], [])
    expect(result.remaining).toBe(1)
  })
  it('suggests only additional needs after a checked purchase and does not submit them twice', () => {
    const [more] = orderCoverage('job', [item], [request], [], checked)
    expect(more).toMatchObject({ checkedShort: true, remaining: 3 })
    const extra = { ...request, quantity: 3, created_at: '2026-01-03', status: 'requested' as const }
    expect(orderCoverage('job', [item], [extra], [], checked)[0].remaining).toBe(0)
    expect(orderCoverage('job', [item], [request, extra], [], checked)[0].remaining).toBe(0)
  })
  it('marks purchases complete only when actually ordered, including quantity increases', () => {
    const extra = { ...request, quantity: 3, created_at: '2026-01-03' }
    expect(orderCoverage('job', [item], [extra], [], checked)[0].fullyOrdered).toBe(true)
    expect(orderCoverage('job', [item], [{...extra, status:'requested'}], [], checked)[0].fullyOrdered).toBe(false)
    expect(orderCoverage('job', [item], [request, extra], [], [])[0].fullyOrdered).toBe(true)
    expect(orderCoverage('job', [item], [request, {...extra, status:'cancelled'}], [], [])[0].fullyOrdered).toBe(false)
  })
  it('marks historical checks for review without guessing an amount', () => {
    expect(orderCoverage('job', [item], [], [], [{ ...checked[0], item_key: item.key }])[0]).toMatchObject({ review: true, remaining: 11 })
  })
  it('matches manual orders by name and unit, displays inventory without allocating it', () => {
    const [result] = orderCoverage('job', [item], [
      { ...request, title: ' screws ', unit: 'EA', notes: '' }, { ...request, bid_id: null }
    ], [{ title: 'SCREWS', unit: 'each', on_hand: 14, minimum: 5 }], [])
    expect(result.remaining).toBe(3)
    expect(result.detail).toContain('14 on hand')
    expect(result.detail).toContain('Shop pending 8')
  })
  it('does not count boxes as each or assign ambiguous manual purchases to both items', () => {
    const other = { ...item, key: 'fin:def' }
    for (const result of orderCoverage('job', [item, other], [{ ...request, notes: '' }, { ...request, unit: 'case' }], [], [])) {
      expect(result).toMatchObject({ review: true, remaining: 11 })
    }
  })
})
