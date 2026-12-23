import { describe, expect, it } from 'vitest'
import { awardedTotal, cents, contractBeforeChange, contractBreakdown, proposalOptions } from './awardedContract'

describe('accepted contracts', () => {
  it('uses the exact accepted revision and all-in selected options, not change order alternatives', () => {
    const options = proposalOptions({id:'r2',rev_number:2,contract_amount:19222.113641139335,snapshot:{display:{areas:[
      {name:'Base',is_alternate:false,total:12000},
      {name:'Optional storage',is_alternate:true,total:400,option_all_in:625.125},
      {name:'Old option',is_alternate:true,total:200},
      {name:'Draft change',is_alternate:true,change_order:true,total:900},
    ]}}})
    expect(options).toEqual([{key:'1',label:'Optional storage',amount:625.13},{key:'2',label:'Old option',amount:200}])
    expect(awardedTotal(19222.113641139335,[options[0]])).toBe(19847.24)
  })
  it('adds locked approved changes only, including credits, regardless of numbering', () => {
    const award = {contract_amount:19222.11}
    const changes = [{id:'1',status:'draft' as const,amount:null},{id:'3',status:'approved' as const,amount:8312.92},{id:'2',status:'approved' as const,amount:-100}]
    expect(contractBeforeChange(award,changes)).toBe(27435.03)
    expect(contractBeforeChange(award,changes,'3')).toBe(19122.11)
    expect(contractBeforeChange(award,[])).toBe(19222.11)
  })
  it('does not silently use live pricing when acceptance or locked CO amount is missing', () => {
    expect(contractBeforeChange(null,[])).toBeNull()
    expect(contractBeforeChange({contract_amount:0},[])).toBe(0)
    expect(contractBeforeChange({contract_amount:100},[{id:'x',status:'approved',amount:null}])).toBeNull()
  })
})

describe('contractBreakdown', () => {
  const award = { bid_id: 'b', revision_number: 2, proposal_amount: 1000.1, selected_options: [{ key: '0', label: 'Bench', amount: 200.2 }], contract_amount: 1150 }
  const change = (amount: number | null, status: 'approved' | 'draft' = 'approved') => ({ id: String(amount), status, amount })

  it('adds up to the current contract', () => {
    const parts = contractBreakdown(award, [change(75.5), change(-20), change(999, 'draft')])
    expect(parts).toEqual({ negotiated: -50.3, changes: 55.5, changeCount: 2, current: 1205.5 })
    expect(cents(1000.1 + 200.2 + parts.negotiated + parts.changes!)).toBe(parts.current)
  })
  it('shows no negotiated line when the amounts match', () => {
    expect(contractBreakdown({ ...award, contract_amount: 1200.3 }, []).negotiated).toBe(0)
  })
  it('never guesses at missing change order amounts', () => {
    expect(contractBreakdown(award, null).current).toBeNull()
    expect(contractBreakdown(award, [change(null)])).toMatchObject({ changes: null, current: null, changeCount: 1 })
  })
})
