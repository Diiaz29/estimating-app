import { expect, it } from 'vitest'
import { buildBooks, eachWord, jobName, type QbReportRow, type Source } from '../../supabase/functions/_shared/books'
import { jobInNote, openingYear, total, type Books } from './finances'

// Made-up books, in the shape QuickBooks answers.
const cells = (name: string, id: string | undefined, ...amounts: (number | '')[]) => [{ value: name, ...(id ? { id } : {}) }, ...amounts.map(a => ({ value: String(a) }))]
const row = (name: string, id: string, ...amounts: (number | '')[]): QbReportRow => ({ ColData: cells(name, id, ...amounts) })
const group = (key: string, rows: QbReportRow[], ...sums: number[]): QbReportRow => ({ group: key, Header: { ColData: cells(key, undefined) }, Rows: { Row: rows }, Summary: { ColData: cells(`Total ${key}`, undefined, ...sums) } })
const month = (title: string, start: string) => ({ ColTitle: title, ColType: 'Money', MetaData: [{ Name: 'StartDate', Value: start }] })
const spend = (account: string, customer?: string) => ({ DetailType: 'AccountBasedExpenseLineDetail', AccountBasedExpenseLineDetail: { AccountRef: { value: account }, ...(customer ? { CustomerRef: { value: customer } } : {}) } })

