// Puts the job on purchases already in QuickBooks, when an admin presses Send. It is the only thing SpotOn changes there.
// The browser only names the charges: which job each was for, and which QuickBooks job that is, come from the database.
import { ask, connection, forAdmins, forget, json, ready, Reconnect, Refused } from '../_shared/quickbooks.ts'
import type { QbTxn } from '../_shared/books.ts'
import { ENTITY, partsOf, putJobs, sameMoney } from '../_shared/tagging.ts'

type Result = 'sent' | 'taken' | 'gone' | 'unmatched' | 'by_hand' | 'closed' | 'changed' | 'check' | 'failed'
const MOST = 50

forAdmins(async (body, userId, db) => {
  const ids = Array.isArray(body.charge_ids) ? [...new Set(body.charge_ids)].filter((id): id is string => typeof id === 'string') : []
  if (!ids.length || ids.length > MOST) return json(400, { error: `Send 1 to ${MOST} purchases at a time` })
  const row = ready ? await connection(db) : null
  if (!row) return json(200, { status: ready ? 'not_connected' : 'not_ready' })

  const answers = await db.from('charge_jobs').select('charge_id, bid_id').in('charge_id', ids).not('bid_id', 'is', null)
  if (answers.error) throw new Error(`Reading the answers failed: ${answers.error.message}`)
  const jobOf = new Map((answers.data as { charge_id: string; bid_id: string }[]).map(a => [a.charge_id, a.bid_id]))
  const links = await db.from('quickbooks_job_links').select('quickbooks_job_id, bid_id').in('bid_id', [...new Set(jobOf.values())])
  if (links.error) throw new Error(`Reading the job matches failed: ${links.error.message}`)
  const bookOf = new Map((links.data as { quickbooks_job_id: string; bid_id: string }[]).map(l => [l.bid_id, l.quickbooks_job_id]))

  const results: Record<string, Result> = {}
  // One purchase can hold several lines. They are saved together.
  const txns = new Map<string, { path: string; entity: string; lines: Map<string, string>; ids: Map<string, string> }>()
  for (const id of ids) {
    const parts = partsOf(id), book = bookOf.get(jobOf.get(id) ?? '')
    if (!parts) { results[id] = 'by_hand'; continue }
    if (!book) { results[id] = 'unmatched'; continue }
    const path = `${parts.kind}/${parts.txn}`
    const txn = txns.get(path) ?? { path, entity: ENTITY[parts.kind], lines: new Map(), ids: new Map() }
    txn.lines.set(parts.line, book); txn.ids.set(parts.line, id)
    txns.set(path, txn)
  }

  const { get, post } = await ask(db, row)
  async function send({ path, entity, lines, ids }: NonNullable<ReturnType<typeof txns.get>>) {
    const all = (result: Result, only?: (line: string) => boolean) => { for (const [line, id] of ids) if (!only || only(line)) results[id] = result }
    try {
      const before = (await get(path, {}))[entity] as QbTxn
      const put = putJobs(before, lines)
      for (const [line, state] of put.lines) results[ids.get(line)!] = state === 'taken' || state === 'gone' ? state : 'sent'
      const fresh = (line: string) => put.lines.get(line) === 'ready'
      if (![...lines.keys()].some(fresh)) return
      // Until QuickBooks says so, it isn't sent.
      all('failed', fresh)
      const after = (await post(path.split('/')[0], put.txn))[entity] as QbTxn
      const landed = putJobs(after, lines).lines
      all('sent', fresh)
      if (!sameMoney(before, after) || [...lines.keys()].some(line => fresh(line) && landed.get(line) !== 'there')) {
        console.error('quickbooks send-jobs: not as expected', path)
        all('check', fresh)
      }
      const kept = await db.from('quickbooks_job_sends').insert([...ids].filter(([line]) => fresh(line)).map(([line, charge_id]) => ({ charge_id, quickbooks_job_id: lines.get(line), sent_by: userId })) as never)
      if (kept.error) console.error('quickbooks_job_sends', kept.error.message)
    } catch (e) {
      if (e instanceof Reconnect) throw e
      const reason: Result = e instanceof Refused ? e.code === '5010' ? 'changed' : e.code === '610' ? 'gone' : ['6200', '6210'].includes(e.code) ? 'closed' : 'failed' : 'failed'
      for (const line of lines.keys()) { const id = ids.get(line)!; if (!results[id] || results[id] === 'failed') results[id] = reason }
      console.error('quickbooks send-jobs', path, e instanceof Error ? e.message : e)
    }
  }
  try {
    const waiting = [...txns.values()]
    for (let at = 0; at < waiting.length; at += 4) await Promise.all(waiting.slice(at, at + 4).map(send))
  } finally {
    // The kept copy of the books is out of date now.
    if (txns.size) await forget(db).catch(e => console.error('quickbooks forget', e instanceof Error ? e.message : e))
  }
  return json(200, { status: 'connected', results })
})
