import { useEffect, useRef, useState, type FormEvent } from 'react'
import { addCharge, chargeCategoryName, fromCategoryValue, likelyReceipt, removeCharge, type CardCharge } from '../lib/cardCharges'
import { fmtMoney } from '../lib/format'
import { errorMessage } from '../lib/loadResults'
import { profileName } from '../lib/profileName'
import { capital, CATEGORIES, CATEGORY_LABEL } from '../lib/receiptList'
import { parseDay, toDay } from '../lib/schedule'
import type { Profile } from '../lib/types'
import ConfirmDialog from './ConfirmDialog'
import TakePhotoButton from './TakePhotoButton'
import '../card-charges.css'

export type ChargePerson = Pick<Profile, 'id' | 'email' | 'first_name' | 'last_name' | 'role'>
interface Card { id: string; name: string; active: boolean; owner_id: string | null }
interface FiledReceipt { id: string; amount: number | null; receipt_date: string | null; payment_method_id: string | null; note: string | null; charge_id?: string | null }

interface Props<R extends FiledReceipt> {
  charges: CardCharge[]
  error: string | null
  retry: () => void
  preview: boolean
  receipts: R[]
  cards: Card[]
  people: ChargePerson[]
  /** the shop's own names for overhead */
  overheadCategories: string[]
  /** where a filed receipt went, in words */
  placeOf: (receipt: R) => string
  /** office and admin enter and remove charges */
  canAdd: boolean
  /** the form for a new charge is open; the page has the button while no charge is waiting */
  adding: boolean
  onAdding: (open: boolean) => void
  /** may file receipts */
  canUpload: boolean
  uploading: boolean
  onFile: (charge: CardCharge, file: File) => void
  onUse: (charge: CardCharge, receipt: R) => Promise<void>
}

const shortDay = (iso: string) => parseDay(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })

