import { describe, expect, it } from 'vitest'
import { filedUnder, movedTo, type BookCategory } from './bookCategories'

const cat = (name: string, sort_order: number, over: Partial<BookCategory> = {}): BookCategory => ({ quickbooks_id: name, name, job_cost: 'other', usually_overhead: true, sort_order, ...over })
const list = [cat('Materials - COGS', 0, { job_cost: 'materials' }), cat('Meals', 1, { job_cost: 'travel' })]

describe('QuickBooks categories', () => {
  it('counts a job receipt against the right part of the estimate, and overhead against none', () => {
    expect(filedUnder(list, 'Materials - COGS', false)).toEqual({ quickbooks_category: 'Materials - COGS', category: 'materials', overhead_category: null })
    expect(filedUnder(list, 'Materials - COGS', true).category).toBe('other')
    expect(filedUnder(list, 'Gone from QuickBooks', false).category).toBe('other')
  })
  it('moves a receipt to another job or to overhead, keeping its category', () => {
    const filed = { quickbooks_category: 'Materials - COGS', category: 'other' as const, overhead_category: null }
    expect(movedTo(list, filed, 'job1')).toEqual({ bid_id: 'job1', is_overhead: false, category: 'materials', overhead_category: null })
    expect(movedTo(list, filed, null)).toEqual({ bid_id: null, is_overhead: true, category: 'other', overhead_category: null })
    const older = { quickbooks_category: null, category: 'travel' as const, overhead_category: null }
    expect(movedTo(list, older, 'job1').category).toBe('travel')
    expect(movedTo(list, older, null).category).toBe('other')
  })
})
