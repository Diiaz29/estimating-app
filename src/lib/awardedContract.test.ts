import { describe, expect, it } from 'vitest'
import { awardedTotal, contractBeforeChange, proposalOptions } from './awardedContract'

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
