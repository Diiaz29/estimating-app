import { useCallback, useEffect, useRef, useState } from 'react'
import { openingYear, type Books } from './finances'
import { toDay } from './schedule'
import { supabase } from './supabase'

/** `not_ready`: the server has no QuickBooks keys yet. `reconnect`: QuickBooks ended the connection. */
export type BooksStatus = 'connected' | 'not_connected' | 'not_ready' | 'reconnect' | 'failed'
interface Answer { status: Exclude<BooksStatus, 'failed'>; books?: Books }

/** Reads the shop's QuickBooks figures through the `read-books` server function, which answers admins only. */
export function useBooks(enabled = true, year = openingYear(toDay(new Date()))) {
  const [books, setBooks] = useState<Books | null>(null)
  const [status, setStatus] = useState<BooksStatus>('not_connected')
  const [loading, setLoading] = useState(enabled)
  const [round, setRound] = useState(0)
  const asked = useRef(0)
  useEffect(() => {
    if (!enabled) return
    let current = true
    // The server keeps an answer for a few minutes. Refresh asks QuickBooks again.
    const again = round !== asked.current
    asked.current = round
    setLoading(true)
    supabase!.functions.invoke<Answer>('read-books', { body: { year, today: toDay(new Date()), again } }).then(({ data, error }) => {
      if (!current) return
      if (data?.books && !error) setBooks(data.books)
      else if (!error && data && data.status !== 'connected') setBooks(null)
      setStatus(error || !data ? 'failed' : data.status)
      setLoading(false)
    }, () => { if (current) { setStatus('failed'); setLoading(false) } })
    return () => { current = false }
  }, [round, enabled, year])
  return { books, status, loading, failed: status === 'failed', refresh: useCallback(() => setRound(n => n + 1), []) }
}
