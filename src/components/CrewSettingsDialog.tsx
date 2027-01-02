import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { defaultCrew, readCrewSettings, regularHours, validCrew, type CrewSettings } from '../lib/crewAvailability'
import { errorMessage } from '../lib/loadResults'
import type { SharedCrew } from '../lib/sharedCrew'
import Modal from './Modal'

const weekdays = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
const fields = [
  { key: 'shop', label: 'Shop workers' },
  { key: 'install', label: 'Installers' },
  { key: 'hours', label: 'Hours per person per day' },
] as const

function draftFor(crew: CrewSettings) {
  return { shop: String(crew.shop), install: String(crew.install), hours: String(crew.hours), days: crew.days }
}

interface Props {
  shared: SharedCrew
  userId: string
  onClose: () => void
  onSave: (crew: CrewSettings, version: number) => Promise<void>
}

export default function CrewSettingsDialog({ shared, userId, onClose, onSave }: Props) {
  const { isAdmin } = useAuth()
  const [draft, setDraft] = useState(() => draftFor(shared.settings))
  const [version, setVersion] = useState(shared.version)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const stale = shared.version !== version
  // Old browser preferences are opt-in only, and only before the first team save.
  const [previous] = useState(() => {
    try {
      const local = readCrewSettings(localStorage.getItem('spoton:capacity-crew:' + userId))
      return JSON.stringify(draftFor(local)) === JSON.stringify(draftFor(defaultCrew)) ? null : local
    } catch { return null }
  })
  const { days } = draft
  const next = { shop: Number(draft.shop), install: Number(draft.install), hours: Number(draft.hours), days }
  const valid = fields.every(({ key }) => draft[key] !== '') && validCrew(next)
  const weekly = valid ? regularHours(next, days.length) : null

  function toggleDay(day: number) {
    const selected = days.includes(day) ? days.filter(d => d !== day) : [...days, day].sort((a, b) => a - b)
    setDraft({ ...draft, days: selected })
  }

  async function save() {
    if (busy || !valid || stale) return
    setBusy(true)
    setError('')
    try {
      await onSave(next, version)
      onClose()
    } catch (err) {
      setError(errorMessage(err))
      setBusy(false)
    }
  }

  return <Modal title="Crew settings" onClose={() => { if (!busy) onClose() }}>
    <form className="plan-form crew-settings" onSubmit={e => { e.preventDefault(); void save() }}>
      <p>Shared across all planners and devices. Estimates and calendar dates stay the same.</p>
      {previous && shared.version === 1 && <button type="button" className="plan-link" disabled={busy}
        onClick={() => setDraft(draftFor(previous))}>Use my previous settings from this browser</button>}
      <div className="crew-fields">
        {fields.map(({ key, label }) => <label key={key}>{label}
          <input type="number" disabled={busy} required min={key === 'hours' ? 0.01 : 0} max={key === 'hours' ? 24 : undefined}
            step={key === 'hours' ? 0.01 : 1} inputMode={key === 'hours' ? 'decimal' : 'numeric'}
            value={draft[key]} onChange={e => setDraft({ ...draft, [key]: e.target.value })} />
        </label>)}
      </div>
      <fieldset>
        <legend>Working days</legend>
        <div className="crew-weekdays">
          {weekdays.map((label, index) =>
            <button key={label} type="button" disabled={busy} aria-label={label} aria-pressed={days.includes(index)}
              onClick={() => toggleDay(index)}>{label.slice(0, 3)}</button>)}
        </div>
      </fieldset>
      <div className="crew-preview" role="status">
        {weekly ? <>
          <strong>Regular week</strong>
          <span>Shop <b>{weekly.shop} h</b></span>
          <span>Install <b>{weekly.install} h</b></span>
        </> : <p>{!days.length ? 'Select at least one working day.'
          : 'Enter whole crew counts of zero or more and daily hours from 0.01 to 24.'}</p>}
      </div>
      <p>Company holidays reduce these hours. {isAdmin && <Link to="/settings?section=holidays" className="underline underline-offset-2">Set company holidays</Link>}{isAdmin && '. '}Shared weekly adjustments still apply.</p>
      {stale && !busy ? <div className="save-feedback save-failed" role="alert">
        <p>Someone changed the crew settings while you were editing. Load their changes before saving.</p>
        <button type="button" className="index-secondary" onClick={() => {
          setDraft(draftFor(shared.settings))
          setVersion(shared.version)
          setError('')
        }}>Load latest settings</button>
      </div> : error && <p role="alert" className="plan-negative">{error}</p>}
      <div className="plan-actions">
        <button type="button" className="plan-link" disabled={busy} onClick={() => setDraft(draftFor(defaultCrew))}>Restore defaults</button>
        <button type="button" className="index-secondary" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="submit" className="index-primary" disabled={!valid || busy || stale}>{busy ? 'Saving…' : 'Save for everyone'}</button>
      </div>
    </form>
  </Modal>
}
