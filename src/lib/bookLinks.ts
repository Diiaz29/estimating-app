/** Matching a QuickBooks job to its SpotOn job. The match is kept by id, so a new name on either side doesn't break it. */
import type { BookJob, Books } from './finances'
import { jobInNote, total } from './finances'

/** `bid_id` is null once someone says the QuickBooks job isn't in SpotOn. */
export interface JobLink { quickbooks_job_id: string; bid_id: string | null }
export interface SpotOnJob { id: string; name: string; job_number: string | null; status: string }

const FILLER = new Set(['the', 'a', 'an', 'at', 'of', 'and', 'for', 'job', 'project', 'millwork', 'cabinets', 'casework'])
const words = (text: string) => (text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []).filter(w => !FILLER.has(w))
/** The same word, or a shortened one: "Ortho" for "Orthodontics". */
const sameWord = (a: string, b: string) => a === b || (Math.min(a.length, b.length) > 2 && (a.startsWith(b) || b.startsWith(a)))

/** How alike two job names are, from 0 to 1. */
export function likeness(a: string, b: string): number {
  const left = words(a), right = words(b)
  if (!left.length || !right.length) return 0
  const free = [...right]
  const shared = left.filter(w => {
    const at = free.findIndex(x => sameWord(w, x))
    if (at >= 0) free.splice(at, 1)
    return at >= 0
  }).length
  return 2 * shared / (left.length + right.length)
}

const score = (book: Pick<BookJob, 'name'>, job: SpotOnJob) => job.job_number && ` ${book.name} `.match(new RegExp(`[^\\w-]${job.job_number.replace(/[^\w-]/g, '\\$&')}[^\\w-]`)) ? 1 : likeness(book.name, job.name)

/** The SpotOn job each unmatched QuickBooks job looks like. A tie or a weak likeness suggests nothing. */
export function suggestLinks(books: Pick<BookJob, 'id' | 'name'>[], jobs: SpotOnJob[], links: JobLink[]): Map<string, SpotOnJob> {
  const done = new Set(links.map(l => l.quickbooks_job_id)), taken = new Set(links.map(l => l.bid_id))
  const open = jobs.filter(j => !taken.has(j.id) && j.status !== 'lost')
  const best = books.filter(b => !done.has(b.id)).flatMap(book => {
    const ranked = open.map(job => ({ book, job, score: score(book, job) })).sort((a, b) => b.score - a.score)
    return ranked[0]?.score >= .6 && ranked[0].score > (ranked[1]?.score ?? 0) ? [ranked[0]] : []
  }).sort((a, b) => b.score - a.score)
  const found = new Map<string, SpotOnJob>(), used = new Set<string>()
  for (const { book, job } of best) if (!used.has(job.id)) { found.set(book.id, job); used.add(job.id) }
  return found
}

export const jobLabel = (job: SpotOnJob) => [job.job_number, job.name].filter(Boolean).join(' ')

/** What QuickBooks holds for one job. `untagged` are charges whose note names the job but that aren't on it, so they aren't counted. */
export function jobBooks(books: Books, job: BookJob) {
  const untagged = books.charges.filter(c => jobInNote(c.note, books.jobs) === job.name)
  return {
    invoiced: job.invoiced, paid: job.paid, owed: Math.round((job.invoiced - job.paid) * 100) / 100,
    costs: [...job.costs].sort((a, b) => b.date.localeCompare(a.date)), cost: total(job.costs, c => c.amount),
    untagged, untaggedAmount: total(untagged, c => c.amount),
  }
}
