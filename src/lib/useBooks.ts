import { useCallback, useEffect, useState } from 'react'
import type { Books } from './finances'
import { supabase } from './supabase'

/** Reads the shop's QuickBooks figures. The server side of this (`read-books`) does not exist yet, so only the preview
 * answers; until it is built and QuickBooks is connected, the page says so instead of showing made-up figures. */
export function useBooks(enabled = true) {
  const [books, setBooks] = useState<Books | null>(null)
  const [loading, setLoading] = useState(enabled)
  const [failed, setFailed] = useState(false)
  const [round, setRound] = useState(0)
  useEffect(() => {
    if (!enabled) return
    let current = true
    setLoading(true)
    supabase!.functions.invoke<Books>('read-books').then(({ data, error }) => {
      if (!current) return
      if (data && !error) setBooks(data)
      setFailed(!!error || !data)
      setLoading(false)
    }, () => { if (current) { setFailed(true); setLoading(false) } })
    return () => { current = false }
  }, [round, enabled])
  return { books, loading, failed, refresh: useCallback(() => setRound(n => n + 1), []) }
}
