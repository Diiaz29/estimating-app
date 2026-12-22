import { beforeEach, describe, expect, it, vi } from 'vitest'
import { capacityPlan } from './capacity'
import { supabase } from './supabase'
import { loadWeeklyHours, saveWeeklyHours, withSavedWeek } from './weeklyHours'

vi.mock('./supabase', () => ({ supabase: { from: vi.fn() } }))

const query = {
  select: vi.fn(), gte: vi.fn(), lte: vi.fn(), insert: vi.fn(), update: vi.fn(), eq: vi.fn(), maybeSingle: vi.fn(),
}
const start = '2026-12-20'
const row = { week_start: start, shop: 0, install: null, version: 1 }

beforeEach(() => {
  vi.resetAllMocks()
  for (const fn of [query.select, query.gte, query.insert, query.update, query.eq]) fn.mockReturnValue(query)
  vi.mocked(supabase!.from).mockReturnValue(query as never)
})

describe('shared weekly crew hours', () => {
  it('reads only the requested Sundays, keeping zero, overtime and the version of a reset week', async () => {
    query.lte.mockResolvedValue({ data: [row,
      { week_start: '2026-12-27', shop: null, install: 175.5, version: 3 },
      { week_start: '2027-01-03', shop: null, install: null, version: 4 },
    ] })
    const result = await loadWeeklyHours(start, 3)
    expect(supabase!.from).toHaveBeenCalledWith('capacity_weekly_hours')
    expect(query.gte).toHaveBeenCalledWith('week_start', start)
    expect(query.lte).toHaveBeenCalledWith('week_start', '2027-01-03')
    expect(result).toEqual({
      start, overrides: { [start]: { shop: 0 }, '2026-12-27': { install: 175.5 } },
      versions: { [start]: 1, '2026-12-27': 3, '2027-01-03': 4 },
    })
    const data = { jobs: [], holidays: new Set(['2026-12-25']), tasks: [], estimates: new Map() }
    const plan = capacityPlan(data, [], start, 3, result.overrides, start)
    expect(plan.weeks.map(w => w.available)).toEqual([
      { shop: 0, install: 128 }, { shop: 80, install: 175.5 }, { shop: 80, install: 160 },
    ])
  })

  it('distinguishes an empty range from missing, inaccessible or invalid records', async () => {
    query.lte.mockResolvedValueOnce({ data: [] })
    await expect(loadWeeklyHours(start, 1)).resolves.toEqual({ start, overrides: {}, versions: {} })
    for (const response of [{}, { data: null }, { error: { message: 'Offline' } }, { data: [row, row] },
      { data: [{ ...row, week_start: '2026-12-21' }] }, { data: [{ ...row, week_start: '2026-12-99' }] },
      { data: [{ ...row, shop: -1 }] }, { data: [{ ...row, install: Infinity }] }, { data: [{ ...row, version: 0 }] }]) {
      query.lte.mockResolvedValueOnce(response)
      await expect(loadWeeklyHours(start, 1)).rejects.toThrow()
    }
    expect(query.insert).not.toHaveBeenCalled()
    expect(query.update).not.toHaveBeenCalled()
  })

  it('inserts the first adjustment with only the untouched crew set to regular hours', async () => {
    query.maybeSingle.mockResolvedValue({ data: row })
    await expect(saveWeeklyHours(start, { shop: 0 }, 0)).resolves.toEqual(row)
    expect(supabase!.from).toHaveBeenCalledWith('capacity_weekly_hours')
    expect(query.insert).toHaveBeenCalledWith(row)
    expect(query.update).not.toHaveBeenCalled()
  })

  it('resets both crews by updating exactly the loaded week and version', async () => {
    const reset = { ...row, shop: null, version: 4 }
    query.maybeSingle.mockResolvedValue({ data: reset })
    await expect(saveWeeklyHours(start, {}, 3)).resolves.toEqual(reset)
    expect(query.update).toHaveBeenCalledWith({ shop: null, install: null, version: 4 })
    expect(query.eq.mock.calls).toEqual([['week_start', start], ['version', 3]])
    expect(query.insert).not.toHaveBeenCalled()
  })

  it('reports competing inserts and stale updates without retrying over another user', async () => {
    query.maybeSingle.mockResolvedValueOnce({ error: { code: '23505' } })
      .mockResolvedValueOnce({ error: { code: '40001' } }).mockResolvedValueOnce({ data: null })
    for (const version of [0, 1, 2]) await expect(saveWeeklyHours(start, { install: 40 }, version)).resolves.toBeNull()
    expect(query.insert).toHaveBeenCalledOnce()
    expect(query.update).toHaveBeenCalledTimes(2)
  })

  it('keeps a reset when an older response arrives late', () => {
    const loaded = { start, overrides: { [start]: { shop: 0 } }, versions: { [start]: 1 } }
    const reset = withSavedWeek(loaded, { ...row, shop: null, version: 2 })
    expect(reset).toEqual({ start, overrides: {}, versions: { [start]: 2 } })
    expect(withSavedWeek(reset, row)).toEqual(reset)
    expect(loaded.overrides[start]).toEqual({ shop: 0 })
  })

  it('rejects invalid input, permission errors and unconfirmed writes', async () => {
    await expect(saveWeeklyHours(start, { install: -1 }, 0)).rejects.toThrow()
    await expect(saveWeeklyHours(start, {}, -1)).rejects.toThrow()
    await expect(saveWeeklyHours('2026-12-21', {}, 1)).rejects.toThrow()
    expect(query.insert).not.toHaveBeenCalled()
    expect(query.update).not.toHaveBeenCalled()
    query.maybeSingle.mockResolvedValueOnce({ error: { code: '42501' } }).mockResolvedValueOnce({ data: row })
    await expect(saveWeeklyHours(start, { shop: 0 }, 1)).rejects.toThrow()
    await expect(saveWeeklyHours(start, { shop: 0 }, 1)).rejects.toThrow()
  })
})
