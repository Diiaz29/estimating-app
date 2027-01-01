// Stands in for the database: answers from recorded made-up data, and keeps edits only until the page reloads.
// Imported first, before anything reads the clock, the storage or the network.
import { linkReply } from './links'
import { addSignature, reviewReply } from './reviews'

interface Saved { s: number; b: unknown; r?: string }
type Row = Record<string, unknown>
const NOW = Date.parse('2026-12-31T16:00:00Z')
const START = performance.now()
const RealDate = Date
globalThis.Date = new Proxy(RealDate, {
  construct: (T, args) => args.length ? Reflect.construct(T, args) : new T(NOW + performance.now() - START),
  apply: () => new RealDate(NOW).toString(),
  get: (T, key) => key === 'now' ? () => NOW + performance.now() - START : Reflect.get(T, key),
})

try { localStorage.setItem('preview', '1') } catch {
  const kept = new Map<string, string>()
  Object.defineProperty(window, 'localStorage', { value: {
    getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => void kept.set(k, String(v)),
    removeItem: (k: string) => void kept.delete(k), clear: () => kept.clear(), key: (i: number) => [...kept.keys()][i] ?? null, get length() { return kept.size },
  } })
}

const user = { id: '00000000-0000-4000-8000-000000000001', email: 'sam@example.com', aud: 'authenticated', role: 'authenticated', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const b64 = (o: object) => btoa(JSON.stringify(o)).replace(/=+$/, '')
const exp = 4102444800
localStorage.setItem('sb-preview-auth-token', JSON.stringify({ access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: user.id, role: 'authenticated', email: user.email, exp })}.x`, refresh_token: 'x', token_type: 'bearer', expires_in: 86400, expires_at: exp, user }))

const realFetch = window.fetch.bind(window)
const file = realFetch(new URL('./recorded.json', document.baseURI)).then(r => r.json()) as Promise<[string, Saved][]>
const ready = file.then(list => { const saved = new Map(list); addSignature(saved, user.id); return saved })
/** Dates differ by time zone, and the order rarely matters, so a near match without them is close enough. */
const loose = (key: string) => key.replace(/&?order=[^&|]*/, '').replace(/\d{4}-\d\d-\d\d(T[\d:.]+(Z|%2B[\d:%A]+)?)?/g, '*')
const answer = (body: unknown, status = 200, range?: string) => new Response(status === 204 ? null : JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...(range ? { 'content-range': range } : {}) } })

window.fetch = async (input, init) => {
  const request = new Request(input, init)
  const url = new URL(request.url)
  if (url.hostname !== 'preview.invalid') return realFetch(input, init)
  if (url.pathname.startsWith('/auth/')) return answer(user)
  if (url.pathname === '/functions/v1/read-books') return realFetch(new URL('./books.json', document.baseURI))
  if (!url.pathname.startsWith('/rest/v1/')) return answer({ message: 'This is a preview, so files are not kept.' }, 400)
  const saved = await ready
  const path = url.pathname.slice(9)
  const text = request.method === 'GET' || request.method === 'HEAD' ? '' : await request.text()
  const single = request.headers.get('accept')?.includes('vnd.pgrst.object') ? '1' : ''
  const link = linkReply(request.method, path, url.searchParams, text, !!single)
  if (link) return answer(link.body, link.status)
  const key = [request.method, path, [...url.searchParams].map(p => p.join('=')).sort().join('&'), text, single].join('|')
  const hit = saved.get(key) ?? [...saved].find(([k]) => loose(k) === loose(key))?.[1]
  const review = reviewReply(saved, user.id, request.method, path, url.searchParams, text, !!single, hit?.b)
  if (review) return answer(review.body, review.status, request.method === 'GET' ? '0-0/*' : undefined)
  if (hit) return answer(hit.b, hit.s, hit.r)
  if (request.method === 'GET' || request.method === 'HEAD') return single ? answer({ code: 'PGRST116', message: 'Not in the preview', details: '0 rows' }, 406) : answer([], 200, '*/0')
  if (path === 'rpc/set_my_signature') {
    const { p_data, p_name, p_title } = JSON.parse(text) as Row
    for (const [k, entry] of saved) if (k.split('|')[1] === 'profiles')
      for (const row of (Array.isArray(entry.b) ? entry.b : [entry.b]) as Row[]) if (row && 'signature_data' in row && (row.id === user.id || k.includes(user.id)))
        Object.assign(row, { signature_data: p_data || null, signer_name: p_name || null, signer_title: p_title || null })
    return answer(null, 204)
  }
  if (path.startsWith('rpc/')) return answer({ message: 'This is a preview, so nothing is sent or approved here.' }, 400)

  const id = url.searchParams.get('id')?.replace(/^eq\./, '')
  const sent = text ? JSON.parse(text) as Row | Row[] : {}
  const rows = (request.method === 'DELETE' ? [] : (Array.isArray(sent) ? sent : [sent])).map(row => request.method === 'PATCH' ? { id, ...row } : { id: crypto.randomUUID(), created_at: new Date().toISOString(), ...row })
  if (id) for (const [k, entry] of saved) {
    if (k.split('|')[1] !== path) continue
    if (Array.isArray(entry.b)) entry.b = request.method === 'DELETE' ? (entry.b as Row[]).filter(r => r.id !== id) : (entry.b as Row[]).map(r => r.id === id ? { ...r, ...sent } : r)
    else if (entry.b && (entry.b as Row).id === id) { Object.assign(entry.b as Row, sent); if (request.method === 'PATCH') rows[0] = entry.b as Row & { id: string } }
  }
  // A charge added here joins the list, so its category can be seen on it.
  if (request.method === 'POST' && path === 'card_charges') for (const [k, entry] of saved) if (k.includes('|card_charges|') && k.includes('receipts(id)') && Array.isArray(entry.b)) entry.b = [...entry.b, ...rows.map(r => ({ ...r, receipts: null }))]
  return request.headers.get('prefer')?.includes('return=representation') ? answer(single ? rows[0] ?? null : rows) : answer(null, 204)
}
