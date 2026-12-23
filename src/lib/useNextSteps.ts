import { useEffect, useMemo, useState } from 'react'
import { useAuth } from './auth'
import { REVIEW_QUEUE_FIELDS, type ReviewQueueItem } from './bidReview'
import { projectNextStep, type NextStep } from './projectProgress'
import { followUpSummary, type FollowUp } from './proposalFollowUps'
import { readAll } from './readAll'
import type { JobTask } from './schedule'
import { supabase } from './supabase'
import type { OpenRequest } from './todo'
import type { Bid } from './types'
import { loadHistory } from './useProposalFollowUps'

type Task = Pick<JobTask, 'name' | 'start_date' | 'done'> & { bid_id: string }

async function loadTasks(ids: string[]) {
  const batches: string[][] = []
  for (let i = 0; i < ids.length; i += 60) batches.push(ids.slice(i, i + 60))
  return (await Promise.all(batches.map(batch => readAll<Task>((a, b) =>
    supabase!.from('job_tasks').select('bid_id,name,start_date,done').in('bid_id', batch).order('sort_order').order('id').range(a, b))))).flat()
}

async function loadRecords(bids: Bid[], canEdit: boolean, canSchedule: boolean) {
  const active = bids.filter(b => b.status === 'won' && !b.completed_at).map(b => b.id)
  const pricing = canEdit && bids.some(b => b.status === 'received' || b.status === 'working')
  const [reviews, estimators, history, requests, tasks, awards] = await Promise.all([
    pricing ? readAll<ReviewQueueItem>((a, b) => supabase!.from('bid_reviews').select(REVIEW_QUEUE_FIELDS).order('bid_id').range(a, b)) : [],
    pricing ? readAll<{ bid_id: string; estimator_id: string | null }>((a, b) => supabase!.from('bid_estimator_assignments').select('bid_id,estimator_id').order('bid_id').range(a, b)) : [],
    loadHistory(bids.filter(b => b.status === 'sent').map(b => b.id)),
    active.length && canSchedule ? readAll<OpenRequest>((a, b) => supabase!.from('material_requests').select('id,bid_id,title,quantity,unit,created_at').eq('status', 'requested').order('created_at').order('id').range(a, b)) : [],
    loadTasks(active),
    active.length && canEdit ? readAll<{ bid_id: string }>((a, b) => supabase!.from('bid_awards').select('bid_id').order('bid_id').range(a, b)) : [],
  ])
  return { reviews, estimators, history, requests, tasks, awards }
}

/** The next step for every project on a list, by the same rules as the project
 * heading and Today. `steps` stays empty if a record is missing, because wrong
 * advice is worse than none. */
export function useNextSteps(bids: Bid[] | null, archived: ReadonlySet<string>, followupDays: number) {
  const { isAdmin, canEdit, canManageBids, canSchedule, session } = useAuth()
  const userId = session?.user.id
  const [state, setState] = useState<{ bids: Bid[]; records: Awaited<ReturnType<typeof loadRecords>> | null } | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    if (!bids) return
    let current = true
    void loadRecords(bids, canEdit, canSchedule).then(records => { if (current) setState({ bids, records }) })
      .catch(() => { if (current) setState({ bids, records: null }) })
    return () => { current = false }
  }, [bids, canEdit, canSchedule, attempt])

  const ready = !!bids && state?.bids === bids
  const records = ready ? state!.records : null
  const result = useMemo(() => {
    const steps = new Map<string, NextStep | null>()
    const lastContact = new Map<string, FollowUp>()
    if (!bids || !records) return { steps, lastContact }
    const { reviews, history, requests, tasks, awards } = records
    const awarded = new Set(awards.map(a => a.bid_id))
    const estimators = new Map(records.estimators.map(e => [e.bid_id, e.estimator_id]))
    const today = new Date()
    for (const bid of bids) {
      const review = reviews.filter(r => r.bid_id === bid.id)
      steps.set(bid.id, projectNextStep({
        today, userId, role: { isAdmin, canEdit, canManageBids, canSchedule }, bid, archived: archived.has(bid.id), estimators,
        reviews: review, stages: new Map(review.map(r => [r.bid_id, r.stage])), history, followupDays,
        requests: requests.filter(r => r.bid_id === bid.id), tasks: tasks.filter(t => t.bid_id === bid.id), awardMissing: canEdit && !awarded.has(bid.id),
      }))
      const { last } = followUpSummary(bid, history.get(bid.id) ?? [], followupDays)
      if (last) lastContact.set(bid.id, last)
    }
    return { steps, lastContact }
  }, [bids, records, archived, followupDays, userId, isAdmin, canEdit, canManageBids, canSchedule])

  return { ...result, loading: !ready, failed: ready && !records, retry: () => { setState(null); setAttempt(n => n + 1) } }
}
