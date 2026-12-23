import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { notifyProjectChanged } from './projectEvents'
import type { FollowUp, FollowUpKind } from './proposalFollowUps'
import type { Bid } from './types'

export async function loadHistory(ids: string[]) {
  const byBid = new Map<string, FollowUp[]>()
  // Bound both the length of the URL and the size of each page.
  for (let i = 0; i < ids.length; i += 60) {
    const batch = ids.slice(i, i + 60)
    for (let offset = 0; ; offset += 500) {
      const { data, error } = await supabase!.from('bid_followups')
        .select('id,bid_id,kind,note,next_on,revision_number,created_at')
        .in('bid_id', batch).order('created_at', { ascending: false }).order('id')
        .range(offset, offset + 499)
      if (error) throw new Error(error.message)
      for (const entry of data as FollowUp[]) {
        const rows = byBid.get(entry.bid_id) ?? []
        rows.push(entry)
        byBid.set(entry.bid_id, rows)
      }
      if (data.length < 500) break
    }
  }
  return byBid
}

export function useProposalFollowUps(ids: string[]) {
  const key = ids.slice().sort().join(',')
  const [history, setHistory] = useState(new Map<string, FollowUp[]>())
  const [loaded, setLoaded] = useState('')
  const [error, setError] = useState(false)
  const [retry, setRetry] = useState(0)
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const result = await loadHistory(key ? key.split(',') : [])
        if (!cancelled) {
          setHistory(result)
          setLoaded(key)
          setError(false)
        }
      } catch {
        if (!cancelled) setError(true)
      }
    }
    void load()
    return () => { cancelled = true }
  }, [key, retry])
  const loading = !!key && key !== loaded && !error
  function add(entry: FollowUp) {
    setHistory(previous => {
      const rows = previous.get(entry.bid_id) ?? []
      return new Map(previous).set(entry.bid_id, [entry, ...rows.filter(e => e.id !== entry.id)])
    })
  }
  return { history: key && key === loaded ? history : new Map<string, FollowUp[]>(), loading, error: !!key && error, add,
    retry: () => { setError(false); setRetry(n => n + 1) } }
}

export async function recordFollowUp(bid: Pick<Bid, 'id' | 'sent_at'>, input: {
  id: string; kind: FollowUpKind; note: string; next: string; revisionId?: string
}) {
  const { data, error } = await supabase!.rpc('record_bid_followup', {
    p_id: input.id, p_bid_id: bid.id, p_kind: input.kind,
    p_note: input.note.trim() || null, p_next_on: input.next || null,
    p_revision_id: input.revisionId ?? null, p_expected_sent_at: bid.sent_at,
  })
  if (error) throw new Error(error.message)
  if (data?.entry?.id !== input.id || data.entry.bid_id !== bid.id || (input.kind === 'sent' && !data.sent_at)) {
    throw new Error('Could not confirm the save. Please retry.')
  }
  notifyProjectChanged()
  return data as { entry: FollowUp; sent_at: string | null }
}
