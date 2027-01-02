// Connecting SpotOn to the shop's QuickBooks, and disconnecting it. Admins only.
import { connect, disconnect, forAdmins, json, ready, signInUrl, stateIsGood } from '../_shared/quickbooks.ts'

forAdmins(async (body, userId, db) => {
  if (body.action === 'disconnect') { await disconnect(db); return json(200, { status: 'not_connected' }) }
  if (!ready) return json(200, { status: 'not_ready' })
  if (body.action === 'start') return json(200, { url: await signInUrl(userId) })
  if (body.action === 'finish') {
    const { code, state, realmId } = body
    if (typeof code !== 'string' || typeof state !== 'string' || typeof realmId !== 'string' || !/^\d+$/.test(realmId)) return json(400, { error: 'QuickBooks sent back an incomplete answer. Start again from Accounting.' })
    if (!await stateIsGood(state, userId)) return json(400, { error: 'That took too long, or it was started by someone else. Start again from Accounting.' })
    await connect(db, userId, code, realmId)
    return json(200, { status: 'connected' })
  }
  return json(400, { error: 'Unknown action' })
})
