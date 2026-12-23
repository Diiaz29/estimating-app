import { describe, expect, it } from 'vitest'
import { agreementScope, finishLines, priceGoodUntil, proposalStep, scopeWording } from './proposalDocument'

describe('scope wording', () => {
  it('only promises what the price covers', () => {
    expect(agreementScope('Acme', true, true)).toBe('Vendor shall furnish all labor, materials, equipment, fabrication, delivery, and installation as described in the referenced Acme estimate (incorporated by reference).')
    expect(agreementScope('Acme', false, true)).toContain('equipment, fabrication, and delivery as described')
    expect(agreementScope('Acme', false, true)).toMatch(/Installation is by others\.$/)
    expect(agreementScope('Acme', true, false)).toMatch(/fabrication, and installation as .* Delivery is by others\.$/)
    expect(agreementScope('Acme', false, false)).toMatch(/equipment, and fabrication as .* Delivery and installation are by others\.$/)
    expect(scopeWording(false, false)).toContain('furnished only')
  })
})

describe('finishes', () => {
  it('uses plain words and numbers only what repeats', () => {
    expect(finishLines([{ slot: 'CABINET_LAM', name: 'Oak' }, { slot: 'PLAM 1', name: 'Gray' }, { slot: 'SS 1', name: 'White' }, { slot: 'SS 2', name: 'Black' }]))
      .toEqual(['Cabinet laminate: Oak', 'Countertop laminate: Gray', 'Solid surface 1: White', 'Solid surface 2: Black'])
  })
  it('keeps names that are already plain', () => {
    expect(finishLines([{ slot: 'Base cabinet laminate', name: 'Oak' }])).toEqual(['Base cabinet laminate: Oak'])
  })
})

describe('price good until', () => {
  const day = new Date(2026, 11, 23, 15)
  const until = (...terms: string[]) => priceGoodUntil(terms, day)?.toDateString() ?? null
  it('follows the written terms', () => {
    expect(until('Payment NET 30 days from invoice date.\nPricing valid for 45 days.', 'Pricing valid for 45 days. Cancellation within 2 weeks may incur charges.')).toBe('Sat Feb 06 2027')
    expect(until('This proposal is good for thirty (30) calendar days')).toBe('Fri Jan 22 2027')
  })
  it('stays quiet when the terms are silent, unclear or disagree', () => {
    expect(until('Payment NET 30 days from invoice date.')).toBeNull()
    expect(until('Pricing valid for 30 business days.')).toBeNull()
    expect(until('Pricing valid for 30 days.', 'Prices held 60 days.')).toBeNull()
  })
})

describe('proposal steps', () => {
  it('walks from review to sent', () => {
    const at = (stage: Parameters<typeof proposalStep>[0]['stage'], sent = false, saved = false) => proposalStep({ stage, sent, saved })
    expect([at(null), at('changes_requested'), at('ready'), at('approved'), at('signed'), at('signed', false, true), at('signed', true)]).toEqual([0, 0, 0, 1, 2, 3, 4])
  })
  it('starts over when a sent bid goes back through review', () => {
    expect(proposalStep({ stage: null, sent: true, saved: false })).toBe(4)
    expect(proposalStep({ stage: 'ready', sent: true, saved: false })).toBe(0)
  })
})
