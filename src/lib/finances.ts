/** What the Finances page works out from a copy of the QuickBooks books. Nothing here changes QuickBooks. */
import { parseDay, toDay } from './schedule'

export interface Account { id?: string; name: string; last4: string; amount: number; /** Everyday bills are paid from this one. */ operating?: boolean }
export interface MonthTotals { month: string; income: number; profit: number }
/** `profit` is what QuickBooks shows: income less only the costs tagged to the job. */
export interface BookJob { id: string; name: string; customer: string; income: number; profit: number
  /** The whole job, whatever the year: invoiced and paid before tax, and the costs tagged to it. */
  invoiced: number; paid: number; costs: Charge[] }
export interface Invoice { number: string; job: string; customer: string; amount: number; due: string }
export interface Payment { date: string; customer: string; amount: number }
export interface Quote { number: string; name: string; amount: number; sent: string; expired: boolean }
export interface Charge { id: string; date: string; vendor: string; note: string; amount: number; account: string }
export interface Spending { name: string; amount: number }
export interface Books {
  asOf: string
  /** The year the income, profit, spending and untagged costs are for. Jobs, invoices and payments cover every year. */
  year: number
  banks: Account[]
  cards: Account[]
  months: MonthTotals[]
  jobs: BookJob[]
  invoices: Invoice[]
  payments: Payment[]
  quotes: Quote[]
  /** Costs with no job on them. */
  charges: Charge[]
  /** Every cost this year by its QuickBooks category, tagged to a job or not. */
  spending: Spending[]
}

