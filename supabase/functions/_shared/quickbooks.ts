// Signing in to QuickBooks and asking it questions. Only send-jobs changes anything there; everything else is a GET.
// Keys live in Supabase's function secrets; tokens are kept encrypted in `quickbooks_connection`, which no login can read.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { buildBooks, type Source } from './books.ts'

const clientId = Deno.env.get('QUICKBOOKS_CLIENT_ID') ?? ''
const clientSecret = Deno.env.get('QUICKBOOKS_CLIENT_SECRET') ?? ''
const redirectUrl = Deno.env.get('QUICKBOOKS_REDIRECT_URL') || 'https://spotonbid.com/quickbooks'
const sandbox = Deno.env.get('QUICKBOOKS_ENVIRONMENT') === 'sandbox'
const api = sandbox ? 'https://sandbox-quickbooks.api.intuit.com' : 'https://quickbooks.api.intuit.com'
export const ready = Boolean(clientId && clientSecret)

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
export const json = (status: number, body: Record<string, unknown>) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

/** QuickBooks no longer accepts the connection, so an admin has to sign in again. */
export class Reconnect extends Error {}
/** QuickBooks wouldn't save a change. `code` is its own number for why. */
export class Refused extends Error {
  code: string
  constructor(code: string) { super(`QuickBooks refused the change (${code || 'no code'})`); this.code = code }
}

type Db = ReturnType<typeof createClient>
/** Answers a signed-in admin's POST, and nobody else's. */
export function forAdmins(answer: (body: Record<string, unknown>, userId: string, db: Db) => Promise<Response>) {
  Deno.serve(async req => {
    if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
    if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
    const url = Deno.env.get('SUPABASE_URL')!
    const caller = createClient(url, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } } })
    const { data: { user } } = await caller.auth.getUser()
    if (!user) return json(401, { error: 'Not signed in' })
    const { data: profile } = await caller.from('profiles').select('role').eq('id', user.id).single()
    if (profile?.role !== 'admin') return json(403, { error: 'Admins only' })
    try {
      return await answer(await req.json().catch(() => ({})), user.id, createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!))
    } catch (e) {
      if (e instanceof Reconnect) return json(200, { status: 'reconnect' })
      console.error('quickbooks', e instanceof Error ? e.message : e)
      return json(502, { error: 'QuickBooks didn’t answer. Try again in a minute.' })
    }
  })
}

const text = new TextEncoder()
const toText = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
const toBytes = (encoded: string) => Uint8Array.from(atob(encoded), c => c.charCodeAt(0))

async function aesKey() {
  return crypto.subtle.importKey('raw', await crypto.subtle.digest('SHA-256', text.encode(`tokens:${clientSecret}`)), 'AES-GCM', false, ['encrypt', 'decrypt'])
}
async function lock(value: string) {
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, await aesKey(), text.encode(value)))
  return `${toText(iv)}.${toText(sealed)}`
}
async function unlock(value: string) {
  const [iv, sealed] = value.split('.').map(toBytes)
  // A new client secret can't open tokens locked with the old one: the same as not being connected.
  const open = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, await aesKey(), sealed).catch(() => { throw new Reconnect() })
  return new TextDecoder().decode(open)
}

