// How to hand one alert to Apple or Google. No secrets in here; send-alerts passes them in.

export interface PhoneAlert { alert_id: number; title: string; body: string; path: string; token: string; platform: 'ios' | 'android' }
export interface PushRequest { url: string; headers: Record<string, string>; body: string }
/** retry: try again shortly. dead: the app was removed from that phone. */
export type PushOutcome = 'sent' | 'dead' | 'retry' | 'refused'

const base64url = (bytes: Uint8Array) => {
  let text = ''
  for (const byte of bytes) text += String.fromCharCode(byte)
  return btoa(text).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}
const encode = (value: unknown) => base64url(new TextEncoder().encode(JSON.stringify(value)))

/** Signs a token with the private key file Apple or Google provides. */
export async function signToken(pem: string, header: { alg: 'ES256' | 'RS256' } & Record<string, unknown>, claims: Record<string, unknown>): Promise<string> {
  // Secrets are often saved on one line, with \n written out.
  const der = Uint8Array.from(atob(pem.replace(/\\n/g, '\n').replace(/-----[^-]+-----/g, '').replace(/\s/g, '')), char => char.charCodeAt(0))
  const algorithm = header.alg === 'ES256' ? { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' } : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }
  const key = await crypto.subtle.importKey('pkcs8', der, algorithm, false, ['sign'])
  const unsigned = `${encode(header)}.${encode(claims)}`
  const signature = await crypto.subtle.sign(algorithm, key, new TextEncoder().encode(unsigned))
  return `${unsigned}.${base64url(new Uint8Array(signature))}`
}

export function appleRequest(alert: PhoneAlert, jwt: string, appId: string): PushRequest {
  return {
    url: `https://api.push.apple.com/3/device/${encodeURIComponent(alert.token)}`,
    headers: { authorization: `bearer ${jwt}`, 'apns-topic': appId, 'apns-push-type': 'alert', 'apns-priority': '10', 'content-type': 'application/json' },
    body: JSON.stringify({ aps: { alert: { title: alert.title, body: alert.body }, sound: 'default' }, path: alert.path }),
  }
}

export function googleRequest(alert: PhoneAlert, accessToken: string, projectId: string): PushRequest {
  return {
    url: `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/messages:send`,
    headers: { authorization: `Bearer ${accessToken}`, 'content-type': 'application/json' },
    body: JSON.stringify({ message: {
      token: alert.token, notification: { title: alert.title, body: alert.body }, data: { path: alert.path },
      android: { priority: 'HIGH', notification: { channel_id: 'alerts' } },
    } }),
  }
}

export function readOutcome(status: number, reply: string): PushOutcome {
  if (status >= 200 && status < 300) return 'sent'
  if (/BadDeviceToken|Unregistered|UNREGISTERED/.test(reply)) return 'dead'
  return status === 429 || status >= 500 ? 'retry' : 'refused'
}
