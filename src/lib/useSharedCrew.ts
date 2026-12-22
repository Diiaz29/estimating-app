import { useCallback, useEffect, useRef, useState } from 'react'
import type { CrewSettings } from './crewAvailability'
import { errorMessage } from './loadResults'
import { loadSharedCrew, saveSharedCrew, type SharedCrew } from './sharedCrew'

export function useSharedCrew() {
  const [crew, setCrew] = useState<SharedCrew | null>(null)
  const [error, setError] = useState('')
  const channel = useRef<BroadcastChannel | null>(null)
  const request = useRef(0)
  const nextRequest = useCallback(() => ++request.current, [])

  // Only the server can provide defaults. An older read must never replace
  // a newer save, including when another device edits during a refresh.
  const refresh = useCallback(async () => {
    const id = nextRequest()
    try {
      const latest = await loadSharedCrew()
      if (id !== request.current) return
      setCrew(current => current && current.version >= latest.version ? current : latest)
      setError('')
    } catch (err) {
      if (id === request.current) setError(errorMessage(err))
    }
  }, [nextRequest])

  useEffect(() => {
    const check = () => { if (!document.hidden) void refresh() }
    // Cancel the first read if the planner immediately unmounts.
    const initial = window.setTimeout(refresh, 0)
    window.addEventListener('focus', check)
    window.addEventListener('online', check)
    document.addEventListener('visibilitychange', check)
    const timer = window.setInterval(check, 30000)
    if (typeof BroadcastChannel !== 'undefined') {
      try {
        channel.current = new BroadcastChannel('spoton:crew-changed')
        channel.current.onmessage = check
      } catch { /* Focus and periodic refresh still work without tab messaging. */ }
    }
    return () => {
      nextRequest()
      window.clearTimeout(initial)
      window.clearInterval(timer)
      window.removeEventListener('focus', check)
      window.removeEventListener('online', check)
      document.removeEventListener('visibilitychange', check)
      channel.current?.close()
      channel.current = null
    }
  }, [refresh, nextRequest])

  async function save(settings: CrewSettings, version: number) {
    const saved = await saveSharedCrew(settings, version)
    if (!saved) {
      await refresh()
      throw new Error('The shared settings could not be updated. Check the latest settings before saving again.')
    }
    nextRequest()
    setCrew(current => current && current.version > saved.version ? current : saved)
    setError('')
    // A missed notification must not turn a confirmed save into an error.
    try { channel.current?.postMessage('refresh') } catch { /* Other tabs will refresh. */ }
  }

  return { crew, error, refresh, save }
}
