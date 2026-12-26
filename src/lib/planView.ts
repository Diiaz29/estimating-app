/** Where a sheet sits in the viewer and how lengths on it are read. Pure maths, no DOM. */
export interface Pt { x: number; y: number }
export interface Size { width: number; height: number }
/** zoom is screen pixels per sheet unit; x and y are where the sheet's top left corner lands on screen. */
export interface View { x: number; y: number; zoom: number }
/** Quarter turns clockwise, on top of the way the file was saved. */
export type Turn = 0 | 1 | 2 | 3
export interface Line { a: Pt; b: Pt }

const MARGIN = 12
/** PDF units are 1/72 inch and screens count 96 pixels to the inch, so this is a sheet at printed size. */
export const FULL_SIZE = 96 / 72
const MAX_ZOOM = FULL_SIZE * 12

export const distance = (a: Pt, b: Pt) => Math.hypot(b.x - a.x, b.y - a.y)
export const turned = (s: Size, turn: Turn): Size => turn % 2 ? { width: s.height, height: s.width } : s

/** A point on the sheet as saved, moved to where it lands once the sheet is turned. */
export function turnPoint(p: Pt, sheet: Size, turn: Turn): Pt {
  if (turn === 1) return { x: sheet.height - p.y, y: p.x }
  if (turn === 2) return { x: sheet.width - p.x, y: sheet.height - p.y }
  if (turn === 3) return { x: p.y, y: sheet.width - p.x }
  return p
}
export const unturnPoint = (p: Pt, sheet: Size, turn: Turn): Pt => turnPoint(p, turned(sheet, turn), ((4 - turn) % 4) as Turn)

export const toScreen = (p: Pt, sheet: Size, turn: Turn, v: View): Pt => {
  const t = turnPoint(p, sheet, turn)
  return { x: t.x * v.zoom + v.x, y: t.y * v.zoom + v.y }
}
export const toSheet = (p: Pt, sheet: Size, turn: Turn, v: View): Pt =>
  unturnPoint({ x: (p.x - v.x) / v.zoom, y: (p.y - v.y) / v.zoom }, sheet, turn)

/** The whole sheet, centred. `sheet` is already turned here and below. */
export function fitView(sheet: Size, box: Size): View {
  const zoom = Math.max(0.001, Math.min((box.width - MARGIN * 2) / sheet.width, (box.height - MARGIN * 2) / sheet.height))
  return { zoom, x: (box.width - sheet.width * zoom) / 2, y: (box.height - sheet.height * zoom) / 2 }
}
/** Never smaller than the whole sheet, and never dragged out of sight. */
export function clampView(v: View, sheet: Size, box: Size): View {
  const fit = fitView(sheet, box).zoom
  const zoom = Math.min(Math.max(v.zoom, fit), Math.max(MAX_ZOOM, fit))
  const axis = (at: number, length: number, room: number) =>
    length <= room - MARGIN * 2 ? (room - length) / 2 : Math.min(MARGIN, Math.max(room - length - MARGIN, at))
  return { zoom, x: axis(v.x, sheet.width * zoom, box.width), y: axis(v.y, sheet.height * zoom, box.height) }
}
/** Zoom while the spot under `at` stays put. */
export function zoomAt(v: View, at: Pt, factor: number, sheet: Size, box: Size): View {
  const limit = fitView(sheet, box).zoom
  const zoom = Math.min(Math.max(v.zoom * factor, limit), Math.max(MAX_ZOOM, limit))
  const ratio = zoom / v.zoom
  return clampView({ zoom, x: at.x - (at.x - v.x) * ratio, y: at.y - (at.y - v.y) * ratio }, sheet, box)
}
export const isFit = (v: View, sheet: Size, box: Size) => v.zoom <= fitView(sheet, box).zoom * 1.01

interface Wheel { deltaX: number; deltaY: number; deltaMode: number; wheelDeltaY?: number }
/** A wheel that clicks, as opposed to two fingers sliding on a touchpad. Browsers don't say which,
 * but a clicking wheel moves in whole steps of 120, which some shrink by the display's scaling. */