const source: Source = {
  customers: [
    { Id: '1', DisplayName: 'NORTHSIDE CO.' }, { Id: '2', DisplayName: 'MILLWORK - OAK HILL - NORTHSIDE', ParentRef: { value: '1' } },
    { Id: '3', DisplayName: 'COPPER KETTLE' }, { Id: '4', DisplayName: 'QUIET ONE' },
  ],
  accounts: [
    { Id: '10', Name: 'Supplies & materials', AccountType: 'Expense', Classification: 'Expense' }, { Id: '11', Name: 'Payroll expenses', AccountType: 'Expense', Classification: 'Expense' },
    { Id: '12', Name: 'Job supplies', AccountType: 'Cost of Goods Sold', Classification: 'Expense' }, { Id: '20', Name: 'MAIN OPERATING - 0001', AccountType: 'Bank', Classification: 'Asset' },
    { Id: '21', Name: 'Cash', AccountType: 'Bank', Classification: 'Asset' }, { Id: '30', Name: 'CARD 0003', AccountType: 'Credit Card', Classification: 'Liability' }, { Id: '31', Name: 'Card fees', AccountType: 'Credit Card', Classification: 'Liability' },
  ],
  items: [{ Id: '50', Type: 'NonInventory', ExpenseAccountRef: { value: '12' } }, { Id: '51', Type: 'Inventory', ExpenseAccountRef: { value: '12' } }],
  invoices: [
    { Id: '100', DocNumber: '1', TxnDate: '2026-11-10', DueDate: '2026-12-10', CustomerRef: { value: '2' }, TotalAmt: 1100, Balance: 550, TxnTaxDetail: { TotalTax: 100 } },
    { Id: '101', DocNumber: '2', TxnDate: '2025-06-01', DueDate: '2025-07-01', CustomerRef: { value: '2' }, TotalAmt: 400, Balance: 0 },
    { Id: '102', DocNumber: '3', TxnDate: '2026-12-01', DueDate: '2027-01-15', CustomerRef: { value: '3' }, TotalAmt: 500, Balance: 0 },
  ],
  salesReceipts: [], refundReceipts: [], deposits: [],
  creditMemos: [{ Id: '110', TxnDate: '2026-12-02', CustomerRef: { value: '3' }, TotalAmt: 50, Balance: 0 }],
  payments: [{ Id: '120', TxnDate: '2026-12-03', CustomerRef: { value: '2' }, TotalAmt: 550 }, { Id: '121', TxnDate: '2026-12-03', CustomerRef: { value: '3' }, TotalAmt: 0 }],
  estimates: [{ Id: '130', DocNumber: '9', TxnDate: '2026-10-01', ExpirationDate: '2026-11-01', TxnStatus: 'Pending', CustomerRef: { value: '4' }, TotalAmt: 900 }, { Id: '131', TxnDate: '2026-10-01', TxnStatus: 'Closed', TotalAmt: 1 }],
  purchases: [
    { Id: '200', TxnDate: '2026-11-05', EntityRef: { value: '9', name: 'SUPPLY' }, PrivateNote: 'memo', Line: [
      { Id: '1', Amount: 200, Description: 'hinges', ...spend('10', '2') }, { Id: '2', Amount: 30, ...spend('10') }, { Id: '3', Amount: 999, ...spend('20') }] },
    { Id: '201', TxnDate: '2026-11-06', Credit: true, Line: [{ Id: '1', Amount: 10, Description: 'returned', ...spend('10') }] },
  ],
  bills: [{ Id: '210', TxnDate: '2025-06-02', VendorRef: { value: '8', name: 'GLASS' }, Line: [{ Id: '1', Amount: 75, DetailType: 'ItemBasedExpenseLineDetail', ItemBasedExpenseLineDetail: { ItemRef: { value: '50' }, CustomerRef: { value: '2' } } }, { Id: '2', Amount: 60, ItemBasedExpenseLineDetail: { ItemRef: { value: '51' } } }] }],
  vendorCredits: [],
  journals: [{ Id: '220', TxnDate: '2026-12-31', Line: [
    { Id: '0', Amount: 40, JournalEntryLineDetail: { PostingType: 'Debit', AccountRef: { value: '12' }, Entity: { Type: 'Customer', EntityRef: { value: '3' } } } },
    { Id: '1', Amount: 40, JournalEntryLineDetail: { PostingType: 'Credit', AccountRef: { value: '20' } } }] }],
  profitAndLoss: {
    Columns: { Column: [{ ColTitle: '', ColType: 'Account' }, month('Nov 2026', '2026-11-01'), month('Dec 2026', '2026-12-01'), { ColTitle: 'Total', ColType: 'Money' }] },
    Rows: { Row: [
      group('Income', [row('Sales', '1', 1000, 450, 1450)], 1000, 450, 1450),
      group('COGS', [row('Job supplies', '12', '', 40, 40)], 0, 40, 40),
      group('Expenses', [{ Header: { ColData: cells('Supplies', '9', 5, '', 5) }, Rows: { Row: [row('Supplies & materials', '10', 220, '', 220)] }, Summary: { ColData: cells('Total Supplies', undefined, 225, 0, 225) } }, row('Payroll expenses', '11', '', 300, 300)], 225, 300, 525),
      { group: 'NetIncome', Summary: { ColData: cells('Net Income', undefined, 775, 110, 885) } },
    ] },
  },
  balanceSheet: { Rows: { Row: [{ group: 'TotalAssets', Rows: { Row: [row('MAIN OPERATING - 0001', '20', 800)] } }, { group: 'TotalLiabilitiesAndEquity', Rows: { Row: [{ Rows: { Row: [row('CARD 0003', '30', 250), row('Card fees', '31', -9)] } }] } }] } },
}
// Typed as the page's own `Books`, so the two can't drift apart.
const books: Books = buildBooks(source, 2026, '2026-12-31')
const job = (id: string) => books.jobs.find(j => j.id === id)!

