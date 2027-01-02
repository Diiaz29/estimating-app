import Loading from '../components/Loading'
import { jobSummary } from '../lib/jobReporting'
import { useWonJobContracts } from '../lib/useWonJobContracts'
import { Link, useSearchParams } from 'react-router-dom'
import ContractSummary from '../components/ContractSummary'
import ProjectList from '../components/ProjectList'
import UiIcon from '../components/UiIcon'
import { contractorsByBid, groupActiveJobs } from '../lib/projectList'
import { checkedWrite } from '../lib/saveQueue'
import { useNextSteps } from '../lib/useNextSteps'
import ConfirmDialog from '../components/ConfirmDialog'
import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { savesSettled } from '../lib/autosave'
import { useAuth } from '../lib/auth'
import type { Bid } from '../lib/types'

const NO_ARCHIVE = new Set<string>()

interface GcLink {
  bid_id: string
  won_through: boolean
  customer: { company: string } | null
}

export default function Jobs() {
  const { canManageBids, canEdit, seesMoney } = useAuth()
  const [jobs, setJobs] = useState<Bid[] | null>(null)
  const [gcLinks, setGcLinks] = useState<GcLink[]>([])
  const [params] = useSearchParams()
  const showCompleted = params.get('view') === 'completed'
  const onlyUnconfirmed = seesMoney && params.get('view') === 'unconfirmed'
  const [jobToComplete, setJobToComplete] = useState<Bid | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [saveError, setSaveError] = useState<string | null>(null)

  async function load() {
    await savesSettled()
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
    const mark = (completed_at: string | null) => setJobs(prev => prev!.map(j => (j.id === b.id ? { ...j, completed_at } : j)))
    const completed_at = done ? new Date().toISOString() : null
    setSaveError(null)
    mark(completed_at)
    try {
      await checkedWrite(supabase!.from('bids').update({ completed_at }).eq('id', b.id).select('id').single())
    } catch {
      mark(b.completed_at)
      setSaveError(`${b.name} could not be ${done ? 'marked complete' : 'reopened'}. Please try again.`)
    }
  }

  const { loading: contractLoading, error: contractError, draftError, contracts, valueFor, valueNote, isWorkingValue } = useWonJobContracts(jobs, seesMoney)
  const next = useNextSteps(jobs, NO_ARCHIVE, 7)
  // Kept while the steps load again, so marking a job complete doesn't shuffle the cards.
  const [needsWork, setNeedsWork] = useState<ReadonlySet<string> | null>(null)
  useEffect(() => {
    if (!next.loading) setNeedsWork(next.failed ? null : new Set([...next.steps].filter(([, step]) => step?.due || step?.action).map(([id]) => id)))
  }, [next.loading, next.failed, next.steps])
  const contractors = useMemo(() => contractorsByBid(gcLinks), [gcLinks])

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!jobs) return <Loading />

  const activeJobs = jobs.filter((b) => !b.completed_at)
  const completedJobs = jobs.filter(b => b.completed_at)
  const summary = jobSummary(activeJobs, contracts, valueFor)
  const contractsKnown = !contractLoading && !contractError
  const missingContract = (b: Bid) => contractsKnown && !contracts.has(b.id)

  return (
    <div className="zaid-page zaid-jobs space-y-4">
      {seesMoney && contractError && <p role="alert">Contract values could not be loaded. Refresh to retry; no estimate has been substituted for the accepted contract.</p>}
      {draftError && <p role="status">Working estimates are unavailable. Refresh to retry.</p>}
      {saveError && <p role="alert">{saveError}</p>}
      <ProjectList
        kind="job"
        title="Jobs"
        intro={seesMoney ? <ContractSummary summary={summary} loading={contractLoading} error={contractError} /> : 'Won work for the shop to build'}
        tabs={[
          { label: 'Active', count: activeJobs.length, active: !showCompleted && !onlyUnconfirmed, params: {} },
          { label: 'Completed', count: completedJobs.length, active: showCompleted, params: { view: 'completed' } },
          ...(seesMoney ? [{ label: 'Missing a contract', count: contractsKnown ? summary.unconfirmedCount : null, active: onlyUnconfirmed, disabled: !contractsKnown, params: { view: 'unconfirmed' } }] : []),
        ]}
        bids={showCompleted ? completedJobs : onlyUnconfirmed ? activeJobs.filter(missingContract) : activeJobs}
        groups={showCompleted ? undefined : list => groupActiveJobs(list, needsWork)}
        contractors={contractors}
        next={next}
        value={{ label: 'Contract', loading: contractLoading, of: valueFor, note: b => <>
          {(isWorkingValue(b) || missingContract(b)) && <small>Estimate only</small>}
          {missingContract(b) && canEdit ? <small><Link to={`/bids/${b.id}#awarded-contract`}>Record contract</Link></small> : valueNote(b) && <small>{valueNote(b)}</small>}
        </> }}
        empty={showCompleted ? { title: 'Nothing completed yet', text: 'Completed jobs show here. You can reopen them later.' }
          : onlyUnconfirmed ? { title: 'Every active job has a contract', text: 'Jobs without a recorded contract show here.' }
            : { title: 'No active jobs', text: 'When a bid is marked Won, it moves here.' }}
        rowAction={canManageBids ? b => <button type="button" className="index-secondary" aria-label={`${b.completed_at ? 'Reopen' : 'Mark complete'}: ${b.name}`}
          onClick={() => b.completed_at ? void setComplete(b, false) : setJobToComplete(b)}>{b.completed_at ? 'Reopen' : <><UiIcon name="check" /> Complete</>}</button> : undefined}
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
