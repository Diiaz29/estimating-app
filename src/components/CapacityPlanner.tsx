import { useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import type { Bid } from '../lib/types'
import type { CalendarEvent } from '../lib/calendar'
import { capacityPlan, loadCapacity, type CapacityData, type CapacityWeek, type CrewHours } from '../lib/capacity'
import {
  peakDays, readAvailability, testSchedule, workloadLevel, type Availability, type Scenario,
} from '../lib/crewAvailability'
import { errorMessage } from '../lib/loadResults'
import { useSharedCrew } from '../lib/useSharedCrew'
import { parseDay, toDay } from '../lib/schedule'
import { timeWeek } from '../lib/timeWeek'
import CrewSettingsDialog from './CrewSettingsDialog'
import LoadError from './LoadError'
import Modal from './Modal'
import UiIcon from './UiIcon'

interface Props {
  jobs: Bid[]
  events: CalendarEvent[]
  userId: string
  colorFor: (id:string) => string
  onCalendar: (job:Bid, day:string) => void
}

const phases = ['shop', 'install'] as const
const phaseLabel = { shop: 'Shop', install: 'Install' }
const count = 8
const hoursNumber = (n:number) => n.toLocaleString(undefined, { maximumFractionDigits: 2 })
const hr = (n:number) => hoursNumber(n) + ' h'
const shortDate = (day:string) => parseDay(day).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })
const longDate = (day:string) => parseDay(day).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year:'numeric' })
function dateRange(start:string, end:string) {
  return (start.slice(0,4) === end.slice(0,4) ? shortDate(start) : longDate(start)) + ' – ' + longDate(end)
}
function offset(day:string, days:number) {
  const date = parseDay(day)
  date.setDate(date.getDate() + days)
  return toDay(date)
}
function HoursEditor({ week, close, save }: {week: CapacityWeek; close: () => void; save:(hours:Partial<CrewHours>) => void}) {
  const [draft, setDraft] = useState<Partial<Record<keyof CrewHours, string>>>({})
  return <Modal title="Adjust available hours" onClose={close}>
    <form className="plan-form" onSubmit={e => {
      e.preventDefault()
      const changed = { ...week.adjustments }
      for (const field of phases) {
        if (draft[field] === undefined) continue
        const n = Number(draft[field])
        if (!Number.isFinite(n) || n < 0 || !draft[field]) return
        if (n !== week.regular[field]) changed[field] = n
        else delete changed[field]
      }
      save(changed)
    }}>
      <div><strong>{dateRange(week.start, week.end)}</strong>
        <p>Enter the total hours available across each crew for this week. Use zero for a closure.</p>
      </div>
      <div className="plan-fields">{phases.map(field => <label key={field}>{phaseLabel[field]} hours
        <input type="number" min="0" step="0.01" required inputMode="decimal" value={draft[field] ?? String(week.available[field])}
          onChange={e => setDraft({ ...draft, [field]: e.target.value })} />
        <small>Regular · {hr(week.regular[field])}</small>
      </label>)}</div>
      <p>This weekly adjustment is only for you in this browser. To change the regular week for everyone, use Crew settings.</p>
      <div className="plan-actions"><button type="button" className="plan-link" onClick={() => save({})}>Use regular hours</button>
        <button type="button" className="index-secondary" onClick={close}>Cancel</button>
        <button type="submit" className="index-primary">Save hours</button></div>
    </form>
  </Modal>
}

