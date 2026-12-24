import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Autosave, autosaveSummary, findAutosave, openAutosave, type Draft } from './autosave'

const required = (field: string, value: unknown) => field === 'name' && !value ? 'Enter a name.' : null
function setup(write: (fields: Draft) => Promise<void>, delay: number | null = 800) {
  return new Autosave({ label: 'Details', write, check: required, delay })
}

describe('autosave', () => {
  beforeEach(() => { vi.useFakeTimers() })
  afterEach(() => { vi.useRealTimers() })

  it('sends one write with only the changed fields after typing stops', async () => {
    const write = vi.fn(async () => {})
    const saver = setup(write)
    saver.edit({ notes: 'a' })
    await vi.advanceTimersByTimeAsync(500)
    saver.edit({ notes: 'ab' })
    await vi.advanceTimersByTimeAsync(500)
    expect(write).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(300)
    expect(write.mock.calls).toEqual([[{ notes: 'ab' }]])
    expect(saver.getSnapshot().status).toBe('saved')
  })

  it('waits for the field to be left when there is no delay', async () => {
    const write = vi.fn(async () => {})
    const saver = setup(write, null)
    saver.edit({ rate: 7 })
    await vi.advanceTimersByTimeAsync(60_000)
    expect(write).not.toHaveBeenCalled()
    expect(await saver.flush()).toBe(true)
    expect(write).toHaveBeenCalledTimes(1)
  })

  it('saves again when a field changes during a save', async () => {
    let finish = () => {}
    const write = vi.fn(() => new Promise<void>(resolve => { finish = resolve }))
    const saver = setup(write)
    saver.edit({ notes: 'first', address: 'x' })
    const done = saver.flush()
    saver.edit({ notes: 'second' })
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(write.mock.calls[1]).toEqual([{ notes: 'second' }])
    finish()
    expect(await done).toBe(true)
  })

  it('keeps edits after a failure and sends them with the next try', async () => {
    const write = vi.fn(async (_fields: Draft) => {}).mockRejectedValueOnce(new Error('offline'))
    const saver = setup(write)
    saver.edit({ notes: 'kept' })
    expect(await saver.flush()).toBe(false)
    expect(saver.getSnapshot()).toMatchObject({ status: 'failed', error: 'offline' })
    saver.edit({ address: 'new' })
    expect(await saver.flush()).toBe(true)
    expect(write).toHaveBeenLastCalledWith({ notes: 'kept', address: 'new' })
  })

  it('does not retry on leaving a field after a failure, until something is edited', async () => {
    const write = vi.fn(async () => {}).mockRejectedValueOnce(new Error('offline'))
    const saver = setup(write)
    saver.edit({ notes: 'x' })
    await saver.flush()
    saver.leave()
    expect(saver.getSnapshot().status).toBe('failed')
    saver.edit({ notes: 'xy' })
    saver.leave()
    await vi.advanceTimersByTimeAsync(0)
    expect(saver.getSnapshot().status).toBe('saved')
  })

  it('holds back an invalid value but saves the rest', async () => {
    const write = vi.fn(async () => {})
    const saver = setup(write)
    saver.edit({ name: '', notes: 'fine' })
    expect(await saver.flush()).toBe(false)
    expect(write.mock.calls).toEqual([[{ notes: 'fine' }]])
    expect(saver.getSnapshot()).toMatchObject({ status: 'invalid', invalid: { name: 'Enter a name.' } })
  })

  it('discards edits and puts the saved values back', async () => {
    const onDiscard = vi.fn()
    const saver = new Autosave({ label: 'Details', write: async () => { throw new Error('no') }, delay: null, onDiscard })
    saver.edit({ notes: 'x' })
    await saver.flush()
    saver.discard()
    expect(saver.hasDrafts()).toBe(false)
    expect(onDiscard).toHaveBeenCalledTimes(1)
  })

  it('saves on leaving the page and forgets the record', async () => {
    const write = vi.fn(async () => {})
    const saver = setup(write)
    const leave = openAutosave('bid:1', saver)
    saver.edit({ notes: 'x' })
    leave()
    await vi.advanceTimersByTimeAsync(0)
    expect(write).toHaveBeenCalledTimes(1)
    expect(findAutosave('bid:1')).toBeUndefined()
    expect(autosaveSummary().status).toBe('saved')
  })

  it('keeps a failed edit after leaving, until it is saved from another page', async () => {
    const write = vi.fn(async () => {}).mockRejectedValueOnce(new Error('offline'))
    const saver = setup(write)
    const leave = openAutosave('bid:2', saver)
    saver.edit({ notes: 'x' })
    leave()
    await vi.advanceTimersByTimeAsync(0)
    expect(findAutosave('bid:2')).toBe(saver)
    expect(autosaveSummary().failed).toEqual([saver])
    await saver.flush()
    expect(findAutosave('bid:2')).toBeUndefined()
    expect(autosaveSummary().failed).toEqual([])
  })
})
