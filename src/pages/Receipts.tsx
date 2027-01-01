import '../receipts.css'
import Modal from '../components/Modal'
import { ListEmpty, ListSearch, ListViews } from '../components/ListBits'
import ReceiptDetails from '../components/ReceiptDetails'
import ReceiptList from '../components/ReceiptList'
import { CATEGORIES, CATEGORY_LABEL, inReceiptView, matchesReceipt, newestFirst, parseMoney, receiptName, sumReceipts, type Receipt, type ReceiptGrouping, type ReceiptView } from '../lib/receiptList'
import CardCharges, { type ChargePerson } from '../components/CardCharges'
import { loadOpenCharges, type CardCharge } from '../lib/cardCharges'
import { profileName } from '../lib/profileName'
import LoadError from '../components/LoadError'
import SaveFeedback from '../components/SaveFeedback'
import { useReceiptQuickBooks } from '../lib/useReceiptQuickBooks'
import { useSaveQueue, useUnsavedWarning } from '../lib/useSaveQueue'
import { toDay } from '../lib/schedule'
import { receiptInList } from '../lib/jobReporting'
import { checkedWrite } from '../lib/saveQueue'
import { requireLoaded, errorMessage } from '../lib/loadResults'
import TakePhotoButton from '../components/TakePhotoButton'
import UiIcon from '../components/UiIcon'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import JSZip from 'jszip'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { usePhone } from '../lib/phone'
import { LOGO_URL } from '../lib/branding'
import { canTakePhoto } from '../lib/nativeApp'
import type { Bid } from '../lib/types'
import { fmtMoney } from '../lib/format'
import ConfirmDialog from '../components/ConfirmDialog'

