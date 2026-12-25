import { afterEach, describe, expect, it, vi } from 'vitest'
import { demoFetch, isDemoEmail } from './demo'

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

describe('demoFetch', () => {
  afterEach(() => vi.unstubAllGlobals())
  it('answers server functions itself and passes everything else on', async () => {
    const real = vi.fn(async () => new Response('row'))
    vi.stubGlobal('fetch', real)
    const reading = await demoFetch('https://x.supabase.co/functions/v1/read-receipt')
    expect([reading.status, (await reading.json()).ok]).toEqual([200, false])
    expect((await demoFetch('https://x.supabase.co/functions/v1/create-user')).status).toBe(403)
    expect(real).not.toHaveBeenCalled()
    expect(await (await demoFetch('https://x.supabase.co/rest/v1/bids')).text()).toBe('row')
  })
})
