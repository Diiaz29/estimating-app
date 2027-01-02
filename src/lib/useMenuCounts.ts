import { useEffect, useState } from 'react'
import { loadBidArchives } from './bidArchives'
import { supabase } from './supabase'

type Counts = Partial<Record<string, { n: number; what: string }>>

/** The small numbers beside the side menu's items. A count that can't be read is left out. */
export function useMenuCounts(enabled: boolean, pathname: string): Counts {
  const [counts, setCounts] = useState<Counts>({})
  useEffect(() => {
    if (!enabled) return
    let current = true
    void Promise.all([
      Promise.all([supabase!.from('bids').select('id').in('status', ['received', 'working']), loadBidArchives()])
        .then(([{ data }, archives]) => data?.filter(b => !archives.ids.has(b.id)).length ?? 0).catch(() => 0),
      supabase!.from('material_requests').select('id').eq('status', 'requested').then(({ data }) => data?.length ?? 0, () => 0),
    ]).then(([bids, orders]) => {
      if (current) setCounts({ Bids: { n: bids, what: `${bids} to price` }, Purchasing: { n: orders, what: `${orders} to order` } })
    })
    return () => { current = false }
  }, [enabled, pathname])
  return enabled ? counts : {}
}
