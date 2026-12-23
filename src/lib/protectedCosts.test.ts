import { describe, expect, it, vi } from 'vitest'
import { approvalToSave, readRevisions, withChangeOrderCosts } from './protectedCosts'
import type { Bid, ChangeOrderAddedCosts } from './types'

vi.mock('./supabase', () => ({ supabase: null }))

const details: ChangeOrderAddedCosts = {
  itemSubtotal: 100, shopHours: 2, installHours: 1,
  adders: [{ key: 'install', label: 'Install', price: 70, enabled: true }, { key: 'delivery', label: 'Delivery', price: 20, enabled: false }],
}
const bid = { id: 'b', adders: { change_orders: { a: { enabled: {}, approved: details }, draft: { enabled: {} } } } } as unknown as Bid

describe('protected costs', () => {
  it('asks the database to finish an approval only when the hourly cost is hidden', () => {
    expect(approvalToSave(details, { price_shop_rate: 80 }).costs_pending).toBe(true)
    expect(approvalToSave(details, { cost_shop_rate: 0 })).toBe(details)
  })
  it('puts frozen change order costs back without changing prices or the source bid', () => {
    const merged = withChangeOrderCosts(bid, [
      { change_order_id: 'a', install_labor_cost: 45, adder_costs: { install: 47 } },
      { change_order_id: 'draft', install_labor_cost: 9, adder_costs: {} },
    ]).adders.change_orders!
    expect(merged.a.approved).toMatchObject({ installLaborCost: 45, adders: [{ price: 70, cost: 47 }, { price: 20, cost: 0 }] })
    expect(merged.draft.approved).toBeUndefined()
    expect(details.adders[0].cost).toBeUndefined()
    expect(withChangeOrderCosts(bid, [])).toBe(bid)
  })
  it('reads the revisions table only when the protected view is missing', async () => {
    const run = async (code?: string) => {
      const tables: string[] = []
      await readRevisions(async table => { tables.push(table); return { error: table === 'revision_records' && code ? { code } : null } })
      return tables
    }
    expect(await run()).toEqual(['revision_records'])
    expect(await run('PGRST205')).toEqual(['revision_records', 'revisions'])
    expect(await run('42501')).toEqual(['revision_records'])
  })
})
