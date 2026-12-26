import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type Ref } from 'react'
import type { PDFPageProxy } from '../lib/pdf'
import { readSheetText, type PlacedText, type PlanSource } from '../lib/planFile'
import {
  clampView, distance, distanceToLine, findPieces, fitView, FULL_SIZE, isFit, isMouseWheel, straighten, toScreen, toSheet, turned, wheelZoom, zoomAt,
  type Line, type Pt, type Size, type Turn, type View,
} from '../lib/planView'
import UiIcon from './UiIcon'

export interface PlanViewerHandle { zoomBy: (factor: number) => void; fit: () => void }
export interface PlanMark extends Line { id: string; kind: 'measure' | 'scale' | 'draft'; label: string }
interface Sheet { source: PlanSource; number: number; size: Size; page: PDFPageProxy | null }
/** A drawn picture of part of a sheet, at the zoom it was drawn for. */
interface Layer { sheet: Sheet; turn: Turn; canvas: HTMLCanvasElement; density: number; zoom: number; x: number; y: number }

const HANDHELD = typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches
// Safari refuses a canvas over about 16 million pixels and shows it blank.
const MOST_PIXELS = HANDHELD ? 6_000_000 : 15_000_000
const REMEMBERED = HANDHELD ? 3 : 6

let ruler: CanvasRenderingContext2D | null = null
/** How far along a word some of its letters reach. Letters differ in width, so counting them lands off the word. */
function shareOfWidth(text: string, share: number) {
  ruler ??= document.createElement('canvas').getContext('2d')
  if (!ruler || share <= 0 || share >= 1) return share
  ruler.font = '100px Arial, sans-serif'
  return ruler.measureText(text.slice(0, Math.round(share * text.length))).width / ruler.measureText(text).width
}

/** Draws one rectangle of a sheet. x, y, width and height are screen pixels at that zoom. */
function draw(sheet: Sheet, turn: Turn, zoom: number, area: { x: number; y: number; width: number; height: number }) {
  const density = Math.min(window.devicePixelRatio || 1, Math.sqrt(MOST_PIXELS / (area.width * area.height)))
  const page = sheet.page!
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(area.width * density))
  canvas.height = Math.max(1, Math.round(area.height * density))
  canvas.style.width = `${canvas.width / density}px`
  canvas.style.height = `${canvas.height / density}px`
  const task = page.render({
    canvas,
    viewport: page.getViewport({ scale: zoom * density, rotation: (page.rotate + turn * 90) % 360, offsetX: -area.x * density, offsetY: -area.y * density }),
  })
  const layer: Layer = { sheet, turn, canvas, density, zoom, x: area.x, y: area.y }
  return { cancel: () => task.cancel(), done: task.promise.then(() => layer) }
}
const cancelled = (error: unknown) => error instanceof Error && error.name === 'RenderingCancelledException'

function LayerView({ layer, view, name }: { layer: Layer; view: View; name: string }) {
  const host = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => { host.current!.replaceChildren(layer.canvas) }, [layer.canvas])
  const ratio = view.zoom / layer.zoom
  const snap = (n: number) => Math.round(n * layer.density) / layer.density
  const still = Math.abs(ratio - 1) < 1e-6
  const x = view.x + layer.x * ratio, y = view.y + layer.y * ratio
  return <div ref={host} className="pdf-layer" data-layer={name}
    style={{ transform: still ? `translate(${snap(x)}px, ${snap(y)}px)` : `translate(${x}px, ${y}px) scale(${ratio})` }} />
}

/** One sheet: drag to move, wheel or pinch to zoom, click to place points. The whole sheet is
 * drawn once to fit, then the part being looked at is drawn again at full sharpness. */
