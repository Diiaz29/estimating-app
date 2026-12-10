import { describe, expect, it } from 'vitest'
import { jobContractTotal, jobContractValues } from './jobContractValues'

describe('jobs contract values', () => {
  it('uses awarded totals including accepted options, locked approved changes and credits, without drafts or other jobs', () => {
    const values = jobContractValues([
      {bid_id:'a',contract_amount:19222.11},
      {bid_id:'b',contract_amount:25000},
      {bid_id:'c',contract_amount:0},
    ], [
      {bid_id:'a',id:'1',status:'approved',amount:8312.92},
      {bid_id:'a',id:'2',status:'approved',amount:-100},
      {bid_id:'a',id:'3',status:'draft',amount:5000},
      {bid_id:'b',id:'4',status:'approved',amount:500},
      {bid_id:'not-awarded',id:'5',status:'approved',amount:30},
    ])
    expect(values).toEqual(new Map([['a',27435.03],['b',25500],['c',0]]))
    expect(jobContractTotal([...values.values()])).toBe(52935.03)
  })
  it('does not replace an incomplete approved ledger with a proposal or live estimate', () => {
    const values = jobContractValues([{bid_id:'a',contract_amount:100}], [{bid_id:'a',id:'1',status:'approved',amount:null}])
    expect(values.has('a')).toBe(true)
    expect(values.get('a')).toBeNull()
    expect(jobContractTotal([values.get('a')!,20])).toBe(20)
  })
})
