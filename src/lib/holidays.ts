import { parseDay, toDay } from './schedule'

export interface Holiday { day: string; name: string | null }
export interface HolidayGroup { start: string; end: string; name: string; days: string[] }

const MAX_DAYS = 31

function addDays(day: string, count: number) {
  const date = parseDay(day)
  date.setDate(date.getDate() + count)
  return toDay(date)
}

function realDay(day: string) {
  return /^20\d{2}-\d{2}-\d{2}$/.test(day) && toDay(parseDay(day)) === day
}

/** Every day from start to end, weekends included, because some crews work them. */
export function daysBetween(start: string, end: string): string[] {
  const days: string[] = []
  for (let day = start; day <= end; day = addDays(day, 1)) days.push(day)
  return days
}

export type HolidayField = 'name' | 'start' | 'end'

export function checkHoliday(name: string, start: string, end: string): { field: HolidayField; message: string } | null {
  if (!name.trim()) return { field: 'name', message: 'Enter a name, such as Thanksgiving.' }
  if (!realDay(start)) return { field: 'start', message: 'Choose the first day off.' }
  if (!end) return null
  if (!realDay(end)) return { field: 'end', message: 'Choose a valid last day, or leave it empty.' }
  if (end < start) return { field: 'end', message: 'The last day must be on or after the first day.' }
  if (addDays(start, MAX_DAYS - 1) < end) return { field: 'end', message: `Add up to ${MAX_DAYS} days at a time.` }
  return null
}

/** Days in a row with the same name read as one closure. */
export function groupHolidays(holidays: Holiday[]): HolidayGroup[] {
  const groups: HolidayGroup[] = []
  for (const { day, name } of [...holidays].sort((a, b) => a.day.localeCompare(b.day))) {
    const label = name?.trim() || 'Holiday'
    const last = groups.at(-1)
    if (last && last.name === label && addDays(last.end, 1) === day) {
      last.end = day
      last.days.push(day)
    } else groups.push({ start: day, end: day, name: label, days: [day] })
  }
  return groups
}

/** The nth given weekday of a month, or the last one when nth is 0. */
function weekdayOf(year: number, month: number, weekday: number, nth: number) {
  if (nth === 0) {
    const last = new Date(year, month + 1, 0)
    last.setDate(last.getDate() - (last.getDay() - weekday + 7) % 7)
    return toDay(last)
  }
  const first = new Date(year, month, 1)
  return toDay(new Date(year, month, 1 + (weekday - first.getDay() + 7) % 7 + (nth - 1) * 7))
}

/** A fixed date that lands on a weekend is usually taken on the nearest weekday. */
function observed(year: number, month: number, date: number, name: string): Holiday {
  const actual = new Date(year, month, date)
  const shift = actual.getDay() === 6 ? -1 : actual.getDay() === 0 ? 1 : 0
  return { day: addDays(toDay(actual), shift), name: shift ? `${name} (observed)` : name }
}

/** Holidays many US shops close for, from today through one year ahead. Suggestions only: nothing is off until it is added. */
export function commonHolidays(today: string): { day: string; name: string }[] {
  const year = Number(today.slice(0, 4))
  const until = addDays(today, 365)
  return [year, year + 1, year + 2].flatMap(y => {
    const thanksgiving = weekdayOf(y, 10, 4, 4)
    return [
      observed(y, 0, 1, 'New Year’s Day'),
      { day: weekdayOf(y, 4, 1, 0), name: 'Memorial Day' },
      observed(y, 6, 4, 'Independence Day'),
      { day: weekdayOf(y, 8, 1, 1), name: 'Labor Day' },
      { day: thanksgiving, name: 'Thanksgiving Day' },
      { day: addDays(thanksgiving, 1), name: 'Day after Thanksgiving' },
      observed(y, 11, 25, 'Christmas Day'),
    ] as { day: string; name: string }[]
  }).filter(h => h.day >= today && h.day < until).sort((a, b) => a.day.localeCompare(b.day))
}
