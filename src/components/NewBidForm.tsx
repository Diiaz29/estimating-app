import { useEffect, useRef, useState } from 'react'
import type { FormEvent, ReactNode } from 'react'
import Modal from './Modal'
import UiIcon from './UiIcon'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { usePhone } from '../lib/phone'
import type { Customer } from '../lib/types'
import { nextJobNumber } from '../lib/format'
import { toDay } from '../lib/schedule'
import { planNotes } from '../lib/planSheets'
import { distanceFromShop, readPlans } from '../lib/readPlans'
import type { PlanDetails, PlanRoom } from '../../supabase/functions/_shared/plan-details'

const blank = { name: '', address: '', miles: '', drawingsDate: '', dueDate: '', dueTime: '14:00', bidValue: '', shopHeads: '2', installHeads: '4', notes: '' }
type FieldName = keyof typeof blank
type Hints = Partial<Record<FieldName, string>>
type Reading = { state: 'idle' } | { state: 'reading'; text: string } | { state: 'done'; text: string } | { state: 'failed'; text: string }
/** Something saved after the bid itself. Kept so a failed one can be tried again. */
interface FollowOn { label: string; run: () => Promise<void> }

const fromSheet = (sheet: string | null) => sheet ? `From the plans, sheet ${sheet}` : 'From the plans'
const check = ({ error }: { error: { message: string } | null }) => { if (error) throw new Error(error.message) }

