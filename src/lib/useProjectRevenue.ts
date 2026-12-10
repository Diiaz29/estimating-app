import { useEffect, useState } from 'react'
import { supabase } from './supabase'
import { loadBidAward } from './loadBidAward'
import type { BidAward } from './awardedContract'
import type { Bid, ChangeOrder } from './types'
import { loadApprovedChanges } from './loadApprovedChanges'
import { projectRevenue } from './projectRevenue'

interface RecordData {
  id: string
  award: BidAward | null
  changes: Pick<ChangeOrder, 'id' | 'status' | 'amount'>[]
  revision: number | null
  error: boolean
}
export function useProjectRevenue(bid: Bid | null, workingAmount: number, enabled: boolean, reload = 0, preferSavedBeforeAward = false) {
  const [record, setRecord] = useState<RecordData | null>(null)
  const awarded = bid?.status === 'won'
  const id = bid && enabled && (awarded || preferSavedBeforeAward) ? bid.id : null
  useEffect(() => {
    if (!id) return
    let current = true
    setRecord(null)
    void (async () => {
      try {
        const [award, revisions] = await Promise.all([
          awarded ? loadBidAward(id) : Promise.resolve(null),
          supabase!.from('revisions').select('contract_amount').eq('bid_id', id).not('rev_number', 'is', null).order('rev_number', { ascending: false }).limit(1),
        ])
        if (revisions.error) throw revisions.error
        const changes = awarded ? await loadApprovedChanges(id) : []
        if (current) setRecord({ id, award, changes, revision: revisions.data?.[0]?.contract_amount == null ? null : Number(revisions.data[0].contract_amount), error: false })
      } catch { if (current) setRecord({ id, award: null, changes: [], revision: null, error: true }) }
    })()
    return () => { current = false }
  }, [id, reload, awarded])
  const loaded = record?.id === id ? record : null
  const loading = !!id && !loaded
  const baseRevenue = bid && enabled ? projectRevenue(bid, loaded?.award ?? null, loaded?.changes ?? [], loaded?.revision ?? null, workingAmount, loading || !!loaded?.error) : null
  const revenue = !awarded && preferSavedBeforeAward && loaded?.revision != null && !loaded.error
    ? { amount: loaded.revision, source: 'revision' as const, original: null, approvedChanges: null, note: 'Saved proposal value — job not awarded.' }
    : baseRevenue
  return { revenue, loading, error: !!loaded?.error }
}
