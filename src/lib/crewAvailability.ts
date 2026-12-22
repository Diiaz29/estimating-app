import { parseDay, toDay } from './schedule'
import type { CapacityWeek, CrewHours } from './capacity'
import type { CalendarEvent } from './calendar'

export interface CrewSettings {
  shop: number
  install: number
  hours: number
  days: number[] // Sunday = 0 through Saturday = 6
}

export const defaultCrew: CrewSettings = { shop: 2, install: 4, hours: 8, days: [1, 2, 3, 4, 5] }

export function validCrew(value: unknown): value is CrewSettings {
  if (!value || typeof value !== 'object') return false
  const { shop, install, hours, days } = value as CrewSettings
  return [shop, install].every(n => Number.isSafeInteger(n) && n >= 0) &&
    Number.isFinite(hours) && hours > 0 && hours <= 24 && Number(hours.toFixed(2)) === hours &&
    Array.isArray(days) && days.length > 0 && days.length <= 7 && new Set(days).size === days.length &&
    days.every(d => Number.isInteger(d) && d >= 0 && d <= 6)
}

export function readCrewSettings(raw: string | null): CrewSettings {
  try {
    const stored = raw && JSON.parse(raw)
    if (validCrew(stored)) return stored
  } catch { /* Ignore damaged browser preferences. */ }
  return defaultCrew
}

export function regularHours(crew: CrewSettings, workdays: number): CrewHours {
  const hours = Math.round(crew.hours * 100) * workdays
  return { shop: crew.shop * hours / 100, install: crew.install * hours / 100 }
}

export type Availability = Record<string, Partial<CrewHours>>
export type Scenario = { id: string; ready: string; install: string }

export function readAvailability(raw: string | null): Availability {
  const result: Availability = {}
  if (!raw) return result
  try {
    const parsed = JSON.parse(raw)
    for (const [day, pair] of Object.entries(parsed)) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || toDay(parseDay(day)) !== day || parseDay(day).getDay() !== 0) continue
      if (!pair || typeof pair !== 'object') continue
      for (const field of ['shop', 'install'] as const) {
        const value = (pair as Partial<CrewHours>)[field]
        if (typeof value === 'number' && Number.isFinite(value) && value >= 0) (result[day] ??= {})[field] = value
      }
    }
  } catch { return {} }
  return result
}

export function workloadLevel(planned: number, available: number) {
  if (planned > available + 1e-6) return 'Overbooked'
  if (!available) return 'Closed'
  if (planned >= 0.9 * available) return planned === available ? 'Full' : 'Nearly full'
  return 'Available'
}

export function peakDays(week: CapacityWeek) {
  return week.days.filter(({ planned, regular }) =>
    planned.shop > regular.shop + 1e-6 || planned.install > regular.install + 1e-6)
}

// Replace only this job’s planning milestones for the duration of a what-if view.
export function testSchedule(events: CalendarEvent[], scenario: Scenario) {
  const keep = events.filter(e => e.bid_id !== scenario.id || e.kind === 'custom')
  function add(kind: 'build' | 'install', day: string) {
    if (day) keep.push({ id: 'test-' + kind, bid_id: scenario.id, kind,
      event_date: day, end_date: day, title: '', event_time: null, notes: '' })
  }
  add('build', scenario.ready)
  add('install', scenario.install)
  return keep
}
