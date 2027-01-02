import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useAuth } from '../lib/auth'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/loadResults'
import { loadInventory, saveStock, type StockInput, type StockItem } from '../lib/shopInventory'
import { STOCK_UNITS, needsWeeklyCheck } from '../lib/inventoryMath'
import { loadMaterialRequests, saveMaterialRequest, type MaterialRequest, type RequestInput } from '../lib/materialRequests'
import { daysAgo, stockNeed } from '../lib/orderList'
import { sentenceCase } from '../lib/libraryPrices'
import { toDay } from '../lib/schedule'
import { useAutosave } from '../lib/useAutosave'
import { ListEmpty, ListGroup, ListSearch, ListViews } from './ListBits'
import Loading from './Loading'
import LoadError from './LoadError'
import Modal from './Modal'
import RequestForm, { type OrderJob } from './RequestForm'
import UiIcon from './UiIcon'
import '../material-orders.css'
import { priceFree } from '../lib/priceFree'
import Found from './Found'

type View = 'all' | 'low' | 'check'
const amount = (value: number) => Number(value).toLocaleString(undefined, { maximumFractionDigits: 3 })
const NO_IDS: ReadonlySet<string> = new Set()

export default function ShopInventory() {
  const { session, canSchedule } = useAuth()
  const userId = session!.user.id
  const today = toDay(new Date())
  const [rows, setRows] = useState<StockItem[] | null>(null)
  const [orders, setOrders] = useState<MaterialRequest[]>([])
  const [jobs, setJobs] = useState<OrderJob[]>([])
  const [people, setPeople] = useState<Record<string, string>>({})
  const [preview, setPreview] = useState({ stock: false, orders: false })
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [view, setView] = useState<View>('all')
  const [editing, setEditing] = useState<StockItem | 'new' | null>(null)
  const [requesting, setRequesting] = useState<RequestInput | null>(null)
  // Counting an item takes it off "Due for count". Keep it in place until the
  // tab changes, so the list doesn't move while someone walks the shop with it.
  const [kept, setKept] = useState(NO_IDS)
  const keep = (id: string) => setKept(current => new Set(current).add(id))

  const [firstLow, setFirstLow] = useState(NO_IDS)

  const load = useCallback(async () => {
    setError('')
    try {
      const [inventory, requests, profiles, jobResult] = await Promise.all([
        loadInventory(userId), loadMaterialRequests(userId),
        supabase!.from('profiles').select('id,first_name,last_name,email'),
        supabase!.from(priceFree('bids')).select('id,name,job_number,status,completed_at').order('job_number', { ascending: false }),
      ])
      if (profiles.error) throw new Error(profiles.error.message)
      if (jobResult.error) throw new Error(jobResult.error.message)
      setFirstLow(new Set(inventory.rows.filter(row => stockNeed(row, []).short > 0).map(row => row.id)))
      setRows(inventory.rows); setOrders(requests.rows); setJobs(jobResult.data)
      setPreview({ stock: inventory.preview, orders: requests.preview })
      setPeople(Object.fromEntries(profiles.data.map(p => [p.id, [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email])))
    } catch (e) { setError(errorMessage(e)) }
  }, [userId])
  useEffect(() => { void load() }, [load])
  if (error) return <LoadError subject="shop inventory" error={error} retry={() => void load()} />
  if (!rows) return <Loading label="Loading shop inventory" />

  const low = rows.filter(row => stockNeed(row, []).short > 0)
  const due = rows.filter(row => needsWeeklyCheck(row.checked_at))
  const inView = view === 'all' ? rows : view === 'low' ? rows.filter(row => low.includes(row) || kept.has(row.id)) : rows.filter(row => due.includes(row) || kept.has(row.id))
  const shown = inView.filter(row => `${row.title} ${row.notes}`.toLowerCase().includes(search.trim().toLowerCase())).sort((a, b) => a.title.localeCompare(b.title))
  // Judged when the page opened, so an item that was just counted doesn't jump to the other card.
  const groups = [{ title: 'Running low', rows: shown.filter(row => firstLow.has(row.id)) }, { title: 'Enough on the shelf', rows: shown.filter(row => !firstLow.has(row.id)) }].filter(group => group.rows.length)
  const put = (row: StockItem) => { keep(row.id); setRows(current => current!.map(old => old.id === row.id ? row : old)) }
  const add = canSchedule && <button type="button" className={rows.length ? 'index-secondary' : 'index-primary'} onClick={() => setEditing('new')}>Add stock item</button>

  return <div className="material-orders">
    <div className="records-head">
      <p className="records-intro">
        <strong>{low.length ? `${low.length} running low` : rows.length ? 'Nothing running low' : 'No stock yet'}</strong>
        {rows.length > 0 && <span>{due.length ? `${due.length} due for a count` : 'Every count is under a week old'}</span>}
      </p>
      {rows.length > 0 && add && <div>{add}</div>}
    </div>
    {preview.stock && <p className="records-alert" role="status">Local preview. Counts are saved only in this browser.</p>}
    <p className="sr-only" role="status">{notice}</p>
    <section className="records open-list" aria-label="Shop inventory">
      {!rows.length ? <ListEmpty title="Start with what you run out of" action={add || undefined}>
        {canSchedule ? 'Add the supplies the shop always keeps, such as screws, glue and hinges, with the least you want on the shelf. Count them once a week and this page says what to order.' : 'Supplies the shop keeps on the shelf will be listed here.'}
      </ListEmpty> : <>
        <ListViews label="Which stock to show" view={view} onChange={next => { setKept(NO_IDS); setView(next) }}
          views={[{ key: 'all', label: 'All stock', count: rows.length }, { key: 'low', label: 'Running low', count: low.length }, { key: 'check', label: 'Due for count', count: due.length }]} />
        <div className="records-tools">
          <ListSearch label="Search stock" placeholder="Item or shelf" value={search} onChange={setSearch} />
          {search && <button type="button" className="index-secondary" onClick={() => setSearch('')}>Clear</button>}
        </div>
        {!shown.length ? <ListEmpty title={search ? 'No stock matches' : view === 'low' ? 'Nothing is running low' : 'Every count is up to date'}>
          {search ? 'Check the spelling, or look under All stock.' : view === 'low' ? 'Everything is at or above the least you want on the shelf.' : 'Items come back here a week after their last count.'}
        </ListEmpty> : <table>
          <thead><tr><th scope="col">Item</th><th scope="col">On the shelf</th><th scope="col">Keep at least</th><th scope="col">To order</th><th scope="col">Last counted</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
          {groups.map(group => <ListGroup key={group.title ?? ''} columns={6} title={group.title} note={group.rows.length}>{group.rows.map(row => {
            const need = stockNeed(row, orders)
            const countDue = needsWeeklyCheck(row.checked_at)
            return <tr key={row.id}>
              <td className="is-name"><strong><Found query={search}>{row.title}</Found></strong>{row.notes && <small className="records-note"><Found query={search}>{row.notes}</Found></small>}</td>
              <td data-label="On the shelf">{canSchedule ? <StockCount row={row} due={countDue} save={async on_hand => {
                const { title, unit, minimum, notes } = row
                put(await saveStock(userId, { title, unit, minimum, notes, on_hand }, preview.stock, row))
                setNotice(`${row.title} counted.`)
              }} /> : `${amount(row.on_hand)} ${row.unit}`}</td>
              <td data-label="Keep at least">{amount(row.minimum)} {row.unit}</td>
              <td data-label="To order">{need.toOrder > 0 ? <span className="stock-need">{amount(need.toOrder)} {row.unit}</span> : <span className="is-muted">{need.short ? 'Already requested' : 'Enough'}</span>}
                {need.coming > 0 && <small>{amount(need.coming)} {row.unit}{(need.toOrder > 0 || !need.short) && ' already requested'}</small>}</td>
              <td data-label="Last counted"><span className={countDue ? 'is-due' : undefined}>{sentenceCase(daysAgo(row.checked_at, today))}</span><small>{(row.checked_by && people[row.checked_by]) ?? 'Former team member'}</small></td>
              <td className="is-action"><div className="records-buttons">
                {need.toOrder > 0 && <button type="button" className="index-secondary" aria-label={`Request ${row.title}`} onClick={() => setRequesting({ title: row.title, quantity: need.toOrder, unit: row.unit, notes: row.notes, bid_id: null })}>Request</button>}
                {canSchedule && <button type="button" className="records-pen" title="Edit item" aria-label={`Edit ${row.title}`} onClick={() => setEditing(row)}><UiIcon name="pen" /></button>}
              </div></td>
            </tr>
          })}</ListGroup>)}
        </table>}
        <details className="records-more"><summary>How this works</summary>
          <p>Type a new number when you count the shelf and it saves by itself. If nothing changed, press “Still right”. Every item asks for a count again after 7 days.</p>
          <p>“To order” is how far the shelf is below the least you want, minus what is already requested for the shop. A delivery doesn’t change the count until someone counts it.</p>
        </details>
      </>}
    </section>
    {requesting && <RequestForm initial={requesting} jobs={jobs} onClose={() => setRequesting(null)} onSave={async input => {
      const saved = await saveMaterialRequest(userId, input, preview.orders)
      setOrders(current => [saved, ...current])
      setNotice(`${saved.title} requested.`)
      setRequesting(null)
    }} />}
    {editing && <StockForm key={editing === 'new' ? 'new' : editing.id} existing={editing === 'new' ? undefined : editing} onClose={() => setEditing(null)} onSave={async input => {
      const existing = editing === 'new' ? undefined : editing
      const row = await saveStock(userId, input, preview.stock, existing)
      if (existing) put(row); else setRows(current => [...current!, row])
      setNotice(existing ? 'Stock item saved.' : 'Stock item added.'); setEditing(null)
    }} />}
  </div>
}

/** The count itself, typed right in the list. Saving any number also marks the item as counted today. */
function StockCount({ row, due, save }: { row: StockItem; due: boolean; save: (onHand: number) => Promise<void> }) {
  const [typed, setTyped] = useState<string | null>(null)
  const { saver, status, invalid } = useAutosave(`stock:${row.id}`, {
    label: `Count of ${row.title}`,
    delay: null,
    check: (_, value) => value === '' || !Number.isFinite(Number(value)) || Number(value) < 0 || Number(value) > 1_000_000 ? 'Enter 0 or more.' : null,
    write: async fields => { await save(Number(fields.on_hand)); setTyped(null) },
    onDiscard: () => setTyped(null),
  })
  const saved = String(Number(row.on_hand))
  return <>
    <span className="stock-count">
      <input type="number" min="0" max="1000000" step="any" inputMode="decimal" aria-label={`${row.title} on the shelf, in ${row.unit}`} aria-invalid={!!invalid.on_hand}
        value={typed ?? saved}
        onChange={event => { setTyped(event.target.value); saver.edit({ on_hand: event.target.value }) }}
        onBlur={() => saver.leave()} onKeyDown={event => { if (event.key === 'Enter') void saver.flush() }} />
      {row.unit}
      {due && typed === null && <button type="button" className="records-quiet" disabled={status === 'saving'} aria-label={`${row.title} is still ${saved} ${row.unit}`} onClick={() => { saver.edit({ on_hand: saved }); void saver.flush() }}>Still right</button>}
    </span>
    {invalid.on_hand && <small className="detail-field-error" role="alert">{invalid.on_hand}</small>}
  </>
}

function StockForm({ existing, onClose, onSave }: { existing?: StockItem; onClose: () => void; onSave: (input: StockInput) => Promise<void> }) {
  const [title, setTitle] = useState(existing?.title ?? '')
  const [unit, setUnit] = useState<StockInput['unit']>(existing?.unit ?? 'each')
  const [onHand, setOnHand] = useState(String(existing?.on_hand ?? 0))
  const [minimum, setMinimum] = useState(String(existing?.minimum ?? 0))
  const [notes, setNotes] = useState(existing?.notes ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!title.trim() || ![onHand, minimum].every(value => value.trim() && Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 1000000)) { setError('Enter an item name and quantities between 0 and 1,000,000.'); return }
    setSaving(true); setError('')
    try { await onSave({ title: title.trim(), unit, on_hand: Number(onHand), minimum: Number(minimum), notes: notes.trim() }) }
    catch (e) { setError(errorMessage(e)); setSaving(false) }
  }
  return <Modal title={existing ? 'Edit stock item' : 'Add stock item'} onClose={() => { if (!saving) onClose() }} className="material-order-modal">
    <form className="material-order-form" onSubmit={event => void submit(event)}><fieldset disabled={saving}>
      <label>Material or item<input className="input" data-modal-autofocus required maxLength={200} value={title} onChange={e => setTitle(e.target.value)} /></label>
      <label>Unit<select className="input" value={unit} onChange={e => setUnit(e.target.value as StockInput['unit'])}>{STOCK_UNITS.map(value => <option key={value} value={value}>{value}</option>)}</select></label>
      <div className="material-order-form-pair"><label>On the shelf now<input className="input" type="number" min="0" max="1000000" step="0.001" required value={onHand} onChange={e => setOnHand(e.target.value)} /></label><label>Keep at least<input className="input" type="number" min="0" max="1000000" step="0.001" required value={minimum} onChange={e => setMinimum(e.target.value)} /></label></div>
      <label>Details (optional)<textarea className="input" rows={3} maxLength={4000} placeholder="Size, storage location, supplier, or product link" value={notes} onChange={e => setNotes(e.target.value)} /></label>
      <p className="stock-count-hint">Saving marks this item as counted today.</p>
    </fieldset>{error && <p role="alert" className="material-orders-error">{error}</p>}<div className="app-modal-actions"><button type="button" className="index-secondary" disabled={saving} onClick={onClose}>Cancel</button><button type="submit" className="index-primary" disabled={saving}>{saving ? 'Saving…' : existing ? 'Save item' : 'Add stock item'}</button></div></form>
  </Modal>
}
