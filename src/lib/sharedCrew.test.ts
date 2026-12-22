import { beforeEach, describe, expect, it, vi } from 'vitest'
import { defaultCrew } from './crewAvailability'
import { loadSharedCrew, saveSharedCrew } from './sharedCrew'
import { supabase } from './supabase'

vi.mock('./supabase', () => ({ supabase: { from: vi.fn() } }))

const query = {
  select: vi.fn(), update: vi.fn(), eq: vi.fn(), single: vi.fn(), maybeSingle: vi.fn(),
}
const settings = { shop: 3, install: 0, hours: 7.5, days: [0, 1, 2, 4, 5] }

beforeEach(() => {
  vi.resetAllMocks()
  for (const fn of [query.select, query.update, query.eq]) fn.mockReturnValue(query)
  vi.mocked(supabase!.from).mockReturnValue(query as never)
})

describe('company crew settings', () => {
  it('reads one common record and does not write browser defaults', async () => {
    query.single.mockResolvedValue({ data: { ...settings, version: 4 } })
    await expect(loadSharedCrew()).resolves.toEqual({ settings, version: 4 })
    expect(supabase!.from).toHaveBeenCalledWith('capacity_crew_settings')
    expect(query.eq.mock.calls).toEqual([['id', 1]])
    expect(query.update).not.toHaveBeenCalled()
  })

  it('does not replace missing, inaccessible, or invalid settings with invented availability', async () => {
    for (const result of [{ data: null }, { error: { message: 'Offline' } }, { data: { ...settings, days: [], version: 3 } },
      { data: { ...settings, version: 0 } }, { data: settings }]) {
      query.single.mockResolvedValueOnce(result)
      await expect(loadSharedCrew()).rejects.toThrow()
    }
    expect(query.update).not.toHaveBeenCalled()
  })

  it('only updates the shared crew at the loaded version and confirms the new version', async () => {
    query.maybeSingle.mockResolvedValue({ data: { ...settings, version: 6 } })
    await expect(saveSharedCrew(settings, 5)).resolves.toEqual({ settings, version: 6 })
    expect(query.update).toHaveBeenCalledWith({ ...settings, version: 6 })
    expect(query.eq.mock.calls).toEqual([['id', 1], ['version', 5]])
    expect(query.maybeSingle).toHaveBeenCalledOnce()
  })

  it('detects concurrent edits without retrying over someone else’s update', async () => {
    query.maybeSingle.mockResolvedValueOnce({ data: null }).mockResolvedValueOnce({ error: { code: '40001' } })
    await expect(saveSharedCrew(defaultCrew, 3)).resolves.toBeNull()
    await expect(saveSharedCrew(defaultCrew, 3)).resolves.toBeNull()
    expect(query.update).toHaveBeenCalledTimes(2)
  })

  it('rejects invalid drafts and unconfirmed writes', async () => {
    await expect(saveSharedCrew({ ...settings, days: [] }, 3)).rejects.toThrow()
    await expect(saveSharedCrew(settings, -1)).rejects.toThrow()
    expect(query.update).not.toHaveBeenCalled()
    query.maybeSingle.mockResolvedValueOnce({ error: { code: '42501' } })
      .mockResolvedValueOnce({ data: { ...settings, version: 3 } })
    await expect(saveSharedCrew(settings, 3)).rejects.toThrow('cannot update')
    await expect(saveSharedCrew(settings, 3)).rejects.toThrow('confirm')
  })
})
