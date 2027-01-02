// Sends waiting phone alerts through Apple and Google. The database calls this
// every minute when there is something to send (private.run_phone_alerts).
// Secrets: APNS_KEY, APNS_KEY_ID, FCM_SERVICE_ACCOUNT.
// Deploy with JWT checking off: the caller proves itself with a password only the database knows.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import { appleRequest, googleRequest, readOutcome, signToken, type PhoneAlert, type PushOutcome } from '../_shared/phone-push.ts'

const APP_ID = 'com.spotonbid.app'
// ZAID Millwork's Apple team. Not a secret: it is part of every copy of the app.
const APPLE_TEAM = 'AH7PMM6UGQ'
const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

// Apple turns away anyone who makes a new token too often, so one is kept for a while.
let apple: { jwt: string; made: number } | null = null
async function appleToken(): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  if (apple && now - apple.made < 2400) return apple.jwt
  const jwt = await signToken(Deno.env.get('APNS_KEY')!, { alg: 'ES256', kid: Deno.env.get('APNS_KEY_ID')!.trim() }, { iss: APPLE_TEAM, iat: now })
  apple = { jwt, made: now }
  return jwt
}

async function googleToken(account: { client_email: string; private_key: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000)
  const assertion = await signToken(account.private_key, { alg: 'RS256', typ: 'JWT' }, {
    iss: account.client_email, scope: 'https://www.googleapis.com/auth/firebase.messaging', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600,
  })
  const reply = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  })
  if (!reply.ok) throw new Error(`Google sign-in failed: ${reply.status} ${(await reply.text()).slice(0, 200)}`)
  return (await reply.json()).access_token
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' })
  const key = req.headers.get('x-alerts-key')
  if (!key) return json(401, { error: 'Not allowed' })
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: allowed } = await db.rpc('is_alerts_key', { p_key: key })
  if (allowed !== true) return json(401, { error: 'Not allowed' })

  const { data, error } = await db.rpc('claim_phone_alerts')
  if (error) return json(500, { error: error.message })
  const alerts = (data ?? []) as PhoneAlert[]

  const appleReady = Boolean(Deno.env.get('APNS_KEY') && Deno.env.get('APNS_KEY_ID'))
  const account = JSON.parse(Deno.env.get('FCM_SERVICE_ACCOUNT') || 'null')
  // One side being down must not hold up the other.
  const ready = { ios: appleReady ? appleToken() : null, android: account && alerts.some(a => a.platform === 'android') ? googleToken(account) : null }
  ready.ios?.catch(() => {})
  ready.android?.catch(() => {})

  async function send(alert: PhoneAlert): Promise<PushOutcome> {
    try {
      const token = await ready[alert.platform]
      if (!token) return 'refused'
      const { url, ...request } = alert.platform === 'ios' ? appleRequest(alert, token, APP_ID) : googleRequest(alert, token, account.project_id)
      const reply = await fetch(url, { method: 'POST', ...request })
      const text = await reply.text()
      const outcome = readOutcome(reply.status, text)
      if (outcome !== 'sent') console.error(alert.platform, reply.status, text.slice(0, 200))
      return outcome
    } catch (e) {
      console.error(alert.platform, e instanceof Error ? e.message : e)
      return 'retry'
    }
  }
  const outcomes = await Promise.all(alerts.map(send))

  // Someone with two phones has one alert going to both. It is only tried again when
  // it reached neither, so nobody gets the same alert twice.
  const reached = new Set(alerts.filter((_, i) => outcomes[i] === 'sent').map(a => a.alert_id))
  const waiting = new Set(alerts.filter((a, i) => outcomes[i] === 'retry' && !reached.has(a.alert_id)).map(a => a.alert_id))
  const finished = [...new Set(alerts.map(a => a.alert_id))].filter(id => !waiting.has(id))
  const dead = alerts.filter((_, i) => outcomes[i] === 'dead').map(a => a.token)
  const { error: finishError } = await db.rpc('finish_phone_alerts', { p_sent: finished, p_dead_tokens: dead })
  if (finishError) return json(500, { error: finishError.message })
  return json(200, { sent: reached.size, trying_again: waiting.size, phones_removed: dead.length })
})
