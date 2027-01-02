import { useState, type ReactNode } from 'react'
import { spendingParts, count } from '../lib/finances'
import { fmtMoney } from '../lib/format'
import { creditNote, jobSpending, type JobCostRow, type ReceiptKind } from '../lib/moneyParts'
import { filedUnder, type BookCategory } from '../lib/bookCategories'
import { categoryName } from '../lib/receiptList'
import { toDay } from '../lib/schedule'
import { supabase } from '../lib/supabase'
import CategorySelect from './CategorySelect'
import ConfirmDialog from './ConfirmDialog'
import { Ring } from './SpendingRing'
import UiIcon from './UiIcon'
import '../spending.css'
import '../job-costs.css'

export interface JobReceipt {
  id: string
  bid_id: string
  file_path: string
  amount: number | null
  category: ReceiptKind
  quickbooks_category?: string | null
  note: string | null
  receipt_date: string | null
  uploaded_by: string | null
  created_at: string
}
export interface JobHours { estimated: number; manual: number | null; logged: number | null }

const isReceipts = (from: JobCostRow['from']): from is ReceiptKind => from !== 'shop' && from !== 'install' && from !== 'overhead'

/** Every cost of a job in one list, estimated beside so far. Pressing a cost opens what it is made of: its receipts or its hours. */
export default function JobCosts({ bidId, rows, receipts, categories, hours, hoursOff, onHours, overheadNote, laborNote, estimated, total, userEmail, onChange, onError, children }: {
  bidId: string; rows: JobCostRow[]; receipts: JobReceipt[]; categories: BookCategory[]
  hours: { shop: JobHours; install: JobHours }; hoursOff: boolean; onHours: (which: 'shop' | 'install', value: number | null) => void
  overheadNote: string; laborNote: string | null
  estimated: number; /** Null until anything is recorded. */ total: number | null
  userEmail: string | null; onChange: () => void; onError: (message: string) => void; children?: ReactNode
}) {
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  const [category, setCategory] = useState('')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [removing, setRemoving] = useState<JobReceipt | null>(null)

  const spentRows = jobSpending(rows)
  const spent = spendingParts(spentRows)
  const shade = (name: string) => spent.parts.findIndex(p => p.name === name || p.inside?.some(x => x.name === name))
  const press = (name: string) => setOpen(open === name ? null : name)
  /** Starts from the category most used for that cost. */
  function add(kind: ReceiptKind) { setCategory(categories.find(c => c.job_cost === kind)?.name ?? ''); setAdding(true) }

  async function uploadFiles(files: File[]) {
    const ok = files.filter((f) => /^image\//.test(f.type) || f.type === 'application/pdf')
    if (ok.length === 0) return
    if (!category) { setAdding(true); return onError('Choose the category first, then add the file again.') }
    setUploading(true)
    let first = true
    for (const file of ok) {
      const path = `${bidId}/${Date.now()}_${file.name.replace(/[^\w.-]/g, '_')}`
      const { error: upErr } = await supabase!.storage.from('receipts').upload(path, file)
      if (upErr) {
        onError(upErr.message)
        continue
      }
      const { error } = await supabase!.from('receipts').insert({
        bid_id: bidId,
        file_path: path,
        // typed-in amount/note go with the first file; the rest get filled in on the list
        amount: first && amount !== '' ? Number(amount) : null,
        ...filedUnder(categories, category, false),
        note: first && note.trim() ? note.trim() : null,
        receipt_date: toDay(new Date()),
        uploaded_by: userEmail,
      })
      if (error) onError(error.message)
      first = false
    }
    setAmount('')
    setNote('')
    setAdding(false)
    setUploading(false)
    onChange()
  }

  async function patchReceipt(r: JobReceipt, fields: Partial<JobReceipt>) {
    const { error } = await supabase!.from('receipts').update(fields).eq('id', r.id)
    if (error) onError(error.message)
    onChange()
  }

  async function view(r: JobReceipt) {
    const { data, error } = await supabase!.storage.from('receipts').createSignedUrl(r.file_path, 300)
    if (error) onError(error.message)
    else if (data) window.open(data.signedUrl, '_blank')
  }

  async function remove(r: JobReceipt) {
    setRemoving(null)
    // the record first: a refused delete must not leave a receipt without its file
    const { error } = await supabase!.from('receipts').delete().eq('id', r.id).select('id').single()
    if (error) onError(`The receipt was not deleted. ${error.message}`)
    else await supabase!.storage.from('receipts').remove([r.file_path])
    onChange()
  }

  function about(row: JobCostRow): ReactNode {
    if (row.from === 'overhead') return null
    if (!isReceipts(row.from)) {
      const h = hours[row.from], worked = h.manual ?? h.logged
      return `${worked == null ? 'No hours yet' : `${Number(worked.toFixed(1))} hours`}, ${h.estimated.toFixed(1)} estimated`
    }
    const mine = receipts.filter(r => r.category === row.from), blank = mine.filter(r => r.amount == null).length
    if (!mine.length) return null
    return <>{count(mine.length, 'receipt')}{blank > 0 && <b>, {blank === mine.length && blank === 1 ? 'needs its amount' : `${blank} ${blank === 1 ? 'needs its' : 'need their'} amount`}</b>}</>
  }

  function inside(row: JobCostRow): ReactNode {
    if (row.from === 'overhead') return <p className="job-quiet">{overheadNote}</p>
    if (!isReceipts(row.from)) {
      const which = row.from
      return <><HoursField label={which === 'shop' ? 'Shop hours' : 'Install hours'} manual={hours[which].manual} logged={hours[which].logged} disabled={hoursOff} onSave={value => onHours(which, value)} />{laborNote && <p className="job-quiet">{laborNote}</p>}</>
    }
    const kind = row.from, mine = receipts.filter(r => r.category === kind)
    return <>{mine.length > 0 && <ul className="job-receipts">{mine.map(r => { const name = r.note || r.file_path.split('/').pop() || 'receipt'; return <li key={r.id}>
      <input className="input" aria-label={`What it is: ${name}`} defaultValue={r.note ?? ''} placeholder={r.file_path.split('/').pop()} onBlur={e => (e.target.value || null) !== r.note && void patchReceipt(r, { note: e.target.value || null })} />
      <input className="input" type="date" aria-label={`Date on the receipt: ${name}`} defaultValue={r.receipt_date ?? ''} onBlur={e => (e.target.value || null) !== r.receipt_date && void patchReceipt(r, { receipt_date: e.target.value || null })} />
      <input className="input" type="number" step="any" min="0" aria-label={`Amount: ${name}`} defaultValue={r.amount == null ? '' : Number(r.amount)} placeholder="Amount" onBlur={e => {
        const v = e.target.value === '' ? null : Number(e.target.value)
        if (v !== (r.amount == null ? null : Number(r.amount))) void patchReceipt(r, { amount: v })
      }} />
      <CategorySelect aria-label={`Category: ${name}`} categories={categories} value={r.quickbooks_category ?? ''} old={categoryName(r)} onPick={picked => void patchReceipt(r, filedUnder(categories, picked, false))} />
      <span><button type="button" className="records-quiet" aria-label={`View the file: ${name}`} onClick={() => void view(r)}>View</button>
        <button type="button" className="records-quiet" aria-label={`Delete: ${name}`} onClick={() => setRemoving(r)}>Delete</button></span></li> })}</ul>}
      <p className="job-quiet">{mine.length ? '' : `No receipts for ${row.name.toLowerCase()} yet. `}<button type="button" className="records-quiet" onClick={() => add(kind)}>Add {mine.length ? 'another' : 'one'}</button></p></>
  }

  return <section className={dragging ? 'job-card job-costs is-dropping' : 'job-card job-costs'} aria-labelledby="job-costs"
    onDragOver={e => { e.preventDefault(); setDragging(true) }} onDragLeave={e => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
    onDrop={e => { e.preventDefault(); setDragging(false); void uploadFiles([...e.dataTransfer.files]) }}>
    <header><h2 id="job-costs">{dragging ? 'Drop to add the receipt' : 'Costs'}</h2>
      <button type="button" className="index-secondary" aria-expanded={adding} onClick={() => setAdding(!adding)}>{adding ? 'Close' : 'Add receipt'}</button></header>
    {adding && <div className="job-add">
      <label>Category<CategorySelect categories={categories} value={category} onPick={setCategory} /></label>
      <label>Amount<input className="input" type="number" step="any" min="0" placeholder="0.00" value={amount} onChange={e => setAmount(e.target.value)} /></label>
      <label>What is it<input className="input" value={note} placeholder="McKillican sheet order" onChange={e => setNote(e.target.value)} /></label>
      <label className={`index-primary ${category ? '' : 'is-busy'}`}>{uploading ? 'Uploading…' : 'Choose file'}<input type="file" accept="image/*,application/pdf" multiple className="file-upload-input" disabled={uploading || !category}
        onChange={e => { if (e.target.files?.length) void uploadFiles([...e.target.files]); e.target.value = '' }} /></label>
      <p className="job-quiet">{category ? 'Choose a photo or PDF, or drop it anywhere on this card.' : 'Choose the category, then the file.'}</p>
    </div>}
    <div className={spent.total > 0 ? 'job-costs-body' : undefined}>
      {spent.total > 0 && <div><Ring parts={spent.parts} total={spent.total} label="spent so far" part={open == null ? undefined : spent.parts[shade(open)]} onPick={p => press(p.inside?.some(x => x.name === open) ? open! : p.inside?.[0].name ?? p.name)} />
        {creditNote(spentRows) && <p className="job-quiet">{creditNote(spentRows)}</p>}</div>}
      <table>
        <thead><tr><th scope="col">Cost</th><th scope="col">Estimated</th><th scope="col">So far</th><th scope="col">Difference</th></tr></thead>
        <tbody>{rows.map(row => { const on = open === row.name, at = shade(row.name), says = about(row); return [
          <tr key={row.name} className={on ? 'is-open' : undefined}>
            <th scope="row"><button type="button" aria-expanded={on} onClick={() => press(row.name)}><i style={at < 0 ? undefined : { background: `var(--shade-${at + 1})` }} /><span><span>{row.name}</span>{says && <small>{says}</small>}</span><UiIcon name={on ? 'up' : 'down'} /></button></th>
            <td data-label="Estimated">{fmtMoney(row.estimated)}</td><td data-label="So far">{row.actual == null ? <span className="job-none">None yet</span> : fmtMoney(row.actual)}</td>
            <td data-label="Difference">{row.actual != null && <Gap amount={row.actual - row.estimated} />}</td></tr>,
          on && <tr key={`${row.name}-in`} className="job-inside"><td colSpan={4}><div>{inside(row)}</div></td></tr>] })}</tbody>
        <tfoot><tr><th scope="row">Total</th><td data-label="Estimated">{fmtMoney(estimated)}</td><td data-label="So far">{total == null ? 'None yet' : fmtMoney(total)}</td><td data-label="Difference">{total != null && <Gap amount={total - estimated} />}</td></tr></tfoot>
      </table>
    </div>
    {children}
    {removing && <ConfirmDialog title="Delete receipt" message={`Delete this receipt${removing.amount != null ? ` (${fmtMoney(Number(removing.amount))})` : ''}? The file goes too.`}
      onConfirm={() => void remove(removing)} onCancel={() => setRemoving(null)} />}
  </section>
}

/** A difference in words, so it doesn't lean on color or a minus sign. */
function Gap({ amount }: { amount: number }) {
  if (Math.abs(amount) < .005) return <>Even</>
  return <span className={amount > 0 ? 'text-red-600' : 'text-gain'}>{fmtMoney(Math.abs(amount))} {amount > 0 ? 'over' : 'under'}</span>
}

function HoursField({ label, manual, logged, disabled, onSave }: {
  label: string; manual: number | null; logged: number | null; disabled: boolean; onSave: (value: number | null) => void
}) {
  const actual = manual ?? logged
  const [confirmReset, setConfirmReset] = useState(false)
  // Keep unsaved input intact when a new total arrives in the background.
  const [draft, setDraft] = useState<string | null>(null)

  return <div className="job-hours">
    <label>
    {label}
    <input type="number" step="any" min="0" value={draft ?? actual ?? ''} disabled={disabled && draft == null} placeholder="Not recorded"
      onChange={event => setDraft(event.target.value)}
      onBlur={event => {
        if (draft == null || !event.currentTarget.reportValidity()) return
        setDraft(null)
        if (draft === '') {
          if (manual != null) setConfirmReset(true)
        } else if (Number(draft) !== actual) onSave(Number(draft))
      }}
      onKeyDown={event => event.key === 'Enter' && event.currentTarget.blur()}
      className="input" />
    </label>
    {manual == null ? <p className="job-quiet">{logged == null ? 'No team time yet. Type a total, or it fills in as time is entered.' : 'Added up from team time. Type here to use your own total.'}</p> : <>
      <p className="job-quiet">You entered this total. {logged == null ? 'Team time has no hours yet.' : `Team time has ${Number(logged.toFixed(1))} hours.`}</p>
      <button type="button" disabled={disabled} className="records-quiet" onClick={() => setConfirmReset(true)}>Use team time</button>
    </>}
    {confirmReset && <ConfirmDialog title={`Use team time for ${label.toLowerCase()}?`}
      message={`Your total of ${manual} hours is replaced by ${logged == null ? 'nothing until team time is entered' : `the ${logged} hours in team time`}, and it keeps itself up to date from then on.`}
      confirmLabel="Use team time" onCancel={() => setConfirmReset(false)}
      onConfirm={() => { setConfirmReset(false); onSave(null) }} />}
  </div>
}
