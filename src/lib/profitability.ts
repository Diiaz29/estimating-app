import { effectiveHours, summarizeTime } from './actualsHours'
import { awardedTotal, cents, contractBeforeChange, type BidAward } from './awardedContract'
import { expenseLabels, figure, savedEstimate, type ExpenseKey, type ProfitRevision } from './profitabilitySnapshot'
import { revenueProfit } from './projectRevenue'
import { readRevisions } from './protectedCosts'
import { toDay } from './schedule'
import { supabase } from './supabase'
import type { TimeCategory } from './timeCategories'
import type { Bid, ChangeOrder } from './types'

type Labor = 'shop' | 'install'
type Receipt = { bid_id: string; category: Exclude<ExpenseKey, Labor>; amount: number | null }
type Entry = { bid_id: string; kind: TimeCategory; hours: number }
type Actuals = { bid_id: string; shop_hours: number | null; install_hours: number | null }
type Change = Pick<ChangeOrder, 'id' | 'bid_id' | 'status' | 'amount'>
interface Ledger {
  awards: BidAward[]
  changes: Change[]
  revisions: ProfitRevision[]
  manual: Actuals[]
  entries: Entry[]
  receipts: Receipt[]
  currentRate: number | null
}

export interface ProfitabilityRow {
  bid: Bid
  completedOn: string
  revision: number | null
  accepted: boolean
  original: number | null
  changes: number | null
  changeCount: number
  revenue: number | null
  estimatedRevenue: number | null
  estimatedCost: number | null
  estimatedProfit: number | null
  estimatedMargin: number | null
  actualCost: number | null
  recordedCost: number | null
  actualProfit: number | null
  actualMargin: number | null
  costs: { key: ExpenseKey; label: string; estimated: number | null; actual: number | null }[]
  hours: { key: Labor; label: string; estimated: number | null; actual: number | null; manual: boolean }[]
  rate: number | null
  rateSource: 'snapshot' | 'current' | 'missing'
  issues: string[]
  notes: string[]
  complete: boolean
  costsComplete: boolean
  receiptCount: number
}

function jobResult(bid: Bid, data: Ledger): ProfitabilityRow {
  const award = data.awards.find(a => a.bid_id === bid.id)
  const approved = data.changes.filter(c => c.bid_id === bid.id && c.status === 'approved')
  const revision = data.revisions
    .filter(r => r.bid_id === bid.id && r.rev_number > 0 && (!award || r.rev_number === award.revision_number))
    .sort((a, b) => b.rev_number - a.rev_number)[0]
  const estimate = savedEstimate(revision)
  const issues: string[] = []
  const notes: string[] = []

  // A manually entered award must never pick up an unrelated later revision.
  // Before awards existed, the latest numbered proposal is only a comparison.
  const options = award?.selected_options ?? []
  const expanded = options.length > 0 || approved.length > 0
  const changes = contractBeforeChange({ contract_amount: 0 }, approved)
  // Legacy proposals can already include approved CO rooms. Never add the
  // same work again, even if that exact proposal was copied into an award.
  const overlaps = approved.length > 0 && revision?.snapshot?.areas?.some(a => a.change_order_id && !a.is_alternate)
  const copied = award && estimate.amount != null && awardedTotal(estimate.amount, options) === Number(award.contract_amount)
  const unsafeBase = overlaps && (!award || copied)
  const original = award ? figure(award.contract_amount) : unsafeBase ? null : estimate.amount ?? figure(bid.bid_value)
  const revenue = !unsafeBase && original != null && changes != null ? cents(original + changes) : null
  if (unsafeBase) issues.push('The proposal already includes change order work. Confirm the original award before adding approved changes.')
  else if (!award) issues.push(original == null ? 'No contract value recorded.' :
    estimate.amount == null ? 'Unconfirmed award. Using the bid value.' : 'Unconfirmed award. Using the latest numbered proposal.')
  if (changes == null) issues.push('An approved change order has no locked amount.')
  if (estimate.cost == null) notes.push('Original cost was not saved for this contract.')
  else if (Object.values(estimate.costs).some(v => v == null)) notes.push('This proposal only saved some cost categories. Its original total is preserved.')
  if (expanded && !unsafeBase) notes.push('Estimates reflect the saved proposal. Job totals include accepted options and approved changes.')
  const rate = estimate.rate ?? figure(data.currentRate)
  const rateSource = estimate.rate != null ? 'snapshot' : rate != null ? 'current' : 'missing'
  if (rateSource === 'current') issues.push('No saved labor rate. Current cost rate used for comparison only.')
  if (rateSource === 'missing') issues.push('Labor cost rate missing.')

  const logged = summarizeTime(data.entries.filter(e => e.bid_id === bid.id))
  const manual = data.manual.find(a => a.bid_id === bid.id) ?? { shop_hours: null, install_hours: null }
  const actual = effectiveHours(manual, logged)
  const hours: ProfitabilityRow['hours'] = [
    { key: 'shop', label: 'Shop', estimated: estimate.shopHours, actual: figure(actual.shop_hours), manual: manual.shop_hours != null },
    { key: 'install', label: 'Install', estimated: estimate.installHours, actual: figure(actual.install_hours), manual: manual.install_hours != null },
  ]
  if (logged.site_visit != null || logged.punch_list != null) notes.push('Site visits and punch list time are not part of these labor hours.')
  const receipts = data.receipts.filter(r => r.bid_id === bid.id)
  const recorded: Partial<Record<ExpenseKey, number>> = {}
  const gaps: string[] = []
  for (const h of hours) {
    if (h.actual != null && rate != null) recorded[h.key] = h.actual * rate
    if (h.actual == null && (h.estimated !== 0 || expanded)) gaps.push(h.label + ' hours missing.')
  }
  const incomplete = new Set<ExpenseKey>()
  let missingAmounts = 0
  for (const receipt of receipts) {
    const amount = figure(receipt.amount)
    if (amount == null) { missingAmounts++; incomplete.add(receipt.category) }
    else recorded[receipt.category] = (recorded[receipt.category] ?? 0) + amount
  }
  if (missingAmounts) gaps.push(missingAmounts === 1 ? 'One receipt has no amount.' : missingAmounts + ' receipts have no amount.')
  if (receipts.length === 0) {
    if ([estimate.costs.materials, estimate.costs.delivery, estimate.costs.travel, estimate.costs.subs, estimate.costs.other].some(c => c !== 0) || expanded) {
      gaps.push('No job receipts recorded.')
    }
  } else {
    if (estimate.costs.materials !== 0 && !receipts.some(r => r.category === 'materials')) gaps.push('No material receipts recorded.')
    if (estimate.costs.subs && !receipts.some(r => r.category === 'subs')) gaps.push('No subcontractor receipts recorded.')
  }
  issues.push(...gaps)
  const costs = (Object.keys(expenseLabels) as ExpenseKey[]).map(key => ({
    key, label: expenseLabels[key], estimated: estimate.costs[key],
    // Retain entered amounts in the recorded subtotal. A partial receipt
    // category cannot support a meaningful cost variance.
    actual: incomplete.has(key) ? null : recorded[key] ?? null,
  }))
  const known = Object.values(recorded)
  const recordedCost = known.length ? cents(known.reduce((s, n) => s + n, 0)) : null
  const costsComplete = !gaps.length && rate != null && recordedCost != null
  const actualCost = costsComplete ? recordedCost : null
  const result = actualCost != null ? revenueProfit(revenue, actualCost) : null
  return {
    bid, completedOn: toDay(new Date(bid.completed_at!)), revision: revision?.rev_number ?? null,
    accepted: !!award, original, changes, changeCount: approved.length, revenue,
    estimatedRevenue: estimate.amount, estimatedCost: estimate.cost, estimatedProfit: estimate.profit, estimatedMargin: estimate.margin,
    actualCost, recordedCost, actualProfit: result?.profit ?? null, actualMargin: result?.margin ?? null,
    costs, hours, rate, rateSource, issues, notes, costsComplete, receiptCount: receipts.length,
    complete: !!award && costsComplete && rateSource === 'snapshot' && revenue != null,
  }
}

