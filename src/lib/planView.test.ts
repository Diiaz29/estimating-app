import { describe, expect, it } from 'vitest'
import {
  clampView, countMatches, distanceToLine, feetPerUnit, findPieces, fitView, fmtFeetInches, isMouseWheel, SHEET_SCALES,
  sheetNumber, straighten, toScreen, toSheet, turned, wheelZoom, zoomAt, type Turn,
} from './planView'

const sheet = { width: 2592, height: 1728 }
const box = { width: 1200, height: 700 }

describe('placing a sheet', () => {
  it('fits the whole sheet, centred', () => {
    const v = fitView(sheet, box)
    expect(sheet.height * v.zoom).toBeCloseTo(676)
    expect(v.x * 2 + sheet.width * v.zoom).toBeCloseTo(1200)
  })
  it('keeps the spot under the pointer still while zooming', () => {
    const at = { x: 610, y: 333 }
    const before = zoomAt(fitView(sheet, box), at, 3, sheet, box)
    const after = zoomAt(before, at, 1.5, sheet, box)
    const a = toSheet(at, sheet, 0, before), b = toSheet(at, sheet, 0, after)
    expect(b.x).toBeCloseTo(a.x)
    expect(b.y).toBeCloseTo(a.y)
  })
  it('never zooms out past the whole sheet or drags it away', () => {
    expect(zoomAt(fitView(sheet, box), { x: 0, y: 0 }, 0.1, sheet, box)).toEqual(fitView(sheet, box))
    const v = clampView({ zoom: 2, x: 9000, y: -90000 }, sheet, box)
    expect(v.x).toBe(12)
    expect(v.y).toBe(700 - sheet.height * 2 - 12)
  })
  it('puts a saved point back where it was after any turn', () => {
    const p = { x: 300, y: 1500 }
    for (const turn of [0, 1, 2, 3] as Turn[]) {
      const v = { x: 40, y: -90, zoom: 1.7 }
      const s = toScreen(p, sheet, turn, v)
      const size = turned(sheet, turn)
      expect(s.x).toBeGreaterThanOrEqual(v.x)
      expect(s.x).toBeLessThanOrEqual(v.x + size.width * v.zoom)
      expect(toSheet(s, sheet, turn, v).x).toBeCloseTo(p.x)
      expect(toSheet(s, sheet, turn, v).y).toBeCloseTo(p.y)
    }
    // A quarter turn clockwise takes the top left corner to the top right.
    expect(toScreen({ x: 0, y: 0 }, sheet, 1, { x: 0, y: 0, zoom: 1 })).toEqual({ x: 1728, y: 0 })
  })
})

describe('wheel', () => {
  it('tells a mouse wheel from a touchpad', () => {
    expect(isMouseWheel({ deltaX: 0, deltaY: 100, deltaMode: 0, wheelDeltaY: -120 })).toBe(true)
    expect(isMouseWheel({ deltaX: 0, deltaY: 3, deltaMode: 1 })).toBe(true)
    expect(isMouseWheel({ deltaX: 0, deltaY: 4, deltaMode: 0, wheelDeltaY: -12 })).toBe(false)
    expect(isMouseWheel({ deltaX: 6, deltaY: 40, deltaMode: 0, wheelDeltaY: -120 })).toBe(false)
  })
  it('still knows a mouse wheel on a scaled display', () => {
    const scaled = { deltaX: 0, deltaY: 66.7, deltaMode: 0, wheelDeltaY: -80 }
    expect(isMouseWheel(scaled, 1.5)).toBe(true)
    expect(isMouseWheel(scaled)).toBe(false)
    expect(isMouseWheel({ ...scaled, deltaY: 5, wheelDeltaY: -15 }, 1.5)).toBe(false)
  })
  it('zooms in when rolled away, by a sensible step', () => {
    expect(wheelZoom({ deltaX: 0, deltaY: -100, deltaMode: 0 })).toBeCloseTo(1.22, 2)
    expect(wheelZoom({ deltaX: 0, deltaY: 100, deltaMode: 0 })).toBeLessThan(1)
  })
})

describe('measuring', () => {
  it('writes feet and inches', () => {
    expect(fmtFeetInches(12.365, 8)).toBe(`12'-4 3/8"`)
    expect(fmtFeetInches(1.9999)).toBe(`2'-0"`)
    expect(fmtFeetInches(3.5, 1)).toBe(`3'-6"`)
  })
  it('reads a quarter inch scale off a full size sheet', () => {
    const quarter = SHEET_SCALES.find(s => s.label.startsWith('1/4'))!
    expect(fmtFeetInches(72 * feetPerUnit(quarter.inches))).toBe(`4'-0"`)
  })
  it('pulls a line level or plumb', () => {
    expect(straighten({ x: 0, y: 0 }, { x: 50, y: 4 })).toEqual({ x: 50, y: 0 })
    expect(straighten({ x: 0, y: 0 }, { x: 5, y: -40 })).toEqual({ x: 0, y: -40 })
  })
  it('finds how close a tap is to a line', () => {
    const line = { a: { x: 0, y: 0 }, b: { x: 100, y: 0 } }
    expect(distanceToLine({ x: 50, y: 6 }, line)).toBe(6)
    expect(distanceToLine({ x: 103, y: 4 }, line)).toBe(5)
    expect(distanceToLine({ x: 3, y: 4 }, { a: line.a, b: line.a })).toBe(5)
  })
})

describe('sheet text', () => {
  const at = (str: string, height: number, x = 2350, y = 1650) => ({ str, x, y, height })
  it('takes the big number in the title block', () => {
    expect(sheetNumber([at('A5.01', 54), at('A101', 9), at('G0.01', 60, 300, 200), at('DATE', 80)], sheet)).toBe('A5.01')
  })
  it('stays blank rather than guess', () => {
    expect(sheetNumber([at('A5.01', 10), at('A6.01', 10)], sheet)).toBe('')
    expect(sheetNumber([at('SHEET', 54)], sheet)).toBe('')
  })
  it('counts and highlights a phrase split across pieces', () => {
    const pieces = [{ str: 'SOLID', hasEOL: true }, { str: 'SURFACE TOP' }, { str: ' ' }, { str: 'solid surface' }]
    expect(countMatches('SOLID SURFACE TOP solid surface', 'solid surface')).toBe(2)
    expect(findPieces(pieces, 'Solid Surface')).toEqual([
      { piece: 0, from: 0, to: 1 }, { piece: 1, from: 0, to: 7 / 11 }, { piece: 3, from: 0, to: 1 },
    ])
    expect(findPieces(pieces, '')).toEqual([])
  })
})