function TryDates({ data, initial, close, apply }: {
  data: CapacityData; initial: Scenario; close: () => void; apply:(value:Scenario) => void
}) {
  const [id, choose] = useState(initial.id)
  const [ready, setReady] = useState(initial.ready)
  const [install, setInstall] = useState(initial.install)
  const est = data.estimates.get(id)
  const shopNeeded = !!est && est.shop > 0
  const installNeeded = !!est && est.install > 0
  const canPlan = shopNeeded || installNeeded
  return <Modal title="Try job dates" onClose={close}>
    <form className="plan-form" onSubmit={e => {
      e.preventDefault()
      if (canPlan) apply({ id, ready: shopNeeded ? ready : '', install: installNeeded ? install : '' })
    }}>
      <p>See how one job would fit. These dates only affect this preview and won’t move any calendar events.</p>
      <label>Job<select required value={id} onChange={e => choose(e.target.value)}>
        <option value="">Choose an active job</option>
        {data.jobs.map(j => <option key={j.id} value={j.id}>{j.job_number} · {j.name}</option>)}
      </select></label>
      {est && <p>{canPlan ? 'Shop ' + hr(est.shop) + ' · Install ' + hr(est.install) + (est.confirmed ? '' : ' · Working estimate') : 'This job has no estimated production hours.'}</p>}
      {canPlan && <div className="plan-fields">
        {shopNeeded && <label>Ready to ship<input type="date" required min="1900-01-01" max="9999-12-01" value={ready} onChange={e => {
          const next = e.target.value
          if (next && (!install || (ready && install === offset(ready, 7)))) setInstall(offset(next, 7))
          setReady(next)
        }} /></label>}
        {installNeeded && <label>Install<input type="date" required min="1900-01-01" max="9999-12-01" value={install} onChange={e => setInstall(e.target.value)} /></label>}
      </div>}
      <div className="plan-actions"><button type="button" className="index-secondary" onClick={close}>Cancel</button>
        <button className="index-primary" type="submit" disabled={!canPlan}>Preview workload</button>
      </div>
    </form>
  </Modal>
}

function Meter({ week, phase }: {week: CapacityWeek; phase:keyof CrewHours}) {
  const planned = week.planned[phase]
  const available = week.available[phase]
  const level = workloadLevel(planned, available)
  const left = available - planned
  return <span className="capacity-meter" data-level={level}>
    <span className="capacity-meter-text">
      <span><span className="capacity-mobile">{phaseLabel[phase]} · </span><strong>{hoursNumber(planned)}</strong> / {hr(available)}</span>
      <small>{!left ? level : hr(Math.abs(left)) + (left < 0 ? ' over' : ' free')}</small>
    </span>
    <span className="capacity-track"><span style={{width: (available ? Math.min(planned / available * 100, 100) : planned ? 100 : 0) + '%'}} /></span>
  </span>
}

