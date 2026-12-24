import { useState, type FormEvent } from 'react'
import Modal from './Modal'
import { sheetRequest, type orderCoverage } from '../lib/orderCoverage'
import type { RequestInput } from '../lib/materialRequests'
import { errorMessage } from '../lib/loadResults'
import '../sheet-requests.css'

type Line = ReturnType<typeof orderCoverage>[number]

export default function SheetRequests({ job, rows, onClose, onSave }: {
  job: { id: string; name: string; job_number: string }
  rows: Line[]
  onClose: () => void
  onSave: (inputs: RequestInput[]) => Promise<void>
}) {
  const [quantities, setQuantities] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const selected = rows.filter(row => quantities[row.key] !== undefined)
  function pick(lines: Line[], checked: boolean) {
    setQuantities(prev => {
      const next = { ...prev }
      for (const row of lines) {
        if (checked) next[row.key] ??= row.review ? '' : String(row.remaining)
        else delete next[row.key]
      }
      return next
    })
  }
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (busy || !selected.length) return
    setBusy(true)
    setError('')
    try {
      await onSave(selected.map(row => sheetRequest(job.id, row, Number(quantities[row.key]))))
    } catch (e) {
      setError(errorMessage(e))
      setBusy(false)
    }
  }
  return <Modal title="Request materials" className="sheet-requests print:hidden" onClose={() => { if (!busy) onClose() }}>
    <form onSubmit={submit}>
      <fieldset disabled={busy}>
        <strong><span className="code-text">{job.job_number}</span> · {job.name}</strong>
        <p className="mt-2 mb-4 text-sm">Select items to send to Material orders. Quantities account for existing job requests. Adjust for usable shop stock manually. Nothing goes to suppliers.</p>
        {[...new Set(rows.map(row => row.supplier))].map(supplier => {
          const group = rows.filter(row => row.supplier === supplier)
          const eligible = group.filter(row => row.remaining && !row.review)
          const all = eligible.length > 0 && eligible.every(row => quantities[row.key] !== undefined)
          return <section key={supplier} className="mb-4">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-1">
              <strong>{supplier}</strong>
              {!!eligible.length && <button type="button" className="index-secondary" onClick={() => pick(eligible, !all)}>{all ? 'Clear supplier' : 'Select remaining'}</button>}
            </div>
            {group.map(row => {
              const checked = quantities[row.key] !== undefined
              return <div key={row.key} className="sheet-request-item">
                <label>
                  <input type="checkbox" checked={checked} disabled={!row.remaining} onChange={e => pick([row], e.target.checked)} />
                  <span>{row.name}<small>Buy {row.buyQty} {row.unit}{row.detail && ' · ' + row.detail}</small>{row.review && checked && <small>Verify prior purchases and enter only the additional quantity.</small>}</span>
                </label>
                {checked ? <input aria-label={'Request quantity for ' + row.name} className="input" type="number" placeholder={row.review ? 'Qty' : undefined} required min="0.001" max={Math.min(1000000, row.remaining)} step="any"
                  value={quantities[row.key]} onChange={e => setQuantities({ ...quantities, [row.key]: e.target.value })} />
                  : <span className="text-xs">{row.remaining ? row.remaining + ' left' : 'Covered'}</span>}
              </div>
            })}
          </section>
        })}
      </fieldset>
      <footer>
        {error && <p role="alert" className="mb-2 text-sm">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className="index-secondary" disabled={busy} onClick={onClose}>Cancel</button>
          <button type="submit" className="index-primary" disabled={busy || !selected.length}>{busy ? 'Saving…' : 'Add requests (' + selected.length + ')'}</button>
        </div>
      </footer>
    </form>
  </Modal>
}
