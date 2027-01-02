/** Which job each QuickBooks charge was for, when QuickBooks doesn't say. Answers are kept by the charge's id. */
import { jobLabel, suggestLinks, type JobLink, type SpotOnJob } from './bookLinks'
import { jobInNote, sortCharges, type Books, type Charge, type SortedCharge } from './finances'
import { parseDay } from './schedule'
import type { BookCategory } from './bookCategories'

/** `bid_id` is null for overhead. */
export interface ChargeJob { charge_id: string; bid_id: string | null }
/** A correction to send along with the job. Empty keeps what QuickBooks has. */
export interface ChargeEdit { charge_id: string; category_id: string | null; note: string | null }
export interface FiledReceipt { id: string; file_path: string; note: string | null; amount: number | null; receipt_date: string | null; bid_id: string | null; is_overhead: boolean; quickbooks_charge_id: string | null }
export interface Guess { bid_id: string | null; from: 'receipt' | 'note' }
/** `ask`: still needs an answer. `tell`: has a job the bookkeeper hasn't entered yet. */
export type ChargeList = 'ask' | 'tell' | 'overhead'

const WEEK = 7.1 * 86_400_000
const cents = (n: number) => Math.round(n * 100)

/** The same amount within a week, and not already another purchase's. */
const fits = (r: FiledReceipt, c: Charge) => r.quickbooks_charge_id ? r.quickbooks_charge_id === c.id
  : r.amount != null && !!r.receipt_date && cents(Number(r.amount)) === cents(c.amount) && Math.abs(parseDay(r.receipt_date).getTime() - parseDay(c.date).getTime()) <= WEEK
/** The receipt added to a charge, and one already in Receipts that looks like it, so the same one isn't added twice. */
export function receiptsFor(receipts: FiledReceipt[], charge: Charge): { mine?: FiledReceipt; likely?: FiledReceipt } {
  const mine = receipts.find(r => r.quickbooks_charge_id === charge.id)
  const like = mine ? [] : receipts.filter(r => fits(r, charge))
  return { mine, likely: like.length === 1 ? like[0] : undefined }
}

/** What a charge was probably for: a receipt for the same amount within a week, or else the job its note names. Two possible answers are no answer. */
export function guessJobs(books: Books, receipts: FiledReceipt[], jobs: SpotOnJob[], links: JobLink[]): Map<string, Guess> {
  const guesses = new Map<string, Guess>()
  const known = new Set(jobs.map(j => j.id))
  const linked = new Map<string, string>()
  for (const [id, job] of suggestLinks(books.jobs, jobs, links)) linked.set(id, job.id)
  for (const l of links) if (l.bid_id) linked.set(l.quickbooks_job_id, l.bid_id)
  for (const charge of books.charges) {
    const places = new Set(receipts.filter(r => fits(r, charge) && (r.is_overhead || (r.bid_id && known.has(r.bid_id)))).map(r => r.is_overhead ? null : r.bid_id))
    if (places.size === 1) { guesses.set(charge.id, { bid_id: [...places][0], from: 'receipt' }); continue }
    if (places.size) continue
    const said = jobInNote(charge.note, books.jobs)
    const book = said && books.jobs.find(j => j.name === said)
    const spot = jobInNote(charge.note, jobs)
    const bid_id = (book && linked.get(book.id)) || jobs.find(j => j.name === spot)?.id
    if (bid_id && known.has(bid_id)) guesses.set(charge.id, { bid_id, from: 'note' })
  }
  return guesses
}

export interface ListedCharge extends SortedCharge { list: ChargeList; guess?: Guess; answer?: ChargeJob; edit?: ChargeEdit; /** What QuickBooks says, where someone corrected it here. */ was?: { account?: string; note?: string } }
/** Every charge with no job in QuickBooks, in the list it belongs to. One leaves by itself once the bookkeeper puts a job on it. */
export function listCharges(books: Books, answers: ChargeJob[], guesses: Map<string, Guess>, edits: ChargeEdit[] = [], categories: BookCategory[] = []): ListedCharge[] {
  const answered = new Map(answers.map(a => [a.charge_id, a])), edited = new Map(edits.map(e => [e.charge_id, e]))
  return sortCharges(books).map(charge => {
    const answer = answered.get(charge.id), guess = guesses.get(charge.id), edit = edited.get(charge.id)
    const list = answer ? answer.bid_id ? 'tell' : 'overhead' : charge.group === 'overhead' && !guess?.bid_id ? 'overhead' : 'ask'
    const category = categories.find(c => c.quickbooks_id === edit?.category_id)?.name
    const account = category && category !== charge.account ? category : undefined, note = edit?.note && edit.note !== charge.note ? edit.note : undefined
    const was = account || note ? { ...(account && { account: charge.account }), ...(note && { note: charge.note }) } : undefined
    return { ...charge, ...(account && { account }), ...(note && { note }), answer, guess, list, ...(edit && { edit }), ...(was && { was }) }
  })
}

/** A spreadsheet cell. Text that starts like a formula is kept as text. */
const cell = (value: string) => `"${(/^[=+\-@\t\r]/.test(value) ? `'${value}` : value).replaceAll('"', '""')}"`
/** The bookkeeper's list: what each charge was and the job to put on it, under QuickBooks' own name when the two are matched. */
export function bookkeeperSheet(charges: (Charge & { answer?: ChargeJob })[], jobs: SpotOnJob[], books: Books, links: JobLink[]): string {
  const rows = [...charges].sort((a, b) => a.date.localeCompare(b.date)).flatMap(c => {
    const job = jobs.find(j => j.id === c.answer?.bid_id)
    if (!job) return []
    const link = links.find(l => l.bid_id === job.id)
    const book = [...books.jobs, ...(books.quietJobs ?? [])].find(j => j.id === link?.quickbooks_job_id)
    return [[cell(c.date), cell(c.vendor), c.amount.toFixed(2), cell(c.account), cell(c.note), cell(jobLabel(job)), cell(book ? book.name === book.customer ? book.name : `${book.customer}: ${book.name}` : '')]]
  })
  // The mark at the front tells Excel the text is UTF-8.
  return '\uFEFF' + [['Date', 'Paid to', 'Amount', 'Account', 'Note', 'Job', 'Job in QuickBooks'], ...rows].map(r => r.join(',')).join('\r\n')
}
