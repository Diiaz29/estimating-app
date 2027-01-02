import { Capacitor } from '@capacitor/core'
import { App } from '@capacitor/app'
import { BiometricAuth, BiometryError, BiometryErrorType, BiometryType } from '@aparajita/capacitor-biometric-auth'
import { inApp } from './nativeApp'
import { saveJobsLock } from './savedJobs'

/** Long enough to answer a text without unlocking again. */
export const GRACE_MS = 60_000

export const canLock = inApp && Capacitor.isPluginAvailable('BiometricAuthNative')

const key = (userId: string) => `app-lock:${userId}`
/** null means this person has not been asked on this phone. */
export function readLock(userId: string): 'on' | 'off' | null {
  const saved = localStorage.getItem(key(userId))
  return saved === 'on' || saved === 'off' ? saved : null
}
export function saveLock(userId: string, choice: 'on' | 'off') {
  localStorage.setItem(key(userId), choice)
  void saveJobsLock(choice === 'on').catch(console.error)
}

export function unlockName(type: BiometryType) {
  switch (type) {
    case BiometryType.faceId: return 'Face ID'
    case BiometryType.touchId: return 'Touch ID'
    case BiometryType.fingerprintAuthentication: return 'your fingerprint'
    default: return 'your phone’s unlock'
  }
}

/** The name to show for this phone's unlock, or null when the phone has none set up. */
export async function phoneUnlock(): Promise<string | null> {
  if (!canLock) return null
  const { isAvailable, deviceIsSecure, biometryType } = await BiometricAuth.checkBiometry()
  if (isAvailable) return unlockName(biometryType)
  return deviceIsSecure ? 'your phone’s passcode' : null
}

/** What to tell someone when the check did not pass. Backing out needs no message. */
export function unlockProblem(error: unknown): string | null {
  const code = error instanceof BiometryError ? error.code : (error as { code?: string } | null)?.code
  switch (code) {
    case BiometryErrorType.userCancel:
    case BiometryErrorType.appCancel:
    case BiometryErrorType.systemCancel:
    case BiometryErrorType.notInteractive:
      return null
    case BiometryErrorType.biometryLockout:
      return 'Too many tries. Lock your phone, unlock it with your passcode, then try again.'
    case BiometryErrorType.passcodeNotSet:
    case BiometryErrorType.noDeviceCredential:
      return 'This phone has no passcode now. Sign out, then sign in with your password.'
    default:
      return 'That did not work. Try again, or sign out and use your password.'
  }
}

let asking: Promise<void> | null = null
export const isAsking = () => asking !== null
/** Shows the phone's own Face ID, fingerprint or passcode check. */
export function askToUnlock(): Promise<void> {
  asking ??= BiometricAuth.authenticate({
    reason: 'Unlock SpotOn Bid', androidTitle: 'Unlock SpotOn Bid', cancelTitle: 'Cancel', allowDeviceCredential: true,
  }).finally(() => { asking = null })
  return asking
}

// Signing in with a password just now counts as unlocking, until the app is closed.
let passed = false
export const unlockedThisSession = () => passed
export const markUnlocked = () => { passed = true }

/** Calls back when the app is left and when it is opened again, with how long it was away. */
export function watchLeaving(onLeave: () => void, onReturn: (awayMs: number) => void): () => void {
  let left: number | null = null
  const listener = App.addListener('appStateChange', ({ isActive }) => {
    // The phone's own unlock screen covers the app too, which is not leaving it.
    if (isAsking()) return
    if (!isActive) { left ??= Date.now(); onLeave() }
    else if (left !== null) { const away = Date.now() - left; left = null; onReturn(away) }
  })
  return () => { void listener.then(handle => handle.remove()) }
}
