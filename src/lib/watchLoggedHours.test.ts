import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { LoggedHours } from './actualsHours'
import { watchLoggedHours } from './watchLoggedHours'

const hours: LoggedHours = { shop: 8, field: 3, site_visit: null, punch_list: null }

describe('automatic refresh of logged hours', () => {
  let page: EventTarget & { hidden: boolean }
  let stop: () => void

  beforeEach(() => {
    vi.useFakeTimers()
    page = Object.assign(new EventTarget(), { hidden: false })
    vi.stubGlobal('document', page)
    vi.stubGlobal('window', new EventTarget())
  })

  afterEach(() => {
    stop?.()
    vi.useRealTimers()
    vi.unstubAllGlobals()
  })

  it('uses the existing initial load, retries errors at the next 30-second tick', async () => {
    const error = new Error('offline')
    const load = vi.fn(async () => hours).mockRejectedValueOnce(error)
    const onHours = vi.fn()
    const onError = vi.fn()
    stop = watchLoggedHours(load, onHours, onError)
    await vi.advanceTimersByTimeAsync(29_999)
    expect(load).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1)
    expect(onError).toHaveBeenCalledWith(error)
    expect(onHours).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(30_000)
    expect(load).toHaveBeenCalledTimes(2)
    expect(onHours).toHaveBeenCalledWith(hours)
  })

  it('pauses when hidden and refreshes on return and window focus', async () => {
    const load = vi.fn(async () => hours)
    stop = watchLoggedHours(load, vi.fn(), vi.fn())
    page.hidden = true
    page.dispatchEvent(new Event('visibilitychange'))
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(load).not.toHaveBeenCalled()
    page.hidden = false
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(0)
    expect(load).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(0)
    expect(load).toHaveBeenCalledTimes(2)
  })

  it.each(['success', 'failure'])('prevents overlap and ignores late %s after leaving the job', async (result) => {
    let resolve!: (value: LoggedHours) => void
    let reject!: (reason: Error) => void
    const pending = new Promise<LoggedHours>((ok, fail) => { resolve = ok; reject = fail })
    const load = vi.fn(() => pending)
    const onHours = vi.fn()
    const onError = vi.fn()
    stop = watchLoggedHours(load, onHours, onError)
    window.dispatchEvent(new Event('focus'))
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(60_000)
    expect(load).toHaveBeenCalledTimes(1)
    stop()
    expect(vi.getTimerCount()).toBe(0)
    if (result === 'success') resolve(hours)
    else reject(new Error('late failure'))
    await vi.advanceTimersByTimeAsync(0)
    window.dispatchEvent(new Event('focus'))
    page.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(30_000)
    expect(load).toHaveBeenCalledTimes(1)
    expect(onHours).not.toHaveBeenCalled()
    expect(onError).not.toHaveBeenCalled()
  })
})
