import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import LoadError from '../components/LoadError'
import Loading from '../components/Loading'
import { ShopDates, ShopDeliveries } from '../components/ShopBits'
import { errorMessage } from '../lib/loadResults'
import { readAll } from '../lib/readAll'
import { shortDay, toDay } from '../lib/schedule'
import { shopJobList, type ShopDate, type ShopJobRow, type ShopOrder } from '../lib/shopJobs'
import { supabase } from '../lib/supabase'
import { useOnReturn } from '../lib/useOnReturn'
import '../shop-phone.css'
import { priceFree } from '../lib/priceFree'

interface CompanyEvent { id: string; bid_id: string | null; kind: ShopDate['kind']; title: string; event_date: string; end_date: string; event_time: string | null }

async function loadShopJobs(today: string) {
  const [jobs, dates, orders] = await Promise.all([
    readAll<ShopJobRow>((a, b) => supabase!.from(priceFree('bids')).select('id,job_number,name').eq('status', 'won').is('completed_at', null).order('job_number').range(a, b)),
    readAll<CompanyEvent>((a, b) => supabase!.from('calendar_events').select('id,bid_id,kind,title,event_date,end_date,event_time').is('deleted_at', null).gte('end_date', today).order('event_date').order('id').range(a, b)),
    readAll<ShopOrder>((a, b) => supabase!.from('material_requests').select('bid_id,status,expected_on').eq('status', 'ordered').order('id').range(a, b)),
  ])
  return { jobs, dates, orders, today }
}

/** The shop's first screen: every active job, the soonest one on top. */
export default function ShopJobs() {
  const [data, setData] = useState<Awaited<ReturnType<typeof loadShopJobs>> | null>(null)
  const [error, setError] = useState('')
  const load = useCallback(() => {
    void loadShopJobs(toDay(new Date())).then(loaded => { setData(loaded); setError('') }).catch(e => setError(errorMessage(e)))
  }, [])
  useEffect(load, [load])
  useOnReturn(load)
  const rows = useMemo(() => data && shopJobList(data.jobs, data.dates, data.orders, data.today), [data])

  if (error && !data) return <LoadError subject="jobs" error={error} retry={load} />
  if (!data || !rows) return <Loading label="Loading jobs" />
  const { today } = data
  const nextWeek = new Date()
  nextWeek.setDate(nextWeek.getDate() + 6)
  const until = toDay(nextWeek)
  const others = data.dates.filter(d => d.kind === 'custom' && d.event_date <= until)

  return <div className="shop">
    {error && <p className="shop-warn" role="status">Couldn’t refresh, so this may be out of date. <button type="button" onClick={load}>Try again</button></p>}
    {rows.length ? <ul className="shop-jobs">{rows.map(({ job, dates, coming, late }) => <li key={job.id}>
      <Link to={`/bids/${job.id}`}>
        <strong>{job.name}</strong>
        <small className="code-text">{job.job_number}</small>
        <ShopDates dates={dates} today={today} />
        {coming > 0 && <p className="shop-muted"><ShopDeliveries coming={coming} late={late} /></p>}
      </Link>
      <Link className="index-secondary" to={`/time?job=${job.id}`} aria-label={`Log hours on ${job.name}`}>Log hours</Link>
    </li>)}</ul> : <p className="shop-empty">No active jobs. A job shows up here once it is won.</p>}
    {others.length > 0 && <section aria-labelledby="shop-week">
      <h2 id="shop-week">Also this week</h2>
      <ul className="shop-list">{others.map(event => {
        const job = data.jobs.find(j => j.id === event.bid_id)
        const time = event.event_time && new Date(`2000-01-01T${event.event_time}`).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
        return <li key={event.id}><span>{event.title}{job && <small>{job.name}</small>}</span><span>{event.event_date <= today ? 'Today' : shortDay(event.event_date, today)}{time && <small>{time}</small>}</span></li>
      })}</ul>
    </section>}
  </div>
}
