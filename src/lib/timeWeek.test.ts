import { describe, expect, it } from 'vitest'
import { timeWeek } from './timeWeek'

describe('timeWeek', () => {
  it('includes Sunday and Saturday in the same week', () => {
    const week = { start: '2026-11-22', end: '2026-11-28' }
    expect(timeWeek('2026-11-22')).toEqual(week)
    expect(timeWeek('2026-11-28')).toEqual(week)
    expect(timeWeek('2026-11-29')).toEqual({ start: '2026-11-29', end: '2026-12-05' })
  })

  it('moves through year boundaries without gaps', () => {
    expect(timeWeek('2027-01-01')).toEqual({ start: '2026-12-27', end: '2027-01-02' })
    expect(timeWeek('2026-12-27', 1)).toEqual({ start: '2027-01-03', end: '2027-01-09' })
    expect(timeWeek('2027-01-03', -1)).toEqual({ start: '2026-12-27', end: '2027-01-02' })
  })
  it('uses calendar days across daylight-saving changes and leap days', () => {
    expect(timeWeek('2026-03-08')).toEqual({ start: '2026-03-08', end: '2026-03-14' })
    expect(timeWeek('2026-11-01')).toEqual({ start: '2026-11-01', end: '2026-11-07' })
    expect(timeWeek('2028-02-29')).toEqual({ start: '2028-02-27', end: '2028-03-04' })
  })
})
