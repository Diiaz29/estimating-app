import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type { ShopWorker } from '../components/ShopWorkers'
import { errorMessage, requireLoaded } from '../lib/loadResults'
import LoadError from '../components/LoadError'
import { timeCategories, type TimeCategory } from '../lib/timeCategories'
import PhoneHours from '../components/PhoneHours'
import { usePhone } from '../lib/phone'
import ShopRecentTime from '../components/ShopRecentTime'
import { priceFree } from '../lib/priceFree'

interface Job { id: string; job_number: string; name: string }

export default function ShopTimeClock() {
  const { session, realRole, viewAs } = useAuth()
  const phone = usePhone()
  const preview = realRole === 'admin' && viewAs === 'shop'
  const loginId = session?.user.id
  const [previewLogins, setPreviewLogins] = useState<{ id: string; email: string }[]>([])
  const [previewLogin, setPreviewLogin] = useState('')
  const [workers,setWorkers] = useState<ShopWorker[]>([])
  const [jobs,setJobs] = useState<Job[]>([])
  const [workerId,setWorkerId] = useState('')
  const [jobId,setJobId] = useState('')
  const [date,setDate] = useState(() => new Date().toLocaleDateString('en-CA'))
  const [hours,setHours] = useState('')
  const [note,setNote] = useState('')
  const [kind,setKind] = useState<TimeCategory>('shop')
  const [night,setNight] = useState(false)
  const [loading,setLoading] = useState(true)
  const [loadError,setLoadError] = useState<string | null>(null)
  const [error,setError] = useState<string | null>(null)
  const [busy,setBusy] = useState(false)
  const [message,setMessage] = useState('')
  const [recentRefresh,setRecentRefresh] = useState(0)
  const loaded = useRef(false)
  // "Log hours" on a job opens this page with that job chosen.
  const asked = useSearchParams()[0].get('job')
  const load = useCallback(async () => {
    if (!loginId) return
    setLoadError(null)
    try {
      const workerQuery = supabase!.from('shop_workers').select('*').order('first_name')
      const [w,j,p] = await Promise.all([
        preview ? workerQuery : workerQuery.eq('login_id',loginId),
        supabase!.from(priceFree('bids')).select('id,job_number,name').eq('status','won').is('completed_at',null).order('job_number'),
        preview ? supabase!.from('profiles').select('id,email').eq('role','shop').order('email') : Promise.resolve({ data: [], error: null }),
      ])
      requireLoaded({workers:w,jobs:j,logins:p})
      setWorkers(w.data ?? []); setJobs(j.data ?? [])
      setPreviewLogins(p.data ?? [])
      loaded.current = true
      setJobId(current => current || j.data?.find(job => job.id === asked)?.id || j.data?.[0]?.id || '')
      // A dropped signal while refreshing must not take away a half-filled form.
    } catch(e) { if (!loaded.current) setLoadError(errorMessage(e)) } finally { setLoading(false) }
  }, [loginId, preview, asked])
  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(),30000)
    return () => window.clearInterval(timer)
  },[load])
  const shownLogin = preview ? (previewLogins.find(p => p.id === previewLogin)?.id ?? previewLogins[0]?.id) : loginId
  const visibleWorkers = workers.filter(w => w.login_id === shownLogin && w.active)
  const selected = visibleWorkers.find(w => w.id===workerId)
  if (phone && !loading && !loadError) return <PhoneHours key={shownLogin} loginId={shownLogin ?? ''} workers={visibleWorkers} jobs={jobs} preview={preview} reload={load} />
  async function logHours(event: FormEvent) {
    event.preventDefault()
    if (!selected?.active || busy || preview) return
    setBusy(true); setError(null); setMessage('')
    try {
      const { error } = await supabase!.rpc('log_shop_time', {
        p_worker_id: selected.id, p_bid_id: jobId, p_work_date: date,
        p_hours: Number(hours), p_note: note.trim() || null, p_kind: kind, p_night: night,
      })
      if (error) throw error
      setMessage(hours + ' hours saved for ' + selected.first_name + ' ' + selected.last_name + ' on ' + date + '.')
      setHours(''); setNote(''); setNight(false)
      setRecentRefresh(current => current + 1)
    } catch (e) { setError(errorMessage(e)) } finally { setBusy(false) }
  }
  if (loading) return <p role="status">Loading shop time…</p>
  if (loadError) return <LoadError error={loadError} subject="shop time" retry={() => void load()} />
  return <div className="zaid-page space-y-5 max-w-6xl">
    <h1>Time</h1><p>Select your name and enter your hours.</p>
    {preview && <section className="rounded-lg border border-slate-200 bg-white p-4 space-y-2">
      <label className="block">Preview shared login<select className="input" value={shownLogin ?? ''} onChange={e => { setPreviewLogin(e.target.value); setWorkerId(''); setNote(''); setError(null); setMessage('') }}>
        {!previewLogins.length && <option value="">No Shop logins configured</option>}
        {previewLogins.map(p => <option key={p.id} value={p.id}>{p.email}</option>)}
      </select></label>
      <p className="text-sm text-slate-500">Preview the workers for this login. Saving time is disabled in View as so testing won’t create real time entries.</p>
    </section>}
    {message && <p role="status" className="save-feedback save-saved">{message}</p>}
    {error && <p role="alert" className="save-feedback save-failed">{error}</p>}
    <div className="grid items-start gap-5 lg:grid-cols-2">
    <section className="min-w-0 rounded-lg border border-slate-200 bg-white p-5 space-y-4">
      {visibleWorkers.length===0 && <p>Ask an admin to add your names to this shared login on the Team page.</p>}
      <label className="block">Worker<select className="input" value={selected?.id ?? ''} disabled={busy || !visibleWorkers.length} onChange={e => { setWorkerId(e.target.value); setError(null); setMessage(''); setNote(''); setKind('shop'); setNight(false) }}>
        <option value="">Select your name</option>
        {visibleWorkers.map(w => <option key={w.id} value={w.id}>{w.first_name} {w.last_name}</option>)}
      </select></label>
      {selected && <form className="space-y-4 border-t border-slate-200 pt-4" onSubmit={event => void logHours(event)}>
        <label className="block">Job<select className="input" required disabled={busy} value={jobId} onChange={e => setJobId(e.target.value)}>{jobs.map(j => <option key={j.id} value={j.id}>{j.job_number} — {j.name}</option>)}</select></label>
        {!jobs.length && <p>No active jobs are available. Ask an admin to add one.</p>}
        <div className="grid grid-cols-2 gap-3">
          <label className="block">Day<input type="date" className="input" required disabled={busy} value={date} onChange={e => setDate(e.target.value)} /></label>
          <label className="block">Hours<input type="number" className="input" required min="0.01" max="24" step="any" disabled={busy} value={hours} onChange={e => setHours(e.target.value)} /></label>
        </div>
        <div className="flex flex-wrap items-end gap-4">
          <label className="block">Category<select className="input" disabled={busy} value={kind} onChange={e => setKind(e.target.value as TimeCategory)}>{timeCategories.map(category => <option key={category.value} value={category.value}>{category.label}</option>)}</select></label>
          <label className="flex items-center gap-2 py-2"><input type="checkbox" disabled={busy} checked={night} onChange={e => setNight(e.target.checked)} />Night work</label>
        </div>
        <label className="block">What you worked on (optional)<input className="input" disabled={busy} value={note} onChange={e => setNote(e.target.value)} /></label>
        <button type="submit" className="index-primary" disabled={preview || busy || !jobId || !date || !hours || Number(hours) <= 0 || Number(hours) > 24}>{busy ? 'Saving…' : 'Log time'}</button>
      </form>}
    </section>
    {selected && <ShopRecentTime key={selected.id} worker={selected} refresh={recentRefresh} />}
    </div>
    <p className="text-sm text-slate-500">Only workers assigned to this shared login are listed. Office staff and admins can edit or delete saved time.</p>
  </div>
}
