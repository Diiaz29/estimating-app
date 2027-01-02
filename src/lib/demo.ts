// The demo login. Addresses ending in @demo.spotonbid.com sign in to a separate
// database that only holds made-up jobs (supabase/demo). The real database is
// never contacted while the demo is open.

// Filled in when the demo database exists. Both are meant to be public, like the
// ones the site already sends to every browser. The password is never kept here.
const DEMO_URL = ''
const DEMO_KEY = ''

export const demoUrl = (import.meta.env.VITE_DEMO_SUPABASE_URL as string | undefined) || DEMO_URL
export const demoKey = (import.meta.env.VITE_DEMO_SUPABASE_ANON_KEY as string | undefined) || DEMO_KEY
export const demoReady = Boolean(demoUrl && demoKey)

export const isDemoEmail = (email: string) => /^[^@\s]+@demo\.spotonbid\.com$/i.test(email.trim())

const FLAG = 'demo-mode'
const flagged = () => { try { return localStorage.getItem(FLAG) === 'yes' } catch { return false } }
/** Decided once, when the page loads. Changing it needs a reload. */
export const inDemo = demoReady && flagged()
export const setDemo = (on: boolean) => { if (on) localStorage.setItem(FLAG, 'yes'); else localStorage.removeItem(FLAG) }

const OFF = 'This part is turned off in the demo.'
/** Reading plans and receipts costs money, and QuickBooks and team logins need
 * powers the demo doesn't have, so the demo answers the server functions itself. */
export const demoFetch: typeof fetch = async (input, init) => {
  const name = /\/functions\/v1\/([\w-]+)/.exec(input instanceof Request ? input.url : String(input))?.[1]
  if (!name) return fetch(input, init)
  if (name === 'read-books') {
    const { demoBooks } = await import('./demoBooks')
    const { year, today } = await new Request(input, init).json() as { year: number; today: string }
    return Response.json({ status: 'connected', books: demoBooks(year, today) })
  }
  // The pages that read a file show the reason. The others show that it didn't go through.
  return Response.json({ ok: false, reason: OFF, error: OFF }, { status: name === 'read-plans' || name === 'read-receipt' ? 200 : 403 })
}