/** Proves that the answer coming back from QuickBooks belongs to the person who asked, within 15 minutes. */
async function stateFor(userId: string, until: number) {
  const key = await crypto.subtle.importKey('raw', text.encode(`state:${clientSecret}`), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign'])
  const mark = new Uint8Array(await crypto.subtle.sign('HMAC', key, text.encode(`${userId}.${until}`)))
  return `${until}.${toText(mark).replaceAll('+', '-').replaceAll('/', '_').replaceAll('=', '')}`
}
export async function signInUrl(userId: string) {
  const query = new URLSearchParams({ client_id: clientId, response_type: 'code', scope: 'com.intuit.quickbooks.accounting', redirect_uri: redirectUrl, state: await stateFor(userId, Date.now() + 15 * 60_000) })
  return `https://appcenter.intuit.com/connect/oauth2?${query}`
}
export async function stateIsGood(state: string, userId: string) {
  const until = Number(state.split('.')[0])
  return until > Date.now() && state === await stateFor(userId, until)
}

interface Tokens { access_token: string; refresh_token: string; expires_in: number }
async function askForTokens(body: Record<string, string>): Promise<Tokens> {
  const response = await fetch('https://oauth.platform.intuit.com/oauth2/v1/tokens/bearer', {
    method: 'POST', body: new URLSearchParams(body),
    headers: { Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`, Accept: 'application/json', 'Content-Type': 'application/x-www-form-urlencoded' },
  })
  if (response.ok) return await response.json()
  const { error } = await response.json().catch(() => ({ error: '' }))
  console.error('quickbooks tokens', response.status, error, response.headers.get('intuit_tid'))
  if (error === 'invalid_grant') throw new Reconnect()
  throw new Error(`Token request failed (${response.status})`)
}
const tokenRow = async (t: Tokens) => ({ access_token: await lock(t.access_token), refresh_token: await lock(t.refresh_token), access_expires_at: new Date(Date.now() + (t.expires_in - 120) * 1000).toISOString() })

/** Changes the connection that is there. It never brings back one that was just disconnected. */
async function update(db: Db, row: Record<string, unknown>) {
  const { error } = await db.from('quickbooks_connection').update(row as never).eq('id', true)
  if (error) throw new Error(`Saving the connection failed: ${error.message}`)
}
export async function connect(db: Db, userId: string, code: string, realmId: string) {
  const tokens = await askForTokens({ grant_type: 'authorization_code', code, redirect_uri: redirectUrl })
  const { error } = await db.from('quickbooks_connection').upsert({ id: true, ...await tokenRow(tokens), realm_id: realmId, connected_by: userId, connected_at: new Date().toISOString(), books: null, books_year: null, books_at: null } as never)
  if (error) throw new Error(`Saving the connection failed: ${error.message}`)
}
export async function disconnect(db: Db) {
  const row = await connection(db)
  if (!row) return
  const { error } = await db.from('quickbooks_connection').delete().eq('id', true)
  if (error) throw new Error(`Disconnecting failed: ${error.message}`)
  const token = await unlock(row.refresh_token).catch(() => null)
  if (token) await fetch('https://developer.api.intuit.com/v2/oauth2/tokens/revoke', {
    method: 'POST', body: JSON.stringify({ token }),
    headers: { Authorization: `Basic ${btoa(`${clientId}:${clientSecret}`)}`, Accept: 'application/json', 'Content-Type': 'application/json' },
  }).catch(() => console.error('quickbooks revoke failed'))
}

interface Connection { realm_id: string; access_token: string; refresh_token: string; access_expires_at: string; books: Record<string, unknown> | null; books_year: number | null; books_at: string | null }
export async function connection(db: Db): Promise<Connection | null> {
  const { data, error } = await db.from('quickbooks_connection').select('*').maybeSingle()
  if (error) throw new Error(`Reading the connection failed: ${error.message}`)
  return data as Connection | null
}

async function accessToken(db: Db, row: Connection) {
  if (Date.parse(row.access_expires_at) > Date.now()) return unlock(row.access_token)
  try {
    const tokens = await askForTokens({ grant_type: 'refresh_token', refresh_token: await unlock(row.refresh_token) })
    await update(db, await tokenRow(tokens))
    return tokens.access_token
  } catch (e) {
    // Someone else's page may have renewed it a moment ago, which retires the one this page holds.
    const now = e instanceof Reconnect ? await connection(db) : null
    if (now && now.refresh_token !== row.refresh_token) return unlock(now.access_token)
    throw e
  }
}

/** Reads from, and saves to, the connected company. */
export async function ask(db: Db, row: Connection) {
  const token = await accessToken(db, row)
  async function get(path: string, query: Record<string, string>) {
    const response = await fetch(`${api}/v3/company/${row.realm_id}/${path}?${new URLSearchParams({ ...query, minorversion: '75' })}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' } })
    if (response.ok) return response.json()
    console.error('quickbooks', path, query.query ?? '', response.status, response.headers.get('intuit_tid'))
    await response.body?.cancel()
    if (response.status === 401 || response.status === 403) throw new Reconnect()
    throw new Error(`QuickBooks answered ${response.status}`)
  }
  async function post(path: string, body: unknown) {
    const response = await fetch(`${api}/v3/company/${row.realm_id}/${path}?minorversion=75`, { method: 'POST', body: JSON.stringify(body), headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' } })
    if (response.ok) return response.json()
    const fault = await response.json().catch(() => null)
    const code = String(fault?.Fault?.Error?.[0]?.code ?? '')
    console.error('quickbooks post', path, response.status, code, response.headers.get('intuit_tid'))
    if (response.status === 401 || response.status === 403) throw new Reconnect()
    throw new Refused(code)
  }
  return { get, post }
}

const PAGE = 1000
export async function readBooks(db: Db, row: Connection, year: number, today: string) {
  const { get } = await ask(db, row)
  async function all<T>(entity: string, where = ''): Promise<T[]> {
    const rows: T[] = []
    for (let start = 1; ; start += PAGE) {
      const { QueryResponse } = await get('query', { query: `select * from ${entity}${where} startposition ${start} maxresults ${PAGE}` })
      const page = (QueryResponse?.[entity] ?? []) as T[]
      rows.push(...page)
      if (page.length < PAGE) return rows
    }
  }
  const everything = ' where Active in (true, false)'
  const end = today.startsWith(String(year)) ? today : `${year}-12-31`
  // In small groups: QuickBooks allows ten calls at a time.
  const [customers, accounts, items, invoices, salesReceipts, creditMemos, refundReceipts, deposits] = await Promise.all([
    all('Customer', everything), all('Account', everything), all('Item', everything), all('Invoice'), all('SalesReceipt'), all('CreditMemo'), all('RefundReceipt'), all('Deposit')])
  const [payments, estimates, purchases, bills, vendorCredits, journals, profitAndLoss, balanceSheet] = await Promise.all([
    all('Payment'), all('Estimate'), all('Purchase'), all('Bill'), all('VendorCredit'), all('JournalEntry'),
    get('reports/ProfitAndLoss', { start_date: `${year}-01-01`, end_date: end, summarize_column_by: 'Month', accounting_method: 'Accrual' }),
    get('reports/BalanceSheet', { start_date: `${today.slice(0, 4)}-01-01`, end_date: today, accounting_method: 'Accrual' })])
  const source = { customers, accounts, items, invoices, salesReceipts, creditMemos, refundReceipts, deposits, payments, estimates, purchases, bills, vendorCredits, journals, profitAndLoss, balanceSheet } as Source
  return buildBooks(source, year, today)
}
/** The next page to open asks QuickBooks again instead of using the kept copy. */
export const forget = (db: Db) => update(db, { books_at: null })
export const remember = (db: Db, books: Record<string, unknown>, year: number) =>
  update(db, { books, books_year: year, books_at: new Date().toISOString() })