function WeekRow({ week, current, edit, colorFor, scenarioId, openCalendar }: {
  week: CapacityWeek; current: boolean; edit:() => void; colorFor:Props['colorFor']; scenarioId?:string; openCalendar:Props['onCalendar']
}) {
  const [expanded, toggle] = useState(false)
  const levels = phases.map(p => workloadLevel(week.planned[p], week.available[p]))
  const adjusted = phases.some(p => week.adjustments?.[p] != null)
  const peaks = peakDays(week)
  const status = levels.includes('Overbooked') ? 'Overbooked' : levels.every(l => l === 'Closed') ? 'Closed'
    : levels.includes('Full') ? 'Crew full' : levels.includes('Nearly full') ? 'Nearly full'
    : levels.includes('Closed') ? 'Crew closed' : 'Available'
  const tag = status === 'Overbooked' ? 'bad' : status === 'Closed' ? 'neutral' : status === 'Available' ? 'good' : 'maybe'
  return <div className={'capacity-week' + (current ? ' this-week' : '')}>
    <div className="capacity-line">
      <button className="capacity-row" aria-expanded={expanded} onClick={() => toggle(!expanded)}>
        <span className="capacity-date"><UiIcon name={expanded ? 'down' : 'right'} />
          <span><strong>{shortDate(week.start)} – {shortDate(week.end)}</strong>
            <small>{current && 'This week · '}{week.jobs.length} {week.jobs.length === 1 ? 'job' : 'jobs'}{adjusted && ' · Adjusted'}</small>
          </span>
        </span>
        <Meter week={week} phase="shop" /><Meter week={week} phase="install" />
        <span className="capacity-status"><span className={'plan-tag ' + tag}>{status}</span>
          {peaks.length > 0 && <small>{peaks.length} {peaks.length === 1 ? 'day' : 'days'} above normal</small>}</span>
      </button>
      <button className="capacity-edit" title="Adjust available hours" aria-label={'Adjust hours for ' + longDate(week.start)} onClick={edit}><UiIcon name="pen" /></button>
    </div>
    {expanded && <div className="capacity-breakdown">
      <div className="capacity-days">{week.days.map(d => <div key={d.day} className={peaks.includes(d) ? 'high' : ''}>
        <strong>{parseDay(d.day).toLocaleDateString(undefined, { weekday:'short' })} {Number(d.day.slice(-2))}</strong>
        <span>Shop {hr(d.planned.shop)}</span><span>Install {hr(d.planned.install)}</span>
        {!d.workday && <small>{week.holidays.includes(d.day) ? 'Holiday' : 'Day off'}</small>}
      </div>)}</div>
      {peaks.length > 0 && <p className="plan-note">Highlighted days exceed regular daily staffing. Weekly hour adjustments are separate.</p>}
      {week.jobs.length === 0 ? <p className="plan-note">No jobs scheduled during this week.</p> :
        week.jobs.map(({ job, shop, install, confirmed, shopSource, installSource }) =>
          <div className="capacity-split" key={job.id}>
            <div className="capacity-name"><i style={{background:colorFor(job.id)}} />
              <span><strong>{job.name}</strong><small>{job.job_number}{!confirmed && ' · Working estimate'}</small></span>
            </div>
            <span>Shop · {hr(shop)}<small>{shopSource}</small></span>
            <span>Install · {hr(install)}<small>{installSource}</small></span>
            {scenarioId === job.id ? <span className="plan-tag maybe">Preview</span> :
              (shopSource || installSource) === 'Job schedule' && (!installSource || installSource === 'Job schedule') ?
              <Link className="plan-link" to={'/bids/' + job.id + '/schedule'}>Job schedule</Link> :
              <button className="plan-link" onClick={() => openCalendar(job, week.start)}>View calendar</button>}
          </div>)}
    </div>}
  </div>
}

const filters = { unscheduled:'Missing dates', overdue:'Past dates', conflict:'Conflicts', estimate:'Estimates' } as const
type IssueFilter = keyof typeof filters

