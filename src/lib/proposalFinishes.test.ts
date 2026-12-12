import { describe, expect, it } from 'vitest'
import { proposalFinishes } from './proposalFinishes'
const white = { name: 'DESIGNER WHITE', color_code: 'D354-60' }
const picks = [{ slot: 'PLAM 2', finish: white }, { slot: 'PLAM 1', finish: white }]
const bom = new Map([['desk', [{ slot: 'PLAM 1' }]], ['other', [{ slot: 'PLAM 2' }]]])
describe('proposal finishes', () => {
  it('omits stale assigned slots that are not used in this area', () => {
    expect(proposalFinishes([{ assembly_id: 'desk' }], bom, picks, [])).toEqual([{ slot: 'PLAM 1', name: 'DESIGNER WHITE D354-60' }])
  })
  it('keeps two distinct slots when both are actually used, even for the same finish', () => {
    expect(proposalFinishes([{ assembly_id: 'desk' }, { assembly_id: 'other' }], bom, picks, [])).toHaveLength(2)
  })
  it('prefers room overrides and supports room-only assignments', () => {
    const overrides = [{ slot: 'PLAM 1', finish: { name: 'Oak', color_code: null } }]
    expect(proposalFinishes([{ assembly_id: 'desk' }], bom, picks, overrides)).toEqual([{ slot: 'PLAM 1', name: 'Oak' }])
    expect(proposalFinishes([{ assembly_id: 'desk' }], bom, [], overrides)).toEqual([{ slot: 'PLAM 1', name: 'Oak' }])
  })
  it('prints both cabinet colors under one area, including an inherited color', () => {
    const cabinetBom = new Map([['base', [{ slot: 'CABINET_LAM' }]], ['upper', [{ slot: 'CABINET_LAM' }]]])
    const assemblies = new Map([['base', { category: 'Base Cabinets' }], ['upper', { category: 'Wall Cabinets' }]])
    const lines = [{ assembly_id: 'base' }, { assembly_id: 'upper' }]
    const job = [{ slot: 'CABINET_LAM', finish: white }]
    const overrides = [{ slot: 'CABINET_LAM_BASE', finish: { name: 'Oak', color_code: 'O-1' } }]
    expect(proposalFinishes(lines, cabinetBom, job, overrides, assemblies)).toEqual([
      { slot: 'Base cabinet laminate', name: 'Oak O-1' },
      { slot: 'Upper cabinet laminate', name: 'DESIGNER WHITE D354-60' },
    ])
    expect(proposalFinishes([lines[1]], cabinetBom, job, overrides, assemblies)).toEqual([
      { slot: 'CABINET_LAM', name: 'DESIGNER WHITE D354-60' },
    ])
  })
  it('prints no finishes for an area with no finish slots', () => {
    expect(proposalFinishes([{ assembly_id: null }], bom, picks, [])).toEqual([])
  })
})
