import type { Bid } from './types'

export const SORT_LABELS = { number: 'Job number', name: 'Project', contractor: 'Contractor', due: 'Due date', status: 'Status', value: 'Amount' }
export type SortKey = keyof typeof SORT_LABELS
export interface ListSort { key: SortKey; descending: boolean }

/** Reads "due" or "due-desc" from the page address. */
export function parseSort(value: string | null, allowed: readonly SortKey[]): ListSort | null {
  const [key, direction] = (value ?? '').split('-')
  return allowed.includes(key as SortKey) ? { key: key as SortKey, descending: direction === 'desc' } : null
}
export const sortParam = (sort: ListSort) => sort.key + (sort.descending ? '-desc' : '')

/** "Northgate Builders +1" */
export function contractorLabel(names: readonly string[]): string | null {
  return names.length ? names[0] + (names.length > 1 ? ` +${names.length - 1}` : '') : null
}

/** Contractor names per bid, the one it was won through first. */
export function contractorsByBid(links: readonly { bid_id: string; won_through: boolean; customer: { company: string } | null }[]) {
  const names = new Map<string, string[]>()
  for (const link of [...links].sort((a, b) => Number(b.won_through) - Number(a.won_through))) {
    if (link.customer) names.set(link.bid_id, [...names.get(link.bid_id) ?? [], link.customer.company])
  }
  return names
}

/** Every word typed has to appear in the name, job number or a contractor. */
export function matchesSearch(bid: Pick<Bid, 'name' | 'job_number'>, contractors: readonly string[], query: string) {
  const text = [bid.name, bid.job_number, ...contractors].join(' ').toLowerCase()
  return query.toLowerCase().split(/\s+/).every(word => text.includes(word))
}

const time = (iso: string | null) => iso ? Date.parse(iso) : Infinity
const compare = (a: number, b: number) => a === b ? 0 : a - b

/** Bids still being priced, soonest due first, then sent ones, longest waiting first. */
export function openBidOrder(bids: readonly Bid[]): Bid[] {
  const sent = (b: Bid) => Number(b.status === 'sent')
  return [...bids].sort((a, b) => sent(a) - sent(b) || (sent(a) ? compare(time(a.sent_at), time(b.sent_at)) : compare(time(a.due_at), time(b.due_at))))
}

export interface ProjectGroup { title?: string; bids: Bid[] }

/** Open bids split by whose turn it is, in the order given. */
export function groupOpenBids(bids: readonly Bid[]): ProjectGroup[] {
  return [{ title: 'To price', bids: bids.filter(b => b.status !== 'sent') }, { title: 'Waiting on the customer', bids: bids.filter(b => b.status === 'sent') }].filter(g => g.bids.length)
}
/** Active jobs with something to do now, then the rest. One group until that is known. */
export function groupActiveJobs(jobs: readonly Bid[], needsWork: ReadonlySet<string> | null): ProjectGroup[] {
  if (!needsWork) return [{ bids: [...jobs] }]
  return [{ title: 'Needs something now', bids: jobs.filter(b => needsWork.has(b.id)) }, { title: 'On track', bids: jobs.filter(b => !needsWork.has(b.id)) }].filter(g => g.bids.length)
}

const STATUS_ORDER = ['received', 'working', 'sent', 'won', 'lost']

/** Projects missing the sorted detail go last in both directions. */
export function sortProjects(bids: readonly Bid[], { key, descending }: ListSort, contractor: (id: string) => string | null, value: (bid: Bid) => number | null): Bid[] {
  const detail = (b: Bid): string | number | null => key === 'name' ? b.name : key === 'number' ? b.job_number : key === 'contractor' ? contractor(b.id)
    : key === 'due' ? b.due_at && Date.parse(b.due_at) : key === 'status' ? STATUS_ORDER.indexOf(b.status) : value(b)
  return [...bids].sort((a, b) => {
    const first = detail(a), second = detail(b)
    if (first == null || second == null) return Number(first == null) - Number(second == null)
    const order = typeof first === 'number' ? first - (second as number) : first.localeCompare(second as string, undefined, { numeric: true })
    return descending ? -order : order
  })
}

const storageKey = (path: string) => `project-list:${path}`
/** Remembers the filters on a list so a project's back link returns to them. */
export function rememberList(path: string, search: string) {
  try { sessionStorage.setItem(storageKey(path), search) } catch { /* the plain list still opens */ }
}
export function lastList(path: string): string {
  try { return path + (sessionStorage.getItem(storageKey(path)) ?? '') } catch { return path }
}
