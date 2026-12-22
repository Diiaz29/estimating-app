import type { CalendarEvent } from './calendar'
import type { CapacityData, CrewHours } from './capacityData'
import { crewHeads } from './pricing'
import { parseDay, toDay, type JobTask } from './schedule'
import { defaultCrew, regularHours, validCrew, type CrewSettings } from './crewAvailability'
import { timeWeek } from './timeWeek'
import type { Bid } from './types'

export { loadCapacity, calculateCapacityEstimates } from './capacityData'
export type { CapacityData, CapacityEstimate, CrewHours } from './capacityData'

export interface CapacityJob extends CrewHours {
  job: Bid
  confirmed: boolean
  shopSource: string
  installSource: string
}
export interface CapacityDay {
  day: string
  workday: boolean
  planned: CrewHours
  regular: CrewHours
}
export interface CapacityWeek {
  days: CapacityDay[]
  start: string
  end: string
  workdays: number
  holidays: string[]
  regular: CrewHours
  available: CrewHours
  adjustments?: Partial<CrewHours>
  planned: CrewHours
  jobs: CapacityJob[]
}
export interface CapacityIssue {
  job: Bid
  kind: 'unscheduled' | 'overdue' | 'conflict' | 'estimate'
  message: string
  day?: string
}

type Phase = keyof CrewHours
type Allocation = { day: string; hours: number }
type Workday = (day: Date) => boolean
// Guard day-by-day iteration against malformed quantities, task durations or
// accidentally entered centuries. Flag the affected phase rather than truncating.
const maxDays = 36600
const phaseName = { shop: 'Shop', install: 'Install' }

function validDay(day: string) {
  return /^\d{4}-\d\d-\d\d$/.test(day) && toDay(parseDay(day)) === day
}

function week(
  start: string, index: number, holidays: Set<string>, overrides: Record<string, Partial<CrewHours>>,
  settings: CrewSettings, isWorkday: Workday,
): CapacityWeek {
  const period = timeWeek(start, index)
  const daysOff: string[] = []
  const days: CapacityDay[] = []
  let workdays = 0
  const d = parseDay(period.start)
  for (let i = 0; i < 7; i++, d.setDate(d.getDate() + 1)) {
    const day = toDay(d)
    const workday = isWorkday(d)
    if (holidays.has(day)) daysOff.push(day)
    if (workday) workdays++
    days.push({ day, workday, planned: { shop: 0, install: 0 },
      regular: regularHours(settings, workday ? 1 : 0) })
  }
  const regular = regularHours(settings, workdays)
  const override = overrides[period.start]
  const available = { shop: override?.shop ?? regular.shop, install: override?.install ?? regular.install }
  if (!Number.isFinite(available.shop) || available.shop < 0 || !Number.isFinite(available.install) || available.install < 0) {
    throw new Error('Enter zero or more available hours for each crew.')
  }
  return { ...period, days, workdays, holidays: daysOff, regular, available, adjustments: override, planned: { shop: 0, install: 0 }, jobs: [] }
}

// A lone Ready to ship is a deadline. A lone Install is a start date and may
// intentionally fall on a weekend. Keep the initial or final partial shift
// rather than rounding every scheduled day up to the size of a full crew.
function milestone(day: string, phase: Phase, hours: number, daily: number, isWorkday: Workday) {
  const rows: Allocation[] = []
  const d = parseDay(day)
  const step = phase === 'shop' ? -1 : 1
  while (hours > 1e-8) {
    if ((phase === 'install' && !rows.length) || isWorkday(d)) {
      const used = Math.min(hours, daily)
      rows.push({ day: toDay(d), hours: used })
      hours -= used
    }
    d.setDate(d.getDate() + step)
  }
  return phase === 'shop' ? rows.reverse() : rows
}

// An explicit range is a work window. Named endpoints are intentional even
// when closed. Skip closed days in the middle. Count overlaps once.
function calendarDays(events: CalendarEvent[], isWorkday: Workday) {
  const days = new Set<string>()
  for (const event of events) {
    const end = event.end_date ?? event.event_date
    const d = parseDay(event.event_date)
    const finish = parseDay(end)
    for (; d <= finish; d.setDate(d.getDate() + 1)) {
      const day = toDay(d)
      if (day === event.event_date || day === end || isWorkday(d)) days.add(day)
    }
  }
  return [...days].sort()
}

