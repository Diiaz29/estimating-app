import { useState } from 'react'
import { filedName, type FiledReceipt, type ListedCharge } from '../lib/chargeJobs'
import { count } from '../lib/finances'
import { fmtMoney } from '../lib/format'
import { errorMessage } from '../lib/loadResults'
import { parseDay } from '../lib/schedule'
import { supabase } from '../lib/supabase'
import Modal from './Modal'

const day = (iso: string) => parseDay(iso).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })

/** The look-over before receipts are linked to the purchases they match. Linked ones leave the list, so what stays is what still needs doing. */
export default function LinkReceipts({ pairs, placeName, onLink, onClose }: {
  pairs: { charge: ListedCharge; receipt: FiledReceipt }[]; placeName: (receipt: FiledReceipt) => string
  onLink: (charge: ListedCharge, receipt: FiledReceipt) => Promise<void>; onClose: () => void
}) {
  const [skip, setSkip] = useState<Set<string>>(new Set())
  const [going, setGoing] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const chosen = pairs.filter(p => !skip.has(p.receipt.id))
  async function link() {
    const rest = [...chosen]
    setError(null); setGoing(true)
    let failed = 0, why = ''
    // A few at a time, so a long list doesn't take a minute.
    await Promise.all(Array.from({ length: 4 }, async () => {
      for (let next = rest.shift(); next; next = rest.shift()) try { await onLink(next.charge, next.receipt) } catch (e) { failed++; why = errorMessage(e) }
    }))
    setGoing(false)
    if (failed) setError(`${count(failed, 'receipt')} could not be linked. ${why}`)
    else onClose()
  }
  async function view(r: FiledReceipt) {
    const { data, error } = await supabase!.storage.from('receipts').createSignedUrl(r.file_path, 300)
    if (error) setError(`The receipt could not be opened. ${errorMessage(error)}`)
    else window.open(data.signedUrl, '_blank')
  }
  return <Modal title="Link receipts to purchases" description="Each has the same amount, within a week. A purchase with no job yet takes its receipt’s job." onClose={() => { if (!going) onClose() }} className="send-jobs link-receipts">
    <ul>{pairs.map(({ charge: c, receipt: r }) => <li key={r.id}>
      <label><input type="checkbox" checked={!skip.has(r.id)} disabled={going} onChange={e => setSkip(all => { const next = new Set(all); if (e.target.checked) next.delete(r.id); else next.add(r.id); return next })} />
        <span><b>{c.vendor || 'No vendor name'}, {fmtMoney(c.amount)}</b> on {day(c.date)}<small>Receipt: {filedName(r)}, {day(r.receipt_date!)}, {placeName(r)}</small></span></label>
      <button type="button" className="index-secondary" aria-label={`View the receipt for ${c.vendor || 'this purchase'}, ${fmtMoney(c.amount)}`} onClick={() => void view(r)}>View</button></li>)}</ul>
    {error && <p className="fin-quiet" role="alert">{error}</p>}
    <div className="app-modal-actions"><button type="button" className="index-secondary" disabled={going} onClick={onClose}>Cancel</button>
      <button type="button" className="index-primary" disabled={!chosen.length || going} onClick={() => void link()}>{going ? 'Linking…' : chosen.length ? `Link ${count(chosen.length, 'receipt')}` : 'Link'}</button></div>
  </Modal>
}
