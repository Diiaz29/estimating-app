import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { guessJobs, listCharges, type ChargeJob, type FiledReceipt } from './chargeJobs'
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
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    if (!enabled) return
    let current = true
    Promise.all([
      readAll<ChargeJob>((a, b) => supabase!.from('charge_jobs').select('charge_id,bid_id').order('charge_id').range(a, b)),
      readAll<FiledReceipt>((a, b) => supabase!.from('receipts').select('amount,receipt_date,bid_id,is_overhead').order('id').range(a, b)),
    ]).then(([answers, receipts]) => { if (current) { setAnswers(answers); setReceipts(receipts) } },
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
  return { answers, receipts, error, answer }
}

type Matches = Pick<ReturnType<typeof useJobLinks>, 'links' | 'bids'>
/** Every charge with no job in QuickBooks, sorted into lists. Null until the answers are known, so nothing is asked twice. */
export function useChargeList(books: Books | null, { links, bids }: Matches, { answers, receipts }: Pick<ReturnType<typeof useChargeJobs>, 'answers' | 'receipts'>) {
  return useMemo(() => {
    if (!books || !answers || !links) return null
    return listCharges(books, answers, guessJobs(books, receipts, bids.filter(b => b.status !== 'lost'), links))
  }, [books, links, bids, answers, receipts])
}

/** For the Dashboard: the charges still waiting to hear which job they were for. Quietly empty when QuickBooks can't be read. */
export function useChargesToPlace(enabled: boolean) {
  const { books } = useBooks(enabled)
  return useChargeList(books, useJobLinks(enabled), useChargeJobs(enabled))?.filter(c => c.list === 'ask') ?? []
}
