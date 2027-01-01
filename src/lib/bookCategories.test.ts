import { describe, expect, it } from 'vitest'
import { categoryGroups, filedUnder, type BookCategory } from './bookCategories'

const cat = (name: string, sort_order: number, over: Partial<BookCategory> = {}): BookCategory => ({ quickbooks_id: name, name, parent: null, job_cost: 'other', usually_overhead: true, often_used: false, sort_order, ...over })
const list = [
  cat('Licenses', 9), cat('Meals', 1, { often_used: true, job_cost: 'travel' }), cat('Rent', 3), cat('Equipment rental', 4, { parent: 'Rent' }),
  cat('Materials - COGS', 0, { parent: 'Cost of Goods Sold', often_used: true, job_cost: 'materials' }), cat('Meals with clients', 5, { parent: 'Meals' }),
]

describe('QuickBooks categories', () => {
  it('lists the ones in use first, then the rest under their heading', () => {
    expect(categoryGroups(list)).toEqual([
      { label: 'Used most', names: ['Materials - COGS', 'Meals'] }, { label: 'Rent', names: ['Rent', 'Equipment rental'] },
      { label: 'Meals', names: ['Meals with clients'] }, { label: 'More', names: ['Licenses'] },
    ])
  })
  it('counts a job receipt against the right part of the estimate, and overhead against none', () => {
    expect(filedUnder(list, 'Materials - COGS', false)).toEqual({ quickbooks_category: 'Materials - COGS', category: 'materials', overhead_category: null })
    expect(filedUnder(list, 'Materials - COGS', true).category).toBe('other')
    expect(filedUnder(list, 'Gone from QuickBooks', false).category).toBe('other')
  })
})
