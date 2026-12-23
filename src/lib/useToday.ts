import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import type { CalendarEvent } from './calendar'
import type { JobTask } from './schedule'
import type { OpenRequest } from './todo'
import type { ReviewStage } from './bidReview'

type Page = PromiseLike<{ data: unknown[] | null; error: { message: string } | null }>
async function readAll<T>(query: (from: number, to: number) => Page): Promise<T[]> {
  const rows: T[] = []
  for (let from = 0; ; from += 500) {
    const { data, error } = await query(from, from + 499)
    if (error) throw new Error(error.message)
    rows.push(...(data ?? []) as T[])
    if ((data?.length ?? 0) < 500) return rows
  }
}

const EMPTY = {
  requests: [] as OpenRequest[], tasks: [] as JobTask[], events: [] as CalendarEvent[], holidays: new Set<string>(),
  stages: new Map<string, ReviewStage>(), estimators: new Map<string, string | null>(),
}

/** The records behind the Today screen, beyond bids themselves. A part that
 * fails is named in `failed`, so a short list never passes for a finished one. */
export function useToday(from: string, to: string, { canEdit, canSchedule }: { canEdit: boolean; canSchedule: boolean }) {
  const [state, setState] = useState({ ...EMPTY, loading: true, failed: [] as string[] })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    const failed: string[] = []
    const part = <T,>(name: string, load: Promise<T>, fallback: T) => load.catch(() => { failed.push(name); return fallback })
    void Promise.all([
      part('material orders', canSchedule ? readAll<OpenRequest>((a, b) => supabase!.from('material_requests').select('id,bid_id,title,quantity,unit,created_at').eq('status', 'requested').order('created_at').order('id').range(a, b)) : Promise.resolve([]), []),
      part('job schedules', readAll<JobTask>((a, b) => supabase!.from('job_tasks').select('id,bid_id,name,start_date,business_days,done,sort_order').eq('done', false).lte('start_date', to).order('start_date').order('id').range(a, b)), []),
      part('calendar', readAll<CalendarEvent>((a, b) => supabase!.from('calendar_events').select('id,bid_id,kind,title,event_date,end_date,event_time,notes').is('deleted_at', null).lte('event_date', to).gte('end_date', from).order('event_date').order('event_time').order('id').range(a, b)), []),
      part('holidays', readAll<{ day: string }>((a, b) => supabase!.from('holidays').select('day').order('day').range(a, b)), []),
      part('review status', canEdit ? readAll<{ bid_id: string; stage: ReviewStage }>((a, b) => supabase!.from('bid_reviews').select('bid_id,stage').order('bid_id').range(a, b)) : Promise.resolve([]), []),
      part('estimator assignments', canEdit ? readAll<{ bid_id: string; estimator_id: string | null }>((a, b) => supabase!.from('bid_estimator_assignments').select('bid_id,estimator_id').order('bid_id').range(a, b)) : Promise.resolve([]), []),
    ]).then(([requests, tasks, events, holidays, stages, estimators]) => {
      if (current) setState({ requests, tasks, events, holidays: new Set(holidays.map(h => h.day)),
        stages: new Map(stages.map(s => [s.bid_id, s.stage])), estimators: new Map(estimators.map(e => [e.bid_id, e.estimator_id])), loading: false, failed })
    })
    return () => { current = false }
  }, [from, to, canEdit, canSchedule, attempt])
  return { ...state, retry: useCallback(() => setAttempt(n => n + 1), []) }
}
