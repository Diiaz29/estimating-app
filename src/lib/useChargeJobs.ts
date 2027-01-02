import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { guessJobs, listCharges, type ChargeEdit, type ChargeJob, type FiledReceipt } from './chargeJobs'
import type { BookCategory } from './bookCategories'
import type { Books } from './finances'
import { errorMessage } from './loadResults'
import { readAll } from './readAll'
import { supabase } from './supabase'
import { useBooks } from './useBooks'
import { useJobLinks } from './useJobLinks'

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
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!enabled) return
    let current = true
    Promise.all([
      readAll<ChargeJob>((a, b) => supabase!.from('charge_jobs').select('charge_id,bid_id').order('charge_id').range(a, b)),
      readAll<FiledReceipt>((a, b) => supabase!.from('receipts').select('amount,receipt_date,bid_id,is_overhead').order('id').range(a, b)),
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
  }, [])
  /** Corrects a charge's category or note, to go to QuickBooks with its job. */
  const edit = useCallback(async (charge_id: string, fields: Partial<Omit<ChargeEdit, 'charge_id'>>) => {
    const before = editsNow.current.find(e => e.charge_id === charge_id) ?? { charge_id, category_id: null, note: null }
    const put = (next: ChargeEdit) => setEdits(all => [...all.filter(e => e.charge_id !== charge_id), next])
    setError(null)
    put({ ...before, ...fields })
    const { error } = await supabase!.from('charge_edits').upsert({ charge_id, ...fields }, { onConflict: 'charge_id' })
    if (error) { put(before); setError(`That change was not saved. ${errorMessage(error)}`) }
  }, [])
  return { answers, receipts, edits, categories, error, answer, edit }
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
