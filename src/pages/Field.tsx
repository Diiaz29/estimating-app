import Loading from '../components/Loading'
import { toDay } from '../lib/schedule'
import UiIcon from '../components/UiIcon'
import { timeCategoryLabel } from '../lib/timeCategories'
import Panel from '../components/Panel'
import Modal from '../components/Modal'
import { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { usePhone } from '../lib/phone'
import TakePhotoButton from '../components/TakePhotoButton'
import ConfirmDialog from '../components/ConfirmDialog'
import ActionError from '../components/ActionError'
import LoadError from '../components/LoadError'
import { checkedWrite } from '../lib/saveQueue'
import { useAutosave } from '../lib/useAutosave'
import { savesSettled } from '../lib/autosave'
import { deleteStoredFile, uploadStoredFiles } from '../lib/storedFiles'
import { JOB_BASICS, priceFree, type JobBasics } from '../lib/priceFree'

export interface FieldPhoto {
  id: string
  bid_id: string
  file_path: string
  note: string | null
  uploaded_by: string | null
  created_at: string
}

interface TimeEntry {
  id: string
  bid_id: string
  worker: string
  work_date: string
  hours: number
  note: string | null
  kind: string
  night: boolean
  created_by: string | null
}

export interface FieldReport {
  id: string
  bid_id: string
  report_date: string
  crew: string | null
  work_performed: string
  issues: string | null
  next_steps: string | null
  photo_ids: string[]
  created_by: string | null
  created_at: string
}

const fmtDay = (iso: string) =>
  new Date(`${iso}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })

/** Field tab: installers drop photos and hours here; PMs turn them into client reports. */
export default function Field() {
  const { id } = useParams<{ id: string }>()
  const { session, canSchedule, isAdmin, isShop } = useAuth()
  const phone = usePhone()
  // The shop's phone only needs the photos; hours are logged on their own page.
  const photosOnly = phone && isShop
  const [bid, setBid] = useState<JobBasics | null>(null)
  const [photos, setPhotos] = useState<FieldPhoto[]>([])
  const [photoUrls, setPhotoUrls] = useState<Map<string, string>>(new Map())
  const [times, setTimes] = useState<TimeEntry[]>([])
  const [reports, setReports] = useState<FieldReport[]>([])
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [editing, setEditing] = useState<FieldReport | 'new' | null>(null)
  const [removingPhoto, setRemovingPhoto] = useState<FieldPhoto | null>(null)
  const [removingReport, setRemovingReport] = useState<FieldReport | null>(null)
  const [removingTime, setRemovingTime] = useState<TimeEntry | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [problem, setProblem] = useState<{ title: string; detail: string } | null>(null)

  async function load() {
    await savesSettled()
    const [bidRes, phRes, tRes, rRes] = await Promise.all([
      supabase!.from(priceFree('bids')).select(JOB_BASICS).eq('id', id!).single(),
      supabase!.from('field_photos').select('*').eq('bid_id', id!).order('created_at', { ascending: false }),
      supabase!.from('time_entries').select('*').eq('bid_id', id!).order('work_date', { ascending: false }),
      supabase!.from('field_reports').select('*').eq('bid_id', id!).order('report_date', { ascending: false }),
    ])
    const failed = [bidRes, phRes, tRes, rRes].find((r) => r.error)
    if (failed?.error) return setError(failed.error.message)
    setError(null)
    setBid(bidRes.data as unknown as JobBasics)
    const ph = (phRes.data ?? []) as FieldPhoto[]
    setPhotos(ph)
    setTimes((tRes.data ?? []) as TimeEntry[])
    setReports((rRes.data ?? []) as FieldReport[])
    if (ph.length > 0) {
      const { data } = await supabase!.storage.from('field').createSignedUrls(ph.map((p) => p.file_path), 3600)
      if (data) {
        setPhotoUrls(new Map(data.flatMap((d, i) => (d.signedUrl ? [[ph[i].id, d.signedUrl] as [string, string]] : []))))
      }
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  async function uploadPhotos(files: File[]) {
    if (files.length === 0) return
    setUploading(true)
    const missing = await uploadStoredFiles('field', 'field_photos', id!, files, { bid_id: id, uploaded_by: session?.user.email ?? null })
    if (missing) setProblem({ title: 'Some photos did not upload.', detail: missing })
    setUploading(false)
    void load()
  }

  /** Delete something, or say why it is still there. */
  async function remove(what: string, run: () => Promise<void>) {
    try {
      await run()
    } catch (e) {
      setProblem({ title: `The ${what} was not deleted.`, detail: e instanceof Error ? e.message : String(e) })
    }
    void load()
  }

  function removePhoto(p: FieldPhoto) {
    setRemovingPhoto(null)
    void remove('photo', () => deleteStoredFile('field', 'field_photos', p))
  }

  function removeReport(r: FieldReport) {
    setRemovingReport(null)
    void remove('report', () => checkedWrite(supabase!.from('field_reports').delete().eq('id', r.id).select('id').single()))
  }

  function removeTime(t: TimeEntry) {
    setRemovingTime(null)
    void remove('time', () => checkedWrite(supabase!.from('time_entries').delete().eq('id', t.id).select('id').single()))
  }

  if (error) return <LoadError error={error} retry={() => void load()} />
  if (!bid) return <Loading />

  const totalHours = times.reduce((s, t) => s + Number(t.hours), 0)

  return (
    <div className="zaid-page zaid-field max-w-4xl space-y-6">
      <h1 className="print-title text-xl font-semibold tracking-tight">
        <span className="mr-2 code-text text-sm text-slate-500">{bid.job_number}</span>
        {bid.name} — field
      </h1>
      {problem && <ActionError {...problem} onDismiss={() => setProblem(null)} />}

      <div
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
        onDrop={(e) => {
          e.preventDefault()
          setDragging(false)
          void uploadPhotos([...e.dataTransfer.files].filter((f) => f.type.startsWith('image/')))
        }}
      >
        <Panel title="Job photos" note={photos.length || undefined} className={dragging ? 'is-dropping' : ''} action={<div className="panel-buttons">
          <TakePhotoButton onPhoto={file => void uploadPhotos([file])} onError={detail => setProblem({ title: 'The photo was not taken.', detail })} disabled={uploading} className="index-secondary" />
          <label className="index-primary file-button" aria-disabled={uploading}>{uploading ? 'Uploading…' : '+ Add photos'}
            <input type="file" accept="image/*" multiple className="file-upload-input" disabled={uploading} onChange={(e) => {
              if (e.target.files?.length) void uploadPhotos([...e.target.files])
              e.target.value = ''
            }} />
          </label>
        </div>}>
          {photos.length === 0 ? <p className="panel-text">{phone ? 'No photos yet.' : 'No photos yet. Drop pictures anywhere on this card, or installers can add them from their phones.'}</p> : <div className="field-photos">
            {photos.map((p) => <figure key={p.id}>
              {photoUrls.get(p.id) && <a href={photoUrls.get(p.id)} target="_blank" rel="noreferrer"><img src={photoUrls.get(p.id)} alt={p.note ?? ''} /></a>}
              <figcaption>
                <PhotoCaption photo={p} />
                <span>{fmtDay(toDay(new Date(p.created_at)))}{p.uploaded_by && `, ${p.uploaded_by.split('@')[0]}`}</span>
                <button type="button" onClick={() => setRemovingPhoto(p)} title="Delete photo" aria-label="Delete photo" className="panel-remove">×</button>
              </figcaption>
            </figure>)}
          </div>}
        </Panel>
      </div>

      {!photosOnly && <div className="split is-even">
        <Panel title="Time on this job" note={times.length > 0 ? `${totalHours.toFixed(1)} hrs` : undefined}>
          {times.length === 0 ? <p className="panel-text">No hours yet. Hours logged for this job on the <Link to="/time" className="underline">Time page</Link> show up here.</p> : <div className="panel-rows">
            {times.map(t => <div key={t.id} className="panel-row">
              <div className="is-main"><strong>{t.worker}</strong>
                <small>{fmtDay(t.work_date)}, {timeCategoryLabel(t.kind).toLowerCase()}{t.night ? ' (night)' : ''}{t.note && `. ${t.note}`}</small></div>
              <span className="tabular-nums">{Number(t.hours).toFixed(1)} hrs</span>
              {isAdmin && <button type="button" onClick={() => setRemovingTime(t)} title="Delete" aria-label={`Delete ${t.worker}'s time on ${fmtDay(t.work_date)}`} className="panel-remove">×</button>}
            </div>)}
          </div>}
        </Panel>

        {/* Reports are paperwork, so not on a phone */}
        {!phone && <Panel title="Client reports" note={reports.length || undefined} action={canSchedule && <button type="button" onClick={() => setEditing('new')} className="index-secondary">+ New report</button>}>
          {reports.length === 0 ? <p className="panel-text">{canSchedule ? 'No reports yet. Write up the visit, pick photos, and the app makes a report you can print.' : 'No reports yet.'}</p> : <div className="panel-rows">
            {reports.map(r => <div key={r.id} className="panel-row">
              <div className="is-main"><Link to={`/bids/${bid.id}/field/report/${r.id}`} className="records-quiet file-name">{fmtDay(r.report_date)}</Link>
                <small>{r.work_performed || 'Nothing written yet'}</small><small>{r.photo_ids.length} photo{r.photo_ids.length === 1 ? '' : 's'}</small></div>
              {canSchedule && <>
                <button type="button" className="records-pen" title="Edit" aria-label={`Edit the ${fmtDay(r.report_date)} report`} onClick={() => setEditing(r)}><UiIcon name="pen" /></button>
                <button type="button" className="panel-remove" title="Remove" aria-label={`Remove the ${fmtDay(r.report_date)} report`} onClick={() => setRemovingReport(r)}>×</button>
              </>}
            </div>)}
          </div>}
        </Panel>}
      </div>}

      {editing && (
        <ReportForm
          bidId={bid.id}
          report={editing === 'new' ? null : editing}
          photos={photos}
          photoUrls={photoUrls}
          author={session?.user.email ?? null}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null)
            void load()
          }}
        />
      )}
      {removingPhoto && (
        <ConfirmDialog
          title="Delete photo"
          message="Delete this photo? Reports that used it will lose it too."
          onConfirm={() => removePhoto(removingPhoto)}
          onCancel={() => setRemovingPhoto(null)}
        />
      )}
      {removingTime && (
        <ConfirmDialog
          title="Delete time"
          message={`Delete ${removingTime.worker}'s ${Number(removingTime.hours).toFixed(1)} hours on ${fmtDay(removingTime.work_date)}? They come off this job's cost too.`}
          onConfirm={() => removeTime(removingTime)}
          onCancel={() => setRemovingTime(null)}
        />
      )}
      {removingReport && (
        <ConfirmDialog
          title="Remove report"
          message={`Remove the ${fmtDay(removingReport.report_date)} report?`}
          confirmLabel="Remove"
          onConfirm={() => removeReport(removingReport)}
          onCancel={() => setRemovingReport(null)}
        />
      )}
    </div>
  )
}

