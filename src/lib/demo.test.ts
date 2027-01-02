import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoFetch, isDemoEmail } from './demo'
import { demoBooks } from './demoBooks'

describe('isDemoEmail', () => {
  it('knows demo addresses', () => {
    expect(isDemoEmail('demo@demo.spotonbid.com')).toBe(true)
    expect(isDemoEmail(' Office@Demo.SpotOnBid.com ')).toBe(true)
  })
  it('leaves everyone else on the real database', () => {
    for (const email of ['sam@example.com', 'demo@spotonbid.com', 'demo@demo.spotonbid.com.example.com', 'demo@demoxspotonbid.com', 'a@b@demo.spotonbid.com', '@demo.spotonbid.com', '']) {
      expect(isDemoEmail(email)).toBe(false)
    }
  })
})

describe('demoBooks', () => {
  it('adds up, and follows the year asked for', () => {
    const books = demoBooks(2026, '2027-01-02')
    expect([books.months.length, demoBooks(2027, '2027-03-05').months.length]).toEqual([12, 3])
    for (const job of books.jobs) expect(job.income - job.profit).toBeCloseTo(job.costs.reduce((sum, c) => sum + c.amount, 0))
    const owed = books.jobs.reduce((sum, j) => sum + j.invoiced - j.paid, 0)
    expect(books.invoices.reduce((sum, i) => sum + i.amount, 0)).toBe(owed)
  })
})

describe('demoFetch', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('answers server functions itself and passes everything else on', async () => {
    const real = vi.fn(async () => new Response('row'))
    vi.stubGlobal('fetch', real)
    const reading = await demoFetch('https://x.supabase.co/functions/v1/read-receipt')
    expect([reading.status, (await reading.json()).ok]).toEqual([200, false])
    expect((await demoFetch('https://x.supabase.co/functions/v1/create-user')).status).toBe(403)
    const books = await demoFetch('https://x.supabase.co/functions/v1/read-books', { method: 'POST', body: JSON.stringify({ year: 2026, today: '2026-12-31' }) })
    expect((await books.json()).status).toBe('connected')
    expect(real).not.toHaveBeenCalled()
    expect(await (await demoFetch('https://x.supabase.co/rest/v1/bids')).text()).toBe('row')
  })
})
