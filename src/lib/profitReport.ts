import { cents } from './awardedContract'
import type { ProfitabilityRow } from './profitability'

export type CompletedJob = ProfitabilityRow & { contractor: string; contractorId: string }
export type Grouping = 'contractor' | 'month' | 'quarter' | 'year'

export function periodOf(day: string, type: Exclude<Grouping, 'contractor'>) {
  if (type === 'year') return day.slice(0, 4)
  if (type === 'quarter') return day.slice(0, 4) + ' Q' + Math.ceil(Number(day.slice(5, 7)) / 3)
  return day.slice(0, 7)
}

function average(values: (number | null)[]) {
  const numbers = values.filter((x): x is number => x != null)
  return numbers.length ? numbers.reduce((a, b) => a + b, 0) / numbers.length : null
}

export function reportTotals(jobs: CompletedJob[], includeProvisional: boolean) {
  const counted = jobs.filter(j => j.actualProfit != null && j.costsComplete && (j.complete || includeProvisional))
  const paired = counted.filter(j => j.actualMargin != null && j.estimatedMargin != null)
  const recorded = jobs.filter(j => j.recordedCost != null)
  const labor = jobs.filter(j => j.hours.some(h => h.actual != null && h.estimated != null))
  const over = labor.filter(j => overHours(j).length > 0)
  return {
    count: counted.length,
    provisional: counted.filter(j => !j.complete).length,
    laborOver: over.length,
    laborCount: labor.length,
    recordedCosts: recorded.length ? cents(recorded.reduce((sum, j) => sum + j.recordedCost!, 0)) : null,
    profit: counted.length ? cents(counted.reduce((sum, j) => sum + j.actualProfit!, 0)) : null,
    revenue: counted.length ? cents(counted.reduce((sum, j) => sum + j.revenue!, 0)) : null,
    averageEstimate: average(jobs.map(j => j.estimatedMargin)),
    pairedEstimate: average(paired.map(j => j.estimatedMargin)),
    pairedActual: average(paired.map(j => j.actualMargin)),
    pairedCount: paired.length,
  }
}

export function groupProfit(jobs: CompletedJob[], type: Grouping, includeProvisional: boolean) {
  const groups = new Map<string, CompletedJob[]>()
  for (const row of jobs) {
    const key = type === 'contractor' ? row.contractorId : periodOf(row.completedOn, type)
    const entries = groups.get(key) ?? []
    entries.push(row)
    groups.set(key, entries)
  }
  return Array.from(groups, ([key, rows]) => ({
    key, rows, label: type === 'contractor' ? rows[0].contractor : type === 'month'
      ? new Date(key + '-01T12:00:00').toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
      : key,
    ...reportTotals(rows, includeProvisional),
  })).sort((a, b) => type === 'contractor'
    ? (b.profit ?? -Infinity) - (a.profit ?? -Infinity) || a.label.localeCompare(b.label)
    : b.key.localeCompare(a.key))
}

export function overHours(job: CompletedJob) {
  return job.hours.filter(h => h.actual != null && h.estimated != null && h.actual > h.estimated + 0.005)
}
