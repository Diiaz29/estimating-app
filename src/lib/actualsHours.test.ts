import type { SupabaseClient } from '@supabase/supabase-js'
import { describe, expect, it, vi } from 'vitest'
import { effectiveHours, loadLoggedHours, summarizeTime } from './actualsHours'

const blank = { shop_hours: null, install_hours: null }

describe('actual hours from time entries', () => {
  it('reads every page for one job and rejects incomplete time totals', async () => {
    const range = vi.fn().mockResolvedValueOnce({ count: 2, data: [{ kind: 'shop', hours: 2 }] })
      .mockResolvedValueOnce({ count: 2, data: [{ kind: 'shop', hours: 4 }] })
      .mockResolvedValueOnce({ count: 2, data: [] })
    const eq = vi.fn(() => ({ order: () => ({ range }) }))
    const client = { from: () => ({ select: () => ({ eq }) }) } as unknown as SupabaseClient
    expect((await loadLoggedHours(client, 'job-1')).shop).toBe(6)
    expect(eq).toHaveBeenCalledWith('bid_id', 'job-1')
    expect(range).toHaveBeenNthCalledWith(2, 1, 500)
    await expect(loadLoggedHours(client, 'job-1')).rejects.toThrow('verify all time entries')
  })
  it('totals all entries by kind without adding visits or punch work to install', () => {
    const logged = summarizeTime([
      { kind: 'shop', hours: '2.25' }, { kind: 'shop', hours: 2.25 },
      { kind: 'field', hours: 0.1 }, { kind: 'field', hours: 0.2 },
      { kind: 'site_visit', hours: 2 }, { kind: 'punch_list', hours: 3 },
    ])
    expect(logged).toEqual({ shop: 4.5, field: 0.3, site_visit: 2, punch_list: 3 })
    expect(effectiveHours(blank, logged)).toEqual({ shop_hours: 4.5, install_hours: 0.3 })
  })
  it('keeps manual totals, including zero, until the field is reset', () => {
    const manual = { shop_hours: 0, install_hours: 4 }
    const logged = summarizeTime([{ kind: 'shop', hours: 6 }, { kind: 'field', hours: 8 }])
    expect(effectiveHours(manual, logged)).toEqual(manual)
    expect(effectiveHours({ ...manual, install_hours: null }, logged)).toEqual({ shop_hours: 0, install_hours: 8 })
  })
  it('reflects corrections and distinguishes removed time from zero', () => {
    expect(effectiveHours(blank, summarizeTime([{ kind: 'shop', hours: 0 }]))).toEqual({ ...blank, shop_hours: 0 })
    expect(effectiveHours(blank, summarizeTime([]))).toEqual(blank)
    expect(() => summarizeTime([{ kind: 'shop', hours: 'invalid' }])).toThrow()
  })
})
