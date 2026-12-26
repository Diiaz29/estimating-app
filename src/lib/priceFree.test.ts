import { afterEach, describe, expect, it } from 'vitest'
import { priceFree, setShopLogin } from './priceFree'

afterEach(() => setShopLogin(false))

describe('what the shop login reads', () => {
  it('leaves everyone else on the tables', () => {
    expect(priceFree('bids')).toBe('bids')
    expect(priceFree('finishes')).toBe('finishes')
  })
  it('reads the copies without prices for the shop', () => {
    setShopLogin(true)
    expect(priceFree('bids')).toBe('job_basics')
    expect(priceFree('line_items')).toBe('build_lines')
  })
})
