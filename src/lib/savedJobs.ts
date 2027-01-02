import { Capacitor } from '@capacitor/core'
import { Preferences } from '@capacitor/preferences'
import { EVENT_KINDS } from './calendar'
import { inApp } from './nativeApp'
import { priceFree } from './priceFree'
import { readAll } from './readAll'
import { toDay } from './schedule'
import { comingDates, shopJobList, type ShopDate } from './shopJobs'
import { supabase } from './supabase'

/** What the phone app keeps for when there is no signal: active jobs, their dates and who to
 * call. Never a price. mobile/web/saved-jobs.js, which ships inside the app, shows it. */
export interface SavedJobs {
  savedAt: string
  jobs: {
    name: string; number: string; address: string
    dates: { what: string; from: string; to: string }[]
    people: { name: string; role: string; phone: string }[]
  }[]
}
export interface SavedJobRow { id: string; job_number: string; name: string; address: string | null }
export interface SavedContractor { bid_id: string; won_through: boolean; customer: { id: string; company: string; phone: string | null } | null }
export interface SavedContact { customer_id: string; name: string; role: string | null; phone: string | null }

export function buildSavedJobs(rows: SavedJobRow[], dates: ShopDate[], contractors: SavedContractor[], contacts: SavedContact[], now: Date): SavedJobs {
  const today = toDay(now)
  return {
    savedAt: now.toISOString(),
    jobs: shopJobList(rows, dates, [], today).map(({ job }) => {
      // Other contractors bid the same job. Once it is won, only the one it was won through matters.
      const all = contractors.filter(c => c.bid_id === job.id && c.customer)
      const won = all.filter(c => c.won_through)
      const people = (won.length ? won : all).flatMap(({ customer }) => [
        { name: customer!.company, role: '', phone: customer!.phone?.trim() ?? '' },
        ...contacts.filter(c => c.customer_id === customer!.id).map(c => ({ name: c.name, role: c.role?.trim() ?? '', phone: c.phone?.trim() ?? '' })),
      ])
      return {
        name: job.name, number: job.job_number, address: job.address?.trim() ?? '',
        dates: comingDates(dates.filter(d => d.bid_id === job.id), today).map(d => ({ what: EVENT_KINDS[d.kind], from: d.event_date, to: d.end_date ?? d.event_date })),
        people,
      }
    }),
  }
}

export const canSaveJobs = inApp && Capacitor.isPluginAvailable('Preferences')
const JOBS = 'saved-jobs', LOCK = 'saved-jobs-lock'

// Signing out while a copy is being read must not leave that copy behind.
let turn = 0

/** Reads the active jobs and keeps them on this phone, in place of the last copy. */
export async function saveJobs(isShop: boolean) {
  if (!canSaveJobs) return
  const mine = ++turn
  const now = new Date()
  const [jobs, dates, contractors, contacts] = await Promise.all([
    readAll<SavedJobRow>((a, b) => supabase!.from(priceFree('bids')).select('id,job_number,name,address').eq('status', 'won').is('completed_at', null).order('job_number').order('id').range(a, b)),
    readAll<ShopDate>((a, b) => supabase!.from('calendar_events').select('bid_id,kind,event_date,end_date').is('deleted_at', null).neq('kind', 'custom').gte('end_date', toDay(now)).order('event_date').order('id').range(a, b)),
    // The shop has no contractors page, so its phone doesn't keep their numbers either.
    isShop ? [] : readAll<SavedContractor>((a, b) => supabase!.from('bid_customers').select('bid_id,won_through,customer:customers(id,company,phone)').order('bid_id').order('customer_id').range(a, b)),
    isShop ? [] : readAll<SavedContact>((a, b) => supabase!.from('contacts').select('customer_id,name,role,phone').order('created_at').order('id').range(a, b)),
  ])
  if (mine !== turn) return
  await Preferences.set({ key: JOBS, value: JSON.stringify(buildSavedJobs(jobs, dates, contractors, contacts, now)) })
}

/** The page that shows the copy can't see this site's settings, so it is told whether to ask for Face ID. */
export async function saveJobsLock(on: boolean) {
  if (canSaveJobs) await Preferences.set({ key: LOCK, value: on ? 'on' : 'off' })
}

export async function forgetJobs() {
  turn++
  if (canSaveJobs) await Promise.all([Preferences.remove({ key: JOBS }), Preferences.remove({ key: LOCK })])
}
