import type { ChangeOrder } from './types'

export const CHANGE_ORDER_STEPS = ['Price', 'Save PDF', 'Approve'] as const

/** Which step a change order is on. Past the last one means it is in the contract. */
export function changeOrderStep({ approved, priced, saved }: { approved: boolean; priced: boolean; saved: boolean }): number {
  if (approved) return CHANGE_ORDER_STEPS.length
  return !priced ? 0 : saved ? 2 : 1
}

type Approval = Pick<ChangeOrder, 'id' | 'status' | 'approved_at'>

/** The starting contract is only "original" when no earlier change order is already in it. */
export function contractBeforeLabel(change: Approval, all: readonly Approval[]): string {
  const earlier = all.some(c => c.id !== change.id && c.status === 'approved'
    && (change.status !== 'approved' || (c.approved_at ?? '') < (change.approved_at ?? '')))
  return earlier ? 'Contract amount before this change order' : 'Original contract amount'
}

/** What the change does to the contract, so a credit never reads as an extra. */
export function changeWording(amount: number): string {
  return amount < 0 ? 'This change deducts' : amount > 0 ? 'This change adds' : 'No change in price'
}