/** Card charges with no receipt yet: the office adds them, the card holder uploads the receipt and picks the job. */
export default function CardCharges<R extends FiledReceipt>({ charges, error, retry, preview, receipts, cards, people, overheadCategories, placeOf, canAdd, adding, onAdding, canUpload, uploading, onFile, onUse }: Props<R>) {
  const [removing, setRemoving] = useState<CardCharge | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const [problem, setProblem] = useState<string | null>(null)
  const section = useRef<HTMLElement>(null)
  // The Today notice links straight here; the page is still loading when the browser looks for the anchor.
  useEffect(() => { if (window.location.hash === '#card-charges') section.current?.scrollIntoView() }, [])

  if (!adding && !charges.length && !error) return null
  const nameOf = (id: string | null) => { const person = people.find(p => p.id === id); return person ? profileName(person) : null }
  const total = charges.reduce((sum, c) => sum + Number(c.amount), 0)

  async function run(id: string, action: () => Promise<void>) {
    setBusy(id); setProblem(null)
    try { await action() } catch (e) { setProblem(errorMessage(e)) } finally { setBusy(null) }
  }

  return <section ref={section} id="card-charges" className="card-charges print:hidden" aria-labelledby="card-charges-title">
    <header>
      <div>
        <h2 id="card-charges-title">{charges.length || error ? 'Charges waiting for a receipt' : 'Add a charge'}</h2>
        {!error && <p>{charges.length ? `${charges.length} ${charges.length === 1 ? 'charge' : 'charges'}, ${fmtMoney(total)}` : 'A card charge that still needs its receipt.'}</p>}
      </div>
      {canAdd && !adding && <button type="button" className="index-secondary" onClick={() => onAdding(true)}>Add a charge</button>}
    </header>
    {preview && <p className="card-charges-note">Preview: charges you add here stay in this browser and do not reach the live app.</p>}
    {error && <p className="card-charges-note" role="alert">Card charges could not be loaded. {error} <button type="button" className="index-secondary" onClick={retry}>Retry</button></p>}
    {problem && <p className="card-charges-note" role="alert">{problem}</p>}
    {adding && <ChargeForm cards={cards.filter(c => c.active)} people={people} overheadCategories={overheadCategories} onClose={() => onAdding(false)} onAdded={retry} />}

    {charges.length > 0 && <ul>{charges.map(charge => {
      const match = canUpload ? likelyReceipt(charge, receipts) : null
      const card = cards.find(c => c.id === charge.payment_method_id)?.name
      const person = nameOf(charge.assigned_to)
      return <li key={charge.id}>
        <div className="card-charge-what">
          <strong>{charge.merchant}</strong>
          <p>{[shortDay(charge.charged_on), chargeCategoryName(charge), card, canAdd && (person ? `waiting on ${person}` : 'nobody named'), charge.note].filter(Boolean).join(', ')}</p>
        </div>
        <span className="card-charge-amount">{fmtMoney(Number(charge.amount))}</span>
        <div className="card-charge-actions">
          {canUpload && <TakePhotoButton onPhoto={file => onFile(charge, file)} onError={setProblem} disabled={uploading} className="index-secondary">Take photo<span className="sr-only"> of the receipt for {charge.merchant}</span></TakePhotoButton>}
          {canUpload && <label className={`index-secondary ${uploading ? 'is-busy' : ''}`}>
            Upload receipt<span className="sr-only"> for {charge.merchant}, {fmtMoney(Number(charge.amount))}</span>
            <input type="file" accept="image/*,application/pdf" className="file-upload-input" disabled={uploading}
              onChange={e => { const file = e.target.files?.[0]; e.target.value = ''; if (file) onFile(charge, file) }} />
          </label>}
          {canAdd && <button type="button" className="card-charge-remove" disabled={busy !== null} aria-label={`Remove the ${charge.merchant} charge`} onClick={() => setRemoving(charge)}>Remove</button>}
        </div>
        {match && <p className="card-charge-match">
          <span>A receipt for this amount is already filed: {[match.note || 'no description', shortDay(match.receipt_date!), placeOf(match)].join(', ')}.</span>
          <button type="button" className="index-secondary" disabled={busy !== null} onClick={() => void run(charge.id, () => onUse(charge, match))}>{busy === charge.id ? 'Saving…' : 'Use that receipt'}</button>
        </p>}
      </li>
    })}</ul>}

    {removing && <ConfirmDialog title="Remove charge" confirmLabel="Remove"
      message={`Take ${removing.merchant}, ${fmtMoney(Number(removing.amount))}, off the list? Use this for a charge entered by mistake or one that needs no receipt.`}
      onCancel={() => setRemoving(null)}
      onConfirm={() => { const { id } = removing; setRemoving(null); void run(id, async () => { await removeCharge(id); retry() }) }} />}
  </section>
}

type Field = 'card' | 'date' | 'merchant' | 'amount' | 'category' | 'person'

