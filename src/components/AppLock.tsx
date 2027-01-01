import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { askToUnlock, canLock, GRACE_MS, markUnlocked, phoneUnlock, readLock, saveLock, unlockedThisSession, unlockProblem, watchLeaving } from '../lib/appLock'
import { signOut } from '../lib/auth'
import { LOGO_URL } from '../lib/branding'
import Modal from './Modal'
import PhoneAlerts from './PhoneAlerts'
import '../native-app.css'

/** Inside the phone app, asks for Face ID, a fingerprint or the passcode before showing anything.
 * The password still signs people in; this stands in for typing it every time. */
export default function AppLock({ userId, children }: { userId: string; children: ReactNode }) {
  return canLock ? <Lock key={userId} userId={userId}>{children}</Lock> : children
}

// These sit outside the page layout, which normally sets the colors.
const isDark = () => localStorage.getItem('theme') === 'dark'

function Lock({ userId, children }: { userId: string; children: ReactNode }) {
  // Hidden covers the screen while the app is in the background, so job details
  // are not left showing in the phone's list of open apps.
  const [state, setState] = useState<'open' | 'hidden' | 'locked'>(() => readLock(userId) === 'on' && !unlockedThisSession() ? 'locked' : 'open')
  const [opened, setOpened] = useState(state === 'open')
  const [problem, setProblem] = useState<string | null>(null)
  // One question at a time: alerts are only offered after this one is answered.
  const [answered, setAnswered] = useState(() => readLock(userId) !== null)
  const lockAnswered = useCallback(() => setAnswered(true), [])

  const unlock = useCallback(async () => {
    setProblem(null)
    try {
      await askToUnlock()
      markUnlocked()
      setOpened(true)
      setState('open')
    } catch (error) {
      setProblem(unlockProblem(error))
    }
  }, [])

  const askAtStart = useRef(state === 'locked')
  useEffect(() => {
    if (askAtStart.current) { askAtStart.current = false; void unlock() }
    return watchLeaving(
      () => { if (readLock(userId) === 'on') setState(now => now === 'open' ? 'hidden' : now) },
      away => {
        if (readLock(userId) !== 'on') return
        if (away < GRACE_MS) setState(now => now === 'hidden' ? 'open' : now)
        else { setState('locked'); void unlock() }
      },
    )
  }, [userId, unlock])

  return <>
    {/* Kept in place behind the cover, so a half-filled form is still there after unlocking. */}
    {opened && children}
    {state !== 'open' && <Cover locked={state === 'locked'} problem={problem} onUnlock={() => void unlock()} />}
    {state === 'open' && <LockOffer userId={userId} onAnswered={lockAnswered} />}
    {/* Outside the page layout, so it carries the colors itself. Kept running while locked, so a tapped alert still opens its page. */}
    {opened && <div className={`zaid-app app-colors ${isDark() ? 'dark' : ''}`}><PhoneAlerts ask={state === 'open' && answered} /></div>}
  </>
}

function Cover({ locked, problem, onUnlock }: { locked: boolean; problem: string | null; onUnlock: () => void }) {
  const ref = useRef<HTMLDialogElement>(null)
  const [logoOk, setLogoOk] = useState(true)
  // A modal dialog sits above any other open dialog and keeps everything behind it out of reach.
  useEffect(() => { const dialog = ref.current!; dialog.showModal(); return () => dialog.close() }, [])
  return <dialog ref={ref} className={`zaid-app app-lock ${isDark() ? 'dark' : ''}`} aria-label="SpotOn Bid is locked" onCancel={event => event.preventDefault()}>
    {logoOk && LOGO_URL ? <img src={LOGO_URL} alt="ZAID Millwork" onError={() => setLogoOk(false)} /> : <strong>SpotOn Bid</strong>}
    {locked && <div className="app-lock-actions">
      {problem && <p role="alert">{problem}</p>}
      <button type="button" className="index-primary" onClick={onUnlock}>Unlock</button>
      <button type="button" className="index-secondary" onClick={() => void signOut()}>Sign out</button>
    </div>}
  </dialog>
}

/** Asked once on each phone. It can be changed later under My profile. */
function LockOffer({ userId, onAnswered }: { userId: string; onAnswered: () => void }) {
  const [name, setName] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (readLock(userId) !== null) return
    let stopped = false
    void phoneUnlock().then(found => { if (stopped) return; if (found) setName(found); else onAnswered() }, console.error)
    return () => { stopped = true }
  }, [userId, onAnswered])
  if (!name) return null
  function decline() { saveLock(userId, 'off'); setName(null); onAnswered() }
  async function accept() {
    setProblem(null)
    try { await askToUnlock(); markUnlocked(); saveLock(userId, 'on'); setName(null); onAnswered() } catch (error) { setProblem(unlockProblem(error)) }
  }
  return <div className={`zaid-app app-colors ${isDark() ? 'dark' : ''}`}><Modal title={`Use ${name} to open the app?`} description="SpotOn Bid will ask when you open it, or come back after a minute away." onClose={decline} className="confirm-modal">
    {problem && <p role="alert" className="detail-field-error">{problem}</p>}
    <div className="app-modal-actions">
      <button type="button" onClick={decline} className="index-secondary">Not now</button>
      <button autoFocus data-modal-autofocus type="button" onClick={() => void accept()} className="index-primary">Turn on</button>
    </div>
  </Modal></div>
}

/** The switch on My profile. Shows nothing in a browser or on a phone with no passcode. */
export function LockSetting({ userId }: { userId: string }) {
  const [name, setName] = useState<string | null>(null)
  const [on, setOn] = useState(() => readLock(userId) === 'on')
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => { void phoneUnlock().then(setName, console.error) }, [])
  if (!name) return null
  async function change(next: boolean) {
    setProblem(null)
    // Both ways ask first, so nobody holding an open phone can switch it off.
    try { await askToUnlock(); markUnlocked(); saveLock(userId, next ? 'on' : 'off'); setOn(next) } catch (error) { setProblem(unlockProblem(error)) }
  }
  return <section className="app-setting">
    <label>
      <span><strong>Lock the app</strong><small>Ask for {name} when SpotOn Bid opens, or after a minute away.</small></span>
      <input type="checkbox" role="switch" checked={on} onChange={event => void change(event.target.checked)} />
    </label>
    {problem && <p role="alert" className="detail-field-error">{problem}</p>}
  </section>
}
