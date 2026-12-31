import { describe, expect, it } from 'vitest'
import { LOAD, LOOP, shopAct, shopFrame, track, transform, type Act } from './shopScene'

const ACTS: Act[] = ['received', 'pricing', 'review', 'sent', 'won', 'complete', 'lost']

const FLOOR = 168

describe('the shop scene', () => {
  it('eases between keys and holds at both ends', () => {
    const keys: [number, number][] = [[1, 10], [3, 20]]
    expect([0, 1, 2, 3, 9].map(t => track(t, keys))).toEqual([10, 10, 15, 20, 20])
  })

  it('follows the project from plans in to finished kitchen', () => {
    expect([0, 1, 2, 3, 4, 5].map(stage => shopAct(stage, false))).toEqual(ACTS.slice(0, 6))
    expect(shopAct(3, true)).toBe('lost')
    expect(shopFrame(4, 'sent').plane.o).toBeGreaterThan(0)
    expect(shopFrame(4, 'pricing').plane.o).toBe(0)
    expect(shopFrame(4, 'complete').kitchen.o).toBe(1)
    expect(shopFrame(4, 'won').kitchen.o).toBe(0)
  })

  it('never jumps: anything on show moves only a little from one frame to the next, loops included', () => {
    for (const act of ACTS) for (let t = 0; t < LOOP * LOAD; t += 1 / 60) {
      const a = shopFrame(t, act), b = shopFrame(t + 1 / 60, act)
      for (const id of Object.keys(a)) {
        if ((a[id].o ?? 1) < 0.15 || (b[id].o ?? 1) < 0.15) continue
        const far = Math.hypot((a[id].x ?? 0) - (b[id].x ?? 0), (a[id].y ?? 0) - (b[id].y ?? 0))
        const turn = id.startsWith('wheel') || id.startsWith('lift') || id === 'ramp' ? 0 : Math.abs((a[id].r ?? 0) - (b[id].r ?? 0))
        if (turn > 14) throw new Error(`${act}: ${id} snaps ${turn.toFixed(1)} degrees at ${t.toFixed(2)}s`)
        if (far > 7) throw new Error(`${act}: ${id} jumps ${far.toFixed(1)} at ${t.toFixed(2)}s`)
      }
    }
  })

  it('loads the truck one box at a time, then sends it off empty handed', () => {
    const loaded = (time: number) => Array.from({ length: LOAD }, (_, i) => shopFrame(time, 'won')[`load${i}`].o).reduce((a, b) => a! + b!, 0)
    expect([0, 1, 2].map(n => loaded(n * LOOP + 14))).toEqual([1, 2, 3])
    expect(loaded(LOOP * LOAD + 1)).toBe(0)
    expect(shopFrame(LOOP * LOAD - 0.2, 'won').truck.x).toBeGreaterThan(50)
  })

  it('keeps everyone on the floor, the ramp or the truck', () => {
    for (let t = 0; t < LOOP; t += 0.1) for (const id of ['cutter', 'builder', 'helper', 'packer', 'loader']) {
      const y = shopFrame(t, 'won')[id].y!
      expect(y).toBeLessThanOrEqual(FLOOR)
      expect(y).toBeGreaterThan(FLOOR - 21)
    }
  })

  it('writes short transforms', () => expect(transform({ x: 1.234, r: 5 })).toBe('translate(1.23 0) rotate(5)'))
})
