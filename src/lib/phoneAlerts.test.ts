import { describe, expect, it } from 'vitest'
import { alertChoices, alertPath, appVersion, canAlert } from './phoneAlerts'

describe('phone alerts', () => {
  it('are off in a browser', () => expect(canAlert).toBe(false))
  it('wait for an app version that is set up for them', () => {
    expect(appVersion('Mozilla/5.0 (iPhone) SpotOnBidApp/2')).toBe(2)
    expect(appVersion('Mozilla/5.0 (iPhone)')).toBe(0)
  })
  it('offer each role only what it can get', () => {
    expect(alertChoices('admin')).toHaveLength(8)
    expect(alertChoices('shop').map(c => c.kind)).toEqual(['dates', 'receipts'])
    expect(alertChoices('estimator').map(c => c.kind)).toContain('bid_due')
    expect(alertChoices('office').map(c => c.kind)).toEqual(['bid_status', 'follow_ups', 'dates', 'receipts'])
  })
  it('open only pages of this app', () => {
    expect(alertPath({ path: '/bids/1' })).toBe('/bids/1')
    for (const path of ['https://example.com', '//example.com', '/\\example.com', undefined]) expect(alertPath({ path })).toBeNull()
  })
})
