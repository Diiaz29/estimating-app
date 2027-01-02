import { describe, expect, it } from 'vitest'
import { jobBooks, likeness, suggestLinks, type SpotOnJob } from './bookLinks'
import type { BookJob, Books } from './finances'

const book = (id: string, name: string): BookJob => ({ id, name, customer: 'A', income: 100, profit: 60, invoiced: 100, paid: 75.5, costs: [{ id: 'c', date: '2026-01-02', vendor: 'V', note: '', amount: 40, account: 'Materials' }] })
const job = (id: string, name: string, status = 'won', job_number: string | null = `26-0${id}`): SpotOnJob => ({ id, name, status, job_number })
const names = (map: Map<string, SpotOnJob>) => Object.fromEntries([...map].map(([k, v]) => [k, v.id]))

describe('matching QuickBooks jobs to SpotOn jobs', () => {
  it('sees through shortened words, filler and punctuation', () => {
    expect(likeness('Parkway Ortho', 'Parkway Orthodontics')).toBe(1)
    expect(likeness('The Oak Lobby millwork', 'Oak lobby')).toBe(1)
    expect(likeness('Maple Street Dental', 'Harbor Street Clinic Remodel')).toBeLessThan(.6)
    expect(likeness('', 'Oak')).toBe(0)
  })
  it('suggests the closest job, and the job number beats the name', () => {
    expect(names(suggestLinks([book('q1', 'Parkway Ortho'), book('q2', 'Millwork 26-02')], [job('01', 'Parkway Orthodontics'), job('2', 'Summit Bank')], []))).toEqual({ q1: '01', q2: '2' })
    expect(suggestLinks([book('q', 'Millwork 26-021')], [job('2', 'Summit Bank')], []).size).toBe(0)
  })
  it('suggests nothing for a tie, a lost bid or a job that is already matched', () => {
    expect(suggestLinks([book('q', 'Oak Lobby')], [job('1', 'Oak Lobby'), job('2', 'Oak Lobby')], []).size).toBe(0)
    expect(suggestLinks([book('q', 'Oak Lobby')], [job('1', 'Oak Lobby', 'lost')], []).size).toBe(0)
    expect(suggestLinks([book('q', 'Oak Lobby')], [job('1', 'Oak Lobby')], [{ quickbooks_job_id: 'x', bid_id: '1' }]).size).toBe(0)
    expect(suggestLinks([book('q', 'Oak Lobby')], [job('1', 'Oak Lobby')], [{ quickbooks_job_id: 'q', bid_id: null }]).size).toBe(0)
  })
  it('offers a job to one QuickBooks job only, the closest', () => {
    expect(names(suggestLinks([book('a', 'Oak Lobby East Wing'), book('b', 'Oak Lobby')], [job('1', 'Oak Lobby')], []))).toEqual({ b: '1' })
  })
  it('adds up a job and keeps charges that only mention it apart', () => {
    const mine = book('q', 'Oakwood Lobby')
    const charge = { id: '1', date: '2026-01-01', vendor: 'V', amount: 12, account: 'Materials' }
    const books = { jobs: [mine], charges: [{ ...charge, note: 'Oakwood pulls' }, { ...charge, note: 'Rent' }] } as Books
    expect(jobBooks(books, mine)).toMatchObject({ invoiced: 100, paid: 75.5, owed: 24.5, cost: 40, untaggedAmount: 12 })
  })
})
