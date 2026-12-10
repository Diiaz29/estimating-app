import { cents, contractBeforeChange, type BidAward } from './awardedContract'
import type { ChangeOrder } from './types'

type AwardRow = Pick<BidAward, 'bid_id' | 'contract_amount'>
type ChangeRow = Pick<ChangeOrder, 'bid_id' | 'id' | 'status' | 'amount'>

/** An explicit null means the award exists but its change-order ledger is
 * incomplete. Never fall back to a live estimate in that case. */
export function jobContractValues(awards: AwardRow[], changes: ChangeRow[]): Map<string, number | null> {
  const byBid = new Map<string, ChangeRow[]>()
  for (const change of changes) {
    const group = byBid.get(change.bid_id) ?? []
    group.push(change)
    byBid.set(change.bid_id, group)
  }
  return new Map(awards.map(award => [award.bid_id, contractBeforeChange(award, byBid.get(award.bid_id) ?? [])]))
}

export function jobContractTotal(values: (number | null)[]): number {
  return cents(values.reduce<number>((sum, value) => sum + (value == null ? 0 : cents(value)), 0))
}
