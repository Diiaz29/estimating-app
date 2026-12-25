import { describe, expect, it } from 'vitest'
import { checkHoliday, commonHolidays, daysBetween, groupHolidays } from './holidays'

describe('company holidays', () => {
  it('lists every day of a closure across a year end', () => {
    expect(daysBetween('2026-12-30', '2027-01-02')).toEqual(['2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'])
    expect(daysBetween('2026-12-25', '2026-12-25')).toEqual(['2026-12-25'])
  })

  it('explains what is wrong next to the right field', () => {
    expect(checkHoliday('Christmas', '2026-12-25', '')).toBeNull()
    expect(checkHoliday('Shutdown', '2026-12-24', '2027-01-01')).toBeNull()
    expect(checkHoliday(' ', '2026-12-25', '')?.field).toBe('name')
    expect(checkHoliday('Christmas', '', '')?.field).toBe('start')
    expect(checkHoliday('Christmas', '0002-12-25', '')?.field).toBe('start')
    expect(checkHoliday('Christmas', '2026-12-25', '2026-12-24')?.field).toBe('end')
    expect(checkHoliday('Typo', '2026-12-25', '2062-12-26')?.field).toBe('end')
  })

  it('shows days in a row with one name as one closure', () => {
    const groups = groupHolidays([
      { day: '2027-01-01', name: 'Shutdown' }, { day: '2026-12-31', name: 'Shutdown' },
      { day: '2026-12-25', name: 'Christmas' }, { day: '2027-01-02', name: null }, { day: '2027-01-04', name: 'Shutdown' },
    ])
    expect(groups.map(g => [g.name, g.start, g.end])).toEqual([
      ['Christmas', '2026-12-25', '2026-12-25'], ['Shutdown', '2026-12-31', '2027-01-01'],
      ['Holiday', '2027-01-02', '2027-01-02'], ['Shutdown', '2027-01-04', '2027-01-04'],
    ])
  })

  it('suggests a year of common holidays, moving weekend dates to a weekday', () => {
    expect(commonHolidays('2026-12-26')).toEqual([
      { day: '2027-01-01', name: 'New Year’s Day' },
      { day: '2027-05-31', name: 'Memorial Day' },
      { day: '2027-07-05', name: 'Independence Day (observed)' },
      { day: '2027-09-06', name: 'Labor Day' },
      { day: '2027-11-25', name: 'Thanksgiving Day' },
      { day: '2027-11-26', name: 'Day after Thanksgiving' },
      { day: '2027-12-24', name: 'Christmas Day (observed)' },
    ])
  })

  it('finds a New Year’s Day observed on the last day of the year before', () => {
    expect(commonHolidays('2027-12-28')[0]).toEqual({ day: '2027-12-31', name: 'New Year’s Day (observed)' })
  })
})
