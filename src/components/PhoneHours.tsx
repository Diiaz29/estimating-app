import { useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { errorMessage } from '../lib/loadResults'
import { toDay } from '../lib/schedule'
import { supabase } from '../lib/supabase'
import { timeCategories, timeCategoryLabel, type TimeCategory } from '../lib/timeCategories'
import { useOnReturn } from '../lib/useOnReturn'
import ShopRecentTime from './ShopRecentTime'
import type { ShopWorker } from './ShopWorkers'
import UiIcon from './UiIcon'
import '../shop-phone.css'

type Day = 'today' | 'yesterday' | 'other'
const nameOf = (worker: ShopWorker) => `${worker.first_name} ${worker.last_name}`
function dayOf(day: Day, other: string) {
  if (day === 'other') return other
  const date = new Date()
  if (day === 'yesterday') date.setDate(date.getDate() - 1)
  return toDay(date)
}

// The phone remembers who used it last. The name is on the save button, so a borrowed phone is noticed.
const lastWorkerKey = (loginId: string) => `shop-worker:${loginId}`
function lastWorker(loginId: string) { try { return localStorage.getItem(lastWorkerKey(loginId)) ?? '' } catch { return '' } }
function rememberWorker(loginId: string, id: string) { try { localStorage.setItem(lastWorkerKey(loginId), id) } catch { /* private browsing: ask again next time */ } }

/** Hours on the shop's phone: who, which job, how long. */
export default function PhoneHours({ loginId, workers, jobs, preview, reload }: {
  loginId: string
  workers: ShopWorker[]
  jobs: { id: string; job_number: string; name: string }[]
  /** an admin looking at the shop's view, who can't save */
  preview: boolean
  reload: () => Promise<void>
}) {
  const [params] = useSearchParams()
  const [workerId, setWorkerId] = useState(() => lastWorker(loginId))
  const [jobId, setJobId] = useState(params.get('job') ?? '')
  const [day, setDay] = useState<Day>('today')
  const [other, setOther] = useState('')
  const [hours, setHours] = useState('')
  const [kind, setKind] = useState<TimeCategory>('shop')
  const [night, setNight] = useState(false)
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [saves, setSaves] = useState(0)
  useOnReturn(() => void reload())

  const worker = workers.find(w => w.id === workerId) ?? (workers.length === 1 ? workers[0] : undefined)
  const job = jobs.find(j => j.id === jobId)
  function pickWorker(id: string) {
    setWorkerId(id); setError(''); setMessage(''); setHours(''); setNote(''); setKind('shop'); setNight(false); setDay('today')
    if (id) rememberWorker(loginId, id)
  }
  function step(by: number) {
    setMessage('')
    const next = Math.min(24, Math.max(0, (Number(hours) || 0) + by))
    setHours(next ? String(next) : '')
  }
  async function save(event: FormEvent) {
    event.preventDefault()
    if (!worker || !job || busy || preview) return
    setBusy(true); setError(''); setMessage('')
    try {
      const { error } = await supabase!.rpc('log_shop_time', {
        p_worker_id: worker.id, p_bid_id: job.id, p_work_date: dayOf(day, other), p_hours: Number(hours),
        p_note: note.trim() || null, p_kind: kind, p_night: night,
      })
      if (error) throw error
      setMessage(`Saved ${hours} ${Number(hours) === 1 ? 'hour' : 'hours'} for ${worker.first_name} on ${job.name}.`)
      setHours(''); setNote(''); setNight(false); setKind('shop')
      setSaves(count => count + 1)
    } catch (e) { setError(`These hours were not saved. ${errorMessage(e)}`) } finally { setBusy(false) }
  }

  if (!workers.length) return <p className="shop-empty">No names are set up for this login yet. Ask an admin to add them on the Team page.</p>
  if (!worker) return <section className="shop" aria-labelledby="shop-who">
    <h2 id="shop-who">Who are you?</h2>
    <ul className="shop-names">{workers.map(w => <li key={w.id}><button type="button" onClick={() => pickWorker(w.id)}>{nameOf(w)}<UiIcon name="right" /></button></li>)}</ul>
  </section>

  const extras = [kind !== 'shop' && timeCategoryLabel(kind), night && 'Night work', note.trim() && 'Note added'].filter(Boolean).join(', ')
  return <div className="shop">
    <div className="shop-who"><strong>{nameOf(worker)}</strong>{workers.length > 1 && <button type="button" disabled={busy} onClick={() => pickWorker('')}>Not you?</button>}</div>
    {!jobs.length ? <p className="shop-empty">No active jobs to log hours on. Ask the office to add one.</p>
      : <form className="shop-card shop-hours" onSubmit={event => void save(event)}>
        <label>Job<select className="input" required disabled={busy} value={job?.id ?? ''} onChange={e => { setJobId(e.target.value); setMessage('') }}>
          <option value="" disabled>Choose a job</option>
          {jobs.map(j => <option key={j.id} value={j.id}>{j.name} ({j.job_number})</option>)}
        </select></label>
        <fieldset disabled={busy}><legend>Day</legend>
          <div className="shop-choices">{([['today', 'Today'], ['yesterday', 'Yesterday'], ['other', 'Other']] as const).map(([value, label]) =>
            <label key={value}><input type="radio" name="shop-day" checked={day === value} onChange={() => { setDay(value); setMessage('') }} /><span>{label}</span></label>)}</div>
          {day === 'other' && <input type="date" className="input" aria-label="Which day" required max={toDay(new Date())} value={other} onChange={e => setOther(e.target.value)} />}
        </fieldset>
        <div className="shop-field"><label htmlFor="shop-hours">Hours</label>
          <div className="shop-stepper">
            <button type="button" aria-label="Half an hour less" disabled={busy || !Number(hours)} onClick={() => step(-.5)}><UiIcon name="minus" /></button>
            <input id="shop-hours" type="number" inputMode="decimal" className="input" required min="0.01" max="24" step="any" placeholder="0" disabled={busy} value={hours} onChange={e => { setHours(e.target.value); setMessage('') }} />
            <button type="button" aria-label="Half an hour more" disabled={busy || Number(hours) >= 24} onClick={() => step(.5)}><UiIcon name="plus" /></button>
          </div>
          <div className="shop-choices">{['4', '8', '10'].map(value => <button key={value} type="button" disabled={busy} aria-pressed={Number(hours) === Number(value)} onClick={() => { setHours(value); setMessage('') }}>{value} hours</button>)}</div>
        </div>
        <details className="shop-extra">
          <summary><span>Install, night work or a note{extras && <small>{extras}</small>}</span></summary>
          <label>Kind of work<select className="input" disabled={busy} value={kind} onChange={e => setKind(e.target.value as TimeCategory)}>{timeCategories.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}</select></label>
          <label className="shop-check"><input type="checkbox" disabled={busy} checked={night} onChange={e => setNight(e.target.checked)} />Night work</label>
          <label>Note<input className="input" disabled={busy} value={note} onChange={e => setNote(e.target.value)} /></label>
        </details>
        <button type="submit" className="index-primary" disabled={busy || preview}>{busy ? 'Saving…' : `Save hours for ${worker.first_name}`}</button>
        {preview && <p className="shop-muted">You’re looking at the shop’s view, so saving is off.</p>}
        {error && <p className="shop-warn" role="alert">{error}</p>}
        <p className="shop-saved" role="status">{message && <><UiIcon name="check" />{message}</>}</p>
      </form>}
    <ShopRecentTime key={worker.id} worker={worker} refresh={saves} phone />
  </div>
}
