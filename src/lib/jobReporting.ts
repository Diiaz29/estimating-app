import { suggestedWinner } from './jobWinner'
import { jobContractTotal } from './jobContractValues'

interface ContractorLink { bid_id: string; customer_id: string; won_through: boolean }

// One winner per job. Don't guess if a legacy job has several possible winners.
export function winningContractors(links: ContractorLink[]) {
  const byJob = new Map<string, ContractorLink[]>()
  for (const link of links) {
    const group = byJob.get(link.bid_id) ?? []
    group.push(link)
    byJob.set(link.bid_id, group)
  }
  const winners = new Map<string, string>()
  for (const [id, group] of byJob) {
    const winner = suggestedWinner(group)
    if (winner) winners.set(id, winner)
  }
  return winners
}

/** Share of answered bids that were won. Bids still waiting don't count either way. */
export function winRate(won: number, lost: number): number | null {
  return won + lost > 0 ? won / (won + lost) : null
}

// A fallback price is useful for planning, but is never confirmed contract revenue.
export function jobSummary<T extends { id: string }>(
  jobs: T[], contracts: ReadonlyMap<string, number | null>, valueFor: (job: T) => number | null,
) {
  const recorded = jobs.filter(job => contracts.has(job.id))
  const unconfirmed = jobs.filter(job => !contracts.has(job.id))
  const estimates = unconfirmed.map(valueFor).filter((amount): amount is number => amount != null)
  const confirmed = recorded.map(job => contracts.get(job.id) ?? null).filter((amount): amount is number => amount != null)
  return {
    confirmedValue: jobContractTotal(confirmed),
    confirmedCount: confirmed.length,
    unconfirmedCount: unconfirmed.length,
    estimateCount: estimates.length,
    estimateValue: jobContractTotal(estimates),
    unavailable: jobs.length - confirmed.length - estimates.length,
  }
}

export function missingShopWorkers(
  workers: { id: string; first_name: string; last_name: string }[],
  entries: { shop_worker_id?: string | null }[],
) {
  const logged = new Set(entries.map(entry => entry.shop_worker_id))
  return workers.filter(worker => !logged.has(worker.id)).map(worker => `${worker.first_name} ${worker.last_name}`.trim())
}

export function receiptInList(
  receipt: { bid_id: string | null; is_overhead: boolean },
  jobs: ReadonlyMap<string, { completed_at?: string | null }>,
  showCompleted: boolean, selectedJob: string,
) {
  // One added to a purchase waits with no job until somebody picks it.
  if (receipt.is_overhead || !receipt.bid_id) return true
  const job = jobs.get(receipt.bid_id)
  return !!job && (showCompleted || !job.completed_at || selectedJob === receipt.bid_id)
}