export default function CapacityPlanner({ jobs, events, userId, colorFor, onCalendar }: Props) {
  const shared = useSharedCrew()
  const crew = shared.crew?.settings
  const [showCrew, setShowCrew] = useState(false)
  const storageKey = 'spoton:capacity-hours:' + userId
  const [overrides, setOverrides] = useState<Availability>(() => {
    try { return readAvailability(localStorage.getItem(storageKey)) } catch { return {} }
  })
  useEffect(() => {
    function syncPreferences(event: StorageEvent) {
      if (event.key === storageKey) setOverrides(readAvailability(event.newValue))
    }
    window.addEventListener('storage', syncPreferences)
    return () => window.removeEventListener('storage', syncPreferences)
  }, [storageKey])

  const [today] = useState(() => toDay(new Date()))
  const thisWeek = timeWeek(today).start
  const [start, setStart] = useState(() => timeWeek(today, -2).start)
  const [data, setData] = useState<CapacityData | null>(null)
  const [error, setError] = useState('')
  const [storageError, setStorageError] = useState(false)
  const [reload, retry] = useState(0)
  const [editing, edit] = useState<string | null>(null)
  const [testing, test] = useState<Scenario | null>(null)
  const [scenario, setScenario] = useState<Scenario | null>(null)
  const [filter, setFilter] = useState<IssueFilter | 'all'>('all')

  useEffect(() => {
    let cancelled = false
    void loadCapacity(jobs).then(result => {
      if (!cancelled) setData(result)
    }).catch(e => { if (!cancelled) setError(errorMessage(e)) })
    return () => { cancelled = true }
  }, [jobs, reload])

  const plan = useMemo(() => data && crew
    ? capacityPlan(data, scenario ? testSchedule(events, scenario) : events, start, count, overrides, today, crew)
    : null, [data, events, start, overrides, scenario, today, crew])
  if (error) return <LoadError subject="shop capacity" error={error} retry={() => { setError(''); retry(n => n + 1) }} />
  if (!shared.crew && shared.error) return <LoadError subject="shared crew settings" error={shared.error} retry={shared.refresh} />
  if (!data || !plan || !shared.crew || !crew) return <p role="status">Loading scheduled hours…</p>

  const { weeks, issues, plannedWeeks } = plan
  const editingWeek = weeks.find(w => w.start === editing)
  const inWindow = weeks.some(w => w.jobs.length)
  const nearest = plannedWeeks.find(d => d >= start) ?? plannedWeeks.at(-1)
  const scenarioJob = data.jobs.find(j => j.id === scenario?.id)
  const issueJobs = (kind: IssueFilter | 'all') => new Set(issues.filter(i => kind === 'all' || kind === i.kind).map(i => i.job.id))
  const shown = issueJobs(filter)

  function tryJob(id = '') {
    const ready = offset(thisWeek, 12)
    test(scenario && (!id || id === scenario.id) ? scenario : { id, ready, install: offset(ready, 7) })
  }
  function save(hours: Partial<CrewHours>) {
    if (!editing) return
    const next = { ...overrides }
    if (Object.keys(hours).length) next[editing] = hours
    else delete next[editing]
    setOverrides(next)
    try { localStorage.setItem(storageKey, JSON.stringify(next)); setStorageError(false) }
    catch { setStorageError(true) }
    edit(null)
  }

  return <div className="plan-page capacity-page">
    <div className="plan-title">
      <div><h2>Shop capacity</h2>
        <p>{data.jobs.length} active {data.jobs.length === 1 ? 'job' : 'jobs'} · {crew.shop} shop · {crew.install} install · {crew.hours} h × {crew.days.length} {crew.days.length === 1 ? 'day' : 'days'}</p>
      </div>
      <div className="plan-actions">
        <button type="button" className="index-secondary" aria-haspopup="dialog" onClick={() => { void shared.refresh(); setShowCrew(true) }}><UiIcon name="settings" />Crew settings</button>
        <button className="index-primary" onClick={() => tryJob()} disabled={!data.jobs.length}><UiIcon name="calendar" />Try job dates</button>
      </div>
    </div>
    {shared.error && <div className="save-feedback save-failed" role="alert">
      <p>Unable to refresh crew settings. Showing the last confirmed hours.</p>
      <button type="button" className="index-secondary" onClick={shared.refresh}>Retry</button>
    </div>}
    {storageError && <p role="alert">Your browser blocked storage. Your changes will only last until you leave the planner.</p>}
    {scenarioJob && scenario && <div className="plan-scenario" role="status">
      <div><strong>Preview · {scenarioJob.name}</strong>
        <p>{[scenario.ready && 'Ready to ship ' + shortDate(scenario.ready), scenario.install && 'Install ' + shortDate(scenario.install)].filter(Boolean).join(' · ')} · Calendar unchanged</p></div>
      <div className="plan-actions"><button className="plan-link" onClick={() => tryJob()}>Edit dates</button>
        <button className="index-secondary" onClick={() => { setScenario(null); setFilter('all') }}>Clear preview</button></div>
    </div>}
    <div className="capacity-layout">
      <section className="plan-panel" aria-label="Weekly workload">
        <div className="capacity-toolbar">
          <div className="plan-actions">
            <button className="capacity-arrow" aria-label="Previous week" onClick={() => setStart(timeWeek(start, -1).start)}><UiIcon name="left" /></button>
            <button className="capacity-arrow" aria-label="Next week" onClick={() => setStart(timeWeek(start, 1).start)}><UiIcon name="right" /></button>
            <strong aria-live="polite">{dateRange(start, weeks[count - 1].end)}</strong>
          </div>
          <button className="index-secondary" onClick={() => setStart(thisWeek)}>This week</button>
        </div>
        {!inWindow && nearest && <div className="profit-scope"><p>No scheduled hours in these weeks.</p>
          <button className="plan-link" onClick={() => setStart(timeWeek(nearest, -1).start)}>Show scheduled work</button></div>}
        <div className="capacity-row plan-headrow" aria-hidden="true">
          <span>Week</span><span>Shop hours</span><span>Install hours</span><span>Weekly status</span>
        </div>
        {weeks.map(w => <WeekRow key={w.start} week={w} current={w.start === thisWeek} edit={() => edit(w.start)}
          scenarioId={scenario?.id} colorFor={colorFor} openCalendar={(job, day) => {
            const dates = events.filter(e => e.bid_id === job.id && e.kind !== 'custom')
            const date = dates.find(e => e.event_date >= day && e.event_date <= w.end) ?? dates[0]
            onCalendar(job, date?.event_date ?? day)
          }} />)}
        <details className="plan-help capacity-help">
          <summary>How hours are planned</summary>
          <p>Shop work counts backward from Ready to ship. Installation starts on the install date. Multi-day events spread hours across workdays, including any days off you chose as start or end dates.</p>
          <p>Calendar dates take priority. Matching production tasks fill gaps. Each job uses its assigned crew. Shared crew settings determine available workers, shift length and working days. Company holidays reduce availability.</p>
          <p>Weeks at 90% or higher are nearly full. Open a week to check daily overlaps or use the pencil to adjust available hours. This is scheduled demand, including hours already worked.</p>
        </details>
      </section>
      <section className="plan-panel capacity-issues">
        <h3>Jobs to review <span>{issueJobs('all').size}</span></h3>
        <p>Work without dates stays out of weekly totals.</p>
        {issues.length ? <>
          <label className="capacity-filter"><span className="sr-only">Filter jobs to review</span>
            <select value={filter} onChange={e => setFilter(e.target.value as IssueFilter | 'all')}>
              <option value="all">All issues</option>
              {(Object.keys(filters) as IssueFilter[]).map(f => <option key={f} value={f}>{filters[f]} ({issueJobs(f).size})</option>)}
            </select>
          </label>
          <div className="capacity-issue-list">
            {data.jobs.filter(j => shown.has(j.id)).map(job => {
              const problems = issues.filter(i => i.job.id === job.id && (filter === 'all' || i.kind === filter))
              const estimate = data.estimates.get(job.id)
              const calendar = events.filter(e => e.bid_id === job.id && e.kind !== 'custom')
              const day = calendar[0]?.event_date ?? today
              return <div className="capacity-issue" key={job.id}>
                <div className="capacity-name"><i style={{background:colorFor(job.id)}} />
                  <span><strong>{job.name}</strong><small>{job.job_number}{estimate && !estimate.confirmed ? ' · Working estimate' : ''}</small></span>
                </div>
                {problems.map((problem, i) => <p key={i}>{problem.day && shortDate(problem.day) + ' · '}{problem.message}</p>)}
                <div className="plan-actions">
                  {estimate && (estimate.shop > 0 || estimate.install > 0) && <button className="plan-link" onClick={() => tryJob(job.id)}>Try dates</button>}
                  {problems.some(p => p.kind === 'estimate') && <Link className="plan-link" to={'/bids/' + job.id + '/estimate'}>Estimate</Link>}
                  <button className="plan-link" onClick={() => onCalendar(job,day)}>{calendar.length ? 'View calendar' : 'Add job dates'}</button>
                </div>
              </div>
            })}
            {!shown.size && <p className="plan-empty">No jobs with this issue.</p>}
          </div>
        </> : <p>All scheduled work is up to date.</p>}
      </section>
    </div>
    {showCrew && <CrewSettingsDialog shared={shared.crew} userId={userId}
      onClose={() => setShowCrew(false)} onSave={shared.save} />}
    {editingWeek && <HoursEditor week={editingWeek} close={() => edit(null)} save={save} />}
    {testing && <TryDates data={data} initial={testing} close={() => test(null)} apply={value => {
      setScenario(value)
      setFilter('all')
      setStart(timeWeek(value.ready || value.install, -1).start)
      test(null)
    }} />}
  </div>
}
