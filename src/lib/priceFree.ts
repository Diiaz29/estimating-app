import type { Bid } from './types'

/** What the shop login reads instead of a table that holds prices. The database
 * lets it read these copies, which have no money in them, and not the tables.
 * Migrations 20261226200000 and 20261226201000 create them and close the tables. */
const COPIES = {
  bids: 'job_basics',
  line_items: 'build_lines',
  materials: 'material_names',
  finishes: 'finish_names',
  change_orders: 'change_order_statuses',
} as const

let shopLogin = false

/** Set when someone's profile loads. An admin previewing the shop still reads the tables. */
export function setShopLogin(isShop: boolean) { shopLogin = isShop }

/** The table to read for a page the shop can open. Name the columns, since the copies have only a few. */
export function priceFree(table: keyof typeof COPIES): string {
  return shopLogin ? COPIES[table] : table
}

export type JobBasics = Pick<Bid, 'id' | 'job_number' | 'name' | 'status' | 'completed_at' | 'address' | 'drawings_date' | 'created_at'>
/** Every column of a job the shop can read. */
export const JOB_BASICS = 'id,job_number,name,status,completed_at,address,drawings_date,created_at'
