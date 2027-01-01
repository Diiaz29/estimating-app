import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { usePhone } from '../lib/phone'
import { supabase } from '../lib/supabase'
import { errorMessage } from '../lib/loadResults'
import { orderNote } from '../lib/orderCoverage'
import { daysAgo, daysLate, groupOrders, localDay, sortOrders } from '../lib/orderList'
import { shortDay, toDay } from '../lib/schedule'
import { loadMaterialRequests, receiveMaterialRequest, saveMaterialRequest, ORDER_STATUSES, type MaterialRequest, type OrderStatus } from '../lib/materialRequests'
import { useAutosave } from '../lib/useAutosave'
import { ListEmpty, ListGroup, ListSearch, ListViews } from '../components/ListBits'
import Loading from '../components/Loading'
import LoadError from '../components/LoadError'
import RequestForm, { jobLabel, type OrderJob } from '../components/RequestForm'
import ShopInventory from '../components/ShopInventory'
import UiIcon from '../components/UiIcon'
import '../shop-phone.css'
import { priceFree } from '../lib/priceFree'
import Found from '../components/Found'

type Person = { id: string; first_name: string | null; last_name: string | null; email: string }
type View = OrderStatus | 'all'
/** The shop follows what arrives, so its phone names the tabs for that. */
const SHOP_TABS: Partial<Record<View, string>> = { ordered: 'On the way', delivered: 'Received', requested: 'Asked for' }
const isView = (value: string | null): value is View => value === 'all' || (!!value && value in ORDER_STATUSES)

/** Undo goes back one step: an order received by mistake is still on its way. */
const stepBack = (now: OrderStatus, first: OrderStatus): OrderStatus => now === 'delivered' && first === 'requested' ? 'ordered' : first

export default function MaterialOrders() {
  const [params] = useSearchParams()
  // The tabs between orders and inventory are part of the Purchasing menu.
  return params.get('section') === 'inventory' ? <ShopInventory /> : <Orders />
}