/** Stays open after each charge, so a whole statement can be typed in one go. */
function ChargeForm({ cards, people, overheadCategories, onClose, onAdded }: { cards: Card[]; people: ChargePerson[]; overheadCategories: string[]; onClose: () => void; onAdded: () => void }) {
  const only = cards.length === 1 ? cards[0] : null
  const [card, setCard] = useState(only?.id ?? '')
  const [person, setPerson] = useState(only?.owner_id ?? '')
  const [date, setDate] = useState(() => toDay(new Date()))
  const [merchant, setMerchant] = useState('')
  const [amount, setAmount] = useState('')
  const [category, setCategory] = useState('')
  const [note, setNote] = useState('')
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({})
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null)
  const form = useRef<HTMLFormElement>(null)
  const focus = (field: Field) => form.current?.querySelector<HTMLElement>(`#charge-${field}`)?.focus()
  // the first box to fill in: the card, or the store when there is only one card
  useEffect(() => focus(only ? 'merchant' : 'card'), []) // eslint-disable-line react-hooks/exhaustive-deps

  // the shop and view-only roles can't file receipts, so no notice reaches them
  const cannotFile = ['shop', 'viewer'].includes(people.find(p => p.id === person)?.role ?? '')
  const value = Number(amount.replace(/[$,\s]/g, ''))
  async function submit(event: FormEvent) {
    event.preventDefault()
    if (saving) return
    const found: Partial<Record<Field, string>> = {}
    if (cards.length && !card) found.card = 'Choose the card.'
    if (!date) found.date = 'Enter the date.'
    if (!merchant.trim()) found.merchant = 'Enter what the charge was.'
    if (!amount.trim() || !Number.isFinite(value) || Math.round(value * 100) === 0) found.amount = 'Enter an amount, like 84.10.'
    if (!category) found.category = 'Choose the category.'
    if (!person) found.person = 'Choose who has the receipt.'
    setErrors(found); setMessage(null)
    const first = Object.keys(found)[0] as Field | undefined
    if (first) return focus(first)
    setSaving(true)
    try {
      await addCharge({ payment_method_id: card || null, charged_on: date, merchant: merchant.trim(), amount: Math.round(value * 100) / 100, note: note.trim() || null, assigned_to: person, ...fromCategoryValue(category) })
      setMessage({ text: `Added ${merchant.trim()}, ${fmtMoney(value)}. Enter the next one, or press Done.`, failed: false })
      setMerchant(''); setAmount(''); setCategory(''); setNote('')
      onAdded()
      focus('merchant')
    } catch (e) { setMessage({ text: `The charge was not saved. ${errorMessage(e)}`, failed: true }) } finally { setSaving(false) }
  }
  const field = (name: Field) => ({ id: `charge-${name}`, 'aria-invalid': !!errors[name], 'aria-describedby': errors[name] ? `charge-${name}-error` : undefined })
  const problem = (name: Field) => errors[name] && <small id={`charge-${name}-error`}>{errors[name]}</small>

  return <form ref={form} className="card-charge-form" onSubmit={submit} noValidate>
    {cards.length > 0 && <label>Card
      <select className="input" {...field('card')} value={card} onChange={e => {
        setCard(e.target.value)
        const owner = cards.find(c => c.id === e.target.value)?.owner_id
        if (owner && people.some(p => p.id === owner)) setPerson(owner)
      }}>
        <option value="">Choose a card</option>
        {cards.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
      </select>{problem('card')}
    </label>}
    <label>Date
      <input type="date" className="input" {...field('date')} value={date} onChange={e => setDate(e.target.value)} />{problem('date')}
    </label>
    <label>What was the charge?
      <input className="input" {...field('merchant')} maxLength={200} autoComplete="off" value={merchant} onChange={e => setMerchant(e.target.value)} />{problem('merchant')}
    </label>
    <label>Amount ($)
      <input className="input" {...field('amount')} inputMode="text" autoComplete="off" value={amount} onChange={e => setAmount(e.target.value)}
        onBlur={() => { if (amount.trim() && Number.isFinite(value)) setAmount(value.toFixed(2)) }} />{problem('amount')}
    </label>
    <label>Category
      <select className="input" {...field('category')} value={category} onChange={e => setCategory(e.target.value)}>
        <option value="">Choose a category</option>
        <optgroup label="For a job">{CATEGORIES.map(c => <option key={c} value={`job:${c}`}>{CATEGORY_LABEL[c]}</option>)}</optgroup>
        {overheadCategories.length > 0 && <optgroup label="Overhead">{overheadCategories.map(c => <option key={c} value={`overhead:${c}`}>{capital(c)}</option>)}</optgroup>}
      </select>{problem('category')}
    </label>
    <label>Who has the receipt?
      <select className="input" {...field('person')} value={person} onChange={e => setPerson(e.target.value)}>
        <option value="">Choose a person</option>
        {people.map(p => <option key={p.id} value={p.id}>{profileName(p)}</option>)}
      </select>{problem('person')}
      {cannotFile && <span className="card-charge-hint">They can't add receipts in the app. Upload it here once they give it to you.</span>}
    </label>
    <label className="is-wide">Note (optional)
      <input className="input" maxLength={1000} autoComplete="off" value={note} onChange={e => setNote(e.target.value)} />
    </label>
    <div className="card-charge-form-foot">
      <button type="submit" className="index-primary" disabled={saving}>{saving ? 'Adding…' : 'Add charge'}</button>
      <button type="button" className="index-secondary" disabled={saving} onClick={onClose}>Done</button>
      <p role={message?.failed ? 'alert' : 'status'}>{message?.text}</p>
    </div>
  </form>
}