it('works out each job before tax, for the year and for the whole job', () => {
  expect(books.jobs.map(j => j.id)).toEqual(['2', '3'])
  expect(job('2')).toMatchObject({ name: 'OAK HILL', customer: 'NORTHSIDE CO.', income: 1000, profit: 800, invoiced: 1400, paid: 900 })
  expect(job('2').costs.map(c => [c.vendor, c.note, c.amount, c.account])).toEqual([['SUPPLY', 'hinges', 200, 'Supplies & Materials'], ['GLASS', '', 75, 'Job Supplies']])
  // A credit that was used lowers both sides.
  expect(job('3')).toMatchObject({ name: 'COPPER KETTLE', customer: 'COPPER KETTLE', income: 450, profit: 410, invoiced: 450, paid: 450 })
})
it('counts money deposited straight into income, but not deposits of payments already counted', () => {
  const line = (account: string, customer: string, amount: number) => ({ Amount: amount, DepositLineDetail: { AccountRef: { value: account }, Entity: { value: customer } } })
  const { jobs } = buildBooks({ ...source, accounts: [...source.accounts, { Id: '40', Name: 'Sales', AccountType: 'Income', Classification: 'Revenue' }],
    deposits: [{ Id: '300', TxnDate: '2026-09-01', Line: [line('40', '4', 120), line('20', '4', 999), { Amount: 550 }] }, { Id: '301', TxnDate: '2025-09-01', Line: [line('40', '4', 30)] }] }, 2026, '2026-12-31')
  expect(jobs.find(j => j.id === '4')).toMatchObject({ income: 120, profit: 120, invoiced: 150, paid: 150 })
  expect(jobs.find(j => j.id === '2')).toMatchObject({ income: 1000, paid: 900 })
})
it('keeps costs with no job, and accounts for every dollar in the report', () => {
  expect(books.charges.map(c => [c.id, c.note, c.amount])).toEqual([['purchase-200-2', 'memo', 30], ['purchase-201-1', 'returned', -10], ['rest', expect.stringContaining('Payroll'), 305]])
  const tagged = total(books.jobs, j => j.income - j.profit)
  expect(total(books.charges, c => c.amount) + tagged).toBe(total(books.spending, s => s.amount))
  expect(books.spending).toContainEqual({ name: 'Supplies', amount: 5 })
})
it('shows every month of the year, even ones QuickBooks leaves out', () => {
  expect(books.months).toHaveLength(12)
  expect(books.months.slice(9)).toEqual([{ month: '2026-10', income: 0, profit: 0 }, { month: '2026-11', income: 1000, profit: 775 }, { month: '2026-12', income: 450, profit: 110 }])
  expect(buildBooks(source, 2027, '2027-01-01').months).toEqual([{ month: '2027-01', income: 0, profit: 0 }])
})
it('reads balances, open invoices, payments and quotes', () => {
  expect(books.banks).toEqual([{ id: '20', name: 'MAIN OPERATING', last4: '0001', amount: 800, operating: true }])
  expect(books.cards.map(c => [c.name, c.last4, c.amount])).toEqual([['CARD', '0003', 250]])
  expect(books.invoices).toEqual([{ number: '1', job: 'OAK HILL', customer: 'NORTHSIDE CO.', amount: 550, due: '2026-12-10' }])
  expect(books.payments).toEqual([{ date: '2026-12-03', customer: 'NORTHSIDE CO.', amount: 550 }])
  expect(books.quotes).toEqual([{ number: '9', name: 'QUIET ONE', amount: 900, sent: '2026-10-01', expired: true }])
})
it('shortens job names and capitalizes categories', () => {
  expect(jobName('12-34 CARTS -  MILLWORK- NORTHSIDE', 'NORTHSIDE CO.')).toBe('12-34 CARTS')
  expect(jobName('TOPS 10-23-2026', 'SOUTH')).toBe('TOPS 10-23-2026')
  expect(jobName('MILLWORK', 'SOUTH')).toBe('MILLWORK')
  expect(eachWord("Workers' compensation insurance")).toBe("Workers' Compensation Insurance")
})
it('does not guess between jobs told apart only by a date', () => {
  const jobs = [{ name: 'ROUND TOPS 07-09' }, { name: 'ROUND TOPS 10-23' }]
  expect(jobInNote('round tops', jobs)).toBeUndefined()
  expect(jobInNote('round tops 10-23 glue', jobs)).toBe('ROUND TOPS 10-23')
})
it('opens on last year during January', () => expect([openingYear('2027-01-01'), openingYear('2027-02-01')]).toEqual([2026, 2027]))
