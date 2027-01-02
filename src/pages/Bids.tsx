import { useEffect, useMemo, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { savesSettled } from '../lib/autosave'
import { useAuth } from '../lib/auth'
import type { Bid, BidStatus, Customer } from '../lib/types'
import NewBidForm from '../components/NewBidForm'
import Loading from '../components/Loading'
import ProjectList, { type ListTab } from '../components/ProjectList'
import { contractorsByBid, groupOpenBids, openBidOrder } from '../lib/projectList'
import { useNextSteps } from '../lib/useNextSteps'
import { loadWorkingEstimateTotals } from '../lib/workingEstimates'
import { loadBidArchives } from '../lib/bidArchives'

interface GcLink {
  bid_id: string
  won_through: boolean
  customer: { company: string } | null
}

export default function Bids() {
  const { canManageBids: canEdit, seesMoney } = useAuth()
  const [estimateResult, setEstimateResult] = useState<{ bids: Bid[]; totals: Map<string, number>; error: string | null } | null>(null)
  const [bids, setBids] = useState<Bid[] | null>(null)
  const totalsLoading = seesMoney && !!bids && estimateResult?.bids !== bids
  const totalsError = seesMoney && estimateResult?.bids === bids ? estimateResult?.error : null
  const estimateTotals = seesMoney && estimateResult?.bids === bids ? estimateResult?.totals : undefined
  const [customers, setCustomers] = useState<Customer[]>([])
  const [gcLinks, setGcLinks] = useState<GcLink[]>([])
  const [error, setError] = useState<string | null>(null)
  const [showNew, setShowNew] = useState(false)
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const filter = (params.get('status') as BidStatus | null) ?? null
  const [followupDays, setFollowupDays] = useState(7)
  const [archives, setArchives] = useState({ ids: new Set<string>(), available: false })
  const showArchived = params.get('view') === 'archived'

  async function load() {
    await savesSettled()
    setError(null)
    const [bidsRes, custRes, setRes, gcRes, archiveState] = await Promise.all([
      supabase!.from('bids').select('*').order('created_at', { ascending: false }),
      supabase!.from('customers').select('*').order('company'),
      supabase!.from('settings').select('value').eq('key', 'followup_days').single(),
      supabase!.from('bid_customers').select('bid_id, won_through, customer:customers(company)'),
      loadBidArchives(),
    ])
    setArchives(archiveState)
    if (bidsRes.error) setError(bidsRes.error.message)
    else setBids(bidsRes.data as Bid[])
    if (custRes.data) setCustomers(custRes.data as Customer[])
    if (setRes.data) setFollowupDays(Number(setRes.data.value))
    if (gcRes.data) setGcLinks(gcRes.data as unknown as GcLink[])
  }

  useEffect(() => {
    void load().catch(() => setError('Could not load bids. Refresh to try again.'))
  }, [])

  useEffect(() => {
    let cancelled = false
    if (!bids || !seesMoney) return
    void loadWorkingEstimateTotals(bids).then(totals => {
      if (!cancelled) setEstimateResult({ bids, totals, error: null })
    }).catch(() => {
      if (!cancelled) setEstimateResult({ bids, totals: new Map(), error: 'Estimate totals could not be loaded. Refresh to try again.' })
    })
    return () => { cancelled = true }
  }, [bids, seesMoney])

  // Won work lives on the Jobs page.
  const listed = useMemo(() => bids?.filter(b => archives.ids.has(b.id) ? showArchived : !showArchived && b.status !== 'won') ?? null, [bids, archives, showArchived])
  const next = useNextSteps(listed, archives.ids, followupDays)
  const contractors = useMemo(() => contractorsByBid(gcLinks), [gcLinks])

  if (filter === 'won') return <Navigate to="/jobs" replace />
  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!bids || !listed) return <Loading />

  const current = bids.filter(b => !archives.ids.has(b.id) && b.status !== 'won')
  const open = current.filter(b => b.status !== 'lost')
  const sent = current.filter(b => b.status === 'sent').length
  const withStatus = (status: BidStatus) => current.filter(b => b.status === status)
  const tab = (label: string, status: BidStatus): ListTab => ({ label, count: withStatus(status).length, active: !showArchived && filter === status, params: { status } })
  const tabs: ListTab[] = [
    { label: 'Open', count: open.length, active: !showArchived && !filter, params: {} },
    tab('Received', 'received'), tab('Working', 'working'), tab('Sent', 'sent'), tab('Lost', 'lost'),
    { label: 'Archived', count: bids.filter(b => archives.ids.has(b.id)).length, active: showArchived, params: { view: 'archived' } },
  ]
  const shown = showArchived ? listed : filter === 'lost' ? withStatus('lost') : openBidOrder(filter ? withStatus(filter) : open)

  return (
    <div className="zaid-page zaid-bids space-y-4">
      {totalsError && <p role="alert">{totalsError}</p>}
      {showArchived && !archives.available && <p role="status">Archive saving will be available after this update is published.</p>}
      <ProjectList
        kind="bid"
        title={showArchived ? 'Archived bids' : 'Your bids'}
        intro={showArchived ? 'Set aside for now. Estimates, notes and files are kept.' : `${open.length - sent} to price, ${sent} waiting on customers`}
        action={canEdit && !showArchived && <button className="index-primary" onClick={() => setShowNew(true)}>+ New bid</button>}
        tabs={tabs}
        bids={shown}
        groups={!showArchived && !filter ? groupOpenBids : undefined}
        contractors={contractors}
        next={next}
        value={{ label: 'Estimate', loading: totalsLoading, of: b => estimateTotals?.get(b.id) ?? null }}
        empty={showArchived ? { title: 'No archived bids', text: 'To set a bid aside, open its Details page and choose Archive bid.' }
          : filter ? { title: `No ${filter} bids`, text: 'Bids show here when their status changes.' }
            : { title: 'No open bids', text: canEdit ? 'Choose New bid to start one.' : 'New bids will show here.' }}
      />
      {showNew && (
        <NewBidForm
          customers={customers}
          existingNumbers={(bids ?? []).map((b) => b.job_number)}
          onClose={() => setShowNew(false)}
          onCreated={newId => navigate(`/bids/${newId}`)}
        />
      )}
    </div>
  )
}
