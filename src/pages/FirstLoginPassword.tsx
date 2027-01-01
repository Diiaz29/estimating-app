import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { signOut } from '../lib/auth'
import FrontDoor from '../components/FrontDoor'

export default function FirstLoginPassword() {
  const [password, setPassword] = useState('')
  const [confirm, setConfirm] = useState('')
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState('')
  async function refresh() {
    const result = await supabase!.auth.refreshSession()
    if (result.error || result.data.session?.user.app_metadata?.must_change_password !== false) throw new Error('Your password is saved. Sign out and sign in with your new password to continue.')
  }
  return <FrontDoor title="Choose your password">
    <form onSubmit={async e => {
      e.preventDefault()
      if (busy) return
      setError('')
      if (!saved && password !== confirm) { setError('The passwords do not match.'); return }
      setBusy(true)
      try {
        if (!saved) {
          const result = await supabase!.functions.invoke('complete-first-login', { body: { password } })
          if (result.error) {
            let message = 'Could not save your password. Please try again.'
            try { message = (await result.error.context.json()).error || message } catch { /* Network errors have no response body. */ }
            throw new Error(message)
          }
          if (!result.data?.success) throw new Error('Could not confirm the password change. Please try again.')
          setSaved(true); setPassword(''); setConfirm('')
        }
        await refresh()
      } catch (err) { setError(err instanceof Error ? err.message : 'Please try again.') }
      finally { setBusy(false) }
    }}>
      <p>Before you begin, replace your starter password with one only you know.</p>
      {!saved && <>
        <label><span className="login-label">New password</span><input type="password" autoComplete="new-password" minLength={8} maxLength={128} required disabled={busy} value={password} onChange={e => setPassword(e.target.value)} /></label>
        <p className="login-hint">Use at least 8 characters.</p>
        <label><span className="login-label">Confirm new password</span><input type="password" autoComplete="new-password" minLength={8} maxLength={128} required disabled={busy} value={confirm} onChange={e => setConfirm(e.target.value)} /></label>
      </>}
      {error && <p role="alert" className="login-error">{error}</p>}
      <button className="index-primary" disabled={busy}>{busy ? 'Saving…' : saved ? 'Continue' : 'Save password and continue'}</button>
      <button type="button" className="index-secondary" disabled={busy} onClick={() => void signOut()}>Sign out</button>
    </form>
  </FrontDoor>
}
