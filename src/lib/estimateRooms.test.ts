import { describe, expect, it } from 'vitest'
import { missingFinishSlots, roomsMissingPrices } from './estimateRooms'
import type { PricingContext, Warning } from './pricing'
import type { Area, LineItem } from './types'

const area = (id: string) => ({ id }) as Area
const line = (assembly_id: string | null) => ({ assembly_id }) as LineItem
const oak = { id: 'oak' }

function context(jobPicks: Record<string, unknown>, roomPicks: Record<string, Record<string, unknown>> = {}) {
  return {
    assemblies: new Map([['base', { category: 'Base Cabinets' }], ['top', { category: 'Countertops' }]]),
    bomByAssembly: new Map([['base', [{ slot: 'CABINET_LAM' }, { slot: null }]], ['top', [{ slot: 'PLAM 1' }]]]),
    finishBySlot: new Map(Object.entries(jobPicks)),
    areaFinishOverrides: new Map(Object.entries(roomPicks).map(([id, picks]) => [id, new Map(Object.entries(picks))])),
  } as unknown as PricingContext
}

describe('missingFinishSlots', () => {
  const rooms = [area('a'), area('b')]
  const lines = new Map([['a', [line('base'), line('top')]], ['b', [line('base'), line(null)]]])

  it('counts each used slot once', () => {
    expect([...missingFinishSlots(rooms, lines, context({}))]).toEqual(['CABINET_LAM', 'PLAM 1'])
  })
  it('accepts the job pick', () => {
    expect([...missingFinishSlots(rooms, lines, context({ CABINET_LAM: oak }))]).toEqual(['PLAM 1'])
  })
  it('needs every room covered when only rooms have picks', () => {
    const picks = { a: { CABINET_LAM: oak, 'PLAM 1': oak } }
    expect([...missingFinishSlots(rooms, lines, context({}, picks))]).toEqual(['CABINET_LAM'])
    expect(missingFinishSlots(rooms, lines, context({}, { ...picks, b: { CABINET_LAM: oak } })).size).toBe(0)
  })
})

describe('roomsMissingPrices', () => {
  it('ignores old prices and job-level warnings', () => {
    const at = (areaId: string) => ({ areaId }) as Warning['location']
    expect([...roomsMissingPrices([
      { kind: 'no-cost', message: '', location: at('a') },
      { kind: 'stale', message: '', location: at('b') },
      { kind: 'unassigned-slot', message: '' },
    ] as Warning[])]).toEqual(['a'])
  })
})
