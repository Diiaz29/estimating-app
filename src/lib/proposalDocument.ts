import type { ReviewStage } from './bidReview'
import { slotLabel } from './cabinetLaminate'

/** What the price covers, following the bid's install and delivery toggles. */
export function scopeWording(install: boolean, delivery: boolean): string {
  if (install && delivery) return 'millwork furnished, delivered & installed'
  if (!install && delivery) return 'millwork furnished & delivered — installation by others'
  if (install && !delivery) return 'millwork furnished & installed — delivery by others'
  return 'millwork furnished only — customer pickup at our shop, installation by others'
}

/** The same scope as a sentence for the agreement, so the page the customer
 * signs never promises more than the price covers. */
export function agreementScope(company: string, install: boolean, delivery: boolean): string {
  const work = install && delivery ? 'fabrication, delivery, and installation' : delivery ? 'fabrication, and delivery' : install ? 'fabrication, and installation' : 'and fabrication'
  const others = install && delivery ? '' : delivery ? ' Installation is by others.' : install ? ' Delivery is by others.' : ' Customer picks up at our shop. Delivery and installation are by others.'
  return `Vendor shall furnish all labor, materials, equipment, ${work} as described in the referenced ${company} estimate (incorporated by reference).${others}`
}

/** Finishes in customer words. A number is only kept to tell two of a kind apart. */
export function finishLines(finishes: readonly { slot: string; name: string }[]): string[] {
  const kind = (slot: string) => slotLabel(slot).replace(/ \d+$/, '')
  return finishes.map(f => {
    const alone = finishes.filter(other => kind(other.slot) === kind(f.slot)).length === 1
    return `${alone ? kind(f.slot) : slotLabel(f.slot)}: ${f.name}`
  })
}

/** The last day the price holds, read from the written terms ("Pricing valid
 * for 30 days") so the date can never disagree with them. Null when the terms
 * give no number of days, or give two different ones. */
export function priceGoodUntil(terms: readonly (string | undefined)[], presented: Date): Date | null {
  const days = new Set(terms.flatMap(text => (text ?? '').split(/\n|\.\s/)).flatMap(sentence => {
    const match = /\b(?:pric\w*|proposal|estimate|quote|bid)\b.*?\b(?:valid|good|firm|held|honou?red)\b\D*?(\d+)\)?\s+(?:calendar\s+)?days?\b/i.exec(sentence)
    return match ? [Number(match[1])] : []
  }))
  if (days.size !== 1) return null
  return new Date(presented.getFullYear(), presented.getMonth(), presented.getDate() + [...days][0])
}

export const PROPOSAL_STEPS = ['Review', 'Sign', 'Save PDF', 'Mark sent'] as const

/** Which step a proposal is on. Past the last one means it is out the door. */
export function proposalStep({ stage, sent, saved }: { stage: ReviewStage | null; sent: boolean; saved: boolean }): number {
  if (sent && (stage === null || stage === 'signed')) return PROPOSAL_STEPS.length
  if (stage === 'signed') return saved ? 3 : 2
  return stage === 'approved' ? 1 : 0
}
