import { describe, expect, it } from 'vitest'
import { filedUnder, type BookCategory } from './bookCategories'

const cat = (name: string, sort_order: number, over: Partial<BookCategory> = {}): BookCategory => ({ quickbooks_id: name, name, job_cost: 'other', usually_overhead: true, sort_order, ...over })
const list = [cat('Materials - COGS', 0, { job_cost: 'materials' }), cat('Meals', 1, { job_cost: 'travel' })]

describe('QuickBooks categories', () => {
  it('counts a job receipt against the right part of the estimate, and overhead against none', () => {
    expect(filedUnder(list, 'Materials - COGS', false)).toEqual({ quickbooks_category: 'Materials - COGS', category: 'materials', overhead_category: null })
    expect(filedUnder(list, 'Materials - COGS', true).category).toBe('other')
    expect(filedUnder(list, 'Gone from QuickBooks', false).category).toBe('other')
  })
})
