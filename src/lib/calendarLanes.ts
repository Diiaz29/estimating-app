import { eventOnDay, type CalendarEvent } from './calendar'
import { parseDay } from './schedule'

export interface PlacedEvent {
  event: CalendarEvent
  /** first column of the week it covers, from 0 */
  start: number
  /** how many days of this week it covers */
  days: number
  /** row under the dates, from 0, shared only by events that don't overlap */
  lane: number
  /** false when the event began in an earlier week, or carries on into the next */
  begins: boolean
  ends: boolean
}

/** Lay out one week so an event lasting several days is a single bar across them. */
export function weekLanes(week: string[], events: CalendarEvent[]): PlacedEvent[] {
  const placed = events.flatMap(event => {
    const covered = week.filter(day => eventOnDay(event, day))
    if (!covered.length) return []
    return [{
      event, lane: 0, start: week.indexOf(covered[0]), days: covered.length,
      begins: event.event_date >= week[0], ends: (event.end_date ?? event.event_date) <= week[week.length - 1],
    }]
  })
  // Long events first within a day, so they stay near the top as they run on.
  placed.sort((a, b) => a.start - b.start || b.days - a.days || (a.event.event_time ?? '').localeCompare(b.event.event_time ?? '') || a.event.title.localeCompare(b.event.title))
  const freeFrom: number[] = []
  for (const item of placed) {
    const open = freeFrom.findIndex(column => column <= item.start)
    item.lane = open === -1 ? freeFrom.length : open
    freeFrom[item.lane] = item.start + item.days
  }
  return placed
}

/** "Day 2 of 3" for an event that lasts several days, otherwise nothing. */
export function dayOfEvent(event: CalendarEvent, day: string): string {
  const ordinal = (value: string) => Math.round(parseDay(value).getTime() / 86_400_000)
  const total = ordinal(event.end_date ?? event.event_date) - ordinal(event.event_date) + 1
  return total > 1 ? `Day ${ordinal(day) - ordinal(event.event_date) + 1} of ${total}` : ''
}

/** The next day a job has something on the calendar, counting one that is under way as today. */
export function nextEventDay(events: CalendarEvent[], jobId: string, today: string): string | null {
  const days = events.filter(event => event.bid_id === jobId && (event.end_date ?? event.event_date) >= today)
    .map(event => event.event_date < today ? today : event.event_date).sort()
  return days[0] ?? null
}
