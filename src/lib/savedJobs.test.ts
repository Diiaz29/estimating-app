import { describe, expect, it } from 'vitest'
import noSignalPage from '../../mobile/web/offline.html?raw'
import { shortcutPath } from './appShortcuts'
import { buildSavedJobs } from './savedJobs'
import { toFile } from './sharedFiles'

// The page that ships inside the phone app has its script in it, because Android serves only that one file with no signal.
const script = /<script type="module">([\s\S]*?)<\/script>/.exec(noSignalPage)![1]
const { dateLine, savedLine, telLink } = await import(/* @vite-ignore */ `data:text/javascript,${encodeURIComponent(script)}`)

const now = new Date(2027, 0, 2, 9, 5)
const job = (id: string, name: string) => ({ id, name, job_number: `27-${id}`, address: ' 1 Main St ' })
const gc = (bid_id: string, id: string, won_through: boolean) => ({ bid_id, won_through, customer: { id, company: `GC ${id}`, phone: '555-0100' } })

describe('the page for no signal', () => {
  it('asks for no other file', () => expect(noSignalPage).not.toMatch(/<(script|img|link)[^>]*\s(src|href)=/))
})

describe('the copy kept for no signal', () => {
  const copy = buildSavedJobs(
    [job('1', 'Later'), job('2', 'Sooner')],
    [
      { bid_id: '1', kind: 'install', event_date: '2027-01-20', end_date: '2027-01-22' },
      { bid_id: '2', kind: 'ship', event_date: '2027-01-04', end_date: '2027-01-04' },
      { bid_id: '2', kind: 'ship', event_date: '2026-12-01', end_date: '2026-12-01' },
    ] as Parameters<typeof buildSavedJobs>[1],
    [gc('1', 'a', false), gc('1', 'b', true), gc('2', 'a', false)],
    [{ customer_id: 'b', name: 'Sam', role: 'Super', phone: null }, { customer_id: 'a', name: 'Lee', role: null, phone: '555-0101' }],
    now,
  )
  it('puts the soonest job first and leaves out dates that are over', () => {
    expect(copy.jobs.map(j => j.name)).toEqual(['Sooner', 'Later'])
    expect(copy.jobs[0].dates.map(d => d.from)).toEqual(['2027-01-04'])
    expect(copy.jobs[0].address).toBe('1 Main St')
  })
  it('keeps only the contractor a job was won through, when that is known', () => {
    expect(copy.jobs[1].people.map(p => p.name)).toEqual(['GC b', 'Sam'])
    expect(copy.jobs[0].people.map(p => p.name)).toEqual(['GC a', 'Lee'])
  })
})

describe('the page inside the app that shows it', () => {
  it('words dates for the day it is opened, not the day it was saved', () => {
    expect(dateLine({ from: '2027-01-04', to: '2027-01-04' }, '2027-01-04')).toBe('Today')
    expect(dateLine({ from: '2027-01-04', to: '2027-01-06' }, '2027-01-05')).toMatch(/^Now, until .*Jan 6/)
    expect(dateLine({ from: '2027-01-04', to: '2027-01-06' }, '2027-01-02')).toMatch(/Jan 4 to .*Jan 6/)
    expect(dateLine({ from: '2027-01-04', to: '2027-01-04' }, '2027-01-05')).toBeNull()
  })
  it('says when the copy was saved', () => {
    expect(savedLine(now.toISOString(), now)).toMatch(/^Saved today at 9:05/)
    expect(savedLine(new Date(2026, 11, 30, 9).toISOString(), now)).toMatch(/^Saved Wed, Dec 30/)
  })
  it('only dials real numbers', () => {
    expect(telLink('(555) 010-0000 ext 4')).toBe('tel:5550100000,4')
    expect(telLink('+1 555.010.0000')).toBe('tel:+15550100000')
    expect(telLink('ask Sam')).toBeNull()
  })
})

it('opens only the pages the icon has shortcuts for', () => {
  expect(shortcutPath('spotonbid://open/receipts')).toBe('/receipts')
  expect(shortcutPath('spotonbid://open/constructor')).toBeNull()
  expect(shortcutPath('https://example.com/receipts')).toBeNull()
})

it('turns a shared file back into the same bytes', async () => {
  const file = toFile({ name: 'a.pdf', type: 'application/pdf' }, btoa('hi\xff'))
  expect([file.name, file.type, [...new Uint8Array(await file.arrayBuffer())]]).toEqual(['a.pdf', 'application/pdf', [104, 105, 255]])
})
