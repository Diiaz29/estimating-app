import assignmentSql from '../../supabase/migrations/20261128173838_assign_assembly_product_numbers.sql?raw'
import type { Assembly } from './types'

// The local app reads the real library. Overlay the pending assignments in
// development so the preview needs no write to the shared database.
const previewAssignments = import.meta.env.DEV
  ? new Map(Array.from(
      assignmentSql.matchAll(/\('([0-9a-f-]{36})', '([0-9]{2,3}-[0-9]{3})', '([^']+)'\)/g),
      ([, id, number, category]) => [id, { number, category }] as const,
    ))
  : undefined

export function formatAssemblyNumber(number: string) {
  return number.replace(/^\d{2}(?=-)/, prefix => '0' + prefix)
}

export function assemblyProductNumber(assembly: Assembly) {
  const number = assembly.product_number ?? (assembly.active ? previewAssignments?.get(assembly.id)?.number : undefined)
  return number ? formatAssemblyNumber(number) : undefined
}

export function assemblyCategory(assembly: Assembly) {
  const previewCategory = assembly.active && !assembly.product_number
    ? previewAssignments?.get(assembly.id)?.category
    : undefined
  return previewCategory ?? assembly.category
}

export function matchesAssembly(assembly: Assembly, query: string) {
  const searchable = [assemblyProductNumber(assembly), assembly.name, assemblyCategory(assembly)].join(' ').toLowerCase()
  return query.trim().toLowerCase().split(/\s+/).every(term => searchable.includes(term))
}
