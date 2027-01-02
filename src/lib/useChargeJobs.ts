import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { guessJobs, listCharges, type ChargeEdit, type ChargeJob, type FiledReceipt, type ListedCharge } from './chargeJobs'
import { filedUnder, type BookCategory } from './bookCategories'
import type { Books } from './finances'
import { errorMessage } from './loadResults'
import { readAll } from './readAll'
import { receiptPath, shrinkImage } from './receiptFile'
import { supabase } from './supabase'
import { useBooks } from './useBooks'
import { useJobLinks } from './useJobLinks'

const RECEIPT = 'id,file_path,note,amount,receipt_date,bid_id,is_overhead,quickbooks_charge_id'
/** Files added here are kept apart, so taking one back deletes it, and taking back one from Receipts only lets it go. */
const FOLDER = 'purchases'
export const addedHere = (r: FiledReceipt) => r.file_path.startsWith(`${FOLDER}/`)

/** The answers to "Which job was this for?" and the receipts that suggest them. Admins only, in the database too. */
export function useChargeJobs(enabled = true) {
  const [answers, setAnswers] = useState<ChargeJob[] | null>(null)
  const now = useRef(answers)
  now.current = answers
  const [receipts, setReceipts] = useState<FiledReceipt[]>([])
  const [edits, setEdits] = useState<ChargeEdit[]>([])
  const editsNow = useRef(edits)
  editsNow.current = edits
  const [categories, setCategories] = useState<BookCategory[]>([])
  const receiptsNow = useRef(receipts), categoriesNow = useRef(categories)
  receiptsNow.current = receipts
  categoriesNow.current = categories
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!enabled) return
    let current = true
    Promise.all([
      readAll<ChargeJob>((a, b) => supabase!.from('charge_jobs').select('charge_id,bid_id').order('charge_id').range(a, b)),
      readAll<FiledReceipt>((a, b) => supabase!.from('receipts').select(RECEIPT).order('id').range(a, b)),
      supabase!.from('quickbooks_categories').select('*').order('sort_order').then(({ data, error }) => { if (error) throw error; return data as BookCategory[] }),
      readAll<ChargeEdit>((a, b) => supabase!.from('charge_edits').select('charge_id,category_id,note').order('charge_id').range(a, b)),
    ]).then(([answers, receipts, categories, edits]) => { if (current) { setAnswers(answers); setReceipts(receipts); setCategories(categories); setEdits(edits) } },
      e => { if (current) setError(`Your answers could not be loaded. ${errorMessage(e)}`) })
    return () => { current = false }
  }, [enabled])
  /** Saves at once. `undefined` takes the answer back. A save that fails puts the old answer back. */
  const answer = useCallback(async (charge_id: string, bid_id: string | null | undefined) => {
    const before = now.current?.find(a => a.charge_id === charge_id)
    const put = (next: ChargeJob | undefined) => setAnswers(all => [...(all ?? []).filter(a => a.charge_id !== charge_id), ...(next ? [next] : [])])
    setError(null)
    put(bid_id === undefined ? undefined : { charge_id, bid_id })
    const { error } = bid_id === undefined
      ? await supabase!.from('charge_jobs').delete().eq('charge_id', charge_id)
      : await supabase!.from('charge_jobs').upsert({ charge_id, bid_id }, { onConflict: 'charge_id' })
    if (error) { put(before); setError(`That answer was not saved. ${errorMessage(error)}`) }
    // The database moves the purchase's receipt along with it.
    else setReceipts(all => all.map(r => r.quickbooks_charge_id === charge_id && (bid_id !== undefined || addedHere(r)) ? { ...r, bid_id: bid_id ?? null, is_overhead: bid_id === null } : r))
  }, [])
  /** Corrects a charge's category or note, to go to QuickBooks with its job. */
  const edit = useCallback(async (charge: ListedCharge, fields: Partial<Omit<ChargeEdit, 'charge_id'>>) => {
    const charge_id = charge.id
    const before = editsNow.current.find(e => e.charge_id === charge_id) ?? { charge_id, category_id: null, note: null }
    const put = (next: ChargeEdit) => setEdits(all => [...all.filter(e => e.charge_id !== charge_id), next])
    setError(null)
    put({ ...before, ...fields })
    const { error } = await supabase!.from('charge_edits').upsert({ charge_id, ...fields }, { onConflict: 'charge_id' })
    if (error) { put(before); setError(`That change was not saved. ${errorMessage(error)}`); return }
    // Its receipt says the same thing.
    const receipt = receiptsNow.current.find(r => r.quickbooks_charge_id === charge_id)
    if (!receipt) return
    const name = categoriesNow.current.find(c => c.quickbooks_id === fields.category_id)?.name ?? charge.was?.account ?? charge.account
    const next = { ...(fields.category_id !== undefined && filedUnder(categoriesNow.current, name, receipt.is_overhead)), ...(fields.note !== undefined && { note: fields.note ?? charge.was?.note ?? charge.note }) }
    const saved = await supabase!.from('receipts').update(next).eq('id', receipt.id)
    if (saved.error) setError(`The change was saved, but not on its receipt. ${errorMessage(saved.error)}`)
  }, [])
  /** Stores a receipt's file and files it under the purchase, and its job if that is known. Throws when it can't. */
  const addReceipt = useCallback(async (charge: ListedCharge, raw: File) => {
    setError(null)
    try {
      const file = await shrinkImage(raw)
      const { path, contentType } = receiptPath(FOLDER, file, Date.now())
      const stored = await supabase!.storage.from('receipts').upload(path, file, { contentType })
      if (stored.error) throw stored.error
      const { data: { session } } = await supabase!.auth.getSession()
      const place = now.current?.find(a => a.charge_id === charge.id), is_overhead = place?.bid_id === null
      const { data, error } = await supabase!.from('receipts').insert({
        quickbooks_charge_id: charge.id, bid_id: place?.bid_id ?? null, is_overhead, ...filedUnder(categoriesNow.current, charge.account, is_overhead),
        file_path: path, amount: charge.amount, receipt_date: charge.date, note: charge.note || charge.vendor || null,
        uploaded_by: session?.user.email ?? null, purchased_by: session?.user.id ?? null,
      }).select(RECEIPT).single()
      if (error) {
        // Without its record the file would never show anywhere.
        await supabase!.storage.from('receipts').remove([path])
        throw error.code === '23505' ? new Error('Someone already added a receipt to this purchase. Reload the page to see it.') : error
      }
      setReceipts(all => [...all, data as FiledReceipt])
    } catch (e) {
      // The window may have been closed by now, so the page says it too.
      setError(`The receipt for ${charge.vendor || 'that purchase'} was not added. ${errorMessage(e)}`)
      throw e
    }
  }, [])
  /** Ties a receipt that is already in Receipts to the purchase. A purchase with no job yet takes the receipt's. */
  const tieReceipt = useCallback(async (charge: ListedCharge, receipt: FiledReceipt) => {
    const place = now.current?.find(a => a.charge_id === charge.id)
    const next = { quickbooks_charge_id: charge.id, ...(place && { bid_id: place.bid_id, is_overhead: !place.bid_id }), ...(place?.bid_id === null && { category: 'other' }) }
    const { error } = await supabase!.from('receipts').update(next).eq('id', receipt.id).select('id').single()
    if (error) throw error
    setReceipts(all => all.map(r => r.id === receipt.id ? { ...r, ...next } : r))
    if (!place && (receipt.bid_id || receipt.is_overhead)) await answer(charge.id, receipt.bid_id)
  }, [answer])
  /** Deletes a receipt added here with its file. One that came from Receipts goes back to being on its own. */
  const dropReceipt = useCallback(async (receipt: FiledReceipt) => {
    const own = addedHere(receipt), table = supabase!.from('receipts')
    const { error } = await (own ? table.delete() : table.update({ quickbooks_charge_id: null })).eq('id', receipt.id).select('id').single()
    if (error) throw error
    if (own) await supabase!.storage.from('receipts').remove([receipt.file_path])
    setReceipts(all => own ? all.filter(r => r.id !== receipt.id) : all.map(r => r.id === receipt.id ? { ...r, quickbooks_charge_id: null } : r))
  }, [])
  return { answers, receipts, edits, categories, error, answer, edit, addReceipt, tieReceipt, dropReceipt }
}

type Matches = Pick<ReturnType<typeof useJobLinks>, 'links' | 'bids'>
/** Every charge with no job in QuickBooks, sorted into lists. Null until the answers are known, so nothing is asked twice. */
export function useChargeList(books: Books | null, { links, bids }: Matches, { answers, receipts, edits, categories }: Pick<ReturnType<typeof useChargeJobs>, 'answers' | 'receipts' | 'edits' | 'categories'>) {
  return useMemo(() => {
    if (!books || !answers || !links) return null
    return listCharges(books, answers, guessJobs(books, receipts, bids.filter(b => b.status !== 'lost'), links), edits, categories)
  }, [books, links, bids, answers, receipts, edits, categories])
}

/** For the Dashboard: the charges still waiting to hear which job they were for. Quietly empty when QuickBooks can't be read. */
export function useChargesToPlace(enabled: boolean) {
  const { books } = useBooks(enabled)
  return useChargeList(books, useJobLinks(enabled), useChargeJobs(enabled))?.filter(c => c.list === 'ask') ?? []
}