/** The "new bid" dialog — shared by the Bids page and the Dashboard. */
export default function NewBidForm({
  customers,
  existingNumbers,
  onClose,
  onCreated,
}: {
  customers: Customer[]
  existingNumbers: string[]
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const { canEdit, session } = useAuth()
  const phone = usePhone()
  const [jobNumber, setJobNumber] = useState(() => nextJobNumber(existingNumbers))
  const [values, setValues] = useState(blank)
  const [hints, setHints] = useState<Hints>({})
  const [selectedGCs, setSelectedGCs] = useState<string[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [rooms, setRooms] = useState<(PlanRoom & { on: boolean })[]>([])
  const [reading, setReading] = useState<Reading>({ state: 'idle' })
  const [dragging, setDragging] = useState(false)
  const [milesNote, setMilesNote] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [createdId, setCreatedId] = useState<string | null>(null)
  const [unsaved, setUnsaved] = useState<FollowOn[]>([])

  // What the person typed always wins over what the plans say.
  const typed = useRef(new Set<FieldName>())
  const latest = useRef(values)
  const reader = useRef<AbortController | null>(null)
  const milesFor = useRef('')
  useEffect(() => () => reader.current?.abort(), [])

  function put(next: Partial<typeof blank>) {
    latest.current = { ...latest.current, ...next }
    setValues(latest.current)
  }
  function type(field: FieldName, value: string) {
    typed.current.add(field)
    put({ [field]: value })
    setHints(h => ({ ...h, [field]: undefined }))
    if (field === 'miles') setMilesNote(null)
  }

  async function workOutMiles(address: string) {
    const site = address.trim()
    if (typed.current.has('miles') || site === milesFor.current) return
    milesFor.current = site
    // Miles worked out for the old address must not stay beside a new one.
    put({ miles: '' })
    setHints(h => ({ ...h, miles: undefined }))
    if (!/\d/.test(site) || site.length < 8) return setMilesNote(null)
    setMilesNote('Working out the drive from the shop…')
    const result = await distanceFromShop(site)
    if (milesFor.current !== site || typed.current.has('miles')) return
    if (!result.ok) return setMilesNote(result.reason)
    put({ miles: String(result.miles) })
    setMilesNote(null)
    setHints(h => ({ ...h, miles: `One way from the shop to ${result.matched}. Map data © OpenStreetMap` }))
  }

  function fillFrom(d: PlanDetails) {
    const found: Partial<typeof blank> = {}, notes: Hints = {}
    const fill = (field: FieldName, value: string | null, hint: string) => {
      if (typed.current.has(field)) return
      found[field] = value ?? blank[field]
      notes[field] = value ? hint : undefined
    }
    // A due date that has passed is from an earlier round of bidding.
    const due = d.bid_due_date && d.bid_due_date >= toDay(new Date()) ? d.bid_due_date : null
    fill('name', d.project_name, fromSheet(d.project_name_sheet))
    fill('address', d.address, fromSheet(d.address_sheet))
    fill('drawingsDate', d.drawings_date, [d.drawings_label, fromSheet(d.drawings_date_sheet)].filter(Boolean).join('. '))
    fill('dueDate', due, 'From the plans')
    if (!typed.current.has('dueDate')) fill('dueTime', due && d.bid_due_time, 'From the plans')
    fill('notes', planNotes(d) || null, 'From the plans. Not printed on the proposal.')
    put(found)
    setHints(h => ({ ...h, ...notes }))
    setRooms(d.rooms.map(room => ({ ...room, on: true })))
    void workOutMiles(latest.current.address)

    const missing = [!latest.current.name && 'project name', !latest.current.address && 'address', !latest.current.drawingsDate && 'drawing date'].filter(Boolean)
    return missing.length ? `Couldn't find the ${missing.join(' or the ')}.` : ''
  }

  async function changeFiles(next: File[]) {
    reader.current?.abort()
    setFiles(next)
    if (!next.length) return setReading({ state: 'idle' })
    const run = reader.current = new AbortController()
    setReading({ state: 'reading', text: 'Opening the plans' })
    try {
      const { details, skipped } = await readPlans(next, text => { if (!run.signal.aborted) setReading({ state: 'reading', text }) }, run.signal)
      if (run.signal.aborted) return
      const missing = fillFrom(details)
      setReading({ state: 'done', text: ['Filled in from the plans. Check it over, then pick who you are bidding to.', missing, skipped > 0 && `The last ${skipped} sheets were not read.`].filter(Boolean).join(' ') })
    } catch (e) {
      if (run.signal.aborted) return
      setReading({ state: 'failed', text: `${(e instanceof Error ? e.message : 'The plans could not be read').replace(/\.$/, '')}. You can fill in the bid yourself. The plans will still be added to it.` })
    }
  }
  const addFiles = (added: File[]) => { if (added.length && !busy && !createdId) void changeFiles([...files, ...added]) }

  function followOns(bidId: string): FollowOn[] {
    const jobs: FollowOn[] = []
    if (selectedGCs.length) jobs.push({ label: 'Contractors', run: async () => check(await supabase!
      .from('bid_customers').upsert(selectedGCs.map(customer_id => ({ bid_id: bidId, customer_id })), { ignoreDuplicates: true })) })
    const picked = rooms.filter(r => r.on)
    if (picked.length) jobs.push({ label: 'Rooms', run: async () => check(await supabase!
      .from('areas').insert(picked.map((r, sort_order) => ({ bid_id: bidId, name: r.name, sheet_ref: r.sheet, sort_order })))) })
    for (const [index, file] of files.entries()) {
      let uploaded: string | null = null
      jobs.push({ label: file.name, run: async () => {
        if (!uploaded) {
          const path = `${bidId}/${Date.now() + index}_${file.name.replace(/[^\w.-]/g, '_')}`
          check(await supabase!.storage.from('plans').upload(path, file))
          uploaded = path
        }
        check(await supabase!.from('plans').insert({ bid_id: bidId, file_path: uploaded, kind: 'plan', uploaded_by: session?.user.email ?? null }))
      } })
    }
    return jobs
  }

  async function finish(bidId: string, jobs: FollowOn[]) {
    setError(null)
    const failed: FollowOn[] = []
    for (const [index, job] of jobs.entries()) {
      setBusy(`Saving ${index + 1} of ${jobs.length}…`)
      try { await job.run() } catch { failed.push(job) }
    }
    setBusy(null)
    if (!failed.length) return onCreated(bidId)
    setUnsaved(failed)
    setError(`Bid ${jobNumber} is saved, but this did not go through: ${failed.map(f => f.label).join(', ')}.`)
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (createdId) return void finish(createdId, unsaved)
    reader.current?.abort()
    if (reading.state === 'reading') setReading({ state: 'idle' })
    setBusy('Creating…')
    setError(null)
    const v = values
    const { data, error } = await supabase!
      .from('bids')
      .insert({
        job_number: jobNumber.trim(),
        name: v.name.trim(),
        address: v.address.trim() || null,
        distance_miles: v.miles ? Number(v.miles) : null,
        drawings_date: v.drawingsDate || null,
        due_at: v.dueDate ? new Date(`${v.dueDate}T${v.dueTime || '12:00'}`).toISOString() : null,
        bid_value: v.bidValue ? Number(v.bidValue) : null,
        labor_heads: Number(v.shopHeads),
        install_heads: Number(v.installHeads),
        notes: v.notes.trim() || null,
      })
      .select('id')
      .single()
    if (error) {
      setError(
        error.message.includes('duplicate')
          ? `Job number ${jobNumber} is already taken.`
          : error.message,
      )
      setBusy(null)
      return
    }
    setCreatedId(data.id)
    await finish(data.id, followOns(data.id))
  }

  function close() {
    if (busy) return
    if (createdId) onCreated(createdId)
    else onClose()
  }

  const input = (field: FieldName, props: React.InputHTMLAttributes<HTMLInputElement> = {}) =>
    <input value={values[field]} onChange={e => type(field, e.target.value)} className="input" {...props} />
  const locked = !!busy || !!createdId

  return (
    <Modal title="New bid" onClose={close} className="new-bid">
      <form onSubmit={handleSubmit}>
        <fieldset disabled={locked} className="new-bid-fields">
          {canEdit && <section
            aria-label="Plans"
            className={`plan-drop${dragging ? ' is-over' : ''}`}
            onDragOver={e => { e.preventDefault(); if (!locked) setDragging(true) }}
            onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
            onDrop={e => { e.preventDefault(); setDragging(false); addFiles([...e.dataTransfer.files]) }}
          >
            <div className="plan-drop-ask">
              <p><strong>{phone ? 'Start from the plans' : dragging ? 'Drop to read the plans' : 'Drop the plans here'}</strong>
                <span>The bid fills itself in from the drawings. You pick who it is for.</span></p>
              <label className="index-secondary">
                {files.length ? 'Add more' : 'Choose files'}
                <input type="file" multiple accept=".pdf,.png,.jpg,.jpeg,.webp" className="file-upload-input" disabled={locked}
                  onChange={e => { addFiles([...(e.target.files ?? [])]); e.target.value = '' }} />
              </label>
            </div>
            {files.length > 0 && <ul>{files.map((file, i) => <li key={`${file.name}-${i}`}>
              <span>{file.name}</span>
              <button type="button" aria-label={`Remove ${file.name}`} onClick={() => void changeFiles(files.filter((_, n) => n !== i))}><UiIcon name="close" /></button>
            </li>)}</ul>}
            <p role="status" className={`plan-drop-status is-${reading.state}`}>
              {reading.state === 'reading' && <i aria-hidden="true" />}
              {reading.state === 'done' && <UiIcon name="check" />}
              {reading.state === 'failed' && <UiIcon name="warning" />}
              {reading.state !== 'idle' && <span>{reading.text}{reading.state === 'reading' && '…'}</span>}
            </p>
          </section>}

          <div className="detail-fields is-two">
            <Field label="Project name" hint={hints.name} wide>
              {input('name', { required: true, placeholder: 'Senderra Expansion Suite 1400', autoFocus: true, ...{ 'data-modal-autofocus': true } })}
            </Field>
            <Field label="Job address" hint={hints.address} wide>
              {input('address', { onBlur: e => void workOutMiles(e.target.value) })}
            </Field>
            <Field label="Distance (miles)" hint={milesNote ?? hints.miles}>
              {input('miles', { type: 'number', min: 0, step: 'any' })}
            </Field>
            <Field label="Architect drawings dated" hint={hints.drawingsDate}>
              {input('drawingsDate', { type: 'date' })}
            </Field>
            <Field label="Bid due" hint={hints.dueDate}>
              {input('dueDate', { type: 'date' })}
            </Field>
            <Field label="Time due" hint={hints.dueTime}>
              {input('dueTime', { type: 'time' })}
            </Field>
            <Field label="Job number">
              <input value={jobNumber} onChange={e => setJobNumber(e.target.value)} required className="input" />
            </Field>
            <Field label="Rough value ($)">
              {input('bidValue', { type: 'number', min: 0, placeholder: 'Optional' })}
            </Field>
            <Field label="People in the shop">
              {input('shopHeads', { type: 'number', min: 1, step: 1, required: true })}
            </Field>
            <Field label="People installing">
              {input('installHeads', { type: 'number', min: 1, step: 1, required: true })}
            </Field>
          </div>

          <div role="group" aria-labelledby="new-bid-contractors">
            <p id="new-bid-contractors" className="new-bid-label">Who are you bidding to?</p>
            {customers.length === 0 ? (
              <p className="detail-hint">No contractors yet. Add them on the Contractors page and attach them later.</p>
            ) : (
              <div className="mt-1 flex flex-wrap gap-1.5">
                {customers.map((c) => {
                  const on = selectedGCs.includes(c.id)
                  return (
                    <button
                      type="button"
                      key={c.id}
                      aria-pressed={on}
                      onClick={() => setSelectedGCs((prev) => on ? prev.filter((id) => id !== c.id) : [...prev, c.id])}
                      className={`rounded-full border px-3 py-1 text-xs font-medium ${
                        on
                          ? 'border-slate-900 bg-slate-900 text-white'
                          : 'border-slate-300 bg-white text-slate-600 hover:border-slate-500'
                      }`}
                    >
                      {c.company}
                    </button>
                  )
                })}
              </div>
            )}
          </div>

          {rooms.length > 0 && <div role="group" aria-labelledby="new-bid-rooms">
            <p id="new-bid-rooms" className="new-bid-label">Rooms with millwork</p>
            <p className="detail-hint">Ticked rooms are added to the estimate, empty and ready to price.</p>
            <ul className="new-bid-rooms">{rooms.map((room, i) => <li key={i}>
              <label>
                <input type="checkbox" checked={room.on} onChange={e => setRooms(all => all.map((r, n) => n === i ? { ...r, on: e.target.checked } : r))} />
                <span><strong>{room.name}</strong>{room.sheet && <em>{room.sheet}</em>}{room.scope && <small>{room.scope}</small>}</span>
              </label>
            </li>)}</ul>
          </div>}

          {(files.length > 0 || values.notes) && <Field label="Notes" hint={hints.notes ?? 'Not printed on the proposal.'}>
            <textarea rows={values.notes ? 10 : 3} value={values.notes} onChange={e => type('notes', e.target.value)} className="input" />
          </Field>}
        </fieldset>

        <div className="new-bid-end">
          {error && <p role="alert" className="new-bid-error">{error}</p>}
          <div className="app-modal-actions">
            <button type="button" className="index-secondary" disabled={!!busy} onClick={close}>{createdId ? 'Open the bid' : 'Cancel'}</button>
            <button type="submit" className="index-primary" disabled={!!busy}>
              {busy ?? (createdId ? 'Try again' : 'Create bid')}
            </button>
          </div>
        </div>
      </form>
    </Modal>
  )
}

function Field({ label, hint, wide, children }: { label: string; hint?: string | null; wide?: boolean; children: ReactNode }) {
  return (
    <label className={`detail-field${wide ? ' is-wide' : ''}`}>
      <span>{label}</span>
      {children}
      {hint && <small aria-live="polite">{hint}</small>}
    </label>
  )
}
