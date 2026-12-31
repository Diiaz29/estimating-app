import { describe, expect, it } from 'vitest'
import { CHEER } from './celebration'
import { along, backToFront, drawShop, ease, LIGHT, LOAD, ROUND, shopAct, type Act, type P3 } from './shopScene'

const ACTS: Act[] = ['received', 'pricing', 'review', 'sent', 'won', 'complete', 'lost']
/** A stand-in canvas that only notes where things are drawn. */
function sketch() {
  const spots: number[] = []
  const note = (...at: number[]) => { spots.push(...at) }
  const ctx = { moveTo: note, lineTo: note, arc: (x: number, y: number) => note(x, y), ellipse: (x: number, y: number) => note(x, y), beginPath() {}, closePath() {}, fill() {}, stroke() {}, save() {}, restore() {}, clip() {}, translate: note, rotate() {}, scale() {} }
  return { ctx: ctx as unknown as CanvasRenderingContext2D, spots }
}

describe('the shop scene', () => {
  it('follows the project from plans in to finished kitchen', () => {
    expect([0, 1, 2, 3, 4, 5].map(stage => shopAct(stage, false))).toEqual(ACTS.slice(0, 6))
    expect(shopAct(3, true)).toBe('lost')
  })

  it('never has more than eight people in it', () => {
    for (const act of ACTS) for (let t = 0; t < ROUND * LOAD; t += 0.5) {
      const people = drawShop(sketch().ctx, t, LIGHT, act)
      expect(people).toBeLessThanOrEqual(8)
      expect(people).toBeGreaterThanOrEqual(6)
    }
    expect(drawShop(sketch().ctx, 5, LIGHT, 'won')).toBe(8)
  })

  it('draws every moment without a gap, and ends each full run where it began', () => {
    for (const act of ACTS) {
      for (let t = 0; t < ROUND * LOAD; t += 0.7) { const { ctx, spots } = sketch(); drawShop(ctx, t, LIGHT, act); expect(spots.every(Number.isFinite)).toBe(true) }
      const first = sketch(), last = sketch()
      drawShop(first.ctx, 3, LIGHT, act); drawShop(last.ctx, 3 + ROUND * LOAD, LIGHT, act)
      expect(last.spots).toEqual(first.spots)
    }
  })

  it('cheers with the same crew, and starts and ends exactly at work', () => {
    const at = (t: number, cheer: number) => { const { ctx, spots } = sketch(); return { people: drawShop(ctx, t, LIGHT, 'won', undefined, cheer), spots } }
    for (let t = 0; t < ROUND; t += 1.3) {
      for (let cheer = 0; cheer < CHEER; cheer += 0.4) { const seen = at(t, cheer); expect(seen.people).toBe(8); expect(seen.spots.every(Number.isFinite)).toBe(true) }
      expect(at(t, 2).spots).not.toEqual(at(t, 0).spots)
      expect(at(t, CHEER).spots).toEqual(at(t, 0).spots)
    }
  })

  it('draws what is behind first, whichever order it is given', () => {
    const at = (from: P3, to: P3) => ({ from, to })
    const wall = at([0, 0, 0], [10, 1, 9]), table = at([2, 3, 0], [6, 6, 3]), box = at([3, 4, 3], [5, 5, 5])
    expect(backToFront([box, table, wall])).toEqual([wall, table, box])
  })

  it('rounds corners and eases', () => {
    const route: P3[] = [[0, 0, 0], [10, 0, 0], [10, 10, 0]]
    expect(along(route, 5).face).toBe(0)
    expect(along(route, 10).face).toBeCloseTo(Math.PI / 4)
    expect([0, 1, 2, 3].map(t => ease(t, 1, 3))).toEqual([0, 0, 0.5, 1])
  })
})
