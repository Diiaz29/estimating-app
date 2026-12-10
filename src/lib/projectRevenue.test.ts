import { describe,it,expect } from 'vitest'
import { projectRevenue, revenueProfit } from './projectRevenue'

describe('project contract revenue',()=>{
  const bid = {status:'won' as const,bid_value:99999}
  const changes = [{id:'a',status:'approved' as const,amount:8312.92},{id:'b',status:'approved' as const,amount:-100},{id:'c',status:'draft' as const,amount:5000}]
  it('does not reprice accepted revenue, and derives profit from that revenue',()=>{
    const r = projectRevenue(bid,{contract_amount:19222.11},changes,21370.49,28377.22)
    expect(r).toMatchObject({source:'accepted',amount:27435.03,original:19222.11,approvedChanges:8212.92})
    expect(revenueProfit(r.amount,20000).profit).toBe(7435.03)
    expect(revenueProfit(r.amount,20000).margin).toBeCloseTo(7435.03/27435.03)
  })
  it('preserves provisional legacy values and non-awarded working estimate',()=>{
    expect(projectRevenue(bid,null,changes,21370.49,28377.22)).toMatchObject({source:'revision',amount:21370.49})
    expect(projectRevenue(bid,null,changes,null,28377.22)).toMatchObject({source:'estimated-value',amount:99999})
    expect(projectRevenue({...bid,status:'working'},null,changes,21370.49,28377.22)).toMatchObject({source:'working',amount:28377.22})
  })
  it('never substitutes an estimate for an unavailable recorded contract',()=>{
    expect(projectRevenue(bid,{contract_amount:100},[{id:'a',status:'approved',amount:null}],21370,99999).amount).toBeNull()
    expect(projectRevenue(bid,null,[],21370,99999,true).amount).toBeNull()
    expect(revenueProfit(null,100)).toEqual({profit:null,margin:null})
    expect(projectRevenue(bid,{contract_amount:0},[],21370,99999).amount).toBe(0)
  })
})
