// Turns what QuickBooks answers into the figures the Accounting page shows. Plain functions with no network,
// tested in src/lib/quickbooks.test.ts. The result matches `Books` in src/lib/finances.ts.

export interface Ref { value: string; name?: string }
interface ExpenseDetail { AccountRef?: Ref; ItemRef?: Ref; CustomerRef?: Ref; BillableStatus?: string }
export interface QbLine {
  Id?: string; Amount?: number; Description?: string; DetailType?: string
  AccountBasedExpenseLineDetail?: ExpenseDetail
  ItemBasedExpenseLineDetail?: ExpenseDetail
  DepositLineDetail?: { AccountRef?: Ref; Entity?: Ref }
  JournalEntryLineDetail?: { PostingType: 'Debit' | 'Credit'; AccountRef?: Ref; Entity?: { Type?: string; EntityRef?: Ref } }
}
export interface QbTxn {
  Id: string; TxnDate: string; DocNumber?: string; PrivateNote?: string; TotalAmt?: number; Balance?: number; DueDate?: string
  CustomerRef?: Ref; VendorRef?: Ref; EntityRef?: Ref; Credit?: boolean; TxnStatus?: string; ExpirationDate?: string
  TxnTaxDetail?: { TotalTax?: number }; Line?: QbLine[]
}
export interface QbCustomer { Id: string; DisplayName: string; ParentRef?: Ref; Active?: boolean }
export interface QbAccount { Id: string; Name: string; AccountType: string; Classification?: string }
export interface QbItem { Id: string; Type?: string; ExpenseAccountRef?: Ref }
interface ColData { value?: string; id?: string }
export interface QbReportRow { ColData?: ColData[]; Header?: { ColData?: ColData[] }; Summary?: { ColData?: ColData[] }; Rows?: { Row?: QbReportRow[] }; group?: string }
export interface QbReport { Columns?: { Column?: { ColTitle?: string; ColType?: string; MetaData?: { Name: string; Value: string }[] }[] }; Rows?: { Row?: QbReportRow[] } }

export interface Source {
  customers: QbCustomer[]; accounts: QbAccount[]; items: QbItem[]
  invoices: QbTxn[]; salesReceipts: QbTxn[]; creditMemos: QbTxn[]; refundReceipts: QbTxn[]; payments: QbTxn[]; estimates: QbTxn[]; deposits: QbTxn[]
  purchases: QbTxn[]; bills: QbTxn[]; vendorCredits: QbTxn[]; journals: QbTxn[]
  /** The year's profit and loss, a column for each month and a total. */
  profitAndLoss: QbReport
  /** The balance sheet today. Unlike an account's own balance, a card that is owed always shows above zero. */
  balanceSheet: QbReport
}

