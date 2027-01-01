import { useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { markUnlocked } from '../lib/appLock'
import FrontDoor from '../components/FrontDoor'

export default function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (!supabase) return
    setBusy(true)
    setError(null)
    // Set first: the app shows itself before signing in returns here.
    markUnlocked()
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    if (error) setError(error.code === 'invalid_credentials' ? 'That email and password don’t match. Check both and try again.' : error.message)
    setBusy(false)
  }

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