export const total = <T>(rows: T[], amount: (row: T) => number) => rows.reduce((sum, row) => sum + amount(row), 0)
export const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`
/** January has little to show yet, so it opens on the year that just ended. */
export const openingYear = (today: string) => Number(today.slice(0, 4)) - (today.slice(5, 7) === '01' ? 1 : 0)
export const wholeDollars = (n: number) => `${Math.round(n) < 0 ? '\u2212' : ''}$${Math.abs(Math.round(n)).toLocaleString('en-US')}`
const daysBetween = (from: string, to: string) => Math.round((parseDay(to).getTime() - parseDay(from).getTime()) / 86_400_000)

export interface OpenInvoice extends Invoice { days: number }
/** Open invoices, the most overdue first. `days` is below zero once an invoice is late. */
export function openInvoices(books: Books, today: string): OpenInvoice[] {
  return books.invoices.map(i => ({ ...i, days: daysBetween(today, i.due) })).sort((a, b) => a.days - b.days || b.amount - a.amount)
}

/** The next 14 days, with what comes due on each. */
export function dueDays(invoices: OpenInvoice[], today: string) {
  const start = parseDay(today)
  return Array.from({ length: 14 }, (_, n) => ({
    day: toDay(new Date(start.getFullYear(), start.getMonth(), start.getDate() + n)),
    amount: total(invoices.filter(i => i.days === n), i => i.amount),
  }))
}

export function invoiceHeadline(invoices: OpenInvoice[]): [string, string] {
  const late = invoices.filter(i => i.days < 0)
  const owed = total(invoices, i => i.amount)
  const lead = late.length === 1 ? `The ${late[0].job} invoice is ${count(-late[0].days, 'day')} late.`
    : late.length ? `${late.length} invoices are late.`
    : owed ? 'Nothing is late today.' : 'Everyone has paid.'
  return [lead, owed ? `${wholeDollars(owed)} is owed to you.` : 'There are no open invoices.']
}

export type ChargeGroup = 'named' | 'unclear' | 'overhead'
export interface SortedCharge extends Charge { group: ChargeGroup; job?: string }
const OVERHEAD = /^(memberships|general business|insurance|equipment insurance|liability insurance|workers|office|small tools|salar|wages|payroll|repairs|software|rent|utilities)/i

const words = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []
/** The job a note seems to name: its first word when no other job starts the same way, otherwise its first two. */
export function jobInNote(note: string, jobs: Pick<BookJob, 'name'>[]): string | undefined {
  const said = ` ${words(note).join(' ')} `
  return jobs.find(({ name }) => {
    const [first, second] = words(name)
    if (!first) return false
    const alone = first.length > 4 && jobs.filter(j => words(j.name)[0] === first).length === 1
    if (alone || !second) return said.includes(` ${first} `)
    // Jobs told apart only by a date or a number need the whole name.
    const twins = jobs.filter(j => words(j.name).slice(0, 2).join(' ') === `${first} ${second}`).length > 1
    return said.includes(twins ? ` ${words(name).join(' ')} ` : ` ${first} ${second} `)
  })?.name
}

export function sortCharges(books: Books): SortedCharge[] {
  return books.charges.map(charge => {
    const job = jobInNote(charge.note, books.jobs)
    return { ...charge, job, group: job ? 'named' : OVERHEAD.test(charge.account) || /\bshop\b/i.test(charge.note) ? 'overhead' : 'unclear' }
  })
}

export interface JobProfit extends BookJob { cost: number; estimate: number }
/** Costs with no job are shared out by each job's part of the income, so the estimate shows the size of a profit, not the exact figure. */
export function jobProfits(books: Books): { jobs: JobProfit[]; tagged: number; untagged: number; taggedShare: number } {
  const income = total(books.jobs, j => j.income)
  const untagged = total(books.charges, c => c.amount)
  const jobs = books.jobs.filter(j => j.income || j.profit).map(j => ({ ...j, cost: j.income - j.profit, estimate: j.profit - (income ? untagged * j.income / income : 0) }))
  const tagged = total(jobs, j => j.cost)
  return { jobs, tagged, untagged, taggedShare: tagged + untagged ? tagged / (tagged + untagged) : 1 }
}

export function standing(books: Books, today: string) {
  const month = today.slice(0, 7)
  const start = parseDay(`${month}-01`)
  const last = toDay(new Date(start.getFullYear(), start.getMonth() - 1, 1)).slice(0, 7)
  const paidIn = (m: string) => total(books.payments.filter(p => p.date.startsWith(m)), p => p.amount)
  const operating = total(books.banks.filter(b => b.operating), b => b.amount)
  const cards = total(books.cards, c => c.amount)
  return {
    cash: total(books.banks, b => b.amount), operating, cards,
    /** Above zero when everyday money can't cover the cards on its own. */
    short: cards - operating,
    paid: paidIn(month), paidLast: paidIn(last), month, last,
    income: total(books.months, m => m.income), profit: total(books.months, m => m.profit),
  }
}

export interface SpendingPart extends Spending { share: number; /** What was folded into this one. */ inside?: Spending[] }
/** The biggest categories first, with the small ones folded together so the graph stays readable. */
export function spendingParts(spending: Spending[], most = 6): { parts: SpendingPart[]; total: number } {
  // A category that got more back than it spent has no size to draw.
  const rows = spending.filter(s => s.amount > 0).sort((a, b) => b.amount - a.amount)
  const all = total(rows, s => s.amount)
  const small = rows.length > most ? rows.slice(most - 1) : []
  const kept: (Spending & { inside?: Spending[] })[] = small.length ? [...rows.slice(0, most - 1), { name: 'Everything else', amount: total(small, s => s.amount), inside: small }] : rows
  return { parts: kept.map(s => ({ ...s, share: s.amount / all })), total: all }
}

export type FinanceView = 'overview' | 'coming-in' | 'cash' | 'jobs' | 'charges'
export interface NextStep { key: string; title: string; detail: string; action: string; view: FinanceView; group?: ChargeGroup }
export function nextSteps(books: Books, today: string): NextStep[] {
  const late = openInvoices(books, today).filter(i => i.days < 0)
  const { short, cards } = standing(books, today)
  const charges = sortCharges(books)
  const named = charges.filter(c => c.group === 'named'), unclear = charges.filter(c => c.group === 'unclear')
  const sum = (rows: { amount: number }[]) => wholeDollars(total(rows, r => r.amount))
  const steps: (NextStep | false)[] = [
    late.length > 1 && { key: 'late', title: `Chase ${count(late.length, 'late invoice')}`, detail: `${sum(late)} past due`, action: 'See them', view: 'coming-in' },
    short > 0 && { key: 'card', title: 'Cover the credit card', detail: `${wholeDollars(cards)} owed, ${wholeDollars(short)} more than operating holds`, action: 'See cash', view: 'cash' },
    named.length > 0 && { key: 'named', title: `Put ${count(named.length, 'charge')} on a job`, detail: `${sum(named)}, and the notes already name the job`, action: 'Review', view: 'charges', group: 'named' },
    unclear.length > 0 && { key: 'unclear', title: `Work out ${count(unclear.length, 'unclear charge')}`, detail: `${sum(unclear)} with no clear job`, action: 'Review', view: 'charges', group: 'unclear' },
    books.quotes.length > 0 && { key: 'quotes', title: `Follow up ${count(books.quotes.length, 'quote')}`, detail: `${sum(books.quotes)} never answered`, action: 'See quotes', view: 'coming-in' },
  ]
  return steps.filter((s): s is NextStep => !!s)
}

/** Round grid lines for a graph that may dip below zero, lowest first. */
export function gridLines(values: number[], most = 5): number[] {
  const high = Math.max(0, ...values), low = Math.min(0, ...values)
  const rough = (high - low) / most || 1
  const size = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 5, 10].map(n => n * size).find(s => s >= rough)!
  const lines: number[] = []
  for (let v = Math.floor(low / step) * step; v < high + step; v += step) lines.push(v)
  return lines.length > 1 ? lines : [0, step]
}

export function reminder(invoice: OpenInvoice, company: string) {
  const due = parseDay(invoice.due).toLocaleDateString('en-US', { month: 'long', day: 'numeric' })
  const amount = invoice.amount.toLocaleString('en-US', { style: 'currency', currency: 'USD' })
  return `Hi,\n\nThis is a reminder that invoice ${invoice.number} for ${invoice.job}, ${amount}, was due on ${due} and is still showing as unpaid.\n\nCould you let me know when we can expect payment? If it is already on its way, please ignore this.\n\nThank you${company ? `,\n${company}` : ''}`
}