function completed(bid: Bid) {
  return bid.status === 'won' && !!bid.completed_at
}

export function profitabilityRows(bids: Bid[], data: Ledger) {
  return bids.filter(completed).map(bid => jobResult(bid, data))
}

// A receipt or time ledger can exceed one API page. Never turn a failed
// request, a truncated result or a changed count into a financial total.
async function readLedger<T>(table: string, fields: string, ids: string[], order = 'id') {
  const rows: T[] = []
  let expected: number | undefined
  do {
    const read = (source: string) => {
      const query = supabase!.from(source).select(fields, { count: 'exact' }).in('bid_id', ids)
      return (table === 'revisions' ? query.not('rev_number', 'is', null) : query)
        .order(order).range(rows.length, rows.length + 499)
    }
    const { data, error, count } = await (table === 'revisions' ? readRevisions(read) : read(table))
    if (error) throw new Error(error.message)
    if (count == null || data == null || (expected != null && count !== expected) ||
        (!data.length && rows.length < count) || rows.length + data.length > count) {
      throw new Error('The job records changed or could not be verified. Please refresh.')
    }
    expected = count
    rows.push(...(data as T[]))
  } while (rows.length < expected)
  return rows
}

export async function loadProfitability(bids: Bid[]): Promise<ProfitabilityRow[]> {
  const jobs = bids.filter(completed)
  if (!jobs.length) return []
  const rate = await supabase!.from('settings').select('value').eq('key', 'cost_shop_rate').maybeSingle()
  if (rate.error) throw new Error(rate.error.message)
  const rows: ProfitabilityRow[] = []
  for (let offset = 0; offset < jobs.length; offset += 40) {
    const batch = jobs.slice(offset, offset + 40)
    const ids = batch.map(b => b.id)
    const [awards, changes, revisions, manual, receipts, entries] = await Promise.all([
      readLedger<BidAward>('bid_awards', 'bid_id,revision_number,contract_amount,selected_options', ids, 'bid_id'),
      readLedger<Change>('change_orders', 'bid_id,id,status,amount', ids),
      readLedger<ProfitRevision>('revisions', 'bid_id,id,rev_number,contract_amount,true_cost,profit,margin_pct,snapshot', ids),
      readLedger<Actuals>('job_actuals', 'bid_id,shop_hours,install_hours', ids, 'bid_id'),
      readLedger<Receipt>('receipts', 'id,bid_id,category,amount', ids),
      readLedger<Entry>('time_entries', 'id,bid_id,kind,hours', ids),
    ])
    rows.push(...profitabilityRows(batch, { awards, changes, revisions, manual, receipts, entries, currentRate: figure(rate.data?.value) }))
  }
  return rows.sort((a, b) => b.completedOn.localeCompare(a.completedOn) || b.bid.job_number.localeCompare(a.bid.job_number))
}