export default function PlanViewer({ ref, source, page, turn, preview, query, placing, start, marks, lengthOf, selected, label, onSelect, onDelete, onPoint, onZoom, onProblem }: {
  ref: Ref<PlanViewerHandle>
  source: PlanSource
  page: number
  turn: Turn
  /** A small picture to show while the sheet is drawn. */
  preview?: string
  query: string
  /** Clicks place points instead of picking marks. */
  placing: boolean
  /** The first point, when one is placed. */
  start: Pt | null
  marks: PlanMark[]
  lengthOf: (line: Line) => string
  selected: string | null
  label: string
  onSelect: (id: string | null) => void
  onDelete: (id: string) => void
  onPoint: (at: Pt) => void
  onZoom: (state: { percent: number; fit: boolean }) => void
  onProblem: (reason: string) => void
}) {
  const box = useRef<HTMLDivElement>(null)
  const [room, setRoom] = useState<Size | null>(null)
  const [sheet, setSheet] = useState<Sheet | null>(null)
  const [view, setView] = useState<View | null>(null)
  const [base, setBase] = useState<Layer | null>(null)
  const [detail, setDetail] = useState<Layer | null>(null)
  const [text, setText] = useState<{ sheet: Sheet; pieces: PlacedText[] } | null>(null)
  const [cursor, setCursor] = useState<Pt | null>(null)
  const [dragging, setDragging] = useState(false)

  const size = useMemo(() => sheet && turned(sheet.size, turn), [sheet, turn])
  // Gestures arrive faster than React draws, so they build on the newest view and not the one on screen.
  const latest = useRef<{ view: View | null; size: Size | null; room: Size | null }>({ view: null, size: null, room: null })
  const moving = useRef(0)
  const problem = useRef(onProblem)
  useEffect(() => { problem.current = onProblem })

  const show = useCallback((change: (v: View, size: Size, room: Size) => View) => {
    const now = latest.current
    if (!now.view || !now.size || !now.room) return
    now.view = change(now.view, now.size, now.room)
    setView(now.view)
  }, [])
  const glide = useCallback((change: (v: View, size: Size, room: Size) => View) => {
    cancelAnimationFrame(moving.current)
    const { view: from, size, room } = latest.current
    if (!from || !size || !room) return
    const to = change(from, size, room)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return show(() => to)
    const began = performance.now()
    const step = (time: number) => {
      const t = Math.min(1, Math.max(0, (time - began) / 200)), ease = 1 - (1 - t) ** 3
      const mix = (a: number, b: number) => t === 1 ? b : a + (b - a) * ease
      show(() => ({ zoom: mix(from.zoom, to.zoom), x: mix(from.x, to.x), y: mix(from.y, to.y) }))
      if (t < 1) moving.current = requestAnimationFrame(step)
    }
    moving.current = requestAnimationFrame(step)
  }, [show])
  useEffect(() => () => cancelAnimationFrame(moving.current), [])

  useImperativeHandle(ref, () => ({
    zoomBy: factor => glide((v, s, r) => zoomAt(v, { x: r.width / 2, y: r.height / 2 }, factor, s, r)),
    fit: () => glide((_, s, r) => fitView(s, r)),
  }), [glide])

  useLayoutEffect(() => {
    const element = box.current!
    const measure = () => { if (element.clientWidth && element.clientHeight) setRoom({ width: element.clientWidth, height: element.clientHeight }) }
    measure()
    const watch = new ResizeObserver(measure)
    watch.observe(element)
    return () => watch.disconnect()
  }, [])

  // open the sheet
  useEffect(() => {
    let stale = false
    if (source.kind === 'image') setSheet({ source, number: 1, size: source.size, page: null })
    else source.doc.getPage(page).then(proxy => {
      const { width, height } = proxy.getViewport({ scale: 1 })
      if (!stale) setSheet({ source, number: page, size: { width, height }, page: proxy })
    }, error => { if (!stale) problem.current(String(error)) })
    return () => { stale = true }
  }, [source, page])

  // A new or turned sheet starts whole. A resized window keeps the zoom, unless the whole sheet was showing.
  useLayoutEffect(() => {
    if (!size || !room) return
    const now = latest.current
    const whole = now.size !== size || !now.view || !now.room || isFit(now.view, size, now.room)
    cancelAnimationFrame(moving.current)
    latest.current = { size, room, view: whole ? fitView(size, room) : clampView(now.view!, size, room) }
    setView(latest.current.view)
  }, [size, room])

  // draw the whole sheet, sized to fit
  const drawn = useRef<Layer[]>([])
  const baseZoom = size && room ? fitView(size, room).zoom : 0
  useEffect(() => {
    if (!sheet?.page || !size || !baseZoom) return
    const known = drawn.current.find(l => l.sheet.source === sheet.source && l.sheet.number === sheet.number && l.turn === turn && l.zoom === baseZoom)
    if (known) { setBase({ ...known, sheet }); return }
    let job: ReturnType<typeof draw> | null = null
    let stale = false
    // A window being resized asks many times; only draw the size it settles on.
    const timer = setTimeout(() => {
      job = draw(sheet, turn, baseZoom, { x: 0, y: 0, width: size.width * baseZoom, height: size.height * baseZoom })
      job.done.then(layer => {
        if (stale) return
        drawn.current = [layer, ...drawn.current].slice(0, REMEMBERED)
        setBase(layer)
      }, error => { if (!stale && !cancelled(error)) problem.current(String(error)) })
    }, base?.sheet === sheet && base.turn === turn ? 150 : 0)
    return () => { stale = true; clearTimeout(timer); job?.cancel() }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sheet, turn, baseZoom])
  // let go of a sheet's drawing data once it is off screen
  useEffect(() => () => { sheet?.page?.cleanup() }, [sheet])

  // draw the part on screen again, sharp, once the view settles
  const sharp = useRef<{ zoom: number; sheet: Sheet; turn: Turn; left: number; top: number; right: number; bottom: number; cancel: () => void } | null>(null)
  const baseReady = !!base && base.sheet === sheet && base.turn === turn
  useEffect(() => {
    if (!sheet?.page || !size || !room || !view || !baseReady) return
    const timer = setTimeout(() => {
      if (isFit(view, size, room)) {
        sharp.current?.cancel()
        sharp.current = null
        setDetail(null)
        return
      }
      const width = size.width * view.zoom, height = size.height * view.zoom
      const left = Math.max(0, -view.x), top = Math.max(0, -view.y)
      const right = Math.min(width, room.width - view.x), bottom = Math.min(height, room.height - view.y)
      const last = sharp.current
      if (last && last.sheet === sheet && last.turn === turn && last.zoom === view.zoom && last.left <= left + 1 && last.top <= top + 1 && last.right >= right - 1 && last.bottom >= bottom - 1) return
      last?.cancel()
      // Draw a little past the edges, so a short drag is already sharp.
      const spare = Math.min(0.4, Math.max(0, (Math.sqrt(MOST_PIXELS / ((right - left) * (bottom - top))) / (window.devicePixelRatio || 1) - 1) / 2))
      const dx = (right - left) * spare, dy = (bottom - top) * spare
      const area = { left: Math.floor(Math.max(0, left - dx)), top: Math.floor(Math.max(0, top - dy)), right: Math.min(width, right + dx), bottom: Math.min(height, bottom + dy) }
      const job = draw(sheet, turn, view.zoom, { x: area.left, y: area.top, width: area.right - area.left, height: area.bottom - area.top })
      const mine = { ...area, sheet, turn, zoom: view.zoom, cancel: job.cancel }
      sharp.current = mine
      job.done.then(layer => { if (sharp.current === mine) setDetail(layer) }, error => {
        if (sharp.current === mine) sharp.current = null
        if (!cancelled(error)) problem.current(String(error))
      })
    }, 80)
    return () => clearTimeout(timer)
  }, [sheet, size, turn, room, view, baseReady])
  useEffect(() => () => { sharp.current?.cancel(); sharp.current = null }, [sheet, turn])

  useEffect(() => {
    if (view && size && room) onZoom({ percent: Math.round(view.zoom / (source.kind === 'pdf' ? FULL_SIZE : 1) * 100), fit: isFit(view, size, room) })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view, size, room])

  // words being searched for
  useEffect(() => {
    if (!query || !sheet?.page || text?.sheet === sheet) return
    let stale = false
    readSheetText(sheet.page).then(pieces => { if (!stale) setText({ sheet, pieces }) }, () => { /* nothing to highlight */ })
    return () => { stale = true }
  }, [query, sheet, text])
  const found = useMemo(() => text && text.sheet === sheet ? findPieces(text.pieces, query).map(h => {
    const piece = text.pieces[h.piece]
    return { ...piece, from: shareOfWidth(piece.str, h.from), to: shareOfWidth(piece.str, h.to) }
  }) : [], [text, sheet, query])

  // The wheel has to be caught here and not through React, or the browser scrolls and zooms the page as well.
  useEffect(() => {
    const element = box.current!
    let last = 0, mouse = false
    const onWheel = (e: globalThis.WheelEvent) => {
      e.preventDefault()
      cancelAnimationFrame(moving.current)
      if (e.timeStamp - last > 200) mouse = isMouseWheel(e as globalThis.WheelEvent & { wheelDeltaY?: number }, window.devicePixelRatio)
      last = e.timeStamp
      const frame = element.getBoundingClientRect()
      const at = { x: e.clientX - frame.left, y: e.clientY - frame.top }
      if (e.ctrlKey || e.metaKey || mouse && !e.shiftKey) show((v, s, r) => zoomAt(v, at, wheelZoom(e), s, r))
      else show((v, s, r) => clampView({ ...v, x: v.x - e.deltaX, y: v.y - e.deltaY }, s, r))
    }
    element.addEventListener('wheel', onWheel, { passive: false })
    return () => element.removeEventListener('wheel', onWheel)
  }, [show])

  // ----- dragging, pinching and clicking -----
  const fingers = useRef(new Map<number, Pt>())
  const press = useRef<{ at: Pt; moved: boolean } | null>(null)
  const lastTap = useRef<{ at: Pt; time: number } | null>(null)
  const place = (e: PointerEvent): Pt => {
    const frame = box.current!.getBoundingClientRect()
    return { x: e.clientX - frame.left, y: e.clientY - frame.top }
  }
  const sheetPoint = (at: Pt, level: boolean): Pt | null => {
    if (!sheet || !view) return null
    // Straighten on screen, so it stays level on a turned sheet too.
    const from = start && level ? toScreen(start, sheet.size, turn, view) : null
    const p = toSheet(from ? straighten(from, at) : at, sheet.size, turn, view)
    return { x: Math.min(sheet.size.width, Math.max(0, p.x)), y: Math.min(sheet.size.height, Math.max(0, p.y)) }
  }

  function down(e: PointerEvent<HTMLDivElement>) {
    if (e.button > 1 || (e.target as Element).closest('button')) return
    if (e.button === 1) e.preventDefault() // the browser's own scroll mode
    cancelAnimationFrame(moving.current)
    const at = place(e)
    fingers.current.set(e.pointerId, at)
    press.current = fingers.current.size === 1 ? { at, moved: e.button === 1 } : { at, moved: true }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const at = place(e), before = fingers.current.get(e.pointerId)
    if (placing && start) setCursor(sheetPoint(at, e.shiftKey))
    if (!before || !press.current) return
    if (!press.current.moved) {
      if (distance(press.current.at, at) < (e.pointerType === 'mouse' ? 4 : 10)) return
      press.current.moved = true
    }
    if (!dragging) {
      setDragging(true)
      box.current!.setPointerCapture(e.pointerId)
    }
    const others = [...fingers.current].filter(([id]) => id !== e.pointerId)
    fingers.current.set(e.pointerId, at)
    if (!others.length) return show((v, s, r) => clampView({ ...v, x: v.x + at.x - before.x, y: v.y + at.y - before.y }, s, r))
    const other = others[0][1]
    const middle = { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 }, was = { x: (before.x + other.x) / 2, y: (before.y + other.y) / 2 }
    const spread = distance(at, other) / Math.max(1, distance(before, other))
    show((v, s, r) => zoomAt({ ...v, x: v.x + middle.x - was.x, y: v.y + middle.y - was.y }, middle, spread, s, r))
  }
  function up(e: PointerEvent<HTMLDivElement>) {
    if (!fingers.current.delete(e.pointerId)) return
    const tapped = press.current && !press.current.moved && e.type === 'pointerup'
    if (!fingers.current.size) { press.current = null; setDragging(false) }
    if (tapped) tap(place(e), e)
  }
  function tap(at: Pt, e: PointerEvent) {
    if (!sheet || !view) return
    const reach = e.pointerType === 'mouse' ? 8 : 18
    if (!start) {
      const near = marks.filter(m => m.kind !== 'draft').map(m => ({
        id: m.id, away: distanceToLine(at, { a: toScreen(m.a, sheet.size, turn, view), b: toScreen(m.b, sheet.size, turn, view) }),
      })).filter(m => m.away <= reach).sort((a, b) => a.away - b.away)[0]
      if (near) return onSelect(near.id === selected ? null : near.id)
    }
    onSelect(null)
    if (placing) {
      setCursor(null)
      const p = sheetPoint(at, e.shiftKey)
      if (p) onPoint(p)
      return
    }
    const again = lastTap.current && e.timeStamp - lastTap.current.time < 350 && distance(lastTap.current.at, at) < 30
    lastTap.current = again ? null : { at, time: e.timeStamp }
    if (again) glide((v, s, r) => isFit(v, s, r) ? zoomAt(v, at, 3, s, r) : fitView(s, r))
  }
  function key(e: KeyboardEvent) {
    // Shift and an arrow slides the sheet; a plain arrow turns to the next one.
    const step = ({ ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] } as Record<string, [number, number]>)[e.key]
    if (!step || !e.shiftKey) return
    e.preventDefault()
    e.stopPropagation()
    show((v, s, r) => clampView({ ...v, x: v.x + step[0], y: v.y + step[1] }, s, r))
  }

  const current = !!sheet && sheet.source === source && sheet.number === page
  const S = (p: Pt) => toScreen(p, sheet!.size, turn, view!)
  const live = placing && start && cursor ? { a: start, b: cursor } : null
  const chosen = marks.find(m => m.id === selected)
  const spin = sheet && ['', `translate(${sheet.size.height} 0) rotate(90)`, `translate(${sheet.size.width} ${sheet.size.height}) rotate(180)`, `translate(0 ${sheet.size.width}) rotate(270)`][turn]

  return (
    <div ref={box} className={`pdf-viewer ${placing ? 'is-placing' : ''} ${dragging ? 'is-dragging' : ''}`} role="group" aria-label={label} tabIndex={0}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={() => setCursor(null)} onKeyDown={key}>
      {sheet && size && view && current && <>
        <div className="pdf-paper" style={{ width: size.width * view.zoom, height: size.height * view.zoom, transform: `translate(${view.x}px, ${view.y}px)` }} />
        {sheet.source.kind === 'image' ? <img src={sheet.source.url} alt="" draggable={false} className="pdf-layer" onError={() => problem.current('The picture could not be read.')}
          style={{ width: sheet.size.width, height: sheet.size.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom}) ${['', `translate(${sheet.size.height}px, 0) rotate(90deg)`, `translate(${sheet.size.width}px, ${sheet.size.height}px) rotate(180deg)`, `translate(0, ${sheet.size.width}px) rotate(270deg)`][turn]}` }} />
          : baseReady ? <LayerView layer={base} view={view} name="whole" />
            : preview && turn === 0 && <img src={preview} alt="" draggable={false} className="pdf-layer" style={{ width: size.width, height: size.height, transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom})` }} />}
        {detail && baseReady && detail.sheet === sheet && detail.turn === turn && <LayerView layer={detail} view={view} name="sharp" />}
        <svg className="pdf-marks" aria-hidden={marks.length ? undefined : true}>
          {found.length > 0 && <g transform={`translate(${view.x} ${view.y}) scale(${view.zoom}) ${spin}`}>
            {found.map((f, i) => <rect key={i} className="pdf-found" transform={`translate(${f.x} ${f.y}) rotate(${f.angle})`}
              x={f.from * f.width - f.height * 0.15} y={-f.height * 0.95} width={(f.to - f.from) * f.width + f.height * 0.3} height={f.height * 1.3} rx={f.height * 0.15} />)}
          </g>}
          {marks.map(m => <Mark key={m.id} a={S(m.a)} b={S(m.b)} kind={m.kind} label={m.label} selected={m.id === selected} onOpen={m.kind === 'draft' ? undefined : () => onSelect(m.id === selected ? null : m.id)} />)}
          {live && <Mark a={S(live.a)} b={S(live.b)} kind="live" label={lengthOf(live)} />}
          {start && !live && <circle className="pdf-start" cx={S(start).x} cy={S(start).y} r={5} />}
        </svg>
        {chosen && <button type="button" className="pdf-mark-delete" onClick={() => onDelete(chosen.id)}
          style={{ transform: `translate(${(S(chosen.a).x + S(chosen.b).x) / 2}px, ${(S(chosen.a).y + S(chosen.b).y) / 2}px) translate(-50%, 12px)` }}>
          <UiIcon name="close" /> {chosen.kind === 'scale' ? 'Remove scale' : 'Delete'}
        </button>}
        {!baseReady && sheet.page && <p className="pdf-drawing" role="status">Drawing the sheet</p>}
      </>}
    </div>
  )
}

function Mark({ a, b, kind, label, selected, onOpen }: { a: Pt; b: Pt; kind: PlanMark['kind'] | 'live'; label: string; selected?: boolean; onOpen?: () => void }) {
  return (
    <g className={`pdf-mark is-${kind} ${selected ? 'is-selected' : ''}`} {...onOpen && {
      role: 'button', tabIndex: 0, 'aria-pressed': !!selected, 'aria-label': kind === 'scale' ? `Scale line ${label}` : `Measurement ${label}`,
      onKeyDown: (e: KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen() } },
    }}>
      <line className="pdf-mark-halo" x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} />
      <circle cx={a.x} cy={a.y} r={3.5} />
      <circle cx={b.x} cy={b.y} r={3.5} />
      {label && <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 8} textAnchor="middle">{label}</text>}
    </g>
  )
}
