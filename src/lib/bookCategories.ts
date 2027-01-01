import type { ReceiptCategory } from './receiptList'

/** A QuickBooks expense category, spelled exactly as it is there. */
export interface BookCategory {
  quickbooks_id: string
  name: string
  parent: string | null
  /** the line of a job's estimate it counts against */
  job_cost: ReceiptCategory
  usually_overhead: boolean
  often_used: boolean
  sort_order: number
}

/** The drop-down: the ones in regular use first, then the rest under their QuickBooks heading. */
export function categoryGroups(list: BookCategory[]): { label: string; names: string[] }[] {
  const headings = new Set(list.map(c => c.parent).filter(Boolean))
  const groups = new Map<string, string[]>()
  for (const c of [...list].sort((a, b) => a.sort_order - b.sort_order)) {
    const label = c.often_used ? 'Used most' : c.parent ?? (headings.has(c.name) ? c.name : 'More')
    groups.set(label, [...groups.get(label) ?? [], c.name])
  }
  return [...groups].map(([label, names]) => ({ label, names }))
}

/** What to save on a receipt: the QuickBooks name, and the job cost it counts as. It takes the place of an older overhead name. */
export const filedUnder = (list: BookCategory[], name: string, isOverhead: boolean) => ({
  quickbooks_category: name,
  category: isOverhead ? 'other' as const : list.find(c => c.name === name)?.job_cost ?? 'other' as const,
  overhead_category: null,
})
