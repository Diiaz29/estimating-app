import { describe, expect, it } from 'vitest'
import { appleRequest, googleRequest, readOutcome, signToken, type PhoneAlert } from '../../supabase/functions/_shared/phone-push'

const alert: PhoneAlert = { alert_id: 1, title: '26-087 Library', body: 'The bid is now Won.', path: '/bids/1', token: 'abc', platform: 'ios' }
const part = (jwt: string, i: number) => Uint8Array.from(atob(jwt.split('.')[i].replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0))

describe('sending phone alerts', () => {
  it.each([
    ['ES256', { name: 'ECDSA', namedCurve: 'P-256', hash: 'SHA-256' }],
    ['RS256', { name: 'RSASSA-PKCS1-v1_5', modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: 'SHA-256' }],
  ] as const)('signs an %s token that checks out, even from a one-line key', async (alg, algorithm) => {
    const pair = await crypto.subtle.generateKey(algorithm, true, ['sign', 'verify']) as CryptoKeyPair
    const der = new Uint8Array(await crypto.subtle.exportKey('pkcs8', pair.privateKey))
    const pem = `-----BEGIN PRIVATE KEY-----\\n${btoa(String.fromCharCode(...der)).replace(/(.{64})/g, '$1\\n')}\\n-----END PRIVATE KEY-----\\n`
    const jwt = await signToken(pem, { alg, kid: 'K' }, { iss: 'team' })
    expect(JSON.parse(new TextDecoder().decode(part(jwt, 1)))).toEqual({ iss: 'team' })
    expect(await crypto.subtle.verify(algorithm, pair.publicKey, part(jwt, 2), new TextEncoder().encode(jwt.split('.').slice(0, 2).join('.')))).toBe(true)
  })

  it('tells each phone what happened and where to go', () => {
    const apple = appleRequest(alert, 'jwt', 'com.spotonbid.app')
    expect(apple.headers['apns-topic']).toBe('com.spotonbid.app')
    expect(JSON.parse(apple.body)).toMatchObject({ aps: { alert: { title: alert.title, body: alert.body } }, path: '/bids/1' })
    expect(JSON.parse(googleRequest(alert, 'token', 'spoton').body).message).toMatchObject({ token: 'abc', data: { path: '/bids/1' } })
  })

  it('forgets phones without the app, but not because of a passing problem', () => {
    expect(readOutcome(200, '')).toBe('sent')
    expect(readOutcome(410, '{"reason":"Unregistered"}')).toBe('dead')
    expect(readOutcome(404, '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}')).toBe('dead')
    expect(readOutcome(503, '')).toBe('retry')
    expect(readOutcome(403, '{"reason":"InvalidProviderToken"}')).toBe('refused')
  })
})