export function isMouseWheel(e: Wheel, scaling = 1) {
  const steps = (size: number) => size >= 119 && Math.abs(size - Math.round(size / 120) * 120) <= 1
  const size = Math.abs(e.wheelDeltaY ?? 0)
  return e.deltaMode !== 0 || (e.deltaX === 0 && (steps(size) || steps(size * scaling)))
}
export function wheelZoom(e: Wheel) {
  const pixels = e.deltaMode ? e.deltaY * 33 : e.deltaY
  // Pinching a touchpad sends many small steps; a wheel sends a few big ones.
  return Math.exp(-Math.max(-300, Math.min(300, pixels)) * (Math.abs(pixels) < 50 ? 0.01 : 0.002))
}

/** The end of a line pulled level or plumb from its start. */
export const straighten = (from: Pt, to: Pt): Pt =>
  Math.abs(to.x - from.x) >= Math.abs(to.y - from.y) ? { x: to.x, y: from.y } : { x: from.x, y: to.y }

export function distanceToLine(p: Pt, { a, b }: Line) {
  const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2
  const t = length ? Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length)) : 0
  return distance(p, { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) })
}

const gcd = (a: number, b: number): number => (b === 0 ? a : gcd(b, a % b))
/** Feet as e.g. 12'-4 3/8", rounded to the nearest 1/denom inch. */
export function fmtFeetInches(feet: number, denom = 16): string {
  const parts = Math.round(feet * 12 * denom)
  const ft = Math.floor(parts / (12 * denom))
  const rest = parts - ft * 12 * denom
  const whole = Math.floor(rest / denom), num = rest - whole * denom
  const g = gcd(num, denom)
  return `${ft}'-${whole}${num ? ` ${num / g}/${denom / g}` : ''}"`
}

/** Drawing scales printed on architectural sheets, as inches of paper to one foot. */
export const SHEET_SCALES: { label: string; inches: number }[] = [
  ['1/16"', 1 / 16], ['3/32"', 3 / 32], ['1/8"', 1 / 8], ['3/16"', 3 / 16], ['1/4"', 1 / 4], ['3/8"', 3 / 8],
  ['1/2"', 1 / 2], ['3/4"', 3 / 4], ['1"', 1], ['1 1/2"', 1.5], ['3"', 3],
].map(([size, inches]) => ({ label: `${size} = 1'-0"`, inches: inches as number }))
export const feetPerUnit = (inches: number) => 1 / (inches * 72)

export interface TextPiece { str: string; hasEOL?: boolean; x: number; y: number; height: number }
const SHEET_NUMBER = /^[A-Z]{1,3}[-. ]?\d{1,3}(?:[.-]\d{1,3})?[A-Z]?$/
/** The sheet number printed large in the corner title block, such as A5.01. Blank when it isn't clear. */
export function sheetNumber(pieces: TextPiece[], sheet: Size): string {
  const found = pieces.filter(p => SHEET_NUMBER.test(p.str.trim()) && p.x > sheet.width * 0.7 && p.y > sheet.height * 0.7)
  if (!found.length) return ''
  const biggest = Math.max(...found.map(p => p.height))
  const top = new Set(found.filter(p => p.height > biggest * 0.95).map(p => p.str.trim()))
  return top.size === 1 ? [...top][0] : ''
}

/** Text pieces joined the way a person reads them, so a phrase split across pieces is still found. */
export const joinText = (pieces: { str: string; hasEOL?: boolean }[]) => pieces.map(p => p.str + (p.hasEOL ? ' ' : '')).join('')
export const countMatches = (text: string, query: string) => query ? text.toLowerCase().split(query.toLowerCase()).length - 1 : 0

/** Which part of which piece to highlight, as fractions of the piece's width. */
export function findPieces(pieces: { str: string; hasEOL?: boolean }[], query: string): { piece: number; from: number; to: number }[] {
  const find = query.toLowerCase()
  if (!find) return []
  const text = joinText(pieces).toLowerCase()
  const hits: { piece: number; from: number; to: number }[] = []
  let piece = 0, start = 0
  for (let at = text.indexOf(find); at >= 0; at = text.indexOf(find, at + find.length)) {
    const end = at + find.length
    const next = () => start + pieces[piece].str.length + (pieces[piece].hasEOL ? 1 : 0)
    while (piece < pieces.length && next() <= at) { start = next(); piece++ }
    for (let i = piece, s = start; i < pieces.length && s < end; i++) {
      const length = pieces[i].str.length
      const from = Math.max(0, at - s), to = Math.min(length, end - s)
      if (length && to > from) hits.push({ piece: i, from: from / length, to: to / length })
      s += length + (pieces[i].hasEOL ? 1 : 0)
    }
  }
  return hits
}
