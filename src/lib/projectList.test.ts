import { describe, expect, it } from 'vitest'
import { contractorLabel, contractorsByBid, groupActiveJobs, groupOpenBids, matchesSearch, openBidOrder, parseSort, sortParam, sortProjects } from './projectList'
import type { Bid } from './types'

const bid = (id: string, fields: Partial<Bid> = {}) => ({ id, name: id, job_number: `26-${id}`, status: 'working', due_at: null, sent_at: null, ...fields }) as Bid
const ids = (bids: Bid[]) => bids.map(b => b.id).join('')

describe('project lists', () => {
  it('finds a project by any mix of name, number and contractor', () => {
    const library = { name: 'Willow Creek Library', job_number: '26-087' }
    expect(matchesSearch(library, ['Brightwater General'], ' willow bright ')).toBe(true)
    expect(matchesSearch(library, ['Brightwater General'], '087')).toBe(true)
    expect(matchesSearch(library, [], 'willow bright')).toBe(false)
    expect(matchesSearch(library, [], '')).toBe(true)
  })
  it('names the winning contractor first and counts the rest', () => {
    const names = contractorsByBid([
      { bid_id: 'a', won_through: false, customer: { company: 'Alder' } }, { bid_id: 'a', won_through: true, customer: { company: 'Birch' } },
      { bid_id: 'b', won_through: false, customer: null }])
    expect(contractorLabel(names.get('a')!)).toBe('Birch +1')
    expect(names.get('b')).toBeUndefined()
    expect(contractorLabel([])).toBeNull()
  })
  it('puts bids to price first by due date, then sent bids by how long they have waited', () => {
    expect(ids(openBidOrder([
      bid('d', { status: 'sent', sent_at: '2026-12-10', due_at: '2026-12-01' }), bid('c', { status: 'sent', sent_at: '2026-12-02', due_at: '2026-12-09' }),
      bid('x'), bid('b', { due_at: '2027-01-02' }), bid('a', { due_at: '2026-12-25' })]))).toBe('abxcd')
  })
  it('splits a list by whose turn it is and leaves out empty groups', () => {
    const open = [bid('a'), bid('b', { status: 'received' }), bid('c', { status: 'sent' })]
    expect(groupOpenBids(open).map(g => [g.title, ids(g.bids)])).toEqual([['To price', 'ab'], ['Waiting on the customer', 'c']])
    expect(groupOpenBids(open.slice(2))).toHaveLength(1)
    expect(groupActiveJobs(open, null)).toEqual([{ bids: open }])
    expect(groupActiveJobs(open, new Set(['c'])).map(g => ids(g.bids))).toEqual(['c', 'ab'])
  })
  it('keeps projects without the sorted detail last both ways', () => {
    const list = [bid('a'), bid('b', { due_at: '2027-01-02' }), bid('c', { due_at: '2026-12-25' })]
    const none = () => null
    expect(ids(sortProjects(list, { key: 'due', descending: false }, none, none))).toBe('cba')
    expect(ids(sortProjects(list, { key: 'due', descending: true }, none, none))).toBe('bca')
    expect(ids(sortProjects([bid('10'), bid('9')], { key: 'number', descending: false }, none, none))).toBe('910')
    expect(ids(sortProjects(list, { key: 'value', descending: true }, none, b => b.id === 'a' ? null : b.id === 'b' ? 900 : 10000))).toBe('cba')
  })
  it('reads the sort from the address and ignores anything else', () => {
    expect(parseSort(sortParam({ key: 'due', descending: true }), ['due'])).toEqual({ key: 'due', descending: true })
    expect(parseSort('due', ['name'])).toBeNull()
    expect(parseSort(null, ['name'])).toBeNull()
  })
})
