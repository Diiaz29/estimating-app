import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { useAuth } from './auth'
import { REVIEW_QUEUE_FIELDS, type ReviewQueueItem, type ReviewStage } from './bidReview'
import { projectNextStep, projectStage, type JobDate, type NextStep } from './projectProgress'
import { loadHistory } from './useProposalFollowUps'
import type { FollowUp } from './proposalFollowUps'
import { JOB_BASICS, priceFree } from './priceFree'
import { supabase } from './supabase'
import type { OpenRequest } from './todo'
import { toDay } from './schedule'
import type { Bid } from './types'

export interface ProjectSummary {
  bid: Bid
  contractor: string | null
  stage: number
  /** where the estimate's review is; undefined when it could not be read */
  review?: ReviewStage | null
  archived?: boolean
  /** null when nothing is left to do; undefined when it could not be worked out */
  next: NextStep | null | undefined
  /** ship and install dates today or later, for a won job */
  dates?: JobDate[]
}

async function read<T>(query: PromiseLike<{ data: unknown; error: { message: string } | null }>): Promise<T> {
  const { data, error } = await query
  if (error) throw new Error(error.message)
  return data as T
}
const nothing = <T,>(value: T) => Promise.resolve(value)

/** The project header's records. It reloads when the page, a review or a saved
 * project detail changes, and keeps showing the last answer while it does. */
export function useProjectSummary(id: string | undefined) {
  const { isAdmin, canEdit, canManageBids, canSchedule, isShop, session } = useAuth()
  const userId = session?.user.id
  const { pathname } = useLocation()
  const [state, setState] = useState<{ id: string; summary: ProjectSummary | null } | null>(null)
  const request = useRef(0)

  useEffect(() => {
    if (!id) return
    async function load() {
      const current = ++request.current
      const show = (summary: ProjectSummary | null) => { if (request.current === current) setState({ id: id!, summary }) }
      try {
        const [bid, links, review] = await Promise.all([
          read<Bid>(supabase!.from(priceFree('bids')).select(isShop ? JOB_BASICS : '*').eq('id', id!).single()),
          read<{ won_through: boolean; customer: { company: string } | null }[]>(supabase!.from('bid_customers').select('won_through, customer:customers(company)').eq('bid_id', id!)).catch(() => []),
          canEdit ? read<ReviewQueueItem | null>(supabase!.from('bid_reviews').select(REVIEW_QUEUE_FIELDS).eq('bid_id', id!).maybeSingle())
            .catch(() => undefined) : nothing(null),
        ])
        const named = links.filter(l => l.customer)
        const primary = named.find(l => l.won_through) ?? named[0]
        const header = { bid, stage: projectStage(bid, review?.stage ?? null), review: review === undefined ? undefined : review?.stage ?? null,
          contractor: primary ? `${primary.customer!.company}${named.length > 1 ? ` +${named.length - 1}` : ''}` : null }
        // The shop's heading is just the job's name.
        if (isShop) return show({ ...header, next: undefined })
        // Wrong advice is worse than none, so one missing record leaves the step out.
        if (review === undefined) return show({ ...header, next: undefined })
        try {
          const won = bid.status === 'won'
          const [archive, estimator, history, setting, requests, dates, award] = await Promise.all([
            won ? nothing(null) : read<object | null>(supabase!.from('bid_archives').select('bid_id').eq('bid_id', id!).maybeSingle()),
            canEdit ? read<{ estimator_id: string | null } | null>(supabase!.from('bid_estimator_assignments').select('estimator_id').eq('bid_id', id!).maybeSingle()) : nothing(null),
            bid.status === 'sent' ? loadHistory([id!]) : nothing(new Map<string, FollowUp[]>()),
            read<{ value: number }[]>(supabase!.from('settings').select('value').eq('key', 'followup_days')),
            won && canSchedule ? read<OpenRequest[]>(supabase!.from('material_requests').select('id,bid_id,title,quantity,unit,created_at').eq('bid_id', id!).eq('status', 'requested').order('created_at')) : nothing([]),
            won ? read<JobDate[]>(supabase!.from('calendar_events').select('kind,event_date,end_date').eq('bid_id', id!).is('deleted_at', null).gte('end_date', toDay(new Date()))) : nothing([]),
            won && canEdit ? read<object | null>(supabase!.from('bid_awards').select('bid_id').eq('bid_id', id!).maybeSingle()) : nothing({}),
          ])
          show({ ...header, dates, archived: !!archive, next: projectNextStep({
            today: new Date(), userId, role: { isAdmin, canEdit, canManageBids, canSchedule }, bid, archived: !!archive,
            estimators: new Map([[id!, estimator?.estimator_id ?? null]]), reviews: review ? [review] : [],
            stages: new Map(review ? [[id!, review.stage]] : []), history, followupDays: Number(setting[0]?.value ?? 7),
            requests, dates, awardMissing: !award,
          }) })
        } catch { show({ ...header, next: undefined }) }
      } catch { show(null) }
    }
    const refresh = () => void load()
    refresh()
    window.addEventListener('project-changed', refresh)
    window.addEventListener('bid-review-updated', refresh)
    return () => {
      request.current += 1
      window.removeEventListener('project-changed', refresh)
      window.removeEventListener('bid-review-updated', refresh)
    }
  }, [id, pathname, userId, isAdmin, canEdit, canManageBids, canSchedule, isShop])

  const ready = state?.id === id
  return { loading: !ready, summary: ready ? state!.summary : null }
}
