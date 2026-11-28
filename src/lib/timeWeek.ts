import { parseDay, toDay } from './schedule'

/** A full week in local calendar days, including daylight-saving weeks. */
export function timeWeek(day: string, offset = 0, weekStartsOn: 'monday' | 'sunday' = 'monday') {
  const start = parseDay(day)
  const daysSinceWeekStart = (start.getDay() + (weekStartsOn === 'monday' ? 6 : 0)) % 7
  start.setDate(start.getDate() - daysSinceWeekStart + offset * 7)
  const end = new Date(start)
  end.setDate(end.getDate() + 6)
  return { start: toDay(start), end: toDay(end) }
}