const cents = (n: number) => Math.round(n * 100) / 100
const number = (text?: string) => Number(text) || 0
/** "Supplies & materials" becomes "Supplies & Materials", the way SpotOn spells its categories. Capitals already there stay. */
export const eachWord = (name: string) => name.replace(/(^|[\s/(-])(\p{Ll})/gu, (_, before: string, letter: string) => before + letter.toUpperCase())

/** QuickBooks job names often repeat the trade and the customer: "MILLWORK - OAK HILL - NORTHSIDE" under "NORTHSIDE CO." */
export function jobName(name: string, customer = '') {
  const plain = (text: string) => text.toLowerCase().replace(/[^\p{L}\p{N} ]/gu, '').trim()
  const whole = plain(customer)
  const parts = name.split(/\s+-\s*|\s*-\s+/).map(p => p.trim()).filter(Boolean)
  const kept = parts.filter((p, at) => { const text = plain(p); return text !== 'millwork' && !(at > 0 && text && (whole === text || whole.startsWith(`${text} `))) })
  return kept.join(' - ') || name.trim()
}

/** Every row of a report that stands for an account, with its own amounts and none of its sub-accounts'. */
function accountRows(rows: QbReportRow[] = []): ColData[][] {
  return rows.flatMap(row => [
    ...(row.ColData?.[0]?.id ? [row.ColData] : []),
    ...(row.Header?.ColData?.[0]?.id ? [row.Header.ColData] : []),
    ...accountRows(row.Rows?.Row),
  ])
}
const section = (report: QbReport, group: string) => report.Rows?.Row?.find(row => row.group === group)
const summary = (report: QbReport, group: string) => { const row = section(report, group); return row?.Summary?.ColData ?? row?.ColData ?? [] }
const COST_GROUPS = ['COGS', 'Expenses', 'OtherExpenses']

export function buildBooks(source: Source, year: number, today: string) {
  const inYear = (day: string) => day.startsWith(String(year))
  const customers = new Map(source.customers.map(c => [c.Id, c]))
  const parentOf = (c: QbCustomer) => { let top = c; for (let n = 0; n < 5; n++) { const up = top.ParentRef && customers.get(top.ParentRef.value); if (!up) break; top = up } return top }
  const nameOf = (ref?: Ref) => {
    const customer = ref && customers.get(ref.value)
    if (!customer) return { job: ref?.name ?? 'No customer', customer: ref?.name ?? 'No customer' }
    const top = parentOf(customer)
    return { job: top === customer ? customer.DisplayName : jobName(customer.DisplayName, top.DisplayName), customer: top.DisplayName }
  }

  // Costs, one for each line of a bill, charge, check or journal entry that lands in an expense account.
  const accounts = new Map(source.accounts.map(a => [a.Id, a]))
  const items = new Map(source.items.map(i => [i.Id, i]))
  interface Cost { id: string; date: string; vendor: string; note: string; amount: number; account: string; job?: string }
  const costs: Cost[] = []
  function add(kind: string, txn: QbTxn, sign: number, vendor?: Ref) {
    for (const [at, line] of (txn.Line ?? []).entries()) {
      const journal = line.JournalEntryLineDetail
      const detail = line.AccountBasedExpenseLineDetail ?? line.ItemBasedExpenseLineDetail
      const item = line.ItemBasedExpenseLineDetail?.ItemRef && items.get(line.ItemBasedExpenseLineDetail.ItemRef.value)
      // Stock is only a cost once it is used, which QuickBooks books on its own.
      const account = accounts.get((journal?.AccountRef ?? detail?.AccountRef ?? (item?.Type === 'Inventory' ? undefined : item?.ExpenseAccountRef))?.value ?? '')
      if (account?.Classification !== 'Expense') continue
      const amount = cents((line.Amount ?? 0) * (journal ? journal.PostingType === 'Credit' ? -1 : 1 : sign))
      if (!amount) continue
      const who = journal?.Entity
      costs.push({
        id: `${kind}-${txn.Id}-${line.Id ?? at}`, date: txn.TxnDate, amount, account: eachWord(account.Name),
        vendor: vendor?.name ?? (who && who.Type !== 'Customer' ? who.EntityRef?.name : undefined) ?? (journal ? 'Journal entry' : ''),
        note: line.Description?.trim() || txn.PrivateNote?.trim() || '',
        job: detail?.CustomerRef?.value ?? (who?.Type === 'Customer' ? who.EntityRef?.value : undefined),
      })
    }
  }
  for (const t of source.purchases) add('purchase', t, t.Credit ? -1 : 1, t.EntityRef)
  for (const t of source.bills) add('bill', t, 1, t.VendorRef)
  for (const t of source.vendorCredits) add('credit', t, -1, t.VendorRef)
  for (const t of source.journals) add('journal', t, 1)
  const plain = ({ job: _, ...cost }: Cost) => cost

  // Jobs, before tax. What was paid is shared between the tax and the work.
  interface Sale { job: string; date: string; amount: number; paid: number }
  const beforeTax = (t: QbTxn) => (t.TotalAmt ?? 0) - (t.TxnTaxDetail?.TotalTax ?? 0)
  const sale = (t: QbTxn, sign: number, left: number): Sale => {
    const amount = beforeTax(t) * sign
    return { job: t.CustomerRef?.value ?? '', date: t.TxnDate, amount, paid: t.TotalAmt ? amount * (1 - left / t.TotalAmt) : 0 }
  }
  const sales = [
    ...source.invoices.map(t => sale(t, 1, t.Balance ?? 0)), ...source.salesReceipts.map(t => sale(t, 1, 0)),
    // An applied credit has already lowered the invoice's balance, so it lowers what was invoiced and what counts as paid alike.
    ...source.creditMemos.map(t => sale(t, -1, t.Balance ?? 0)), ...source.refundReceipts.map(t => sale(t, -1, 0)),
    // Money put straight into income from the bank, with a customer on it but no invoice. Deposits of invoice payments don't land in income.
    ...source.deposits.flatMap(t => (t.Line ?? []).flatMap(line => {
      const detail = line.DepositLineDetail
      if (!detail?.Entity || accounts.get(detail.AccountRef?.value ?? '')?.Classification !== 'Revenue') return []
      return [{ job: detail.Entity.value, date: t.TxnDate, amount: line.Amount ?? 0, paid: line.Amount ?? 0 }]
    })),
  ]
  const jobIds = new Set([...sales.map(s => s.job), ...costs.map(c => c.job ?? '')].filter(id => customers.has(id)))
  const sum = <T>(rows: T[], amount: (row: T) => number) => cents(rows.reduce((total, row) => total + amount(row), 0))
  const jobs = [...jobIds].map(id => {
    const { job: name, customer } = nameOf({ value: id })
    const sold = sales.filter(s => s.job === id), spent = costs.filter(c => c.job === id)
    const income = sum(sold.filter(s => inYear(s.date)), s => s.amount)
    return { id, name, customer, income, profit: cents(income - sum(spent.filter(c => inYear(c.date)), c => c.amount)), invoiced: sum(sold, s => s.amount), paid: sum(sold, s => s.paid), costs: spent.map(plain) }
  })

  // Jobs with no money in or out yet, so a purchase can still be put on one.
  const quietJobs = source.customers.filter(c => c.Active !== false && !jobIds.has(c.Id)).map(c => { const { job: name, customer } = nameOf({ value: c.Id }); return { id: c.Id, name, customer } })

  // The year by month. A month QuickBooks leaves out had nothing in it.
  const columns = source.profitAndLoss.Columns?.Column ?? []
  const monthAt = new Map(columns.flatMap((c, at) => { const start = c.MetaData?.find(m => m.Name === 'StartDate')?.Value; const key = c.MetaData?.find(m => m.Name === 'ColKey')?.Value; return start && key !== 'total' && !/^total$/i.test(c.ColTitle ?? '') ? [[start.slice(0, 7), at] as const] : [] }))
  const income = summary(source.profitAndLoss, 'Income'), profit = summary(source.profitAndLoss, 'NetIncome')
  const lastMonth = String(year) === today.slice(0, 4) ? Number(today.slice(5, 7)) : 12
  const months = Array.from({ length: lastMonth }, (_, n) => {
    const month = `${year}-${String(n + 1).padStart(2, '0')}`, at = monthAt.get(month)
    return { month, income: at == null ? 0 : number(income[at]?.value), profit: at == null ? 0 : number(profit[at]?.value) }
  })

  const last = (cells: ColData[]) => number(cells.at(-1)?.value)
  const spending = COST_GROUPS.flatMap(group => accountRows(section(source.profitAndLoss, group)?.Rows?.Row))
    .map(cells => ({ name: eachWord(cells[0].value ?? ''), amount: last(cells) })).filter(s => s.amount)

  // Payroll and bank entries can't be read one by one, so whatever the report has beyond the lines above is kept as one cost.
  const untagged = costs.filter(c => inYear(c.date) && !jobIds.has(c.job ?? '')).map(plain)
  const rest = cents(COST_GROUPS.reduce((total, group) => total + last(summary(source.profitAndLoss, group)), 0) - sum(costs.filter(c => inYear(c.date)), c => c.amount))
  if (Math.abs(rest) >= 1) untagged.push({ id: 'rest', date: String(year) === today.slice(0, 4) ? today : `${year}-12-31`, vendor: 'Other entries in QuickBooks', note: 'Payroll and other entries QuickBooks doesn’t list one by one', amount: rest, account: 'Payroll and other' })

  const held = new Map(accountRows(source.balanceSheet.Rows?.Row).map(cells => [cells[0].id!, last(cells)]))
  const balances = (type: string) => source.accounts.filter(a => a.AccountType === type && (held.get(a.Id) ?? 0) !== 0).map(a => {
    const [, name, last4] = a.Name.match(/^(.*?)[\s-]*(\d{4})$/) ?? ['', a.Name, '']
    return { id: a.Id, name: (name || a.Name) as string, last4: last4 as string, amount: held.get(a.Id)!, operating: type === 'Bank' && /operating/i.test(a.Name) }
  })

  return {
    asOf: today, year, months, jobs, quietJobs, spending, charges: untagged,
    banks: balances('Bank'),
    // Only cards with something owed on them.
    cards: balances('Credit Card').filter(c => c.amount > 0),
    invoices: source.invoices.filter(t => (t.Balance ?? 0) > 0).map(t => ({ number: t.DocNumber ?? '', ...nameOf(t.CustomerRef), amount: t.Balance!, due: t.DueDate ?? t.TxnDate })),
    payments: [...source.payments, ...source.salesReceipts].filter(t => (t.TotalAmt ?? 0) > 0).map(t => ({ date: t.TxnDate, customer: nameOf(t.CustomerRef).customer, amount: t.TotalAmt! })),
    quotes: source.estimates.filter(t => t.TxnStatus === 'Pending').map(t => ({ number: t.DocNumber ?? '', name: nameOf(t.CustomerRef).job, amount: t.TotalAmt ?? 0, sent: t.TxnDate, expired: !!t.ExpirationDate && t.ExpirationDate < today })),
  }
}
