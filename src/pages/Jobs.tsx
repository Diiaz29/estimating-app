import { jobContractTotal, jobContractValues } from '../lib/jobContractValues'
import type { BidAward } from '../lib/awardedContract'
import { useJobEstimateTotals } from '../lib/useJobEstimateTotals'
import ProjectIndex from '../components/ProjectIndex'
import ConfirmDialog from '../components/ConfirmDialog'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { Bid, ChangeOrder, Revision } from '../lib/types'

interface GcLink {
  bid_id: string
  won_through: boolean
  customer: { company: string } | null
}

// Stable paging keeps long change-order ledgers from being silently truncated.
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

export default function Jobs() {
  const { canManageBids: canEdit, seesMoney } = useAuth()
  const [jobs, setJobs] = useState<Bid[] | null>(null)
  const [gcLinks, setGcLinks] = useState<GcLink[]>([])
  const [awards, setAwards] = useState<Pick<BidAward, 'bid_id' | 'contract_amount'>[]>([])
  const [changes, setChanges] = useState<Pick<ChangeOrder, 'bid_id' | 'id' | 'status' | 'amount'>[]>([])
  const [contractError, setContractError] = useState(false)
  const [contractLoading, setContractLoading] = useState(seesMoney)
  const [revisions, setRevisions] = useState<Revision[]>([])
  const [showCompleted, setShowCompleted] = useState(false)
  const [jobToComplete, setJobToComplete] = useState<Bid | null>(null)
  const [error, setError] = useState<string | null>(null)

  async function load() {
    const [bidRes, gcRes] = await Promise.all([
      supabase!.from('bids').select('*').eq('status', 'won').order('updated_at', { ascending: false }),
      supabase!.from('bid_customers').select('bid_id, won_through, customer:customers(company)'),
    ])
    if (bidRes.error) return setError(bidRes.error.message)
    setJobs(bidRes.data as Bid[])
    setGcLinks((gcRes.data ?? []) as unknown as GcLink[])
  }

  useEffect(() => {
    void load().catch(e => setError(e instanceof Error ? e.message : String(e)))
  }, [])

  useEffect(() => {
    let current = true
    setContractLoading(seesMoney)
    setContractError(false)
    if (!seesMoney) return () => { current = false }
    void Promise.all([
      readPages<Pick<BidAward, 'bid_id' | 'contract_amount'>>((a,b) => supabase!.from('bid_awards').select('bid_id, contract_amount').order('bid_id').range(a,b)),
      readPages<Pick<ChangeOrder, 'bid_id' | 'id' | 'status' | 'amount'>>((a,b) => supabase!.from('change_orders').select('bid_id, id, status, amount').eq('status', 'approved').order('id').range(a,b)),
      readPages<Revision>((a,b) => supabase!.from('revisions').select('id, bid_id, rev_number, contract_amount').not('rev_number','is',null).order('rev_number').order('id').range(a,b)),
    ]).then(([awardRows, coRows, revRows]) => {
      if (!current) return
      setAwards(awardRows); setChanges(coRows); setRevisions(revRows)
    }).catch(() => { if (current) setContractError(true) })
      .finally(() => { if (current) setContractLoading(false) })
    return () => { current = false }
  }, [seesMoney])

  async function setComplete(b: Bid, done: boolean) {
    const completed_at = done ? new Date().toISOString() : null
    setJobs((prev) => prev!.map((j) => (j.id === b.id ? { ...j, completed_at } : j)))
    await supabase!.from('bids').update({ completed_at }).eq('id', b.id)
  }

  const latestRev = useMemo(() => new Map(revisions.map(r => [r.bid_id, Number(r.contract_amount)])), [revisions])
  const contracts = useMemo(() => jobContractValues(awards, changes), [awards, changes])
  const unrecordedJobs = useMemo(() => (jobs ?? []).filter(b => !contracts.has(b.id)), [jobs, contracts])
  const draft = useJobEstimateTotals(unrecordedJobs, latestRev, seesMoney && !contractLoading && !contractError)

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!jobs) return <p className="text-sm text-slate-500">Loading…</p>


  const gcFor = (bidId: string) => {
    const links = gcLinks.filter((l) => l.bid_id === bidId && l.customer)
    if (links.length === 0) return null
    const primary = links.find((l) => l.won_through) ?? links[0]
    return `${primary.customer!.company}${links.length > 1 ? ` +${links.length - 1}` : ''}`
  }
  const recordedValue = (b: Bid) => latestRev.get(b.id) ?? (b.bid_value == null ? null : Number(b.bid_value))
  const valueFor = (b: Bid): number | null => {
    if (!seesMoney || contractLoading || contractError) return null
    if (contracts.has(b.id)) return contracts.get(b.id) ?? null
    return recordedValue(b) ?? draft.totals.get(b.id) ?? null
  }
  const activeJobs = jobs.filter((b) => !b.completed_at)
  const totalValue = jobContractTotal(activeJobs.map(valueFor))
  const unconfirmedActive = activeJobs.filter(b => !contracts.has(b.id)).length
  const unavailableActive = activeJobs.filter(b => valueFor(b) == null).length

  return (
    <div className="zaid-page zaid-jobs space-y-4">
      {seesMoney && contractError && <p role="alert">Contract values could not be loaded. Refresh to retry; no estimate has been substituted for the accepted contract.</p>}
      {draft.error && <p role="status">Working estimates are unavailable. Refresh to retry.</p>}
      <ProjectIndex
        title="Jobs"
        bids={jobs}
        contractor={gcFor}
        valueFor={valueFor}
        valuesLoading={contractLoading}
        isWorkingValue={b => !contracts.has(b.id) && recordedValue(b) == null && draft.totals.has(b.id)}
        valueNote={b => !seesMoney || contractLoading || contractError ? undefined : !contracts.has(b.id) ? 'Award not recorded' : contracts.get(b.id) == null ? 'Approved CO amount missing' : undefined}
        jobControls={{
          showCompleted,
          onShowCompleted: setShowCompleted,
          totalValue,
          totalNote: contractLoading ? 'Loading contracts…' : contractError ? 'Contract amounts unavailable' : [
            unconfirmedActive ? `${unconfirmedActive} unconfirmed` : '',
            unavailableActive ? `${unavailableActive} unavailable` : '',
          ].filter(Boolean).join(' · ') || undefined,
          totalUnavailable: contractLoading || contractError,
          onToggleComplete: canEdit ? (bid) => bid.completed_at ? void setComplete(bid, false) : setJobToComplete(bid) : undefined,
        }}
      />
      {jobToComplete && (
        <ConfirmDialog
          title="Mark job complete?"
          message={`Mark “${jobToComplete.name}” complete? It will move from Active to Completed. You can reopen it later.`}
          confirmLabel="Mark complete"
          onCancel={() => setJobToComplete(null)}
          onConfirm={() => {
            void setComplete(jobToComplete, true)
            setJobToComplete(null)
          }}
        />
      )}
    </div>
  )
}
