// The shop's QuickBooks figures for the Accounting page and a job's Costs page. Admins only, and it never changes the books.
import { connection, forAdmins, json, readBooks, ready, remember } from '../_shared/quickbooks.ts'

const KEEP_MINUTES = 10

forAdmins(async (body, _userId, db) => {
  const row = ready ? await connection(db) : null
  if (!row) return json(200, { status: ready ? 'not_connected' : 'not_ready' })
  const today = typeof body.today === 'string' && /^\d{4}-\d\d-\d\d$/.test(body.today) ? body.today : new Date().toISOString().slice(0, 10)
  const thisYear = Number(today.slice(0, 4))
  const year = Number.isInteger(body.year) && Number(body.year) > 2000 && Number(body.year) <= thisYear ? Number(body.year) : thisYear
  const fresh = row.books && row.books_year === year && row.books.asOf === today && Date.now() - Date.parse(row.books_at!) < KEEP_MINUTES * 60_000
  if (fresh && body.again !== true) return json(200, { status: 'connected', books: row.books! })
  const books = await readBooks(db, row, year, today)
  await remember(db, books, year)
  return json(200, { status: 'connected', books })
})
