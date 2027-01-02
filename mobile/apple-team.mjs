// Checks the Apple key and that the app is set up, then prints the team id that signing needs.
import { sign } from 'node:crypto'

const APP_ID = 'com.spotonbid.app'
const stop = (why) => { console.error(`::error::${why}`); process.exit(1) }
const { APPLE_KEY_ID, APPLE_ISSUER_ID, APPLE_API_KEY } = process.env
for (const [name, value] of Object.entries({ APPLE_KEY_ID, APPLE_ISSUER_ID, APPLE_API_KEY })) {
  if (!value?.trim()) stop(`The ${name} secret is missing on GitHub.`)
}

const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url')
const now = Math.floor(Date.now() / 1000)
const body = `${part({ alg: 'ES256', kid: APPLE_KEY_ID.trim(), typ: 'JWT' })}.${part({ iss: APPLE_ISSUER_ID.trim(), iat: now, exp: now + 600, aud: 'appstoreconnect-v1' })}`
let token
try {
  token = `${body}.${sign('sha256', Buffer.from(body), { key: APPLE_API_KEY.trim(), dsaEncoding: 'ieee-p1363' }).toString('base64url')}`
} catch {
  stop('APPLE_API_KEY is not a whole key. Paste everything in the downloaded file, including the BEGIN and END lines.')
}

async function ask(path) {
  const answer = await fetch(`https://api.appstoreconnect.apple.com/v1/${path}`, { headers: { Authorization: `Bearer ${token}` } })
  const json = await answer.json().catch(() => ({}))
  if (!answer.ok) stop(`Apple said ${answer.status}: ${json.errors?.map((e) => e.detail).join(' ') ?? 'no reason given'}`)
  return json.data
}

const id = (await ask(`bundleIds?filter[identifier]=${APP_ID}&limit=200`)).find((b) => b.attributes.identifier === APP_ID)
if (!id) stop(`${APP_ID} is not registered in the Apple developer account.`)
if (!(await ask(`apps?filter[bundleId]=${APP_ID}`)).some((a) => a.attributes.bundleId === APP_ID)) stop('The app has not been created in App Store Connect.')
console.log(id.attributes.seedId)
