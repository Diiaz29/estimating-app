import { describe, expect, it } from 'vitest'
import { assemblyLines, filterCatalog, pickerCatalog, validQuantity } from './assemblyPicker'
import type { Assembly, LineItem } from './types'

const base: Assembly = {
  id: 'base', category: 'Base cabinets', name: 'Two doors', active: true, product_number: '11-002',
  pricing_unit: 'EA', build_minutes: 0, install_minutes: 0, sort_order: 0,
  description: null, typical_width_in: null, width_confirmed: false,
}
const counter: Assembly = { ...base, id: 'top', pricing_unit: 'LF', category: 'Countertops', name: 'Island', product_number: '040-001' }
const custom = { ...base, id: 'custom', product_number: null, name: 'Deck', category: 'Custom' }

describe('Assembly picker', () => {
  it('includes active custom items, removes archives, and sorts by padded product number', () => {
    expect(pickerCatalog([counter, custom, base, { ...base, active: false }])).toEqual([base, counter, custom])
  })
  it('matches numeric or dashed product numbers, names and categories together', () => {
    const catalog = [base, counter, custom]
    expect(filterCatalog(catalog, '', '011002')).toEqual([base])
    expect(filterCatalog(catalog, '', '011-002 DOORS')).toEqual([base])
    expect(filterCatalog(catalog, 'Countertops', 'Doors')).toEqual([])
    expect(filterCatalog(catalog, 'Custom', '')).toEqual([custom])
  })
  it('recognizes everyday names for upper and lower cabinetry', () => {
    const upper = { ...base, id: 'upper', category: 'Wall Cabinets', product_number: '021-002' }
    expect(filterCatalog([upper, base], '', 'uppers')).toEqual([upper])
    expect(filterCatalog([upper, base], '', 'lower doors')).toEqual([base])
  })
  it('allows fractional quantities and rejects empty, nonpositive and nonfinite values', () => {
    expect(['1', '12.25', '', '-1', '0', 'Infinity', 'NaN'].filter(validQuantity)).toEqual(['1', '12.25'])
  })
  it('makes one line per choice in the same area after gaps, keeping the assembly pricing unit', () => {
    const batch = assemblyLines('option', [{ sort_order: 5 } as LineItem], [
      { assemblyId: 'base', quantity: 3 }, { assemblyId: 'top', quantity: 6.75 },
    ])
    expect(batch).toMatchObject([
      { assembly_id: 'base', area_id: 'option', quantity: 3, entry_mode: 'unit', sort_order: 6 },
      { assembly_id: 'top', area_id: 'option', quantity: 6.75, entry_mode: 'unit', sort_order: 7 },
    ])
    expect(new Set(batch.map(line => line.id)).size).toBe(2)
    expect(batch.every(line => line.kind === 'assembly' && line.rate_override === null)).toBe(true)
  })
})
