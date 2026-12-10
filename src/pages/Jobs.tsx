import { jobContractTotal } from '../lib/jobContractValues'
import { useWonJobContracts } from '../lib/useWonJobContracts'
import ProjectIndex from '../components/ProjectIndex'
import ConfirmDialog from '../components/ConfirmDialog'
import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { Bid } from '../lib/types'

interface GcLink {
  bid_id: string
  won_through: boolean
  customer: { company: string } | null
}

export default function Jobs() {
  const { canManageBids: canEdit, seesMoney } = useAuth()
  const [jobs, setJobs] = useState<Bid[] | null>(null)
  const [gcLinks, setGcLinks] = useState<GcLink[]>([])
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

  async function setComplete(b: Bid, done: boolean) {
    const completed_at = done ? new Date().toISOString() : null
    setJobs((prev) => prev!.map((j) => (j.id === b.id ? { ...j, completed_at } : j)))
    await supabase!.from('bids').update({ completed_at }).eq('id', b.id)
  }

  const { loading: contractLoading, error: contractError, draftError, contracts, valueFor, valueNote, isWorkingValue } = useWonJobContracts(jobs, seesMoney)

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!jobs) return <p className="text-sm text-slate-500">Loading…</p>


  const gcFor = (bidId: string) => {
    const links = gcLinks.filter((l) => l.bid_id === bidId && l.customer)
    if (links.length === 0) return null
    const primary = links.find((l) => l.won_through) ?? links[0]
    return `${primary.customer!.company}${links.length > 1 ? ` +${links.length - 1}` : ''}`
  }
  const activeJobs = jobs.filter((b) => !b.completed_at)
  const totalValue = jobContractTotal(activeJobs.map(valueFor))
  const unconfirmedActive = activeJobs.filter(b => !contracts.has(b.id)).length
  const unavailableActive = activeJobs.filter(b => valueFor(b) == null).length

  return (
    <div className="zaid-page zaid-jobs space-y-4">
      {seesMoney && contractError && <p role="alert">Contract values could not be loaded. Refresh to retry; no estimate has been substituted for the accepted contract.</p>}
      {draftError && <p role="status">Working estimates are unavailable. Refresh to retry.</p>}
      <ProjectIndex
        title="Jobs"
        bids={jobs}
        contractor={gcFor}
        valueFor={valueFor}
        valuesLoading={contractLoading}
        isWorkingValue={isWorkingValue}
        valueNote={valueNote}
        jobControls={{
          showCompleted,
          onShowCompleted: setShowCompleted,
          totalValue,
          totalNote: contractLoading ? 'Loading contracts…' : contractError ? 'Contract amounts unavailable' : [
            unconfirmedActive ? `${unconfirmedActive} unconfirmed` : '',
            unavailableActive ? `${unavailableActive} unavailable` : '',
          ].filter(Boolean).join(' · ') || undefined,
          totalUnavailable: contractLoading || !!contractError,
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
