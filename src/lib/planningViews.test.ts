import { describe, expect, it } from 'vitest'
import type { CalendarEvent } from './calendar'
import { defaultCrew, peakDays, readAvailability, readCrewSettings, regularHours, testSchedule, workloadLevel } from './crewAvailability'
import type { CapacityWeek } from './capacity'
import { groupProfit, periodOf, reportTotals, type CompletedJob } from './profitReport'

describe('local capacity planning', () => {
  it('restores crew settings including weekend days, decimal shifts and an unavailable crew', () => {
    const settings = { shop: 3, install: 0, hours: 7.35, days: [0, 1, 4] }
    const crew = readCrewSettings(JSON.stringify(settings))
    expect(crew).toEqual(settings)
    expect(regularHours(crew, crew.days.length)).toEqual({ shop: 66.15, install: 0 })
  })

  it('falls back to normal staffing for damaged data or settings that cannot advance the schedule', () => {
    expect(readCrewSettings(null)).toEqual(defaultCrew)
    expect(readCrewSettings('invalid')).toEqual(defaultCrew)
    for (const invalid of [
      { shop: -1 }, { install: 1.5 }, { shop: '3' }, { hours: 0 }, { hours: 25 }, { hours: 1.001 },
      { days: [] }, { days: [1, 1] }, { days: [7] }, { days: [0.5] }, { days: null },
    ]) {
      expect(readCrewSettings(JSON.stringify({ ...defaultCrew, ...invalid }))).toEqual(defaultCrew)
    }
    expect(regularHours(defaultCrew, 5)).toEqual({ shop: 80, install: 160 })
  })

  it('restores only valid Sunday overrides and keeps explicit closures', () => {
    const hours = { '2026-12-20': { shop: 0, install: 132.5 }, '2026-12-27': { install: 160 } }
    expect(readAvailability(JSON.stringify({
      ...hours, '2026-12-27': { shop: -1, install: 160 }, '2026-12-21': { shop: 3 },
      '2026-11-36': { shop: 1 }, '2027-01-03': { shop: '70' },
    }))).toEqual(hours)
    expect(readAvailability('broken')).toEqual({})
    expect(readAvailability(null)).toEqual({})
  })

  it('distinguishes full, closed and overbooked weeks', () => {
    expect(workloadLevel(0, 0)).toBe('Closed')
    expect(workloadLevel(1, 0)).toBe('Overbooked')
    expect(workloadLevel(72, 80)).toBe('Nearly full')
    expect(workloadLevel(80, 80)).toBe('Full')
    expect(workloadLevel(71, 80)).toBe('Available')
  })

  it('checks daily overlaps even if the weekly total fits', () => {
    const regular = { shop: 16, install: 32 }
    const days = [{ planned: regular, regular }, { planned: { shop: 17, install: 0 }, regular }]
    expect(peakDays({ days } as CapacityWeek)).toEqual([days[1]])
  })

  it('tries dates on one job without changing the calendar, unrelated jobs or custom events', () => {
    const common = { event_date: '2026-12-01', title: 'Event', notes: '', event_time: null, bid_id: 'a' }
    const events: CalendarEvent[] = [
      { ...common, id: 'ship', kind: 'build' }, { ...common, id: 'fit', kind: 'install' },
      { ...common, id: 'walk', kind: 'custom' }, { ...common, id: 'next', kind: 'install', bid_id: 'b' },
    ]
    const before = structuredClone(events)
    const trial = testSchedule(events, { id: 'a', ready: '2027-01-06', install: '2027-01-13' })
    expect(trial.slice(0, 2)).toEqual(before.slice(2))
    expect(trial.slice(2)).toMatchObject([
      { bid_id: 'a', kind: 'build', event_date: '2027-01-06', end_date: '2027-01-06' },
      { bid_id: 'a', kind: 'install', event_date: '2027-01-13', end_date: '2027-01-13' },
    ])
    expect(testSchedule(events, { id: 'a', ready: '2027-01-06', install: '' })).toHaveLength(3)
    expect(events).toEqual(before)
  })
})

describe('historical profit summaries', () => {
  const confirmed = {
    contractorId: 'a', contractor: 'Acme', completedOn: '2026-12-19',
    revenue: 100, actualProfit: 0, recordedCost: 100, actualMargin: 0, estimatedMargin: 0.25,
    costsComplete: true, complete: true, hours: [],
  } as unknown as CompletedJob
  const provisional = { ...confirmed, complete: false, contractorId: 'b', contractor: 'B',
    actualProfit: -5, actualMargin: -0.05, estimatedMargin: null, recordedCost: 105, completedOn: '2027-01-02' }
  const missing = { ...confirmed, contractorId: 'c', contractor: 'C', complete: false, costsComplete: false,
    actualProfit: null, actualMargin: null, recordedCost: 8 }
  const jobs = [missing, provisional, confirmed]

  it('always shows recorded expenses and pairs only comparable margins, even with provisional profit on', () => {
    expect(reportTotals(jobs, false)).toMatchObject({ count: 1, profit: 0, revenue: 100, recordedCosts: 213 })
    expect(reportTotals(jobs, true)).toMatchObject({
      count: 2, profit: -5, revenue: 200, provisional: 1, recordedCosts: 213,
      pairedCount: 1, pairedEstimate: 0.25, pairedActual: 0,
    })
    expect(reportTotals([missing], true)).toMatchObject({ profit: null, revenue: null, pairedActual: null })
  })

  it('ranks losses ahead of unknown profits and groups on completion date', () => {
    expect(groupProfit(jobs, 'contractor', true).map(g => g.key)).toEqual(['a', 'b', 'c'])
    expect(groupProfit(jobs, 'quarter', true).map(g => g.key)).toEqual(['2027 Q1', '2026 Q4'])
    expect(groupProfit(jobs, 'year', false).map(g => g.profit)).toEqual([null, 0])
    expect(periodOf('2026-03-31', 'month')).toBe('2026-03')
    expect(periodOf('2026-04-01', 'quarter')).toBe('2026 Q2')
  })

  it('counts a job once when both crews go over, excluding absent comparisons', () => {
    const shop = { key: 'shop' as const, label: 'Shop', estimated: 4, actual: 6, manual: false }
    const install = { ...shop, key: 'install' as const, label: 'Install' }
    const totals = reportTotals([confirmed, { ...missing, hours: [shop, install] },
      { ...provisional, hours: [{ ...shop, actual: 3 }] }], false)
    expect(totals).toMatchObject({ laborCount: 2, laborOver: 1 })
  })
})
