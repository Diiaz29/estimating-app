import type { ChangeOrder } from './types'

export interface AcceptedOption { key: string; label: string; amount: number }
export interface AwardRevision {
  id: string
  rev_number: number
  contract_amount: number
  snapshot?: { display?: { areas?: { name: string; is_alternate: boolean; change_order?: boolean; option_all_in?: number | null; total: number }[] } }
}
export interface BidAward {
  bid_id: string
  revision_number: number | null
  proposal_amount: number
  selected_options: AcceptedOption[]
  contract_amount: number
  updated_at?: string
}

export function cents(n: number): number { return (n < 0 ? -1 : 1) * Math.round((Math.abs(n) + Number.EPSILON) * 100) / 100 }

export function proposalOptions(revision: AwardRevision): AcceptedOption[] {
  return (revision.snapshot?.display?.areas ?? []).flatMap((area, index) =>
    area.is_alternate && !area.change_order
      ? [{ key: String(index), label: area.name, amount: cents(Number(area.option_all_in ?? area.total)) }]
      : [],
  )
}

export function awardedTotal(proposal: number, options: AcceptedOption[]): number {
  return cents(cents(proposal) + options.reduce((sum, option) => sum + cents(option.amount), 0))
}

/** All approved changes, regardless of draft numbering; approval order is the
 * contract chronology. Never recalculate accepted amounts from live pricing. */
export function contractBeforeChange(award: Pick<BidAward, 'contract_amount'> | null, changes: Pick<ChangeOrder, 'id' | 'status' | 'amount'>[], excludeId?: string): number | null {
  if (!award || award.contract_amount == null || !Number.isFinite(Number(award.contract_amount))) return null
  const approved = changes.filter(c => c.status === 'approved' && c.id !== excludeId)
  if (approved.some(c => c.amount == null || !Number.isFinite(Number(c.amount)))) return null
  return cents(Number(award.contract_amount) + approved.reduce((sum, co) => sum + cents(Number(co.amount)), 0))
}

export interface ContractBreakdown {
  /** Negotiated difference from proposal plus options; 0 when they match. */
  negotiated: number
  /** Null when an approved change order has no usable amount. */
  changes: number | null
  changeCount: number
  current: number | null
}

/** How the current contract adds up, line by line, from the recorded amounts. */
export function contractBreakdown(award: BidAward, changes: Pick<ChangeOrder, 'id' | 'status' | 'amount'>[] | null): ContractBreakdown {
  const accepted = cents(Number(award.contract_amount))
  const current = changes && contractBeforeChange(award, changes)
  return {
    negotiated: cents(accepted - awardedTotal(Number(award.proposal_amount), award.selected_options)),
    changes: current == null ? null : cents(current - accepted),
    changeCount: changes?.filter(c => c.status === 'approved').length ?? 0,
    current,
  }
}
