import { useEffect, useMemo, useRef, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import ActionError from '../components/ActionError'
import ConfirmDialog from '../components/ConfirmDialog'
import Loading from '../components/Loading'
import Modal from '../components/Modal'
import PlanDownloadButton from '../components/PlanDownloadButton'
import PlanSheetList from '../components/PlanSheetList'
import PlanViewer, { type PlanMark, type PlanViewerHandle } from '../components/PlanViewer'
import UiIcon from '../components/UiIcon'
import { useAuth } from '../lib/auth'
import { usePhone } from '../lib/phone'
import { SheetThumbs, usePlanFile, usePlanIndex } from '../lib/planFile'
import { scaleFromLine, usePlanMarks } from '../lib/planMarks'
import { distance, feetPerUnit, fmtFeetInches, SHEET_SCALES, type Line, type Pt, type Turn } from '../lib/planView'
import { supabase } from '../lib/supabase'
import '../plan-room.css'
import { priceFree } from '../lib/priceFree'

interface Plan { id: string; file_path: string }
type Tool = 'move' | 'scale' | 'measure'
const PRECISION = [[1, '1"'], [2, '1/2"'], [4, '1/4"'], [8, '1/8"'], [16, '1/16"']] as const
const fileName = (p: Plan) => p.file_path.split('/').pop()?.replace(/^\d+_/, '') ?? p.file_path

/** Plan viewer: every sheet of a bid's plans, with search, measuring and saved scales. */
export default function PlanRoom() {
  const { id } = useParams<{ id: string }>()
  const [params, setParams] = useSearchParams()
  const { canSchedule } = useAuth()
  const phone = usePhone()
  const [bidName, setBidName] = useState<string | null>(null)
  const [plans, setPlans] = useState<Plan[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let stale = false
    void Promise.all([
      supabase!.from(priceFree('bids')).select('name').eq('id', id!).single(),
      supabase!.from('plans').select('id, file_path').eq('bid_id', id!).eq('kind', 'plan').order('created_at'),
    ]).then(([bid, files]) => {
      if (stale) return
      const failed = bid.error ?? files.error
      if (failed) return setError(failed.message)
      setBidName(bid.data!.name)
      setPlans((files.data ?? []) as Plan[])
    })
    return () => { stale = true }
  }, [id])

  const plan = plans?.find(p => p.id === params.get('file')) ?? plans?.[0] ?? null
  const file = usePlanFile(plan, attempt)
  const source = file.status === 'ready' ? file.source : null
  const pages = source?.pages ?? 1
  // The sheet is also in the address, so a link or a refresh opens the same one. It is kept here
  // because the address catches up a moment late, and quick key presses would be lost.
  const [turnedTo, setTurnedTo] = useState<{ plan: string; page: number } | null>(null)
  const inRange = (number: number) => Math.min(pages, Math.max(1, Math.floor(number) || 1))
  const page = inRange(turnedTo && turnedTo.plan === plan?.id ? turnedTo.page : Number(params.get('sheet')))
  const goTo = (number: number) => { if (plan) setTurnedTo({ plan: plan.id, page: inRange(number) }) }
  const step = (by: number) => {
    if (plan) setTurnedTo(now => ({ plan: plan.id, page: inRange((now?.plan === plan.id ? now.page : page) + by) }))
  }
  useEffect(() => {
    // Replaced, not added, so Back still leaves the room.
    if (turnedTo && turnedTo.plan === plan?.id) setParams({ file: turnedTo.plan, sheet: String(turnedTo.page) }, { replace: true })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [turnedTo, plan?.id])

  const [listOpen, setListOpen] = useState(!phone)
  const [query, setQuery] = useState('')
  const index = usePlanIndex(source, listOpen)
  const showing = useRef(page)
  useEffect(() => { showing.current = page })
  const [thumbs, setThumbs] = useState<SheetThumbs | null>(null)
  const doc = source?.kind === 'pdf' ? source.doc : null
  useEffect(() => {
    if (!doc) return
    const made = new SheetThumbs(doc, () => showing.current)
    setThumbs(made)
    return () => { made.close(); setThumbs(null) }
  }, [doc])

  const viewer = useRef<PlanViewerHandle>(null)
  const [zoom, setZoom] = useState({ percent: 100, fit: true })
  const [turns, setTurns] = useState<Record<string, Turn>>({})
  const sheetKey = `${plan?.id}:${page}`
  const turn = turns[sheetKey] ?? 0

  // ----- scale and measuring -----
  const [tool, setTool] = useState<Tool>('move')
  const [start, setStart] = useState<Pt | null>(null)
  const [selected, setSelected] = useState<string | null>(null)
  const [scaling, setScaling] = useState(false)
  const [drawn, setDrawn] = useState<Line | null>(null)
  const [clearing, setClearing] = useState(false)
  const [denom, setDenom] = useState(16)
  const saved = usePlanMarks(plan?.id ?? null, canSchedule, setProblem)
  const scale = saved.scales.get(page) ?? null
  const measured = saved.measurements.filter(m => m.page === page)

  // A half-drawn line belongs to the sheet it was started on.
  useEffect(() => { setStart(null); setDrawn(null); setSelected(null); setScaling(false) }, [sheetKey])
  useEffect(() => { setTool('move'); setQuery(''); setProblem(null) }, [plan?.id])

  const lengthOf = (l: Line) => tool === 'scale' ? '' : scale ? fmtFeetInches(distance(l.a, l.b) * scale.ftPerPt, denom) : 'No scale yet'
  const marks: PlanMark[] = [
    ...scale?.line ? [{ id: 'scale', kind: 'scale' as const, label: `Scale ${scale.label ?? ''}`, ...scale.line }] : [],
    ...measured.map(m => ({ id: m.id, kind: 'measure' as const, a: m.a, b: m.b, label: scale ? fmtFeetInches(distance(m.a, m.b) * scale.ftPerPt, denom) : 'No scale yet' })),
    ...drawn ? [{ id: 'draft', kind: 'draft' as const, label: '', ...drawn }] : [],
  ]

  function stop() {
    setTool('move')
    setStart(null)
    setDrawn(null)
    setSelected(null)
  }
  function toggleMeasure() {
    if (tool === 'measure') return stop()
    stop()
    // A length means nothing until the sheet has a scale, so ask for that first.
    if (scale) setTool('measure')
    else setScaling(true)
  }
  function point(at: Pt) {
    if (!start) return setStart(at)
    setStart(null)
    if (distance(start, at) < 0.5) return
    if (tool === 'scale') setDrawn({ a: start, b: at })
    else void saved.measure(page, { a: start, b: at })
  }
  function remove(mark: string) {
    setSelected(null)
    if (mark === 'scale') void saved.removeScale(page)
    else void saved.removeMeasurements(measured.filter(m => m.id === mark))
  }
  function closeList(number?: number) {
    if (phone) setListOpen(false)
    if (number) goTo(number)
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || (e.target as Element).closest?.('input, select, textarea, dialog')) return
      const keys: Record<string, () => void> = {
        Escape: stop,
        ArrowRight: () => step(1), PageDown: () => step(1),
        ArrowLeft: () => step(-1), PageUp: () => step(-1),
        '+': () => viewer.current?.zoomBy(1.4), '=': () => viewer.current?.zoomBy(1.4), '-': () => viewer.current?.zoomBy(1 / 1.4),
        0: () => viewer.current?.fit(),
      }
      if (e.shiftKey && e.key.startsWith('Arrow') || !keys[e.key]) return
      e.preventDefault()
      keys[e.key]()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Ctrl and the wheel over the toolbar would zoom the whole app by accident.
  const room = useRef<HTMLDivElement>(null)
  const ready = !!plans
  useEffect(() => {
    const element = room.current
    const onWheel = (e: WheelEvent) => { if (e.ctrlKey) e.preventDefault() }
    element?.addEventListener('wheel', onWheel, { passive: false })
    return () => element?.removeEventListener('wheel', onWheel)
  }, [ready])

  const sheetName = index.names.get(page)
  const label = useMemo(() => `Sheet ${page} of ${pages}${sheetName ? `, ${sheetName}` : ''}. Drag to move, scroll to zoom.`, [page, pages, sheetName])

  if (error) return <p role="alert" className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">The plan room could not be opened. Refresh to try again. ({error})</p>
  if (!plans) return <Loading label="Opening the plan room" />

  const pager = pages > 1 && <div className="pdf-group" role="group" aria-label="Sheets">
    <button type="button" className="pdf-tool" aria-label="Previous sheet" disabled={page <= 1} onClick={() => step(-1)}><UiIcon name="left" /></button>
    <PageBox page={page} pages={pages} onGo={goTo} />
    <button type="button" className="pdf-tool" aria-label="Next sheet" disabled={page >= pages} onClick={() => step(1)}><UiIcon name="right" /></button>
  </div>
  const rotate = <button type="button" className="pdf-tool" aria-label="Turn the sheet" title="Turn the sheet" onClick={() => setTurns({ ...turns, [sheetKey]: (turn + 1) % 4 as Turn })}>
    <UiIcon name="rotate" />{phone && <span>Turn</span>}
  </button>
  const measuring = <>
    <button type="button" className="pdf-tool" aria-pressed={tool === 'scale'} onClick={() => { stop(); setScaling(true) }}>
      <UiIcon name="scale" /><span>{scale ? 'Scale set' : 'Set scale'}</span>
    </button>
    <button type="button" className="pdf-tool" aria-pressed={tool === 'measure'} onClick={toggleMeasure}><UiIcon name="ruler" /><span>Measure</span></button>
  </>
  const listButton = <button type="button" className="pdf-tool" aria-expanded={listOpen} onClick={() => setListOpen(!listOpen)}><UiIcon name="sheets" /><span>Sheets</span></button>

  return (
    <div ref={room} className="zaid-page zaid-planroom plan-room">
      <header className="pdf-bar">
        <Link to={`/bids/${id}/plans`} className="pdf-tool" aria-label="Back to Plans"><UiIcon name="left" />{!phone && <span className="pdf-spare">Plans</span>}</Link>
        <h1 className="truncate">{phone && sheetName ? sheetName : bidName}</h1>
        {source && <>
          {!phone && listButton}
          {pager}
          {!phone && <>
            <div className="pdf-group" role="group" aria-label="Zoom">
              <button type="button" className="pdf-tool" aria-label="Zoom out" disabled={zoom.fit} onClick={() => viewer.current?.zoomBy(1 / 1.4)}><UiIcon name="minus" /></button>
              <span className="pdf-percent">{zoom.percent}%</span>
              <button type="button" className="pdf-tool" aria-label="Zoom in" onClick={() => viewer.current?.zoomBy(1.4)}><UiIcon name="plus" /></button>
              <button type="button" className="pdf-tool" aria-label="Show the whole sheet" title="Show the whole sheet" disabled={zoom.fit} onClick={() => viewer.current?.fit()}><UiIcon name="fit" /><span className="pdf-spare">Whole sheet</span></button>
            </div>
            {rotate}
            <div className="pdf-group" role="group" aria-label="Measuring">{measuring}</div>
          </>}
        </>}
        {!phone && plan && <PlanDownloadButton key={plan.id} filePath={plan.file_path} />}
      </header>

      {problem && <ActionError title="The plan room had a problem." detail={problem} onDismiss={() => setProblem(null)} />}

      <div className="pdf-body">
        {listOpen && plans.length > 0 && <aside className="pdf-side" aria-label="Sheets">
          <div className="pdf-files">
            {plans.length > 1 && <label><span>{plans.length} files</span>
              <select className="input" value={plan!.id} onChange={e => setParams({ file: e.target.value }, { replace: true })}>
                {plans.map(p => <option key={p.id} value={p.id}>{fileName(p)}</option>)}
              </select>
            </label>}
            {phone && <div><PlanDownloadButton key={plan!.id} filePath={plan!.file_path} /><button type="button" className="index-secondary" onClick={() => closeList()}>Close</button></div>}
          </div>
          {source && <PlanSheetList key={source.id} source={source} index={index} thumbs={thumbs} page={page} query={query} onQuery={setQuery} onPick={closeList} />}
        </aside>}

        <div className="pdf-stage">
          {!plan ? <div className="pdf-message"><h2>No plans yet</h2><p>Add drawings on the Plans page and they open here.</p><Link className="index-secondary" to={`/bids/${id}/plans`}>Go to Plans</Link></div>
            : file.status === 'failed' ? <div className="pdf-message" role="alert"><h2>This file did not open</h2><p>{file.reason}</p>
              <button type="button" className="index-secondary" onClick={() => setAttempt(attempt + 1)}>Try again</button></div>
              : !source ? <div className="pdf-message" role="status"><p>Opening {fileName(plan)}{file.status === 'opening' && file.percent > 0 ? `, ${file.percent}%` : ''}</p></div>
                : <PlanViewer key={source.id} ref={viewer} source={source} page={page} turn={turn} preview={thumbs?.get(page)} query={query.trim().replace(/\s+/g, ' ')}
                  placing={tool !== 'move' && !drawn} start={start} marks={marks} lengthOf={lengthOf} selected={selected} label={label}
                  onSelect={setSelected} onDelete={remove} onPoint={point} onZoom={setZoom} onProblem={reason => setProblem(`This sheet did not draw. (${reason})`)} />}
          {source && tool !== 'move' && <div className="pdf-hint" role="status">
            <span>{tool === 'scale' ? start ? 'Now the other end of that length' : `${phone ? 'Tap' : 'Click'} one end of a length you know`
              : start ? 'Now the other end' : `${phone ? 'Tap' : 'Click'} where to measure from`}{!phone && start ? '. Hold Shift for a straight line' : ''}</span>
            {tool === 'measure' && <label><span className="sr-only">Round to the nearest</span>
              <select value={denom} onChange={e => setDenom(Number(e.target.value))}>{PRECISION.map(([n, text]) => <option key={n} value={n}>Nearest {text}</option>)}</select></label>}
            {tool === 'measure' && measured.length > 0 && !start && <button type="button" onClick={() => setClearing(true)}>Clear all</button>}
            <button type="button" onClick={stop}>Done</button>
          </div>}
        </div>
      </div>

      {phone && source && <div className="pdf-phone-tools">{listButton}{rotate}{measuring}</div>}

      {scaling && <Modal title="Set this sheet's scale" onClose={() => setScaling(false)} className="pdf-scale"
        description={scale ? `This sheet is set to ${scale.label ?? 'a saved scale'}. Setting it again changes every measurement on it.` : `Lengths can be measured once the sheet has a scale.${canSchedule ? ' It is saved for everyone.' : ''}`}>
        <div className="pdf-scale-body">
          <button type="button" data-modal-autofocus className="index-primary" onClick={() => { setScaling(false); setTool('scale') }}>Mark a length I know</button>
          <p>Most reliable. Pick the two ends of any dimension on the sheet, then type its length.</p>
          {source?.kind === 'pdf' && <>
            <h3>Or use the scale printed on the sheet</h3>
            <div className="pdf-scale-list">
              {SHEET_SCALES.map(s => <button key={s.label} type="button" className="index-secondary" onClick={() => {
                void saved.setScale(page, { ftPerPt: feetPerUnit(s.inches), line: null, label: s.label })
                setScaling(false)
                setTool('measure')
              }}>{s.label}</button>)}
            </div>
            <p>Only right if the PDF is full size. Half-size sets measure wrong, so check one dimension first.</p>
          </>}
          {scale && <button type="button" className="modal-quiet modal-quiet-danger" onClick={() => { setScaling(false); void saved.removeScale(page) }}>Remove this sheet's scale</button>}
        </div>
      </Modal>}
      {drawn && <LengthDialog kept={canSchedule} onCancel={() => setDrawn(null)} onSave={feet => {
        void saved.setScale(page, scaleFromLine(drawn, feet))
        setDrawn(null)
        setTool('measure')
      }} />}
      {clearing && <ConfirmDialog title="Clear this sheet's measurements" onCancel={() => setClearing(false)}
        message={`Delete ${measured.length === 1 ? 'the measurement' : `all ${measured.length} measurements`} on this sheet? ${canSchedule ? 'They go for everyone. ' : ''}The scale stays.`}
        onConfirm={() => { setClearing(false); void saved.removeMeasurements(measured) }} />}
    </div>
  )
}

function PageBox({ page, pages, onGo }: { page: number; pages: number; onGo: (page: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null)
  const go = () => {
    const number = Number(typed)
    if (typed && Number.isInteger(number)) onGo(Math.min(pages, Math.max(1, number)))
    setTyped(null)
  }
  return <label className="pdf-page"><span className="sr-only">Go to sheet</span>
    <input inputMode="numeric" value={typed ?? page} onFocus={e => { setTyped(String(page)); e.target.select() }} onChange={e => setTyped(e.target.value.replace(/\D/g, ''))}
      onBlur={go} onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur() }} />
    <span>of {pages}</span>
  </label>
}

function LengthDialog({ kept, onSave, onCancel }: { kept: boolean; onSave: (feet: number) => void; onCancel: () => void }) {
  const [feet, setFeet] = useState('')
  const [inches, setInches] = useState('')
  const [wrong, setWrong] = useState(false)
  return <Modal title="How long is that line?" onClose={onCancel} className="pdf-scale">
    <form noValidate className="pdf-scale-body" onSubmit={e => {
      e.preventDefault()
      const total = Number(feet || 0) + Number(inches || 0) / 12
      if (total > 0 && Number.isFinite(total)) onSave(total)
      else setWrong(true)
    }}>
      <div className="pdf-length">
        <label><span>Feet</span><input data-modal-autofocus className="input" type="number" inputMode="numeric" min="0" step="any" value={feet} onChange={e => setFeet(e.target.value)} aria-invalid={wrong} /></label>
        <label><span>Inches</span><input className="input" type="number" inputMode="decimal" min="0" step="any" value={inches} onChange={e => setInches(e.target.value)} aria-invalid={wrong} /></label>
      </div>
      {wrong && <p role="alert" className="text-red-600">Enter the length in feet, inches or both.</p>}
      {kept && <p>Saved for this sheet, so everyone can measure it from now on.</p>}
      <div className="app-modal-actions"><button type="button" className="index-secondary" onClick={onCancel}>Cancel</button><button type="submit" className="index-primary">Set scale</button></div>
    </form>
  </Modal>
}
