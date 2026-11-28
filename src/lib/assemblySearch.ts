import type { Assembly } from './types'

export function matchesAssembly(assembly: Assembly, query: string) {
  const searchable = [assembly.product_number, assembly.name, assembly.category].join(' ').toLowerCase()
  return query.trim().toLowerCase().split(/\s+/).every(term => searchable.includes(term))
}
