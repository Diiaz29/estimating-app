/** Sending "Which job was this for?" to QuickBooks: what is ready, what has to wait, and what came back. */
import { suggestLinks, type JobLink, type SpotOnJob } from './bookLinks'
import { count, total, type Books } from './finances'
import { fmtMoney } from './format'
import type { ListedCharge } from './chargeJobs'

export type QbJob = { id: string; name: string; customer: string }
/** Every job in QuickBooks, used or not. */
export const allQbJobs = (books: Books): QbJob[] => [...books.jobs, ...(books.quietJobs ?? [])]
export const qbName = (job: QbJob) => job.name === job.customer ? job.name : `${job.customer}: ${job.name}`

/** Journal entries and payroll can't be changed from here. */
export const sendable = (id: string) => /^(purchase|bill|credit)-\d+-\d+$/.test(id)

export interface SendGroup { job: SpotOnJob; /** The QuickBooks job it goes on, once someone has matched the two. */ book?: QbJob; guess?: QbJob; ids: string[]; amount: number; /** Each purchase whose details were corrected, in words. */ edits: string[] }
/** What was corrected on a purchase, for the look-over. */
export function editLine({ vendor, amount, account, note, was }: ListedCharge): string | null {
  if (!was) return null
  const said = [was.account && `category ${account} instead of ${was.account}`, was.note != null && `note “${note}”`].filter(Boolean).join(', ')
  return `${vendor || 'No vendor name'}, ${fmtMoney(amount)}: ${said}`
}
/** The answered purchases by job. Only the ones with a matched job are sent. */
export function sendPlan(charges: ListedCharge[], jobs: SpotOnJob[], books: Books, links: JobLink[]): { groups: SendGroup[]; byHand: number } {
  const told = charges.filter(c => c.list === 'tell')
  const all = allQbJobs(books)
  const guesses = suggestLinks(all, jobs, links)
  const groups = jobs.flatMap(job => {
    const mine = told.filter(c => c.answer?.bid_id === job.id && sendable(c.id))
    if (!mine.length) return []
    const link = links.find(l => l.bid_id === job.id)
    return [{ job, book: all.find(b => b.id === link?.quickbooks_job_id), guess: all.find(b => guesses.get(b.id)?.id === job.id), ids: mine.map(c => c.id).sort(), amount: total(mine, c => c.amount), edits: mine.flatMap(c => editLine(c) ?? []) }]
  })
  return { groups: groups.sort((a, b) => b.amount - a.amount), byHand: told.filter(c => !sendable(c.id)).length }
}

/** What the send-jobs server function says about each purchase. */
export type SendResult = 'sent' | 'taken' | 'gone' | 'item' | 'unmatched' | 'by_hand' | 'closed' | 'changed' | 'check' | 'failed'
const WHY: Record<Exclude<SendResult, 'sent'>, string> = {
  taken: 'already had a different job in QuickBooks, so it was left alone',
  gone: 'couldn’t be updated because the purchase or its job was changed or removed in QuickBooks',
  item: 'is a product or service in QuickBooks, so its category can’t be changed from here. Put the category back and send it again',
  unmatched: 'needs its job matched first',
  by_hand: 'has to be done in QuickBooks',
  closed: 'is in a month your bookkeeper has closed',
  changed: 'was being changed in QuickBooks at the same time. Send it again',
  check: 'was sent, but came back different than expected. Look at it in QuickBooks',
  failed: 'didn’t go through. Send it again in a minute',
}
/** One line for each thing that went wrong, most purchases first. */
export function sendProblems(results: Record<string, SendResult>): string[] {
  const tally = new Map<Exclude<SendResult, 'sent'>, number>()
  for (const r of Object.values(results)) if (r !== 'sent') tally.set(r, (tally.get(r) ?? 0) + 1)
  return [...tally].sort((a, b) => b[1] - a[1]).map(([why, n]) => `${count(n, 'purchase')}: ${n === 1 ? WHY[why] : WHY[why].replace(/^was /, 'were ').replace(/^is /, 'are ').replace(/^needs its job/, 'need their jobs').replace(/^has /, 'have ').replace('the purchase or its job was', 'the purchases or their job were').replace(/\bit was\b/, 'they were').replace('Send it', 'Send them').replace('Look at it', 'Look at them')}.`)
}

/** At most this many go to the server at once. */
export const SEND_AT_ONCE = 40
/** In batches, keeping the lines of one purchase together. */
export function sendBatches(ids: string[]): string[][] {
  const byTxn = new Map<string, string[]>()
  for (const id of ids) { const txn = id.replace(/-\d+$/, ''); byTxn.set(txn, [...(byTxn.get(txn) ?? []), id]) }
  const batches: string[][] = []
  for (const lines of byTxn.values()) {
    const last = batches.at(-1)
    if (last && last.length + lines.length <= SEND_AT_ONCE) last.push(...lines)
    else for (let at = 0; at < lines.length; at += SEND_AT_ONCE) batches.push(lines.slice(at, at + SEND_AT_ONCE))
  }
  return batches
}
