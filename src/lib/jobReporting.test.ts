import { describe, expect, it } from 'vitest'
import { jobSummary, missingShopWorkers, receiptInList, winningContractors } from './jobReporting'

describe('job reporting', () => {
  const link = (customer_id: string, won_through = false) => ({ bid_id: 'job', customer_id, won_through })
  it('counts a win once, only for the winner, and accepts a sole contractor', () => {
    expect([...winningContractors([link('A'), link('B', true)])]).toEqual([['job', 'B']])
    expect(winningContractors([link('A')]).get('job')).toBe('A')
  })
  it('does not guess winners from ambiguous records', () => {
    expect(winningContractors([link('A'), link('B')]).size).toBe(0)
    expect(winningContractors([link('A', true), link('B', true)]).size).toBe(0)
  })
  it('keeps unconfirmed estimates out of contract revenue and incomplete records out of both', () => {
    const jobs = ['awarded', 'unpriced', 'waiting', 'missing', 'free'].map(id => ({id}))
    const contracts = new Map([['awarded', 135], ['unpriced', null], ['free', 0]])
    expect(jobSummary(jobs, contracts, job => job.id === 'missing' ? null : 500)).toEqual({
      confirmedCount: 2, confirmedValue: 135, estimateCount: 1, estimateValue: 500, unavailable: 2, unconfirmedCount: 2,
    })
  })
  it('limits receipt totals to visible jobs, preserving explicit selections and overhead', () => {
    const jobs = new Map([['old',{completed_at: '2026-12-01'}], ['open',{completed_at: null}]])
    const receipt = { is_overhead: false, bid_id: 'old' }
    expect(receiptInList(receipt, jobs, false, '')).toBe(false)
    expect(receiptInList(receipt, jobs, false, 'old')).toBe(true)
    expect(receiptInList(receipt, jobs, true, '')).toBe(true)
    expect(receiptInList({...receipt, bid_id:'open'}, jobs, false, '')).toBe(true)
    expect(receiptInList({...receipt, bid_id:null, is_overhead:true}, jobs, false, '')).toBe(true)
    expect(receiptInList({...receipt, bid_id:null}, jobs, false, '')).toBe(true)
    expect(receiptInList({...receipt, bid_id:'gone'}, jobs, true, '')).toBe(false)
  })
  it('identifies shop workers without time by ID even if two names match', () => {
    const crew = ['1','2'].map(id => ({ id, first_name:'A', last_name:'Lee' }))
    expect(missingShopWorkers(crew, [{shop_worker_id:'2'}, {shop_worker_id:null}])).toEqual(['A Lee'])
  })
})
