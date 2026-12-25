import { afterEach, describe, expect, it, vi } from 'vitest'
import { BiometryType } from '@aparajita/capacitor-biometric-auth'
import { canLock, phoneUnlock, readLock, saveLock, unlockName, unlockProblem } from './appLock'

afterEach(() => vi.unstubAllGlobals())

describe('app lock', () => {
  it('never appears in a browser', async () => {
    expect(canLock).toBe(false)
    expect(await phoneUnlock()).toBeNull()
  })

  it('remembers each person’s choice on this phone', () => {
    const saved = new Map<string, string>()
    vi.stubGlobal('localStorage', { getItem: (k: string) => saved.get(k) ?? null, setItem: (k: string, v: string) => saved.set(k, v) })
    expect(readLock('ann')).toBeNull()
    saveLock('ann', 'on')
    expect([readLock('ann'), readLock('bo')]).toEqual(['on', null])
  })

  it('names the unlock the phone really has', () => {
    expect(unlockName(BiometryType.faceId)).toBe('Face ID')
    expect(unlockName(BiometryType.fingerprintAuthentication)).toBe('your fingerprint')
  })

  it('stays quiet when someone backs out and gives a way in when the phone cannot check', () => {
    expect(unlockProblem({ code: 'userCancel' })).toBeNull()
    expect(unlockProblem({ code: 'passcodeNotSet' })).toContain('Sign out')
    expect(unlockProblem(new Error('odd'))).toContain('Try again')
  })
})
