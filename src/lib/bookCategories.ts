import type { Receipt, ReceiptCategory } from './receiptList'

/** A QuickBooks expense category, spelled as it is there with every word capitalized. */
export interface BookCategory {
  quickbooks_id: string
  name: string
  /** the line of a job's estimate it counts against */
  job_cost: ReceiptCategory
  usually_overhead: boolean
  sort_order: number
}

/** What to save when a filed receipt moves to another job, or to overhead when there is none. It keeps its category. */
export const movedTo = (list: BookCategory[], r: Pick<Receipt, 'quickbooks_category' | 'category' | 'overhead_category'>, jobId: string | null) => ({
  bid_id: jobId,
  is_overhead: !jobId,
  category: r.quickbooks_category ? filedUnder(list, r.quickbooks_category, !jobId).category : jobId ? r.category : 'other' as const,
  overhead_category: jobId ? null : r.overhead_category,
})

/** What to save on a receipt: the QuickBooks name, and the job cost it counts as. It takes the place of an older overhead name. */
export const filedUnder = (list: BookCategory[], name: string, isOverhead: boolean) => ({
  quickbooks_category: name,
  category: isOverhead ? 'other' as const : list.find(c => c.name === name)?.job_cost ?? 'other' as const,
  overhead_category: null,
})
