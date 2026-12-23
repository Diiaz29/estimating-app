import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from './supabase'
import { readRevisions } from './protectedCosts'
import { jobContractValues } from './jobContractValues'
import type { BidAward } from './awardedContract'
import type { Bid, ChangeOrder, Revision } from './types'
import { useJobEstimateTotals } from './useJobEstimateTotals'

type AwardRow = Pick<BidAward, 'bid_id' | 'contract_amount' | 'revision_number'>
type ChangeRow = Pick<ChangeOrder, 'bid_id' | 'id' | 'status' | 'amount'>
type RevisionRow = Pick<Revision, 'id' | 'bid_id' | 'rev_number' | 'contract_amount'> & Partial<Pick<Revision, 'margin_pct'>>

// Stable paging keeps long ledgers from being silently truncated.
async function readPages<T>(query: (start: number, end: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>): Promise<T[]> {
  const rows: T[] = []
  for (let start = 0; ; start += 500) {
    const { data, error } = await query(start, start + 499)
    if (error) throw new Error(error.message)
    const page = (data ?? []) as T[]
    rows.push(...page)
    if (page.length < 500) return rows
  }
}

/** One source of award/CO totals across Jobs, Dashboard, and Reports. An
 * existing but incomplete award never falls back to an estimate. */
export function useWonJobContracts(bids: Bid[] | null, enabled: boolean, reload = 0, includeMargins = false) {
  const [awards, setAwards] = useState<AwardRow[]>([])
  const [changes, setChanges] = useState<ChangeRow[]>([])
  const [revisions, setRevisions] = useState<RevisionRow[]>([])
  const [loading, setLoading] = useState(enabled)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    setLoading(enabled)
    setError(null)
    if (!enabled) return () => { current = false }
    void Promise.all([
      readPages<AwardRow>((a,b) => supabase!.from('bid_awards').select('bid_id, contract_amount, revision_number').order('bid_id').range(a,b)),
      readPages<ChangeRow>((a,b) => supabase!.from('change_orders').select('bid_id, id, status, amount').eq('status', 'approved').order('id').range(a,b)),
      readPages<RevisionRow>((a,b) => readRevisions(table => supabase!.from(table).select(includeMargins ? 'id, bid_id, rev_number, contract_amount, margin_pct' : 'id, bid_id, rev_number, contract_amount').not('rev_number','is',null).order('rev_number').order('id').range(a,b))),
    ]).then(([awardRows, coRows, revRows]) => {
      if (!current) return
      setAwards(awardRows); setChanges(coRows); setRevisions(revRows)
    }).catch(e => { if (current) setError(e instanceof Error ? e.message : 'Contract values could not be loaded.') })
      .finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [enabled, reload, includeMargins])

  const latestRev = useMemo(() => new Map(revisions.map(r => [r.bid_id, Number(r.contract_amount)])), [revisions])
  const contracts = useMemo(() => jobContractValues(awards, changes), [awards, changes])
  const unrecordedJobs = useMemo(() => (bids ?? []).filter(b => !contracts.has(b.id)), [bids, contracts])
  const draft = useJobEstimateTotals(unrecordedJobs, latestRev, enabled && !loading && !error)
  const recordedValue = useCallback((b: Bid) => latestRev.get(b.id) ?? (b.bid_value == null ? null : Number(b.bid_value)), [latestRev])
  const valueFor = useCallback((b: Bid): number | null => {
    if (!enabled || loading || error) return null
    if (contracts.has(b.id)) return contracts.get(b.id) ?? null
    return recordedValue(b) ?? draft.totals.get(b.id) ?? null
  }, [enabled, loading, error, contracts, recordedValue, draft.totals])
  const valueNote = useCallback((b: Bid) => !enabled || loading || error ? undefined : !contracts.has(b.id) ? 'Award not recorded' : contracts.get(b.id) == null ? 'Approved CO amount missing' : undefined, [enabled, loading, error, contracts])
  const isWorkingValue = useCallback((b: Bid) => !contracts.has(b.id) && recordedValue(b) == null && draft.totals.has(b.id), [contracts, recordedValue, draft.totals])
  const proposalRevision = useCallback((b: Bid) => {
    const award = awards.find(a => a.bid_id === b.id)
    if (award) return revisions.find(r => r.bid_id === b.id && r.rev_number === award.revision_number)
    return revisions.findLast(r => r.bid_id === b.id)
  }, [awards, revisions])
  return { loading, error, draftError: draft.error, contracts, valueFor, valueNote, isWorkingValue, proposalRevision }
}
