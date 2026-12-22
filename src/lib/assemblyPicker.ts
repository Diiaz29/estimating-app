import { assemblyCategory, assemblyProductNumber, matchesAssembly } from './assemblySearch'
import type { Assembly, LineItem } from './types'

export function pickerCatalog(assemblies: Assembly[]) {
  return assemblies.filter(a => a.active).sort((a, b) => {
    const left = assemblyProductNumber(a)
    const right = assemblyProductNumber(b)
    if (left && !right) return -1
    if (!left && right) return 1
    return (left && right && left.localeCompare(right, 'en', { numeric: true })) || a.name.localeCompare(b.name)
  })
}

export function filterCatalog(catalog: Assembly[], category: string, search: string) {
  const digits = search.trim()
  // The shop calls wall cabinets uppers and base cabinets lowers.
  const cabinetTerms = digits.replace(/\buppers?\b/gi, 'wall').replace(/\blowers?\b/gi, 'base')
  return catalog.filter(a => (!category || assemblyCategory(a) === category) && (
    matchesAssembly(a, search) || (cabinetTerms !== digits && matchesAssembly(a, cabinetTerms)) ||
    (/^\d+$/.test(digits) && assemblyProductNumber(a)?.replace('-', '').includes(digits))
  ))
}

export function validQuantity(value: string) {
  return Number.isFinite(Number(value)) && Number(value) > 0
}

export type AssemblyPick = { assemblyId: string; quantity: number }

/** Build once before enqueueing. Every retry of this batch uses the same primary keys. */
export function assemblyLines(areaId: string, existing: LineItem[], picks: AssemblyPick[]): LineItem[] {
  const start = existing.reduce((n, line) => Math.max(n, line.sort_order + 1), 0)
  return picks.map(({ assemblyId, quantity }, i) => ({
    id: crypto.randomUUID(), area_id: areaId, assembly_id: assemblyId,
    kind: 'assembly', name: null, quantity, entry_mode: 'unit', entry_value: null,
    unit_price: null, unit_cost: null, rate_override: null, note: null, sort_order: start + i,
  }))
}
