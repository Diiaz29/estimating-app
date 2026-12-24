import { describe, expect, it } from 'vitest'
import { tidyPlanDetails } from '../../supabase/functions/_shared/plan-details'
import { choosePlanSheets, millworkScore, planNotes, type PlanPage } from './planSheets'

const filler = 'general construction note '.repeat(20)
const set = (count: number, text: (page: number) => string, file = 'plans.pdf'): PlanPage[] =>
  Array.from({ length: count }, (_, i) => ({ file, page: i + 1, pages: count, text: text(i + 1) }))

describe('choosePlanSheets', () => {
  it('takes the front sheets and the millwork sheets, in order, and leaves the rest', () => {
    const chosen = choosePlanSheets(set(80, p => p === 41 || p === 12 ? `${filler} millwork elevation, plastic laminate cabinets` : filler))
    expect(chosen.map(s => s.page)).toEqual([1, 2, 3, 12, 41])
    expect(chosen.every(s => s.picture)).toBe(true)
  })
  it('stays inside the limits the reader accepts', () => {
    const chosen = choosePlanSheets([...set(200, () => 'millwork '.repeat(3000)), ...set(200, () => 'cabinet '.repeat(3000), 'b.pdf')])
    expect(chosen.length).toBeLessThanOrEqual(60)
    expect(chosen.reduce((n, s) => n + s.text.length, 0)).toBeLessThanOrEqual(120_000)
    expect(chosen.filter(s => s.picture)).toHaveLength(6)
    expect(chosen.some(s => s.file === 'b.pdf' && s.page === 1 && s.picture)).toBe(true)
  })
  it('sends pictures of a scanned set, which has no text', () => {
    const chosen = choosePlanSheets(set(30, () => ''))
    expect(chosen).toHaveLength(10)
    expect(chosen.every(s => s.picture)).toBe(true)
  })
  it('does not let one repeated word outrank a sheet of elevations', () => {
    expect(millworkScore('cabinet '.repeat(500))).toBeLessThan(millworkScore('millwork interior elevation cabinet countertop solid surface p-lam casework finish schedule'))
  })
})

describe('planNotes', () => {
  it('lists what has no box of its own', () => {
    const notes = planNotes(tidyPlanDetails({ architect: 'Example Studio', drawings_label: 'Issued for Permit', rooms: [{ name: 'Lobby 101', sheet: '1/A5.1', scope: 'Reception desk' }], finishes: [{ code: 'PL-1', description: 'Example laminate' }] }))
    expect(notes).toBe('Read from the plans\n\nDrawing set: Issued for Permit\nArchitect: Example Studio\n\nMillwork shown:\n- Lobby 101 (1/A5.1): Reception desk\n\nFinishes called out:\n- PL-1: Example laminate')
  })
  it('is empty when nothing was found', () => expect(planNotes(tidyPlanDetails({}))).toBe(''))
})
