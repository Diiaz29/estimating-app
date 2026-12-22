import { useCallback, useEffect, useRef, useState } from 'react'
import type { CrewHours } from './capacity'
import type { CrewSettings } from './crewAvailability'
import { errorMessage } from './loadResults'
import { loadSharedCrew, saveSharedCrew, type SharedCrew } from './sharedCrew'
import { loadWeeklyHours, saveWeeklyHours, withSavedWeek, type WeeklyHours } from './weeklyHours'

export function useSharedCrew(start: string, count: number) {
  const [weeks, setWeeks] = useState<WeeklyHours | null>(null)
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
      const [latest, hours] = await Promise.all([loadSharedCrew(), loadWeeklyHours(start, count)])
      if (id !== request.current) return
      setCrew(current => current && current.version >= latest.version ? current : latest)
      setWeeks(current => {
        if (!current || current.start !== start) return hours
        // Keep the same plan when a background refresh found no changes.
        const keys = Object.keys(hours.versions)
        return keys.length === Object.keys(current.versions).length &&
          keys.every(day => current.versions[day] === hours.versions[day]) ? current : hours
      })
      setError('')
    } catch (err) {
      if (id === request.current) setError(errorMessage(err))
    }
  }, [start, count, nextRequest])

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

  function notifyPlanners() {
    // A missed notification must not turn a confirmed save into an error.
    try { channel.current?.postMessage('refresh') } catch { /* Other tabs will refresh. */ }
  }

  async function save(settings: CrewSettings, version: number) {
    const saved = await saveSharedCrew(settings, version)
    if (!saved) {
      await refresh()
      throw new Error('The shared settings could not be updated. Check the latest settings before saving again.')
    }
    nextRequest()
    setCrew(current => current && current.version > saved.version ? current : saved)
    notifyPlanners()
  }

  async function saveWeek(day: string, hours: Partial<CrewHours>, version: number) {
    const saved = await saveWeeklyHours(day, hours, version)
    if (!saved) {
      await refresh()
      throw new Error('Weekly hours changed. Check the latest hours before saving again.')
    }
    nextRequest()
    setWeeks(current => current && current.start === start ? withSavedWeek(current, saved) : current)
    notifyPlanners()
  }

  return { crew, weeks, error, refresh, save, saveWeek }
}