function PhotoCaption({ photo }: { photo: FieldPhoto }) {
  const { saver } = useAutosave(`photo:${photo.id}`, {
    label: 'Photo caption',
    delay: 800,
    write: fields => checkedWrite(supabase!.from('field_photos').update(fields).eq('id', photo.id).select('id').single()),
    onDiscard: () => setNote(photo.note ?? ''),
  })
  const [note, setNote] = useState(() => String(saver.drafts().note ?? photo.note ?? ''))
  return <input
    aria-label="Photo caption"
    value={note}
    placeholder="caption…"
    onChange={(e) => { setNote(e.target.value); saver.edit({ note: e.target.value.trim() || null }) }}
    onBlur={() => saver.leave()}
    className="w-full rounded border border-transparent px-1 py-0.5 text-xs focus:border-slate-800"
  />
}

function ReportForm({
  bidId, report, photos, photoUrls, author, onClose, onSaved,
}: {
  bidId: string
  report: FieldReport | null
  photos: FieldPhoto[]
  photoUrls: Map<string, string>
  author: string | null
  onClose: () => void
  onSaved: () => void
}) {
  const [date, setDate] = useState(() => report?.report_date ?? toDay(new Date()))
  const [crew, setCrew] = useState(report?.crew ?? '')
  const [work, setWork] = useState(report?.work_performed ?? '')
  const [issues, setIssues] = useState(report?.issues ?? '')
  const [nextSteps, setNextSteps] = useState(report?.next_steps ?? '')
  const [picked, setPicked] = useState<string[]>(report?.photo_ids ?? [])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const fields = {
      report_date: date,
      crew: crew.trim() || null,
      work_performed: work.trim(),
      issues: issues.trim() || null,
      next_steps: nextSteps.trim() || null,
      photo_ids: picked,
    }
    const { error } = report
      ? await supabase!.from('field_reports').update(fields).eq('id', report.id)
      : await supabase!.from('field_reports').insert({ ...fields, bid_id: bidId, created_by: author })
    if (error) {
      setError(error.message)
      setBusy(false)
    } else onSaved()
  }

  return (
    <Modal title={report ? 'Edit report' : 'New client report'} onClose={onClose} className="field-report-modal">
        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Report date</span>
              <input type="date" value={date} onChange={(e) => setDate(e.target.value)} required className="input" />
            </label>
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Crew on site</span>
              <input value={crew} onChange={(e) => setCrew(e.target.value)} placeholder="Mike, Danny" className="input" />
            </label>
          </div>
          <label className="block">
            <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Work performed</span>
            <textarea rows={4} value={work} onChange={(e) => setWork(e.target.value)} required
              placeholder="Set base cabinets in break room, hung uppers on north wall…" className="input" />
          </label>
          <label className="block">
            <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Issues / delays (optional)</span>
            <textarea rows={2} value={issues} onChange={(e) => setIssues(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Next steps (optional)</span>
            <textarea rows={2} value={nextSteps} onChange={(e) => setNextSteps(e.target.value)} className="input" />
          </label>
          <div>
            <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">
              Photos to include — tap to pick ({picked.length} picked)
            </span>
            {photos.length === 0 ? (
              <p className="mt-1 text-sm text-slate-400">No job photos yet.</p>
            ) : (
              <div className="mt-1 grid grid-cols-3 gap-2 sm:grid-cols-4">
                {photos.map((p) => {
                  const on = picked.includes(p.id)
                  return (
                    <button
                      type="button"
                      key={p.id}
                      onClick={() => setPicked((prev) => (on ? prev.filter((x) => x !== p.id) : [...prev, p.id]))}
                      className={`relative overflow-hidden rounded-md border-2 ${on ? 'border-emerald-600' : 'border-slate-200 opacity-70 hover:opacity-100'}`}
                    >
                      {photoUrls.get(p.id) && (
                        <img src={photoUrls.get(p.id)} alt="" className="aspect-square w-full object-cover" />
                      )}
                      {on && (
                        <span className="absolute right-1 top-1 rounded-full bg-emerald-600 px-1.5 text-xs font-bold text-white">✓</span>
                      )}
                    </button>
                  )
                })}
              </div>
            )}
          </div>
          {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">
              {busy ? 'Saving…' : 'Save report'}
            </button>
          </div>
        </form>
    </Modal>
  )
}
