import { useEffect, useRef, useState, type FormEvent } from 'react'
import { checkHoliday, commonHolidays, daysBetween, groupHolidays, type Holiday, type HolidayField, type HolidayGroup } from '../lib/holidays'
import { errorMessage } from '../lib/loadResults'
import { checkedWrite } from '../lib/saveQueue'
import { parseDay, toDay } from '../lib/schedule'
import { supabase } from '../lib/supabase'
import Panel from './Panel'
import Loading from './Loading'
import LoadError from './LoadError'
import '../holidays.css'

const shown = (day: string) => parseDay(day).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' })
const span = (group: HolidayGroup) => group.start === group.end ? shown(group.start) : `${shown(group.start)} to ${shown(group.end)}`
const blank = { name: '', start: '', end: '' }

export default function CompanyHolidays() {
  const [today] = useState(() => toDay(new Date()))
  const [holidays, setHolidays] = useState<Holiday[] | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [draft, setDraft] = useState(blank)
  const [problem, setProblem] = useState<{ field: HolidayField; message: string } | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState('')
  const [removed, setRemoved] = useState<HolidayGroup | null>(null)
  const [busy, setBusy] = useState(false)
  const form = useRef<HTMLFormElement>(null)
  const status = useRef<HTMLDivElement>(null)

  async function load() {
    const { data, error } = await supabase!.from('holidays').select('day,name').order('day')
    if (error) throw new Error(error.message)
    setHolidays(data as Holiday[])
  }
  function open() {
    setLoadError(null)
    load().catch(e => setLoadError(errorMessage(e)))
  }
  useEffect(open, [])

  if (loadError) return <LoadError subject="company holidays" error={loadError} retry={open} />
  if (!holidays) return <Loading />

  const taken = new Map(holidays.map(h => [h.day, h.name?.trim() || 'Holiday']))
  const groups = groupHolidays(holidays)
  const upcoming = groups.filter(g => g.end >= today)
  const past = groups.filter(g => g.end < today).reverse()
  const suggestions = commonHolidays(today).filter(h => !taken.has(h.day))

  /** Runs one change, then shows the list the server actually holds. */
  async function change(write: () => PromiseLike<{ error: { message: string } | null }>, done: string, undo: HolidayGroup | null = null) {
    if (busy) return false
    setBusy(true)
    setError(null)
    setNotice('')
    setRemoved(null)
    try {
      await checkedWrite(write())
      await load()
      setNotice(done)
      setRemoved(undo)
      return true
    } catch (e) {
      setError(errorMessage(e))
      return false
    } finally { setBusy(false) }
  }

  // Days already on the list keep the name they have.
  const add = (rows: Holiday[], done: string) =>
    change(() => supabase!.from('holidays').upsert(rows, { onConflict: 'day', ignoreDuplicates: true }), done)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const name = draft.name.trim()
    let found = checkHoliday(name, draft.start, draft.end)
    const days = found ? [] : daysBetween(draft.start, draft.end || draft.start)
    const free = days.filter(day => !taken.has(day))
    if (!found && !free.length) found = { field: 'start', message: days.length === 1
      ? `${shown(days[0])} is already on the list as ${taken.get(days[0])}.` : 'All of these days are already on the list.' }
    setProblem(found)
    if (found) {
      form.current?.querySelector<HTMLInputElement>(`[name=${found.field}]`)?.focus()
      return
    }
    const kept = days.length - free.length
    if (await add(free.map(day => ({ day, name })), `${name} added.${kept ? ` ${kept} ${kept === 1 ? 'day was' : 'days were'} already on the list and stayed as is.` : ''}`)) setDraft(blank)
  }

  async function remove(group: HolidayGroup) {
    // The row that had focus is gone, so land on the message that offers Undo.
    if (await change(() => supabase!.from('holidays').delete().in('day', group.days), `${group.name} removed.`, group)) status.current?.focus()
  }

  function field(key: HolidayField, value: string) {
    setDraft({ ...draft, [key]: value })
    if (problem) setProblem(null)
  }
  const invalid = (key: HolidayField) => problem?.field === key
    ? { 'aria-invalid': true, 'aria-describedby': 'holiday-problem' } : {}
  const message = (key: HolidayField) => problem?.field === key && <p id="holiday-problem" role="alert" className="detail-field-error">{problem.message}</p>

  const row = (group: HolidayGroup) => <li key={group.start} className="panel-row">
    <div className="is-main"><strong>{group.name}</strong><small>{span(group)}{group.days.length > 1 && `, ${group.days.length} days`}</small></div>
    <button type="button" className="index-secondary" disabled={busy} aria-label={`Remove ${group.name}, ${span(group)}`} onClick={() => void remove(group)}>Remove</button>
  </li>

  return <div className="split is-even holidays">
    <div className="split-main"><Panel title="Company holidays" note={upcoming.length || undefined}>
      <p className="panel-text">Days the shop is closed. Everyone sees them on the calendar. Shop capacity and new job dates skip them. Dates already on the calendar don’t move.</p>
      <div ref={status} tabIndex={-1} role="status" className="holidays-status">
        {notice && <><span>{notice}</span>{removed && <button type="button" className="holidays-undo" disabled={busy}
          onClick={() => void add(removed.days.map(day => ({ day, name: removed.name })), `${removed.name} is back on the list.`)}>Undo</button>}</>}
      </div>
      {error && <p role="alert" className="detail-field-error">That change didn’t save. {error}</p>}
      {upcoming.length ? <ul className="panel-rows">{upcoming.map(row)}</ul>
        : <p className="panel-foot">No holidays coming up. Add your own, or pick from the common ones.</p>}
      {past.length > 0 && <details><summary>Past holidays ({past.length})</summary><ul className="panel-rows">{past.map(row)}</ul></details>}
    </Panel>

    <Panel title="Add a holiday">
      <form ref={form} noValidate onSubmit={event => void submit(event)}>
        <div><label htmlFor="holiday-name">Name</label>
          <input id="holiday-name" name="name" className="input" maxLength={100} autoComplete="off" value={draft.name} onChange={e => field('name', e.target.value)} {...invalid('name')} />{message('name')}</div>
        <div><label htmlFor="holiday-start">First day off</label>
          <input id="holiday-start" name="start" type="date" className="input" value={draft.start} onChange={e => field('start', e.target.value)} {...invalid('start')} />{message('start')}</div>
        <div><label htmlFor="holiday-end">Last day off (optional)</label>
          <input id="holiday-end" name="end" type="date" className="input" min={draft.start || undefined} value={draft.end} onChange={e => field('end', e.target.value)} {...invalid('end')} />{message('end')}</div>
        <button type="submit" className="index-primary" disabled={busy}>{busy ? 'Saving…' : 'Add holiday'}</button>
      </form>
    </Panel></div>

    {suggestions.length > 0 && <Panel title="Common holidays" action={suggestions.length > 1 && <button type="button" className="index-secondary" disabled={busy}
          onClick={() => void add(suggestions, `${suggestions.length} holidays added.`)}>Add all {suggestions.length}</button>}>
      <p className="panel-text">Coming up in the next year. They aren’t days off until you add them.</p>
      <ul className="panel-rows">{suggestions.map(h => <li key={h.day} className="panel-row">
        <div className="is-main"><strong>{h.name}</strong><small>{shown(h.day)}</small></div>
        <button type="button" className="index-secondary" disabled={busy} aria-label={`Add ${h.name}, ${shown(h.day)}`} onClick={() => void add([h], `${h.name} added.`)}>Add</button>
      </li>)}</ul>
    </Panel>}
  </div>
}