function Orders() {
  const { session, canSchedule, canReceive } = useAuth()
  const receiveOnly = canReceive && !canSchedule // the shop
  const phone = usePhone()
  const shopPhone = phone && receiveOnly
  const userId = session!.user.id
  const today = toDay(new Date())
  const [rows, setRows] = useState<MaterialRequest[] | null>(null)
  const [jobs, setJobs] = useState<OrderJob[]>([])
  const [people, setPeople] = useState<Person[]>([])
  const [preview, setPreview] = useState(false)
  const [error, setError] = useState('')
  const [moveError, setMoveError] = useState('')
  const [notice, setNotice] = useState('')
  const [search, setSearch] = useState('')
  const [params, setParams] = useSearchParams()
  const [editing, setEditing] = useState<MaterialRequest | 'new' | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  // What each row was when the tab opened. A row that moves on stays put, in its
  // new state, so someone can work down the list and undo a wrong tap.
  const [before, setBefore] = useState<ReadonlyMap<string, MaterialRequest>>(new Map())

  // Links from Today and the order sheet name a job, whatever state its orders are in.
  const jobFilter = params.get('job') ?? ''
  const wanted = params.get('status')
  const view: View = isView(wanted) ? wanted : jobFilter && !shopPhone ? 'all' : receiveOnly ? 'ordered' : 'requested'
  function change(fields: { status?: string; job?: string }) {
    setBefore(new Map())
    setNotice('')
    setParams(current => {
      const next = new URLSearchParams(current)
      for (const [key, value] of Object.entries(fields)) { if (value) next.set(key, value); else next.delete(key) }
      return next
    }, { replace: true })
  }

  const load = useCallback(async () => {
    setError('')
    try {
      const [orders, jobResult, peopleResult] = await Promise.all([
        loadMaterialRequests(userId),
        supabase!.from(priceFree('bids')).select('id,name,job_number,status,completed_at').order('job_number', { ascending: false }),
        supabase!.from('profiles').select('id,first_name,last_name,email'),
      ])
      if (jobResult.error) throw new Error(jobResult.error.message)
      if (peopleResult.error) throw new Error(peopleResult.error.message)
      setRows(orders.rows); setPreview(orders.preview); setJobs(jobResult.data); setPeople(peopleResult.data)
    } catch (e) { setError(errorMessage(e)) }
  }, [userId])
  useEffect(() => { void load() }, [load])

  const jobMap = useMemo(() => new Map(jobs.map(job => [job.id, job])), [jobs])
  const names = useMemo(() => new Map(people.map(p => [p.id, [p.first_name, p.last_name].filter(Boolean).join(' ') || p.email])), [people])
  if (error) return <LoadError subject="material orders" error={error} retry={() => void load()} />
  if (!rows) return <Loading label="Loading material orders" />

  const personName = (id: string | null) => (id && names.get(id)) || 'Former team member'
  const destination = (row: MaterialRequest) => {
    const job = row.bid_id ? jobMap.get(row.bid_id) : undefined
    return job ? jobLabel(job) : row.bid_id ? 'Job unavailable' : 'Shop'
  }
  const mine = canSchedule ? rows : rows.filter(row => row.requested_by === userId || (receiveOnly && (row.status === 'ordered' || row.status === 'delivered')))
  const matching = mine.filter(row => (!jobFilter || (row.bid_id ?? 'shop') === jobFilter)
    && `${row.title} ${orderNote(row.notes)} ${destination(row)} ${personName(row.requested_by)}`.toLowerCase().includes(search.trim().toLowerCase()))
  const place = (row: MaterialRequest) => before.get(row.id) ?? row
  const shown = sortOrders(matching.map(place).filter(row => view === 'all' || row.status === view), view).map(row => rows.find(r => r.id === row.id)!)
  const count = (status: OrderStatus) => matching.filter(row => row.status === status).length
  const waiting = mine.filter(row => row.status === 'requested').length
  const coming = (shopPhone ? matching : mine).filter(row => row.status === 'ordered')
  const late = coming.filter(row => daysLate(row, today) > 0).length
  const filterJobs = jobs.filter(job => job.id === jobFilter || mine.some(row => row.bid_id === job.id))
  const filtered = !!search.trim() || !!jobFilter

  function put(row: MaterialRequest) { setRows(current => current!.map(old => old.id === row.id ? row : old)) }
  async function move(row: MaterialRequest, status: OrderStatus, undo = false) {
    if (busy) return
    setBusy(row.id); setMoveError('')
    try {
      const { bid_id, title, quantity, unit, notes } = row
      const saved = receiveOnly && !preview ? await receiveMaterialRequest(row, status === 'delivered')
        : await saveMaterialRequest(userId, { bid_id, title, quantity, unit, notes, status, expected_on: status === 'requested' ? null : row.expected_on }, preview, row)
      setBefore(current => {
        const next = new Map(current)
        if (undo && next.get(row.id)?.status === status) next.delete(row.id); else if (!next.has(row.id)) next.set(row.id, row)
        return next
      })
      put(saved)
      setNotice(`${row.title}: ${ORDER_STATUSES[status].toLowerCase()}.`)
    } catch (e) { setMoveError(`${row.title} didn’t change. ${errorMessage(e)}`) }
    finally { setBusy(null) }
  }

  const views = shopPhone ? (Object.keys(SHOP_TABS) as View[]).map(key => ({ key, label: SHOP_TABS[key]!, count: count(key as OrderStatus) })) : [
    ...(Object.entries(ORDER_STATUSES) as [OrderStatus, string][]).map(([key, label]) => ({ key: key as View, label, count: count(key) }))
      .filter(tab => tab.key !== 'cancelled' || tab.count > 0 || view === 'cancelled'),
    { key: 'all' as View, label: 'All', count: matching.length },
  ]

  return <div className={shopPhone ? 'material-orders shop-orders' : 'material-orders'}>
    <div className="records-head">
      <p className="records-intro">
        {receiveOnly ? <strong>{coming.length ? `${coming.length} on the way` : 'Nothing on the way'}</strong> : <>
          <strong>{waiting ? `${waiting} to order` : 'Nothing to order'}</strong>
          <span>{coming.length} on the way</span>
        </>}
        {late > 0 && <span className="is-late">{late} late</span>}
      </p>
      <div><button type="button" className="index-primary" onClick={() => setEditing('new')}>Request materials</button></div>
    </div>
    {preview && <p className="records-alert" role="status">Local preview. Requests are saved only in this browser.</p>}
    {moveError && <p className="records-alert material-orders-error" role="alert">{moveError} <button type="button" className="records-quiet" onClick={() => { setMoveError(''); void load() }}>Reload the list</button></p>}
    <p className="sr-only" role="status">{notice}</p>
    <section className="records open-list material-order-list" aria-label="Material orders">
      <ListViews label="Which orders to show" views={views} view={view} onChange={status => change({ status })} />
      <div className="records-tools">
        {(!shopPhone || !!search || mine.length > 8) && <ListSearch label="Search orders" placeholder="Item, job or person" value={search} onChange={setSearch} />}
        {(!phone || jobFilter) && <select aria-label="Job or shop" value={jobFilter} onChange={e => change({ job: e.target.value, status: view })}>
          <option value="">Every job and the shop</option><option value="shop">Shop</option>
          {filterJobs.map(job => <option key={job.id} value={job.id}>{jobLabel(job)}</option>)}
        </select>}
        {filtered && <button type="button" className="index-secondary" onClick={() => { setSearch(''); change({ job: undefined, status: view }) }}>Clear</button>}
      </div>
      {!shown.length ? <ListEmpty title={filtered ? 'No orders match' : view === 'requested' ? 'Nothing to order' : view === 'ordered' ? 'Nothing on the way' : 'Nothing here yet'}
        action={filtered ? undefined : <button type="button" className="index-secondary" onClick={() => setEditing('new')}>Request materials</button>}>
        {filtered ? 'Check the spelling, or look under another tab above.' : canSchedule ? 'Requests from the team show up here as they come in.' : receiveOnly && view === 'ordered' ? 'Orders show up here once they’re placed. Mark them received when they arrive.' : 'Ask for something a job or the shop needs, and follow it here.'}
      </ListEmpty> : <table>
        <thead><tr>
          <th scope="col">Item</th><th scope="col" className="is-number">Quantity</th><th scope="col">Job</th><th scope="col" className="is-extra">Requested by</th><th scope="col">Status</th>
          {canReceive && <th scope="col"><span className="sr-only">Actions</span></th>}
        </tr></thead>
        {groupOrders(shown).map(group => <ListGroup key={group.title} columns={canReceive ? 6 : 5} title={group.title} note={group.rows.length}>{group.rows.map(row => {
          const job = row.bid_id ? jobMap.get(row.bid_id) : undefined
          const moved = before.get(row.id)
          return <tr key={row.id}>
            <td className="is-name"><strong><Found query={search}>{row.title}</Found></strong>{orderNote(row.notes).trim() && <small className={canReceive ? 'records-note' : undefined}><Found query={search}>{orderNote(row.notes).trim()}</Found></small>}</td>
            <td className="is-number is-end">{Number(row.quantity).toLocaleString()} {row.unit}</td>
            <td>{job ? <Link to={`/bids/${job.id}`}><Found query={search}>{job.name}</Found><small className="code-text"><Found query={search}>{job.job_number}</Found></small></Link> : destination(row)}</td>
            <td className="is-muted is-extra">{personName(row.requested_by)}</td>
            <td><OrderState row={row} today={today} edit={canSchedule ? async expected_on => {
              const { bid_id, title, quantity, unit, notes, status } = row
              put(await saveMaterialRequest(userId, { bid_id, title, quantity, unit, notes, status, expected_on }, preview, row))
            } : undefined} /></td>
            {canReceive && <td className="is-action"><div className="records-buttons">
              {moved && moved.status !== row.status && <button type="button" className="records-quiet" disabled={!!busy} aria-label={`Undo the change to ${row.title}`} onClick={() => void move(row, stepBack(row.status, moved.status), true)}>Undo</button>}
              {canSchedule && row.status === 'requested' && (!moved || moved.status === 'requested') && <button type="button" className="index-secondary" disabled={!!busy} aria-label={`Mark ordered: ${row.title}`} onClick={() => void move(row, 'ordered')}>{busy === row.id ? 'Saving…' : 'Mark ordered'}</button>}
              {/* It takes the place of "Mark ordered", so the second half of a double click doesn't count. */}
              {row.status === 'ordered' && <button type="button" className="index-secondary" disabled={!!busy} aria-label={`Received: ${row.title}`} onClick={event => { if (event.detail < 2) void move(row, 'delivered') }}>{busy === row.id ? 'Saving…' : 'Received'}</button>}
              {canSchedule && <button type="button" className="records-pen" title="Edit order" aria-label={`Edit ${row.title}`} onClick={() => setEditing(row)}><UiIcon name="pen" /></button>}
            </div></td>}
          </tr>
        })}</ListGroup>)}
      </table>}
    </section>
    {editing && <RequestForm key={editing === 'new' ? 'new' : editing.id} existing={editing === 'new' ? undefined : editing} job={jobFilter} jobs={jobs} onClose={() => setEditing(null)} onSave={async input => {
      const existing = editing === 'new' ? undefined : editing
      const saved = await saveMaterialRequest(userId, input, preview, existing)
      if (existing) {
        if (saved.status !== existing.status) setBefore(current => current.has(saved.id) ? current : new Map(current).set(saved.id, existing))
        put(saved)
      } else {
        setRows(current => [saved, ...current!])
        setSearch('')
        change({ job: jobFilter === (saved.bid_id ?? 'shop') ? jobFilter : undefined, status: 'requested' })
      }
      setNotice(existing ? `${saved.title} updated.` : `${saved.title} added.`)
      setEditing(null)
    }} />}
  </div>
}

