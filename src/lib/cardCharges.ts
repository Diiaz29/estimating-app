import { fmtMoney } from './format'
import { readAll } from './readAll'
import { parseDay } from './schedule'
import { capital, CATEGORY_LABEL, type ReceiptCategory } from './receiptList'
import { supabase } from './supabase'

/** A card charge the office entered that has no receipt yet. */
export interface CardCharge {
  id: string
  payment_method_id: string | null
  charged_on: string
  merchant: string
  amount: number
  note: string | null
  assigned_to: string | null
  /** what it was for: a job cost, or one of the shop's overhead categories, never both. Charges from before this was asked have neither */
  category: ReceiptCategory | null
  overhead_category: string | null
  created_at: string
}
export type NewCardCharge = Omit<CardCharge, 'id' | 'created_at'>

interface FiledReceipt { id: string; amount: number | null; receipt_date: string | null; payment_method_id: string | null; charge_id?: string | null }

/** Charges this person has to find a receipt for. Admins also cover the ones with nobody named. */
export function chargesFor(charges: CardCharge[], userId: string | undefined, isAdmin: boolean) {
  return charges.filter(c => c.assigned_to ? c.assigned_to === userId : isAdmin)
}

/** A charge's category as one drop-down value, and back. Overhead names are the shop's own, so they can match a job category. */
export const categoryValue = (c: Pick<CardCharge, 'category' | 'overhead_category'>) => c.overhead_category ? `overhead:${c.overhead_category}` : c.category ? `job:${c.category}` : ''
export const fromCategoryValue = (value: string): Pick<CardCharge, 'category' | 'overhead_category'> => ({
  category: value.startsWith('job:') ? value.slice(4) as ReceiptCategory : null,
  overhead_category: value.startsWith('overhead:') ? value.slice(9) : null,
})
export const chargeCategoryName = (c: Pick<CardCharge, 'category' | 'overhead_category'>) =>
  c.overhead_category ? `${capital(c.overhead_category)} (overhead)` : c.category ? CATEGORY_LABEL[c.category] : null

const DAY = 86_400_000
/** The closest receipt already filed that looks like this charge: same amount, within a week, not on another card. */
export function likelyReceipt<R extends FiledReceipt>(charge: CardCharge, receipts: R[]): R | null {
  const days = (r: R) => Math.abs(parseDay(r.receipt_date!).getTime() - parseDay(charge.charged_on).getTime()) / DAY
  return receipts
    .filter(r => !r.charge_id && r.receipt_date && r.amount != null
      && Math.round(Number(r.amount) * 100) === Math.round(Number(charge.amount) * 100)
      && (!r.payment_method_id || !charge.payment_method_id || r.payment_method_id === charge.payment_method_id)
      && days(r) <= 7.1)
    .sort((a, b) => days(a) - days(b))[0] ?? null
}

/** "Home Depot $84.10 on Dec 20; Uline $32.00 on Dec 22; and 3 more" */
export function chargeSummary(charges: CardCharge[], limit = 5) {
  const listed = charges.slice(0, limit).map(c =>
    `${c.merchant} ${fmtMoney(Number(c.amount))} on ${parseDay(c.charged_on).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`)
  if (charges.length > limit) listed.push(`and ${charges.length - limit} more`)
  return listed.join('; ')
}

// A local preview can run before the table exists; charges then stay in that browser.
const PREVIEW_KEY = 'card-charges-preview'
const previewCharges = () => JSON.parse(localStorage.getItem(PREVIEW_KEY) || '[]') as CardCharge[]
const setPreviewCharges = (charges: CardCharge[]) => localStorage.setItem(PREVIEW_KEY, JSON.stringify(charges))
const isPreview = async () => import.meta.env.DEV
  && ['PGRST205', '42P01'].includes((await supabase!.from('card_charges').select('id').limit(1)).error?.code ?? '')

/** Charges still waiting for a receipt, oldest first. */
export async function loadOpenCharges(): Promise<{ charges: CardCharge[]; preview: boolean }> {
  if (await isPreview()) return { charges: previewCharges(), preview: true }
  const rows = await readAll<CardCharge & { receipts: unknown }>((a, b) => supabase!.from('card_charges')
    .select('id,payment_method_id,charged_on,merchant,amount,note,assigned_to,category,overhead_category,created_at,receipts(id)')
    .is('receipts', null).order('charged_on').order('created_at').order('id').range(a, b))
  return { charges: rows.map(({ receipts: _none, ...charge }) => charge), preview: false }
}

export async function addCharge(charge: NewCardCharge) {
  if (await isPreview()) {
    setPreviewCharges([...previewCharges(), { ...charge, id: crypto.randomUUID(), created_at: new Date().toISOString() }])
    return
  }
  const { error } = await supabase!.from('card_charges').insert(charge)
  if (error) throw new Error(error.message)
}

export async function removeCharge(id: string) {
  if (await isPreview()) return setPreviewCharges(previewCharges().filter(c => c.id !== id))
  const { error } = await supabase!.from('card_charges').delete().eq('id', id).select('id').single()
  if (error) throw new Error(error.message)
}
