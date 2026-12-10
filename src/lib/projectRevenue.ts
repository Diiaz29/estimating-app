import { cents, contractBeforeChange, type BidAward } from './awardedContract'
import type { Bid, ChangeOrder } from './types'

export type RevenueSource = 'accepted' | 'revision' | 'estimated-value' | 'working' | 'unavailable'
export interface ProjectRevenue {
  amount: number | null
  source: RevenueSource
  original: number | null
  approvedChanges: number | null
  note: string
}

/** Contract revenue is separate from the working estimate/cost engine. Use
 * the exact same locked ledger as the change order document and job register. */
export function projectRevenue(bid: Pick<Bid, 'status' | 'bid_value'>, award: Pick<BidAward, 'contract_amount'> | null, changes: Pick<ChangeOrder, 'id' | 'status' | 'amount'>[], revisionAmount: number | null, workingAmount: number, unavailable = false): ProjectRevenue {
  if (bid.status === 'won') {
    if (unavailable) return { amount: null, source: 'unavailable', original: null, approvedChanges: null, note: 'Accepted contract could not be loaded. No estimate substituted.' }
    if (award) {
      const amount = contractBeforeChange(award, changes)
      return { amount, source: amount == null ? 'unavailable' : 'accepted', original: Number(award.contract_amount), approvedChanges: amount == null ? null : cents(amount - Number(award.contract_amount)), note: amount == null ? 'An approved change order is missing its locked amount.' : 'Accepted contract plus approved change orders, before tax.' }
    }
    if (revisionAmount != null) return { amount: cents(revisionAmount), source: 'revision', original: null, approvedChanges: null, note: 'Award not recorded — latest proposal value is provisional.' }
    if (bid.bid_value != null) return { amount: cents(Number(bid.bid_value)), source: 'estimated-value', original: null, approvedChanges: null, note: 'Award not recorded — estimated job value is provisional.' }
    return { amount: cents(workingAmount), source: 'working', original:null, approvedChanges:null, note: 'Award not recorded — working estimate is provisional.' }
  }
  return { amount: cents(workingAmount), source: 'working', original: null, approvedChanges: null, note: 'Working estimate — contract not awarded.' }
}

export function revenueProfit(amount: number | null, cost: number) {
  const profit = amount == null ? null : cents(amount - cost)
  return { profit, margin: amount != null && amount > 0 && profit != null ? profit / amount : null }
}
