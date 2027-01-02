import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { createClient, type AuthError } from '@supabase/supabase-js'
import { supabase } from '../lib/supabase'
import { demoKey, demoReady, demoUrl, inDemo, isDemoEmail, setDemo } from '../lib/demo'
import { markUnlocked } from '../lib/appLock'
import { forgetJobs } from '../lib/savedJobs'
import FrontDoor from '../components/FrontDoor'

/** Opens the app again on the other database, without jobs this phone kept from the last one. */
async function switchTo(demo: boolean) {
  await forgetJobs().catch(console.error)
  setDemo(demo)
  window.location.replace('/')
}

const signInProblem = (error: AuthError) => error.code === 'invalid_credentials' ? 'That email and password don’t match. Check both and try again.' : error.message

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Signing out of the demo brings back the real sign-in.
  useEffect(() => { if (inDemo) void switchTo(false) }, [])

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setBusy(true)
    setError(null)
    if (demoReady && isDemoEmail(email)) {
      const { error } = await createClient(demoUrl, demoKey).auth.signInWithPassword({ email: email.trim(), password })
      if (error) { setError(signInProblem(error)); setBusy(false) }
      else await switchTo(true)
      return
    }
    // Set first: the app shows itself before signing in returns here.
    markUnlocked()
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setError(signInProblem(error))
    setBusy(false)
  }

  if (inDemo) return null

  return (
    <FrontDoor title="Sign in">
      <form onSubmit={handleSubmit}>
        <label>
          <span className="login-label">Email</span>
          <input type="email" required autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} />
        </label>
        <label>
          <span className="login-label">Password</span>
          <input type="password" required autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        {error && <p role="alert" className="login-error">{error}</p>}
        <button type="submit" disabled={busy} className="index-primary">{busy ? 'Signing in…' : 'Sign in'}</button>
        <p className="login-note">No account? Ask the admin to add you.</p>
      </form>
    </FrontDoor>
  )
}
