import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { errorMessage } from '../lib/loadResults'
import { alertChoices, alertPermission, allowAlerts, askedAboutAlerts, canAlert, loadMutedAlerts, markAskedAboutAlerts, setAlertMuted, startAlerts, type AlertKind } from '../lib/phoneAlerts'
import Modal from './Modal'

/** Runs in the background of the phone app and asks once whether to turn alerts on. */
export default function PhoneAlerts({ ask }: { ask: boolean }) {
  const navigate = useNavigate()
  const [offer, setOffer] = useState(false)
  useEffect(() => canAlert ? startAlerts(path => void navigate(path)) : undefined, [navigate])
  useEffect(() => {
    if (!canAlert || !ask || askedAboutAlerts()) return
    void alertPermission().then(permission => setOffer(permission.startsWith('prompt')), console.error)
  }, [ask])
  if (!offer) return null
  function answered() { markAskedAboutAlerts(); setOffer(false) }
  return <Modal title="Get alerts on this phone?" description="Hear about bids coming due, approvals, new materials and moved dates. You choose which ones under My profile." onClose={answered} className="confirm-modal">
    <div className="app-modal-actions">
      <button type="button" onClick={answered} className="index-secondary">Not now</button>
      <button autoFocus data-modal-autofocus type="button" onClick={() => { answered(); void allowAlerts().catch(console.error) }} className="index-primary">Turn on</button>
    </div>
  </Modal>
}

/** The list on My profile. Shows nothing in a browser. */
export function AlertSettings({ userId }: { userId: string }) {
  const { realRole } = useAuth()
  const [allowed, setAllowed] = useState<boolean | null>(null)
  const [blocked, setBlocked] = useState(false)
  const [muted, setMuted] = useState<Set<AlertKind> | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  useEffect(() => {
    if (!canAlert) return
    alertPermission().then(permission => { setAllowed(permission === 'granted'); setBlocked(permission === 'denied') }, console.error)
    loadMutedAlerts().then(setMuted, error => setProblem(errorMessage(error)))
  }, [])
  if (!canAlert || allowed === null) return null

  async function turnOn() {
    setProblem(null)
    try { const yes = await allowAlerts(); setAllowed(yes); setBlocked(!yes) } catch (error) { setProblem(errorMessage(error)) }
  }
  async function change(kind: AlertKind, on: boolean) {
    const flip = (toMuted: boolean) => setMuted(now => { const next = new Set(now); if (toMuted) next.add(kind); else next.delete(kind); return next })
    setProblem(null)
    flip(!on)
    try { await setAlertMuted(userId, kind, !on) } catch (error) { flip(on); setProblem(`That change did not save. ${errorMessage(error)}`) }
  }
  return <section className="app-setting" aria-labelledby="phone-alerts-title">
    <h2 id="phone-alerts-title">Phone alerts</h2>
    {!allowed && (blocked
      ? <p>Alerts are turned off for SpotOn Bid. Turn them on in your phone’s settings, under Notifications.</p>
      : <button type="button" className="index-primary" onClick={() => void turnOn()}>Turn on alerts</button>)}
    {allowed && muted && alertChoices(realRole).map(choice => <label key={choice.kind}>
      <span><strong>{choice.label}</strong><small>{choice.detail}</small></span>
      <input type="checkbox" role="switch" checked={!muted.has(choice.kind)} onChange={event => void change(choice.kind, event.target.checked)} />
    </label>)}
    {problem && <p role="alert" className="detail-field-error">{problem}</p>}
  </section>
}