/** Where an order stands, in words. Someone who runs the orders can set the arrival right here. */
function OrderState({ row, today, edit }: { row: MaterialRequest; today: string; edit?: (day: string | null) => Promise<void> }) {
  if (row.status === 'cancelled') return <span className="is-muted">Cancelled</span>
  if (row.status === 'delivered') return <>Delivered{row.delivered_at && <small>{shortDay(localDay(row.delivered_at), today)}</small>}</>
  if (row.status === 'requested') return <span className="is-muted">To order<small>Asked {daysAgo(row.created_at, today)}</small></span>
  const late = daysLate(row, today)
  return <div className="order-arrival">
    {edit ? <ArrivalDate row={row} save={edit} /> : row.expected_on ? <span>Arrives {shortDay(row.expected_on, today)}</span> : <span className="is-muted">No arrival date yet</span>}
    {late > 0 ? <small className="is-late">{late === 1 ? '1 day late' : `${late} days late`}</small> : row.ordered_at && <small>Ordered {shortDay(localDay(row.ordered_at), today)}</small>}
  </div>
}

function ArrivalDate({ row, save }: { row: MaterialRequest; save: (day: string | null) => Promise<void> }) {
  const [day, setDay] = useState(row.expected_on ?? '')
  const { saver, invalid } = useAutosave(`order-arrival:${row.id}`, {
    label: `Arrival of ${row.title}`,
    delay: 800,
    // A half-typed year is still a date to the browser.
    check: (_, value) => value && !/^20\d\d-/.test(String(value)) ? 'Enter a full date.' : null,
    write: async fields => { await save((fields.expected_on as string) || null) },
    onDiscard: () => setDay(row.expected_on ?? ''),
  })
  return <label>Arrives <input type="date" value={day} aria-label={`Arrival date for ${row.title}`} aria-invalid={!!invalid.expected_on}
    onChange={event => { setDay(event.target.value); saver.edit({ expected_on: event.target.value }) }} onBlur={() => saver.leave()} /></label>
}
