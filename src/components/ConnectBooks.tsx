import { useState } from 'react'
import { supabase } from '../lib/supabase'
import type { BooksStatus } from '../lib/useBooks'
import { ListEmpty } from './ListBits'

const SAYS: Record<Exclude<BooksStatus, 'connected'>, [string, string]> = {
  not_connected: ['Connect your QuickBooks', 'Sign in to QuickBooks once and cash, open invoices and profit show up here. SpotOn only changes a purchase’s job, category and note in your books, and only when you press Send.'],
  reconnect: ['QuickBooks needs you to sign in again', 'QuickBooks ended the connection, which it does from time to time. Sign in again to bring your numbers back.'],
  not_ready: ['QuickBooks isn’t set up yet', 'SpotOn still needs its QuickBooks keys before you can connect.'],
  failed: ['QuickBooks didn’t answer', 'Your numbers couldn’t be loaded. Try again in a minute.'],
}

/** Shown in place of the figures until QuickBooks is connected. */
export default function ConnectBooks({ status, retry }: { status: BooksStatus; retry: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [title, about] = SAYS[status === 'connected' ? 'failed' : status]
  async function start() {
    setBusy(true); setError('')
    const { data } = await supabase!.functions.invoke<{ url?: string }>('quickbooks-connect', { body: { action: 'start' } })
    if (data?.url) window.location.assign(data.url)
    else { setBusy(false); setError('QuickBooks sign-in didn’t open. Try again in a minute.') }
  }
  return <ListEmpty title={title} action={status === 'not_connected' || status === 'reconnect'
    ? <button className="index-primary" disabled={busy} onClick={() => void start()}>{busy ? 'Opening QuickBooks…' : 'Connect QuickBooks'}</button>
    : <button className="index-secondary" onClick={retry}>Try again</button>}>{about}{error && <span role="alert"> {error}</span>}</ListEmpty>
}
