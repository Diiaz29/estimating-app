import { useCallback, useEffect, useState } from 'react'
import type { JobLink } from './bookLinks'
import { errorMessage } from './loadResults'
import { supabase } from './supabase'
import type { Bid } from './types'

/** Which SpotOn job each QuickBooks job is, and every SpotOn job to choose from. Admins only, in the database too. */
export function useJobLinks(enabled = true) {
  const [links, setLinks] = useState<JobLink[] | null>(null)
  const [bids, setBids] = useState<Bid[]>([])
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)
  const load = useCallback(async () => {
    const { data, error } = await supabase!.from('quickbooks_job_links').select('quickbooks_job_id, bid_id')
    if (error) throw error
    setLinks((data ?? []) as JobLink[])
  }, [])
  useEffect(() => {
    if (!enabled) return
    let current = true
    Promise.all([load(), supabase!.from('bids').select('*').order('created_at', { ascending: false })]).then(([, found]) => {
      if (found.error) throw found.error
      if (current) setBids((found.data ?? []) as Bid[])
    }).catch(e => { if (current) setError(`Job matches could not be loaded. ${errorMessage(e)}`) })
    return () => { current = false }
  }, [load, enabled])

  const run = useCallback(async (change: () => Promise<void>) => {
    setSaving(true); setError(null)
    try { await change(); await load(); return true }
    catch (e) { setError(`The match was not saved. ${errorMessage(e)}`); return false }
    finally { setSaving(false) }
  }, [load])
  /** Null says the QuickBooks job isn't in SpotOn. A SpotOn job keeps one QuickBooks job, so an earlier match is replaced. */
  const match = useCallback((quickbooks_job_id: string, bid_id: string | null) => run(async () => {
    if (bid_id) {
      const old = await supabase!.from('quickbooks_job_links').delete().eq('bid_id', bid_id).neq('quickbooks_job_id', quickbooks_job_id)
      if (old.error) throw old.error
    }
    const { error } = await supabase!.from('quickbooks_job_links').upsert({ quickbooks_job_id, bid_id }, { onConflict: 'quickbooks_job_id' })
    if (error) throw error
  }), [run])
  const unmatch = useCallback((quickbooks_job_id: string) => run(async () => {
    const { error } = await supabase!.from('quickbooks_job_links').delete().eq('quickbooks_job_id', quickbooks_job_id)
    if (error) throw error
  }), [run])
  return { links, bids, error, saving, match, unmatch }
}