const fmtDay = (iso: string) =>
  new Date(`${iso}T12:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' })
const isoDaysAgo = (days: number) => {
  const day = new Date()
  day.setDate(day.getDate() - days)
  return toDay(day)
}
// local time (not UTC) so late evenings don't roll into next month
const localYm = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const thisMonth = () => localYm(new Date())
const monthLabel = (ym: string) => new Date(`${ym}-15T12:00`).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })
const shiftMonth = (ym: string, by: number) => {
  const d = new Date(`${ym}-15T12:00`)
  d.setMonth(d.getMonth() + by)
  return localYm(d)
}

interface PaymentMethod {
  id: string
  name: string
  sort_order: number
  active: boolean
  owner_id: string | null
}

interface OverheadCategory {
  id: string
  name: string
  sort_order: number
}
/** A receipt file that's uploaded and read but not saved yet */
interface Pending {
  key: string
  path: string
  name: string
  previewUrl: string
  isPdf: boolean
  read: { state: 'reading' | 'read' | 'failed'; detail?: string }
  found?: { date: string | null; total: number | null; merchant: string | null; cardId: string | null }
  applied: boolean // pushed into the form yet?
  charge?: CardCharge // the card charge this receipt answers
}
/** Phone photos run 4–8 MB; shrink big images to ≤2000px JPEG before upload so
 *  they store small and the reader (5 MB image cap) can take them. Anything that
 *  can't be decoded (HEIC on non-Safari, etc.) goes up untouched. */
async function shrinkImage(file: File): Promise<File> {
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || file.size < 1_200_000) return file
  try {
    const bmp = await createImageBitmap(file)
    const max = 2000
    const scale = Math.min(1, max / Math.max(bmp.width, bmp.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(bmp.width * scale)
    canvas.height = Math.round(bmp.height * scale)
    canvas.getContext('2d')!.drawImage(bmp, 0, 0, canvas.width, canvas.height)
    bmp.close()
    const blob = await new Promise<Blob | null>((res) => canvas.toBlob(res, 'image/jpeg', 0.85))
    if (!blob || blob.size >= file.size) return file
    return new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' })
  } catch {
    return file
  }
}
/** Company-wide receipt inbox: upload against any job; every receipt lands on
 *  that job's Actuals tab (same table). */
export default function Receipts() {
  const { session, isOffice, isAdmin, canSchedule } = useAuth()
  const phone = usePhone()
  // anyone signed in can file a receipt (installers buy things too);
  // office/admin see everyone's and reconcile by card
  const reconciles = isOffice || isAdmin
  const quickBooks = useReceiptQuickBooks(session?.user.id, reconciles)
  const saves = useSaveQueue()
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [savingReceipt, setSavingReceipt] = useState(false)
  const [jobs, setJobs] = useState<Bid[]>([])
  const [receipts, setReceipts] = useState<Receipt[]>([])
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<Receipt | null>(null)
  const [openId, setOpenId] = useState<string | null>(null)
  const [addingCharge, setAddingCharge] = useState(false)
  const [ohCats, setOhCats] = useState<OverheadCategory[]>([])
  const [managingCats, setManagingCats] = useState(false)
  const [methods, setMethods] = useState<PaymentMethod[]>([])
  const [view, setView] = useState<ReceiptView>('all')
  const [grouping, setGrouping] = useState<ReceiptGrouping>('date')
  const [query, setQuery] = useState('')
  const [filterMethod, setFilterMethod] = useState('') // '' = any
  const [filterJob, setFilterJob] = useState('') // '' = any | 'overhead' | bid id
  // the lists show one month at a time so they stay short; 'all' opens everything
  const [month, setMonth] = useState<string>(thisMonth)

  // printable expense report (office/admin)
  const [reportOpen, setReportOpen] = useState(false)
  const [repFrom, setRepFrom] = useState(() => isoDaysAgo(29))
  const [repTo, setRepTo] = useState(() => toDay(new Date()))
  const [repPeople, setRepPeople] = useState<string[]>([]) // uploaded_by emails; empty = all
  const [repJobs, setRepJobs] = useState<string[]>([]) // bid ids or 'overhead'; empty = all
  const [repPicker, setRepPicker] = useState<'people' | 'jobs' | null>(null)
  const [company, setCompany] = useState<Record<string, string>>({})
  const [logoOk, setLogoOk] = useState(true)

  // card charges the office entered that still need a receipt
  const [charges, setCharges] = useState<CardCharge[]>([])
  const [chargesPreview, setChargesPreview] = useState(false)
  const [chargesError, setChargesError] = useState<string | null>(null)
  const [people, setPeople] = useState<ChargePerson[]>([])
  const intake = useRef<HTMLDivElement>(null)

  // upload form
  const [jobId, setJobId] = useState('')
  const jobGuessed = useRef(false)
  const [isOverhead, setIsOverhead] = useState(false)
  const [overheadCat, setOverheadCat] = useState('')
  const [methodId, setMethodId] = useState('')
  const [personId, setPersonId] = useState('') // who the receipt is for (office/admin choose)
  const [category, setCategory] = useState<Receipt['category']>('materials')
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  const [date, setDate] = useState(() => toDay(new Date()))
  // did the uploader change the date by hand? if not, the date read off the receipt wins
  const [dateTouched, setDateTouched] = useState(false)
  const [uploading, setUploading] = useState(false)
  const [dragging, setDragging] = useState(false)
  // files waiting to be reviewed: uploaded to storage, read by Claude, but no
  // receipt row until the uploader checks the numbers and hits Save
  const [pending, setPending] = useState<Pending[]>([])
  const current = pending[0]
  useUnsavedWarning(pending.length > 0 || uploading || savingReceipt)

  async function loadCharges() {
    try {
      const { charges: open, preview } = await loadOpenCharges()
      setCharges(open)
      setChargesPreview(preview)
      setChargesError(null)
    } catch (e) { setChargesError(errorMessage(e)) }
  }

  async function load() {
    setLoadError(null)
    void loadCharges()
    try {
      const [jobRes, recRes, catRes, pmRes] = await Promise.all([
        supabase!.from('bids').select('*').eq('status', 'won').order('job_number'),
        supabase!.from('receipts').select('*').order('receipt_date', { ascending: false }).order('created_at', { ascending: false }),
        supabase!.from('overhead_categories').select('*').order('sort_order').order('name'),
        supabase!.from('payment_methods').select('*').order('sort_order').order('name'),
      ])
      requireLoaded({ jobs: jobRes, receipts: recRes, categories: catRes, cards: pmRes })
      const rows = jobRes.data as Bid[]
      setJobs(rows)
      // only a first guess: a receipt for a card charge leaves the job open until someone picks it
      if (!jobGuessed.current) setJobId(rows.find((j) => !j.completed_at)?.id || rows[0]?.id || '')
      jobGuessed.current = true
      setReceipts((recRes.data ?? []) as Receipt[])
      const cats = (catRes.data ?? []) as OverheadCategory[]
      setOhCats(cats)
      setOverheadCat((cur) => (cur && cats.some((c) => c.name === cur) ? cur : cats[0]?.name ?? ''))
      setMethods((pmRes.data ?? []) as PaymentMethod[])
      const { data: co } = await supabase!.from('text_settings').select('key, value').eq('group_name', 'Company')
      if (co) setCompany(Object.fromEntries((co as { key: string; value: string }[]).map((t) => [t.key, t.value])))
    } catch (e) { setLoadError(errorMessage(e)) } finally { setLoading(false) }
  }

  const catNames = ohCats.map((c) => c.name)
  const activeMethods = methods.filter((m) => m.active)
  const methodName = (id: string | null) => methods.find((m) => m.id === id)?.name ?? null

  // the uploader's own cards drive the picker: none → flagged; one → silent
  // default; several → pick. Office/admin always get the full list.
  const myId = session?.user.id ?? ''
  const myCards = activeMethods.filter((m) => m.owner_id === myId)
  // An admin's receipt is their own unless they say otherwise. The office mostly
  // files for other people, so it has to choose.
  const defaultPerson = isOffice ? '' : myId
  const person = personId || defaultPerson
  function pickCard(id: string) {
    setMethodId(id)
    const owner = methods.find((m) => m.id === id)?.owner_id
    if (owner) setPersonId(owner)
  }
  const pickerCards = reconciles ? activeMethods : myCards
  const showPicker = pickerCards.length > 1 || (reconciles && pickerCards.length > 0)
  const noCard = !reconciles && myCards.length === 0

  useEffect(() => {
    if (!methodId && myCards.length === 1) setMethodId(myCards[0].id)
    if (methodId && !pickerCards.some((m) => m.id === methodId) && !reconciles) setMethodId(myCards[0]?.id ?? '')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [methods, myId])

  useEffect(() => {
    void load()
  }, [])
  useEffect(() => {
    if (!reconciles) return
    void supabase!.from('profiles').select('id,email,first_name,last_name,role').then(({ data, error }) => {
      if (error) setChargesError(error.message)
      else setPeople((data as ChargePerson[]).sort((a, b) => profileName(a).localeCompare(profileName(b))))
    })
  }, [reconciles])

  // Step 1: drop/choose files → upload to storage and read them. Nothing is
  // filed yet; each file waits in `pending` until the uploader hits Save.
  async function stageFiles(files: File[], charge?: CardCharge) {
    // phone cameras sometimes hand over a file with no type at all — go by the name then
    const looksLikeReceipt = (f: File) =>
      /^image\//.test(f.type) || f.type === 'application/pdf' || (!f.type && /\.(jpe?g|png|heic|heif|webp|pdf)$/i.test(f.name))
    const ok = files.filter(looksLikeReceipt)
    if (ok.length === 0) {
      setError(`That file type isn't supported (${files.map((f) => f.type || f.name).join(', ')}) — use a photo or PDF.`)
      return
    }
    setUploading(true)
    try {
      for (const raw of ok) {
        const file = await shrinkImage(raw)
        const folder = isOverhead ? 'overhead' : jobId || 'unsorted'
        const ext = file.name.includes('.') ? '' : file.type === 'application/pdf' ? '.pdf' : '.jpg'
        const path = `${folder}/${Date.now()}_${file.name.replace(/[^\w.\-]/g, '_')}${ext}`
        const { error: upErr } = await supabase!.storage.from('receipts').upload(path, file, {
          contentType: file.type || (ext === '.pdf' ? 'application/pdf' : 'image/jpeg'),
        })
        if (upErr) {
          setError(`Upload failed: ${upErr.message}`)
          continue
        }
        const key = `${Date.now()}_${Math.random()}`
        setPending((p) => [
          ...p,
          { key, path, name: raw.name || 'photo', previewUrl: URL.createObjectURL(file), isPdf: file.type === 'application/pdf', read: { state: 'reading' }, applied: false, charge },
        ])
        void readPending(key, path)
      }
    } catch (e) {
      setError(`Upload failed: ${e instanceof Error ? e.message : String(e)}`)
    } finally {
      setUploading(false)
    }
  }

  // Ask the read-receipt function for date / total / store / card.
  async function readPending(key: string, path: string) {
    const { data, error } = await supabase!.functions.invoke('read-receipt', { body: { path } })
    const res = data as { ok: boolean; reason?: string; date: string | null; total: number | null; merchant: string | null; card_last4: string | null } | null
    const update = (patch: Partial<Pending>) => setPending((p) => p.map((x) => (x.key === key ? { ...x, ...patch } : x)))
    if (error || !res?.ok) {
      update({ read: { state: 'failed', detail: res?.reason ?? error?.message ?? 'no answer' } })
      return
    }
    if (res.date == null && res.total == null) {
      update({ read: { state: 'failed', detail: "couldn't make out a date or total" } })
      return
    }
    // a card named with those four digits ("Amex 1234") gets picked automatically
    const hits = res.card_last4 ? activeMethods.filter((m) => m.name.includes(res.card_last4!)) : []
    const cardId = hits.length === 1 ? hits[0].id : null
    const bits: string[] = []
    if (res.date) bits.push(res.date.slice(5).replace('-', '/'))
    if (res.total != null) bits.push(fmtMoney(res.total))
    if (res.merchant) bits.push(res.merchant)
    if (res.card_last4) bits.push(cardId ? hits[0].name : `card …${res.card_last4}`)
    update({
      read: { state: 'read', detail: bits.join(' · ') },
      found: { date: res.date, total: res.total, merchant: res.merchant, cardId },
    })
  }

  // A receipt for a card charge starts from what the office entered; only the
  // job (and a category, if nobody knew it) is left to pick, so it is never filed under the wrong one by default.
  useEffect(() => {
    const charge = current?.charge
    if (!charge) return
    setIsOverhead(!!charge.overhead_category)
    if (charge.overhead_category) setOverheadCat(charge.overhead_category)
    else setCategory(charge.category ?? 'materials')
    setJobId('')
    setAmount(Number(charge.amount).toFixed(2))
    setNote([charge.merchant, charge.note].filter(Boolean).join(', '))
    setDate(charge.charged_on)
    setDateTouched(false)
    setMethodId(charge.payment_method_id ?? (myCards.length === 1 ? myCards[0].id : ''))
    setPersonId(charge.assigned_to ?? '')
    intake.current?.scrollIntoView({ block: 'start' })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.key])

  // When the file at the front of the queue has been read, drop what it found
  // into the form — but never over something the uploader already typed.
  useEffect(() => {
    if (!current || current.applied || current.read.state === 'reading') return
    const f = current.found
    if (f) {
      if (f.date && !dateTouched) setDate(f.date)
      const fill = !current.charge
      if (fill && f.total != null && amount === '') setAmount(f.total.toFixed(2))
      if (fill && f.merchant && note.trim() === '') setNote(f.merchant)
      if (fill && f.cardId && !methodId) pickCard(f.cardId)
    }
    setPending((p) => p.map((x) => (x.key === current.key ? { ...x, applied: true } : x)))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.key, current?.read.state])

  function resetForm() {
    setAmount('')
    setNote('')
    setMethodId(myCards.length === 1 ? myCards[0].id : '')
    setPersonId('')
  }

  function dropCurrent() {
    if (!current) return
    URL.revokeObjectURL(current.previewUrl)
    setPending((p) => p.slice(1))
    if (current.charge) setIsOverhead(false) // the next receipt is not overhead just because this charge was
    resetForm()
  }

  // Step 2: the uploader checked the numbers → file the receipt for real.
  async function saveCurrent() {
    if (!current || savingReceipt || saves.pending || (!isOverhead && !jobId) || !person) return
    const parsedAmount = parseMoney(amount)
    if (parsedAmount != null && !Number.isFinite(parsedAmount)) { setError('Enter a valid receipt amount.'); return }
    setSavingReceipt(true)
    setError(null)
    try {
      const { error } = await supabase!.from('receipts').insert({
        bid_id: isOverhead ? null : jobId,
        is_overhead: isOverhead,
        overhead_category: isOverhead ? overheadCat : null,
        payment_method_id: methodId || null,
        // no card on file for this person → office needs to sort out which card
        needs_card_review: !methodId && noCard,
        file_path: current.path,
        amount: (() => { const v = parseMoney(amount); return v == null || Number.isNaN(v) ? null : v })(),
        category: isOverhead ? 'other' : category,
        note: note.trim() || null,
        receipt_date: date || null,
        uploaded_by: session?.user.email ?? null,
        purchased_by: person,
        ...(current.charge && { charge_id: current.charge.id }),
      })
      if (error) return setError(current.charge && error.code === '23505' ? 'Someone already added a receipt for this charge. Discard this one, or check the list below.' : error.message)
      // jump to the month it landed in so the new row is on screen
      if (date && month !== 'all') setMonth(date.slice(0, 7))
      dropCurrent()
      void load()
    } catch (e) { setError(errorMessage(e)) } finally { setSavingReceipt(false) }
  }

  async function discardCurrent() {
    if (!current) return
    await supabase!.storage.from('receipts').remove([current.path])
    dropCurrent()
  }

  async function patch(r: Receipt, fields: Partial<Receipt>) {
    setReceipts((prev) => prev.map((x) => (x.id === r.id ? { ...x, ...fields } : x)))
    saves.queue.enqueue(`Receipt ${receiptName(r)}`, () => checkedWrite(supabase!.from('receipts').update(fields).eq('id', r.id).select('id').single()))
  }

  async function settleCharge(charge: CardCharge, r: Receipt) {
    // the charge also tells which card it went on
    const card = !r.payment_method_id && charge.payment_method_id ? { payment_method_id: charge.payment_method_id, needs_card_review: false } : {}
    await checkedWrite(supabase!.from('receipts').update({ charge_id: charge.id, ...card }).eq('id', r.id).select('id').single())
    await load()
  }

  async function viewFile(r: Receipt) {
    const { data, error } = await supabase!.storage.from('receipts').createSignedUrl(r.file_path, 300)
    if (error) setError(error.message)
    else if (data) window.open(data.signedUrl, '_blank')
  }

  // a clean filename for QBO: date_job_what.ext
  function niceName(r: Receipt) {
    const ext = r.file_path.split('.').pop() ?? 'jpg'
    const date = r.receipt_date ?? r.created_at.slice(0, 10)
    const where = r.is_overhead ? 'overhead' : jobById.get(r.bid_id ?? '')?.job_number ?? 'job'
    const what = (r.note ?? 'receipt').replace(/[^\w\-]+/g, '_').slice(0, 40)
    return `${date}_${where}_${what}.${ext}`
  }

  async function download(r: Receipt) {
    const { data, error } = await supabase!.storage.from('receipts').download(r.file_path)
    if (error || !data) return setError(error?.message ?? 'Download failed')
    triggerDownload(data, niceName(r))
  }

  const [zipping, setZipping] = useState(false)
  async function downloadZip(rows: Receipt[], label: string) {
    if (rows.length === 0) return
    setZipping(true)
    try {
      const zip = new JSZip()
      for (const r of rows) {
        const { data } = await supabase!.storage.from('receipts').download(r.file_path)
        if (data) zip.file(niceName(r), data)
      }
      const blob = await zip.generateAsync({ type: 'blob' })
      triggerDownload(blob, `receipts_${label}.zip`)
    } finally {
      setZipping(false)
    }
  }

  function triggerDownload(blob: Blob, filename: string) {
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = filename
    document.body.appendChild(a)
    a.click()
    a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }

  async function remove(r: Receipt) {
    setRemoving(null)
    try {
      // the record first: a refused delete must not leave a receipt without its file
      await checkedWrite(supabase!.from('receipts').delete().eq('id', r.id).select('id').single())
      await supabase!.storage.from('receipts').remove([r.file_path])
    } catch (e) { setError(`The receipt was not deleted. ${errorMessage(e)}`) }
    void load()
  }

  const jobById = useMemo(() => new Map(jobs.map((j) => [j.id, j])), [jobs])

  // office/admin see everything; everyone else only what they filed.
  // Sorted here (not just by the query) so a row moves as soon as its date is edited.
  const inMonth = useMemo(() => {
    const mine = reconciles ? receipts : receipts.filter((r) => (r.purchased_by ? r.purchased_by === myId : r.uploaded_by === session?.user.email))
    return mine
      .filter((r) => receiptInList(r, jobById, true, '') && (month === 'all' || (r.receipt_date ?? r.created_at).slice(0, 7) === month))
      .sort(newestFirst)
  }, [receipts, month, reconciles, myId, session?.user.email, jobById])
  const holderOf = (r: Receipt) => r.purchased_by ?? people.find((p) => p.email === r.uploaded_by)?.id ?? ''
  const personName = (r: Receipt) => { const found = reconciles && people.find((p) => p.id === holderOf(r)); return found ? profileName(found) : null }
  const matching = inMonth.filter((r) => {
    if (filterMethod && r.payment_method_id !== filterMethod) return false
    if (filterJob && (filterJob === 'overhead' ? !r.is_overhead : r.bid_id !== filterJob)) return false
    const job = jobById.get(r.bid_id ?? '')
    return matchesReceipt(r, query, [r.is_overhead ? 'Overhead' : job?.name, job?.job_number, methodName(r.payment_method_id), personName(r)])
  })
  const marksReady = !quickBooks.loading && !quickBooks.error
  const countIn = (v: ReceiptView) => matching.filter((r) => inReceiptView(r, v, quickBooks.marks)).length
  // what is missing gets its own tab only while something is missing
  const views = !reconciles ? [] : [
    { key: 'all' as const, label: 'All', count: matching.length },
    ...(marksReady ? [{ key: 'unchecked' as const, label: 'Not in QuickBooks', count: countIn('unchecked') }] : []),
    ...(['card', 'amount'] as const).map((key) => ({ key, label: key === 'card' ? 'No card' : 'No amount', count: countIn(key) })).filter((v) => v.count > 0 || v.key === view),
  ]
  const shownView = views.some((v) => v.key === view) ? view : 'all'
  const visible = matching.filter((r) => inReceiptView(r, shownView, quickBooks.marks))
  const filtered = !!(filterMethod || filterJob || query)
  const clearFilters = () => { setFilterMethod(''); setFilterJob(''); setQuery('') }
  const opened = receipts.find((r) => r.id === openId)
  // sent in by someone with no card on file, in a month that may not be on screen
  const flagged = reconciles ? receipts.filter((r) => r.needs_card_review).length : 0

  // ---- report: date range + people + jobs (overhead is a pseudo-job) ----
  const personOf = (r: Receipt) => people.find((p) => p.id === r.purchased_by)?.email ?? r.uploaded_by ?? 'unknown'
  const repPeopleAll = [...new Set(receipts.map(personOf))].sort()
  const repJobsAll = [
    ...(receipts.some((r) => r.is_overhead) ? ['overhead'] : []),
    ...[...new Set(receipts.filter((r) => r.bid_id).map((r) => r.bid_id!))].filter((id) => jobById.has(id)),
  ]
  const repJobLabel = (id: string) => {
    if (id === 'overhead') return 'Overhead / office / shop'
    const j = jobById.get(id)
    return j ? `${j.job_number} ${j.name}` : '—'
  }
  const report = useMemo(() => {
    return receipts
      .filter((r) => {
        const d = r.receipt_date ?? r.created_at.slice(0, 10)
        if (d < repFrom || d > repTo) return false
        if (repPeople.length > 0 && !repPeople.includes(personOf(r))) return false
        const key = r.is_overhead ? 'overhead' : r.bid_id ?? ''
        if (repJobs.length > 0 && !repJobs.includes(key)) return false
        if (!r.is_overhead && !(r.bid_id && jobById.has(r.bid_id))) return false
        return true
      })
      .sort((a, b) => (a.receipt_date ?? '').localeCompare(b.receipt_date ?? ''))
  }, [receipts, repFrom, repTo, repPeople, repJobs, jobById, people]) // eslint-disable-line react-hooks/exhaustive-deps
  // grouped job → rows, overhead last
  const reportGroups = useMemo(() => {
    const m = new Map<string, Receipt[]>()
    for (const r of report) {
      const key = r.is_overhead ? 'overhead' : r.bid_id!
      if (!m.has(key)) m.set(key, [])
      m.get(key)!.push(r)
    }
    return [...m.entries()].sort((a, b) => {
      if (a[0] === 'overhead') return 1
      if (b[0] === 'overhead') return -1
      return (jobById.get(a[0])?.job_number ?? '').localeCompare(jobById.get(b[0])?.job_number ?? '')
    })
  }, [report, jobById])
  const reportTotal = report.reduce((s, r) => s + Number(r.amount ?? 0), 0)
  const repRangeLabel = `${fmtDay(repFrom)} — ${fmtDay(repTo)}`

  const quickBooksCheckbox = (r: Receipt) => {
    const saving = quickBooks.pending.has(r.id)
    return (
      <label className="receipt-check" title={saving ? 'Saving…' : 'Entered in QuickBooks. Only you see your checkmarks.'}>
        <input type="checkbox" aria-label={`Recorded in QuickBooks: ${receiptName(r)}`}
          checked={quickBooks.marks.has(r.id)} disabled={!marksReady || saving}
          onChange={event => void quickBooks.toggle(r.id, event.target.checked)} />
      </label>
    )
  }

  // the job name may belong to a finished job, or the receipt to no job at all
  const placeOf = (r: Receipt) => r.is_overhead ? 'overhead' : jobById.get(r.bid_id ?? '')?.name ?? 'another job'
  const cardCharges = <CardCharges charges={charges} error={chargesError} retry={() => void loadCharges()} preview={chargesPreview}
    receipts={receipts} cards={methods} people={people} overheadCategories={catNames} placeOf={placeOf} canAdd={reconciles} adding={addingCharge} onAdding={setAddingCharge} canUpload={canSchedule || isOffice} uploading={uploading}
    onFile={(charge, file) => void stageFiles([file], charge)} onUse={settleCharge} />
  // the total printed on the receipt, when it is not what the card was charged
  const chargeDiffers = current?.charge && current.found?.total != null && Math.round(current.found.total * 100) !== Math.round(Number(current.charge.amount) * 100)

  if (loadError) return <LoadError error={loadError} retry={() => void load()} subject="receipts" />
  if (loading) return <p role="status">Loading receipts…</p>

  const fileInput = <input
    type="file"
    accept="image/*,application/pdf"
    multiple
    className="file-upload-input"
    disabled={uploading || savingReceipt}
    onChange={(e) => {
      if (e.target.files?.length) void stageFiles([...e.target.files])
      e.target.value = ''
    }}
  />
  const addButtons = <>
    <TakePhotoButton onPhoto={file => void stageFiles([file])} onError={setError} disabled={uploading || savingReceipt} className="index-primary" />
    <label className={`${canTakePhoto ? 'index-secondary' : 'index-primary'} ${uploading ? 'is-busy' : ''}`}>{uploading ? 'Uploading…' : canTakePhoto ? 'Choose a file' : 'Add receipt'}{fileInput}</label>
  </>
  const monthTitle = month === 'all' ? 'All months' : monthLabel(month)

  return (
    <div
      className={`zaid-page zaid-receipts print:max-w-none ${dragging ? 'is-dropping' : ''}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDragging(true)
      }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false) }}
      onDrop={(e) => {
        if (!e.dataTransfer.types.includes('Files')) return
        e.preventDefault()
        setDragging(false)
        void stageFiles([...e.dataTransfer.files])
      }}
    >
      {dragging && <p className="receipts-drop print:hidden" aria-hidden="true">Drop the photo or PDF to add it</p>}
      {error && (
        <p className="receipts-error print:hidden" role="alert">
          <span>{error}</span>
          <button type="button" className="records-quiet" onClick={() => setError(null)}>Dismiss</button>
        </p>
      )}

      {phone ? <div className="receipts-add">
        {!current && addButtons}
        {!current && reconciles && !addingCharge && !charges.length && <button type="button" className="index-secondary" onClick={() => setAddingCharge(true)}>Add a charge</button>}
      </div> : <div className="records-head receipts-head print:hidden">
        {reportOpen ? <h2>Expense report</h2> : <div className="receipts-month">
          <button type="button" className="records-pen" aria-label="Previous month" onClick={() => setMonth((m) => shiftMonth(m === 'all' ? thisMonth() : m, -1))}><UiIcon name="left" /></button>
          <h2 aria-live="polite">{monthTitle}</h2>
          <button type="button" className="records-pen" aria-label="Next month" onClick={() => setMonth((m) => shiftMonth(m === 'all' ? thisMonth() : m, 1))}><UiIcon name="right" /></button>
          {month !== thisMonth() && <button type="button" className="records-quiet" onClick={() => setMonth(thisMonth())}>This month</button>}
          {month !== 'all' && <button type="button" className="records-quiet" onClick={() => setMonth('all')}>All months</button>}
        </div>}
        <div>
          {reconciles && <button type="button" className="index-secondary" onClick={() => setReportOpen((v) => !v)}>{reportOpen ? 'Back to receipts' : 'Expense report'}</button>}
          {reconciles && !reportOpen && !addingCharge && !charges.length && <button type="button" className="index-secondary" onClick={() => setAddingCharge(true)}>Add a charge</button>}
          {!reportOpen && !current && addButtons}
        </div>
      </div>}

      {/* The receipt being added: its picture, what was read off it, and the fields to check */}
      {current && (
      <section ref={intake} className="construction-receipt-intake print:hidden" aria-labelledby="receipt-check">
        <a className="receipt-picture" href={current.previewUrl} target="_blank" rel="noreferrer" title="Open full size">
          {current.isPdf ? <span>PDF<small>Open</small></span> : <img src={current.previewUrl} alt="The receipt" />}
        </a>
        <div className="receipt-checking">
        <h2 id="receipt-check">Check and save</h2>
        <div className="receipt-read">
          {current.read.state === 'reading' && <p role="status">Reading the receipt…</p>}
          {current.read.state === 'read' && <p>Read: {current.read.detail}</p>}
          {current.read.state === 'failed' && <p title={current.read.detail}>Couldn't read this one. Fill in the fields by hand.</p>}
          {current.charge && <p>For the {current.charge.merchant} charge of {fmtMoney(Number(current.charge.amount))}. {current.charge.overhead_category ? 'Check it, then save.' : 'Pick the job, then save.'}</p>}
          {chargeDiffers && <p className="receipt-hint">This receipt says {fmtMoney(current.found!.total!)}, not {fmtMoney(Number(current.charge!.amount))}. Check that it is the right one.</p>}
          {noCard && <p>No card is on file for you. Save it anyway, and the office will sort out which card it went on.</p>}
          {pending.length > 1 && <p>{pending.length - 1} more waiting after this one</p>}
        </div>
        <fieldset disabled={savingReceipt} className="receipt-fields">
          <legend className="sr-only">Receipt details</legend>
          {isOverhead ? (
            <div className="is-wide">
              <label>Overhead category
                <select value={overheadCat} onChange={(e) => setOverheadCat(e.target.value)} className="input">
                  {(overheadCat && !catNames.includes(overheadCat) ? [...catNames, overheadCat] : catNames).map((c) => (
                    <option key={c} value={c}>{c}</option>
                  ))}
                </select>
              </label>
              {!phone && <button type="button" className="records-quiet" onClick={() => setManagingCats(true)}>Edit categories</button>}
            </div>
          ) : jobs.length === 0 ? (
            <p className="is-wide">No won jobs yet. Check the box below to file this as overhead.</p>
          ) : (
            <>
              <label className="is-wide">Job
                <select value={jobId} onChange={(e) => setJobId(e.target.value)} className="input">
                  {!jobId && <option value="">Choose the job</option>}
                  {jobs.filter((j) => !j.completed_at).map((j) => (
                    <option key={j.id} value={j.id}>
                      {j.job_number} — {j.name}
                    </option>
                  ))}
                  {jobs.some((j) => j.completed_at) && (
                    <optgroup label="Completed jobs">
                      {jobs.filter((j) => j.completed_at).map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.job_number} — {j.name}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
              </label>
              <label>Category
                <select value={category} onChange={(e) => setCategory(e.target.value as Receipt['category'])} className="input">
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          <label>Amount
            <input
              type="text"
              inputMode="decimal"
              value={amount}
              onChange={(e) => setAmount(e.target.value)}
              onBlur={() => {
                const v = parseMoney(amount)
                if (v != null && !Number.isNaN(v)) setAmount(v.toFixed(2))
              }}
              placeholder="0.00"
              className="input"
            />
          </label>
          <label>Date
            <input
              type="date"
              value={date}
              onChange={(e) => {
                setDate(e.target.value)
                setDateTouched(true)
              }}
              className="input"
            />
          </label>
          <label>What it is
            <input value={note} onChange={(e) => setNote(e.target.value)} className="input" />
          </label>
          {showPicker && (
            <label>Paid with
              <select value={methodId} onChange={(e) => pickCard(e.target.value)} className="input">
                <option value="">Not set</option>
                {pickerCards.map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
              </select>
            </label>
          )}
          {reconciles && (
            <label>Who it is for
              <select value={person} onChange={(e) => setPersonId(e.target.value)} className="input">
                {!person && <option value="">Choose a person</option>}
                {people.map((p) => (
                  <option key={p.id} value={p.id}>{profileName(p)}</option>
                ))}
              </select>
            </label>
          )}
          <label className="receipt-overhead">
            <input type="checkbox" checked={isOverhead} onChange={(e) => setIsOverhead(e.target.checked)} />
            Overhead, not for a job
          </label>
        </fieldset>
        <div className="receipt-save">
          <button type="button" className="index-primary" onClick={() => void saveCurrent()}
            disabled={savingReceipt || saves.pending > 0 || current.read.state === 'reading' || (!isOverhead && !jobId) || !person}>
            {savingReceipt ? 'Saving…' : current.read.state === 'reading' ? 'Reading…' : 'Save receipt'}
          </button>
          <button type="button" className="index-secondary" disabled={savingReceipt} onClick={() => void discardCurrent()}>Discard</button>
          <TakePhotoButton onPhoto={file => void stageFiles([file])} onError={setError} disabled={uploading || savingReceipt} className="index-secondary" />
          <label className={`index-secondary ${uploading ? 'is-busy' : ''}`}>{uploading ? 'Uploading…' : 'Add another'}{fileInput}</label>
        </div>
        </div>
      </section>
      )}

      {!reportOpen && cardCharges}
      {phone && <PhoneReceipts receipts={receipts} jobs={jobs} />}

      {!phone && !reportOpen && <>
        {(saves.error || flagged > 0 || quickBooks.error || quickBooks.preview) && <div className="print:hidden">
          {saves.error && !opened && <SaveFeedback state={saves} retry={saves.queue.retry} explanation="" />}
          {flagged > 0 && !(month === 'all' && shownView === 'card') && <p className="records-alert">{flagged} {flagged === 1 ? 'receipt' : 'receipts'} came from someone with no card on file. <button type="button" className="records-quiet" onClick={() => { clearFilters(); setMonth('all'); setView('card') }}>{flagged === 1 ? 'Choose its card' : 'Choose their cards'}</button></p>}
          {quickBooks.preview && <p className="records-alert">Preview: checkmarks save in this browser only until published. They will not carry over to the live app.</p>}
          {quickBooks.error && <p className="records-alert" role="alert">{quickBooks.error} <button type="button" className="records-quiet" onClick={quickBooks.reload}>Retry</button></p>}
        </div>}
        <section className="records open-list print:hidden" aria-label="Receipts">
          {views.length > 1 && <ListViews label="Which receipts" views={views} view={shownView} onChange={setView} />}
          <div className="records-tools">
            <ListSearch label="Find a receipt" placeholder="Find a receipt" value={query} onChange={setQuery} />
            <select aria-label="Job" value={filterJob} onChange={(e) => setFilterJob(e.target.value)}>
              <option value="">All jobs</option>
              <option value="overhead">Overhead only</option>
              {jobs.filter((j) => !j.completed_at).map((j) => <option key={j.id} value={j.id}>{j.job_number} {j.name}</option>)}
              {jobs.some((j) => j.completed_at) && <optgroup label="Completed jobs">
                {jobs.filter((j) => j.completed_at).map((j) => <option key={j.id} value={j.id}>{j.job_number} {j.name}</option>)}
              </optgroup>}
            </select>
            {reconciles && methods.length > 0 && <select aria-label="Paid with" value={filterMethod} onChange={(e) => setFilterMethod(e.target.value)}>
              <option value="">All cards</option>
              {methods.map((m) => <option key={m.id} value={m.id}>{m.name}{m.active ? '' : ' (retired)'}</option>)}
            </select>}
            <select aria-label="Order" value={grouping} onChange={(e) => setGrouping(e.target.value as ReceiptGrouping)}>
              <option value="date">Newest first</option>
              <option value="job">Group by job</option>
              {reconciles && <option value="card">Group by card</option>}
            </select>
            <p>{visible.length} {visible.length === 1 ? 'receipt' : 'receipts'}, <strong>{fmtMoney(sumReceipts(visible))}</strong></p>
          </div>
          {visible.length ? <ReceiptList rows={visible} by={grouping} span={month === 'all' ? 'month' : 'week'} jobs={jobById} cards={methods.map((m) => m.id)} cardName={methodName} personName={personName}
            checkbox={reconciles ? quickBooksCheckbox : undefined} onOpen={(r) => setOpenId(r.id)} onView={(r) => void viewFile(r)} />
            : <ListEmpty title={filtered || inMonth.length ? 'Nothing here' : month === 'all' ? 'No receipts yet' : `No receipts in ${monthTitle}`}
              action={filtered ? <button type="button" className="index-secondary" onClick={clearFilters}>Clear search and filters</button> : undefined}>
              {filtered ? 'No receipt matches what you picked.' : inMonth.length ? 'Every receipt here is taken care of.' : 'Add a photo or PDF, or drop one anywhere on this page.'}
            </ListEmpty>}
        </section>
      </>}

      {/* ---------- Expense report (office/admin) ---------- */}
      {!phone && reconciles && reportOpen && <section aria-label="Expense report">
        <div className="receipts-report-tools print:hidden">
          <label>From<input type="date" value={repFrom} onChange={(e) => setRepFrom(e.target.value)} className="input" /></label>
          <label>To<input type="date" value={repTo} onChange={(e) => setRepTo(e.target.value)} className="input" /></label>
          <button type="button" className="index-secondary" onClick={() => setRepPicker('people')}>{repPeople.length === 0 ? 'All people' : repPeople.length === 1 ? '1 person' : `${repPeople.length} people`} <UiIcon name="down" /></button>
          <button type="button" className="index-secondary" onClick={() => setRepPicker('jobs')}>{repJobs.length === 0 ? 'All jobs' : repJobs.length === 1 ? '1 job' : `${repJobs.length} jobs`} <UiIcon name="down" /></button>
          <span />
          <button type="button" className="index-secondary" onClick={() => void downloadZip(report, `${repFrom}_to_${repTo}`)} disabled={zipping || report.length === 0}
            title="Every receipt file in this report, zipped and named date_job_what, ready for QuickBooks">{zipping ? 'Zipping…' : `Download ${report.length} ${report.length === 1 ? 'file' : 'files'}`}</button>
          <button type="button" className="index-primary" onClick={() => window.print()}>Print</button>
        </div>
        <div className="light-doc receipts-paper bg-white print:rounded-none print:border-0 print:p-0">
          <div className="flex items-center gap-4 border-b-4 border-slate-900 pb-2">
            {logoOk && LOGO_URL ? (
              <img src={LOGO_URL} alt="" className="h-20 w-auto max-w-[20rem] object-contain" onError={() => setLogoOk(false)} />
            ) : (
              <div className="text-lg font-bold tracking-tight">{company.company_name ?? ''}</div>
            )}
            <div className="ml-auto text-right">
              <div className="text-base font-bold tracking-tight">EXPENSE REPORT</div>
              <div className="text-[11px] text-slate-500">
                {[company.company_address, company.company_phone].filter(Boolean).join(' · ')}
              </div>
              <div className="text-xs text-slate-500">
                {repRangeLabel} · {report.length} receipt{report.length === 1 ? '' : 's'} · {fmtMoney(reportTotal)}
              </div>
              {(repPeople.length > 0 || repJobs.length > 0) && (
                <div className="text-[10px] text-slate-400">
                  {repPeople.length > 0 && <>People: {repPeople.map((p) => p.split('@')[0]).join(', ')}</>}
                  {repPeople.length > 0 && repJobs.length > 0 && ' · '}
                  {repJobs.length > 0 && <>Jobs: {repJobs.map(repJobLabel).join(', ')}</>}
                </div>
              )}
            </div>
          </div>

          {reportGroups.length === 0 ? (
            <p className="py-3 text-sm text-slate-400">No receipts in this range.</p>
          ) : (
            reportGroups.map(([key, rows]) => {
              const total = rows.reduce((s, r) => s + Number(r.amount ?? 0), 0)
              return (
                <div key={key} className="break-inside-avoid border-b border-slate-200 py-2 last:border-b-0">
                  <div className="flex items-baseline">
                    <span className="text-sm font-semibold">{repJobLabel(key)}</span>
                    <span className="ml-auto text-sm font-semibold tabular-nums">{fmtMoney(total)}</span>
                  </div>
                  <table className="mt-1 w-full text-xs">
                    <tbody>
                      {rows.map((r) => (
                        <tr key={r.id} className="align-top">
                          <td className="w-24 py-0.5 pr-2 font-mono text-slate-500 whitespace-nowrap">
                            {r.receipt_date ? fmtDay(r.receipt_date) : '—'}
                          </td>
                          <td className="py-0.5 pr-2">{r.note ?? r.file_path.split('/').pop()?.replace(/^\d+_/, '')}</td>
                          <td className="w-20 py-0.5 pr-2 font-mono text-[9px] uppercase text-slate-400">
                            {r.is_overhead ? r.overhead_category ?? 'other' : r.category}
                          </td>
                          <td className="hidden w-24 truncate py-0.5 pr-2 text-slate-500 sm:table-cell">{personOf(r).split('@')[0]}</td>
                          <td className="hidden w-28 truncate py-0.5 pr-2 text-slate-500 sm:table-cell">{methodName(r.payment_method_id) ?? ''}</td>
                          <td className={`w-20 py-0.5 text-right tabular-nums ${r.amount == null ? 'text-amber-600' : ''}`}>
                            {r.amount == null ? 'no amt' : fmtMoney(Number(r.amount))}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            })
          )}
          {reportGroups.length > 0 && (
            <div className="flex items-baseline border-t-2 border-slate-900 pt-1.5">
              <span className="text-sm font-semibold">Total</span>
              <span className="ml-auto text-sm font-bold tabular-nums">{fmtMoney(reportTotal)}</span>
            </div>
          )}
        </div>
        {repPicker && <Modal title={repPicker === 'people' ? 'Show these people' : 'Show these jobs'} onClose={() => setRepPicker(null)}>
          <div className="receipts-picker">
            {(repPicker === 'people' ? repPeopleAll : repJobsAll).map((item) => {
              const [picked, setPicked] = repPicker === 'people' ? [repPeople, setRepPeople] as const : [repJobs, setRepJobs] as const
              return <label key={item}>
                <input type="checkbox" checked={picked.includes(item)} onChange={() => setPicked((p) => (p.includes(item) ? p.filter((x) => x !== item) : [...p, item]))} />
                {repPicker === 'people' ? item.split('@')[0] : repJobLabel(item)}
              </label>
            })}
          </div>
          <div className="app-modal-actions">
            <button type="button" className="index-secondary" onClick={() => (repPicker === 'people' ? setRepPeople([]) : setRepJobs([]))}>Show all</button>
            <button type="button" className="index-primary" onClick={() => setRepPicker(null)}>Done</button>
          </div>
        </Modal>}
      </section>}

      {opened && (
        <ReceiptDetails
          key={opened.id}
          receipt={opened}
          place={opened.is_overhead ? 'Overhead' : <Link to={`/bids/${opened.bid_id}/actuals`}>{jobById.get(opened.bid_id ?? '')?.name ?? 'Job'}</Link>}
          overheadCategories={catNames}
          cards={reconciles ? methods.filter((m) => m.active || m.id === opened.payment_method_id) : undefined}
          people={reconciles ? people.map((p) => ({ id: p.id, name: profileName(p) })) : undefined}
          personId={holderOf(opened)}
          status={<>{error && <p role="alert">{error}</p>}<SaveFeedback state={saves} retry={saves.queue.retry} explanation="" /></>}
          canDelete={saves.pending === 0}
          onChange={(fields) => void patch(opened, fields)}
          onView={() => void viewFile(opened)}
          onDownload={() => void download(opened)}
          onDelete={() => { setOpenId(null); setRemoving(opened) }}
          onClose={() => setOpenId(null)}
        />
      )}
      {managingCats && (
        <ListManager
          title="Overhead categories"
          table="overhead_categories"
          items={ohCats.map((c) => ({ id: c.id, name: c.name, sort_order: c.sort_order, inUse: receipts.some((r) => r.is_overhead && r.overhead_category === c.name) }))}
          placeholder="new category…"
          help="Click a name to rename it — filed receipts follow the new name. Categories with receipts can't be deleted."
          onClose={() => setManagingCats(false)}
          onChanged={() => void load()}
          onRenamed={(from, to) => {
            // keep filed receipts pointing at the renamed bucket
            void supabase!.from('receipts').update({ overhead_category: to }).eq('overhead_category', from).then(({ error }) => {
              if (error) setError(`The category is renamed, but its receipts still say "${from}". Rename it back and try again. (${error.message})`)
              void load()
            })
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Delete receipt"
          message={`Delete this receipt${removing.amount != null ? ` (${fmtMoney(Number(removing.amount))})` : ''}? The file goes too.`}
          onConfirm={() => void remove(removing)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  )
}


/** Add / rename / delete (or retire) rows of a simple named list — overhead
 *  categories and payment methods share this. Rows still in use can't be deleted. */
function ListManager({
  title, table, items, placeholder, help, canRetire, onClose, onChanged, onRenamed,
}: {
  title: string
  table: 'overhead_categories' | 'payment_methods'
  items: { id: string; name: string; sort_order: number; inUse: boolean; retired?: boolean }[]
  placeholder: string
  help: string
  canRetire?: boolean
  onClose: () => void
  onChanged: () => void
  onRenamed?: (from: string, to: string) => void
}) {
  const [newName, setNewName] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const dupMsg = (m: string) => (m.includes('duplicate') ? 'That name already exists.' : m)

  async function add() {
    const name = newName.trim()
    if (!name) return
    const { error } = await supabase!
      .from(table)
      .insert({ name, sort_order: (items[items.length - 1]?.sort_order ?? 0) + 10 })
    if (error) setErr(dupMsg(error.message))
    else {
      setNewName('')
      setErr(null)
      onChanged()
    }
  }

  async function rename(item: { id: string; name: string }, raw: string) {
    const name = raw.trim()
    if (!name || name === item.name) return
    const { error } = await supabase!.from(table).update({ name }).eq('id', item.id)
    if (error) setErr(dupMsg(error.message))
    else {
      setErr(null)
      if (onRenamed) onRenamed(item.name, name)
      else onChanged()
    }
  }

  async function remove(item: { id: string }) {
    const { error } = await supabase!.from(table).delete().eq('id', item.id)
    if (error) setErr(error.message)
    else onChanged()
  }

  async function setRetired(item: { id: string }, retired: boolean) {
    const { error } = await supabase!.from(table).update({ active: !retired }).eq('id', item.id)
    if (error) setErr(error.message)
    else onChanged()
  }

  return (
    <div className="fixed inset-0 z-30 flex items-end justify-center bg-slate-900/40 p-0 sm:items-center sm:p-6">
      <div className="w-full max-w-md rounded-t-xl border-2 border-slate-800 bg-white sm:rounded-xl">
        <div className="flex items-center justify-between border-b-2 border-slate-800 px-5 py-3">
          <h2 className="font-semibold">{title}</h2>
          <button onClick={onClose} className="text-xl leading-none text-slate-400 hover:text-slate-700">×</button>
        </div>
        <div className="max-h-[60svh] overflow-y-auto p-3">
          {items.map((item) => (
            <div key={item.id} className={`flex items-center gap-2 px-2 py-1.5 ${item.retired ? 'opacity-50' : ''}`}>
              <input
                defaultValue={item.name}
                onBlur={(e) => void rename(item, e.target.value)}
                onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
                className="min-w-0 flex-1 rounded border border-transparent px-2 py-1.5 text-sm hover:border-slate-200 focus:border-slate-800"
              />
              {canRetire && (
                <button
                  onClick={() => void setRetired(item, !item.retired)}
                  className="text-xs text-slate-400 hover:text-slate-900"
                  title={item.retired ? 'Bring this back into the picker' : 'Hide from the picker; old receipts keep it'}
                >
                  {item.retired ? 'unretire' : 'retire'}
                </button>
              )}
              <button
                onClick={() => void remove(item)}
                disabled={item.inUse}
                title={item.inUse ? 'Receipts use this — can’t delete' : 'Delete'}
                className="px-2 text-xl leading-none text-slate-300 hover:text-red-600 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:text-slate-300"
              >
                ×
              </button>
            </div>
          ))}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              void add()
            }}
            className="mt-2 flex items-center gap-2 border-t border-slate-200 px-2 pt-3"
          >
            <input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder={placeholder}
              className="input mt-0 min-w-0 flex-1 py-1.5"
            />
            <button type="submit" disabled={!newName.trim()} className="rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-40">
              + Add
            </button>
          </form>
          {err && <p className="mt-2 px-2 text-sm text-red-600">{err}</p>}
          <p className="mt-2 px-2 text-xs text-slate-500">{help}</p>
        </div>
        <div className="flex justify-end border-t border-slate-200 px-5 py-3">
          <button onClick={onClose} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700">
            Done
          </button>
        </div>
      </div>
    </div>
  )
}

/** On a phone the page is for adding receipts, so the rest is a short list to check they arrived. */
function PhoneReceipts({ receipts, jobs }: { receipts: Receipt[]; jobs: Bid[] }) {
  const latest = [...receipts].sort(newestFirst).slice(0, 8)
  if (!latest.length) return null
  return <section className="phone-estimate" aria-labelledby="latest-receipts">
    <h2 id="latest-receipts">Latest receipts</h2>
    <dl>{latest.map(r => <div key={r.id}>
      <dt>{r.note || CATEGORY_LABEL[r.category]}<small>{r.is_overhead ? 'Overhead' : jobs.find(job => job.id === r.bid_id)?.name ?? 'No job'}{r.receipt_date && `, ${fmtDay(r.receipt_date).replace(`, ${new Date().getFullYear()}`, '')}`}</small></dt>
      <dd>{r.amount == null ? 'No amount' : fmtMoney(Number(r.amount))}</dd>
    </div>)}</dl>
  </section>
}
