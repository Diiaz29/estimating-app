import { useState } from 'react'
import { defaultCrew, regularHours, validCrew, type CrewSettings } from '../lib/crewAvailability'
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
  crew: CrewSettings
  onClose: () => void
  onSave: (crew: CrewSettings) => void
}

export default function CrewSettingsDialog({ crew, onClose, onSave }: Props) {
  const [draft, setDraft] = useState(() => draftFor(crew))
  const { days } = draft
  const next = { shop: Number(draft.shop), install: Number(draft.install), hours: Number(draft.hours), days }
  const valid = fields.every(({ key }) => draft[key] !== '') && validCrew(next)
  const weekly = valid ? regularHours(next, days.length) : null

  function toggleDay(day: number) {
    const selected = days.includes(day) ? days.filter(d => d !== day) : [...days, day].sort((a, b) => a - b)
    setDraft({ ...draft, days: selected })
  }

  return <Modal title="Crew settings" onClose={onClose}>
    <form className="plan-form crew-settings" onSubmit={e => {
      e.preventDefault()
      if (valid) onSave(next)
    }}>
      <div className="crew-fields">
        {fields.map(({ key, label }) => <label key={key}>{label}
          <input type="number" required min={key === 'hours' ? 0.01 : 0} max={key === 'hours' ? 24 : undefined}
            step={key === 'hours' ? 0.01 : 1} inputMode={key === 'hours' ? 'decimal' : 'numeric'}
            value={draft[key]} onChange={e => setDraft({ ...draft, [key]: e.target.value })} />
        </label>)}
      </div>
      <fieldset>
        <legend>Working days</legend>
        <div className="crew-weekdays">
          {weekdays.map((label, index) =>
            <button key={label} type="button" aria-label={label} aria-pressed={days.includes(index)}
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
      <p>Company holidays reduce these hours. Weekly adjustments still apply. Your settings stay in this browser and only affect the planner.</p>
      <div className="plan-actions">
        <button type="button" className="plan-link" onClick={() => setDraft(draftFor(defaultCrew))}>Restore defaults</button>
        <button type="button" className="index-secondary" onClick={onClose}>Cancel</button>
        <button type="submit" className="index-primary" disabled={!valid}>Save settings</button>
      </div>
    </form>
  </Modal>
}
