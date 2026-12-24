import { describe, expect, it } from 'vitest'
import { PLAN_SCHEMA, realDate, tidyPlanDetails } from '../../supabase/functions/_shared/plan-details'
import { drivingMiles, streetAddress } from '../../supabase/functions/_shared/distance'

describe('plan details', () => {
  it('keeps real dates and drops made-up ones', () => {
    expect(realDate('2026-11-20')).toBe('2026-11-20')
    for (const bad of ['2026-02-30', '11/20/2026', '1926-11-20', '', null, 20261120]) expect(realDate(bad)).toBeNull()
  })
  it('survives a reply with missing or wrong parts', () => {
    const d = tidyPlanDetails({ project_name: '  Suite\n 1400 ', bid_due_time: '25:00', rooms: [{ name: 'Lobby', sheet: null }, { name: ' ' }, null], finishes: 'none', watch_outs: ['', 'AWI custom grade'] })
    expect(d.project_name).toBe('Suite 1400')
    expect(d.address).toBeNull()
    expect(d.bid_due_time).toBeNull()
    expect(d.rooms).toEqual([{ name: 'Lobby', sheet: null, scope: '' }])
    expect(d.finishes).toEqual([])
    expect(d.watch_outs).toEqual(['AWI custom grade'])
    expect(tidyPlanDetails(null).rooms).toEqual([])
  })
  it('asks for every field it tidies', () => {
    expect(Object.keys(tidyPlanDetails({})).sort()).toEqual([...PLAN_SCHEMA.required].sort())
  })
})

describe('streetAddress', () => {
  it.each([
    ['17950 Preston Rd, Suite #750, Dallas, TX 75252', '17950 Preston Rd, Dallas, TX 75252'],
    ['4514 Cole Avenue, Suites 550 & 575 Dallas, TX 75205', '4514 Cole Avenue, Dallas, TX 75205'],
    ['2400 Lakeside Blvd. suite #500, Richardson, TX 75082', '2400 Lakeside Blvd., Richardson, TX 75082'],
    ['1720 Lakepointe Drive Suite 100 Lewisville, TX 75057', '1720 Lakepointe Drive Lewisville, TX 75057'],
    ['3216 Parkside Ct. Caddo Mills, TX  75135 United States', '3216 Parkside Ct. Caddo Mills, TX 75135'],
    ['701 E Interstate 30, Rockwall, TX 75087', '701 E Interstate 30, Rockwall, TX 75087'],
    ['100 Main St, 2nd Floor, Unit B, Plano, TX', '100 Main St, Plano, TX'],
    ['55 Building Trades Way, Plano, TX', '55 Building Trades Way, Plano, TX'],
  ])('%s', (input, output) => expect(streetAddress(input)).toBe(output))
})

describe('drivingMiles', () => {
  const place = (x: number, y: number, matchedAddress: string) => ({ matchedAddress, coordinates: { x, y } })
  const maps = (site: unknown[], route: unknown) => async (url: string) =>
    url.includes('osrm') ? route : { result: { addressMatches: new URL(url).searchParams.get('address')!.startsWith('1 Shop') ? [place(-96.3, 32.9, 'SHOP')] : site } }
  const road = { code: 'Ok', routes: [{ distance: 56811 }] }

  it('gives one-way road miles', async () => {
    expect(await drivingMiles('1 Shop Rd', '9 Site St', maps([place(-96.8, 33, 'SITE')], road))).toEqual({ ok: true, miles: 35.3, matched: 'SITE' })
  })
  it('never guesses: no match, two cities, no road or no answer all say so', async () => {
    const dead = async () => { throw new Error('down') }
    for (const get of [maps([], road), maps([place(-96.8, 33, 'A'), place(-97.7, 30.2, 'B')], road), maps([place(-96.8, 33, 'A')], { code: 'NoRoute' }), dead])
      expect((await drivingMiles('1 Shop Rd', '9 Site St', get)).ok).toBe(false)
  })
})
