import { useCallback, useEffect, useState } from 'react'
import { supabase } from './supabase'
import { readAll } from './readAll'
import { loadOpenCharges, type CardCharge } from './cardCharges'
import type { CalendarEvent } from './calendar'
import type { OpenRequest, ScheduledDate } from './todo'
import type { ReviewStage } from './bidReview'

const EMPTY = {
  charges: [] as CardCharge[], requests: [] as OpenRequest[], events: [] as CalendarEvent[], holidays: new Set<string>(),
  stages: new Map<string, ReviewStage>(), estimators: new Map<string, string | null>(),
  /** every job's ship and install dates; null until they are known */
  jobDates: null as ScheduledDate[] | null,
}

/** The records behind the Today screen, beyond bids themselves. A part that
 * fails is named in `failed`, so a short list never passes for a finished one. */
export function useToday(from: string, to: string, { canEdit, canSchedule, canDate, canFile }: { canEdit: boolean; canSchedule: boolean; canDate: boolean; canFile: boolean }) {
  const [state, setState] = useState({ ...EMPTY, loading: true, failed: [] as string[] })
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    let current = true
    const failed: string[] = []
    const part = <T,>(name: string, load: Promise<T>, fallback: T) => load.catch(() => { failed.push(name); return fallback })
    void Promise.all([
      part('material orders', canSchedule ? readAll<OpenRequest>((a, b) => supabase!.from('material_requests').select('id,bid_id,title,quantity,unit,created_at').eq('status', 'requested').order('created_at').order('id').range(a, b)) : Promise.resolve([]), []),
      part('calendar', readAll<CalendarEvent>((a, b) => supabase!.from('calendar_events').select('id,bid_id,kind,title,event_date,end_date,event_time,notes').is('deleted_at', null).lte('event_date', to).gte('end_date', from).order('event_date').order('event_time').order('id').range(a, b)), []),
      part('holidays', readAll<{ day: string }>((a, b) => supabase!.from('holidays').select('day').order('day').range(a, b)), []),
      part('review status', canEdit ? readAll<{ bid_id: string; stage: ReviewStage }>((a, b) => supabase!.from('bid_reviews').select('bid_id,stage').order('bid_id').range(a, b)) : Promise.resolve([]), []),
      part('estimator assignments', canEdit ? readAll<{ bid_id: string; estimator_id: string | null }>((a, b) => supabase!.from('bid_estimator_assignments').select('bid_id,estimator_id').order('bid_id').range(a, b)) : Promise.resolve([]), []),
      // only people who can file a receipt are asked for one
      part('card charges', canFile ? loadOpenCharges().then(open => open.charges) : Promise.resolve([]), []),
      part<ScheduledDate[] | null>('job dates', canDate ? readAll<ScheduledDate>((a, b) => supabase!.from('calendar_events').select('id,bid_id,kind,event_date,end_date').is('deleted_at', null).neq('kind', 'custom').order('event_date').order('id').range(a, b)) : Promise.resolve(null), null),
    ]).then(([requests, events, holidays, stages, estimators, charges, jobDates]) => {
      if (current) setState({ charges, requests, events, jobDates, holidays: new Set(holidays.map(h => h.day)),
        stages: new Map(stages.map(s => [s.bid_id, s.stage])), estimators: new Map(estimators.map(e => [e.bid_id, e.estimator_id])), loading: false, failed })
    })
    return () => { current = false }
  }, [from, to, canEdit, canSchedule, canFile, canDate, attempt])
  return { ...state, retry: useCallback(() => setAttempt(n => n + 1), []) }
}
