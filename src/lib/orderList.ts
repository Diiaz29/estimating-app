import type { MaterialRequest, OrderStatus } from './materialRequests'
import type { StockItem } from './shopInventory'
import { quantityNeeded } from './inventoryMath'
import { parseDay, toDay } from './schedule'

const DAY = 86_400_000

/** A saved moment as a day in the reader's own time zone. */
export const localDay = (moment: string) => toDay(new Date(moment))

/** "today", "yesterday", "12 days ago". */
export function daysAgo(moment: string, today: string): string {
  const days = Math.round((parseDay(today).getTime() - parseDay(localDay(moment)).getTime()) / DAY)
  return days <= 0 ? 'today' : days === 1 ? 'yesterday' : `${days} days ago`
}

/** Days past the promised arrival, or 0 when it isn't late. */
export function daysLate(row: Pick<MaterialRequest, 'status' | 'expected_on'>, today: string): number {
  if (row.status !== 'ordered' || !row.expected_on || row.expected_on >= today) return 0
  return Math.round((parseDay(today).getTime() - parseDay(row.expected_on).getTime()) / DAY)
}

/** Waiting longest first while something still has to happen, latest first once it's finished. */
export function sortOrders<T extends MaterialRequest>(rows: T[], status: OrderStatus | 'all'): T[] {
  const by = (pick: (row: T) => string, descending = false) => [...rows].sort((a, b) => {
    const order = pick(a).localeCompare(pick(b)) || a.title.localeCompare(b.title)
    return descending ? -order : order
  })
  if (status === 'requested') return by(row => row.created_at)
  if (status === 'ordered') return by(row => row.expected_on ?? '9999')
  if (status === 'delivered') return by(row => row.delivered_at ?? '', true)
  return by(row => row.created_at, true)
}

/** Orders for jobs, then the shop's own stock, leaving out whichever is empty. */
export function groupOrders<T extends Pick<MaterialRequest, 'bid_id'>>(rows: T[]): { title: string; rows: T[] }[] {
  return [{ title: 'For jobs', rows: rows.filter(row => row.bid_id) }, { title: 'For the shop', rows: rows.filter(row => !row.bid_id) }].filter(group => group.rows.length)
}

const tidy = (text: string) => text.trim().toLowerCase().replace(/\s+/g, ' ')

/** What a stock item is short of, and how much of that is already on its way to the shop. */
export function stockNeed(item: Pick<StockItem, 'title' | 'unit' | 'on_hand' | 'minimum'>, orders: Pick<MaterialRequest, 'bid_id' | 'title' | 'unit' | 'quantity' | 'status'>[]) {
  const short = quantityNeeded(Number(item.on_hand), Number(item.minimum))
  const coming = orders
    .filter(row => !row.bid_id && (row.status === 'requested' || row.status === 'ordered') && tidy(row.title) === tidy(item.title) && tidy(row.unit) === tidy(item.unit))
    .reduce((sum, row) => sum + Number(row.quantity), 0)
  return { short, coming: Math.round(coming * 1000) / 1000, toOrder: Math.max(0, Math.round((short - coming) * 1000) / 1000) }
}