// Detailed schedules store a working-day duration. Only match the generated
// task names. Submittals, ordering, shipping and arbitrary tasks add no hours.
function taskDays(tasks: JobTask[], isWorkday: Workday) {
  const days = new Set<string>()
  for (const task of tasks) {
    if (task.done || !task.start_date) continue
    const d = parseDay(task.start_date)
    let remaining = Math.round(task.business_days)
    while (remaining > 0) {
      if (isWorkday(d)) {
        days.add(toDay(d))
        remaining--
      }
      d.setDate(d.getDate() + 1)
    }
  }
  return [...days].sort()
}

function hoursLabel(hours: number) {
  return Number(hours.toFixed(1)) + ' h'
}

/** Plan from all active jobs, not just the current calendar filter / month.
 * Pool sizes affect availability. Job crews, shift length and open days
 * distribute the estimated person-hours without changing any job or date. */
export function capacityPlan(
  data: CapacityData, events: CalendarEvent[], start: string, count: number,
  overrides: Record<string, Partial<CrewHours>> = {}, today = toDay(new Date()),
  settings: CrewSettings = defaultCrew,
) {
  if (!validDay(start) || !Number.isInteger(count) || count < 0 || count > Math.ceil(maxDays / 7)) {
    throw new Error('Choose a valid capacity planning period.')
  }
  // A valid shift and at least one working day guarantee that allocation can advance.
  if (!validCrew(settings)) throw new Error('Check crew sizes, daily hours and working days.')
  const isWorkday = (day: Date) => settings.days.includes(day.getDay()) && !data.holidays.has(toDay(day))
  const weeks = Array.from({ length: count }, (_, i) => week(start, i, data.holidays, overrides, settings, isWorkday))
  const byWeek = new Map(weeks.map(w => [w.start, w]))
  const plannedWeeks = new Set<string>()
  const issues: CapacityIssue[] = []
  for (const job of data.jobs) {
    if (job.status !== 'won' || job.completed_at) continue
    const est = data.estimates.get(job.id)
    if (!est) {
      issues.push({ job, kind: 'estimate', message: 'Labor estimate unavailable.' })
      continue
    }
    for (const message of est.issues) issues.push({ job, kind: 'estimate', message })
    const crew = crewHeads(job)
    const dates = events.filter(e => e.bid_id === job.id)
    const tasks = data.tasks.filter(t => t.bid_id === job.id)
    const windows: Partial<Record<Phase, { start: string; end: string }>> = {}
    for (const phase of ['shop', 'install'] as const) {
      const hours = est[phase]
      const daily = settings.hours * crew[phase]
      const label = phaseName[phase]
      if (!Number.isFinite(hours) || hours < 0 || !Number.isFinite(daily)) {
        issues.push({ job, kind: 'estimate', message: label + ' hours or crew size need review.' })
        continue
      }
      const calendar = dates.filter(e => e.kind === (phase === 'shop' ? 'build' : 'install'))
      if (hours === 0) {
        if (calendar.length && (est.shop || est.install)) {
          issues.push({ job, kind: 'estimate', day: calendar[0].event_date,
            message: label + ' is on the calendar but has no hours in scope. Check the estimate or date.' })
        }
        continue
      }
      const invalidWindow = calendar.some(e => !validDay(e.event_date) || (e.end_date != null &&
        (!validDay(e.end_date) || e.end_date < e.event_date ||
          (parseDay(e.end_date).getTime() - parseDay(e.event_date).getTime()) / 86400000 > maxDays)))
      if (hours / daily > maxDays || invalidWindow) {
        issues.push({ job, kind: 'conflict', message: label + ' window cannot be planned. Check dates and estimated hours.' })
        continue
      }
      const allocation: Allocation[] = []
      let missing = 0
      let source = 'Job schedule'
      function spread(days: string[], total: number) {
        if (!days.length) {
          missing += total
          return
        }
        for (const day of days) allocation.push({ day, hours: total / days.length })
      }
      if (calendar.length) {
        const first = calendar[0]
        if (calendar.length === 1 && (!first.end_date || first.end_date === first.event_date)) {
          source = phase === 'shop' ? 'Ready to ship' : 'Install date'
          for (const row of milestone(first.event_date, phase, hours, daily, isWorkday)) allocation.push(row)
        } else {
          source = 'Calendar range'
          const days = calendarDays(calendar, isWorkday)
          spread(days, hours)
          if (calendar.length > 1) issues.push({ job, kind: 'conflict', day: days[0],
            message: label + ' hours are split across multiple calendar events. Check these dates.' })
        }
      } else {
        const scheduleTask = (title: string, total: number) => {
          const matches = tasks.filter(t => t.name.trim().toLowerCase() === title.trim().toLowerCase())
          if (matches.length && matches.every(t => t.done)) return
          if (matches.length > 1 || matches.some(t => (t.start_date && !validDay(t.start_date)) ||
              !Number.isFinite(Number(t.business_days)) || t.business_days > maxDays)) {
            issues.push({ job, kind: 'conflict', message: 'Check the job schedule for “' + title + '”. Hours omitted until the dates are clear.' })
            return
          }
          spread(taskDays(matches, isWorkday), total)
        }
        if (phase === 'shop') {
          const groups = new Map<string, number>()
          for (const room of est.rooms) {
            const title = 'Manufacture ' + room.name.trim()
            if (room.shop > 0) groups.set(title, (groups.get(title) ?? 0) + room.shop)
          }
          for (const [title, total] of groups) scheduleTask(title, total)
        } else scheduleTask('Install millwork', hours)
      }
      if (missing > 0) issues.push({ job, kind: 'unscheduled', message: label + ' · ' + hoursLabel(missing) + ' without dates.' })
      if (!allocation.length) continue

      const byDay = new Map<string, number>()
      for (const { day, hours } of allocation) byDay.set(day, (byDay.get(day) ?? 0) + hours)
      const days = [...byDay.keys()].sort()
      const end = days[days.length - 1]
      const deadline = phase === 'shop' && calendar.length === 1 ? calendar[0].end_date ?? calendar[0].event_date : end
      windows[phase] = { start: days[0], end: deadline }
      const peak = days.find(day => byDay.get(day)! > daily + 1e-8)
      if (peak) issues.push({ job, kind: 'conflict', day: peak,
        message: label + ' needs ' + hoursLabel(byDay.get(peak)!) + ' in one day. The assigned crew has ' + hoursLabel(daily) + '.' })
      for (const [day, hours] of byDay) {
        const sunday = timeWeek(day).start
        plannedWeeks.add(sunday)
        const w = byWeek.get(sunday)
        if (!w) continue
        let row = w.jobs.find(r => r.job.id === job.id)
        if (!row) {
          row = { job, confirmed: est.confirmed, shop: 0, install: 0, shopSource: '', installSource: '' }
          w.jobs.push(row)
        }
        row[phase] += hours
        row[phase === 'shop' ? 'shopSource' : 'installSource'] = source
        w.planned[phase] += hours
        w.days[parseDay(day).getDay()].planned[phase] += hours
      }
    }
    if (windows.shop && windows.install && windows.shop.end > windows.install.start) {
      issues.push({ job, kind: 'conflict', day: windows.install.start, message: 'Install starts before shop work finishes.' })
    }
    const last = [windows.shop?.end, windows.install?.end].filter((d): d is string => !!d).sort().pop()
    if (last && last < today) issues.push({ job, kind: 'overdue', day: last,
      message: 'Scheduled work has passed. Check dates or confirm job completion.' })
  }
  // Compare with the available hours without false overages from floating-point noise.
  for (const w of weeks) for (const phase of ['shop', 'install'] as const) {
    w.planned[phase] = Number(w.planned[phase].toFixed(8))
    for (const d of w.days) d.planned[phase] = Number(d.planned[phase].toFixed(8))
  }
  return { weeks, issues, plannedWeeks: [...plannedWeeks].sort() }
}
