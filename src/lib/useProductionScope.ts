import { useEffect, useMemo, useState } from 'react'
import type { Area, Bid, ChangeOrder } from './types'
import { productionScope } from './productionScope'
import { loadProductionScope } from './loadProductionScope'

export function useProductionScope(bid: Bid | null, areas: Area[], enabled = true, reload = 0, changesOverride?: Pick<ChangeOrder,'id'|'status'>[]) {
  const id = enabled ? bid?.id : undefined
  const awarded = bid?.status === 'won'
  const [loaded, setLoaded] = useState<{id: string; data: Awaited<ReturnType<typeof loadProductionScope>> | null; error: string | null} | null>(null)
  useEffect(() => {
    if (!id) return
    let current = true
    setLoaded(null)
    void loadProductionScope(id, awarded).then(data => {
      if (current) setLoaded({id,data,error:null})
    }).catch(e => { if (current) setLoaded({id,data:null,error:e instanceof Error ? e.message : 'Could not load production scope.'}) })
    return () => {current=false}
  },[id,awarded,reload])
  const data = loaded?.id===id ? loaded?.data : null
  const scope = useMemo(() => data ? productionScope(areas,data.award,changesOverride ?? data.changes) : null,[areas,data,changesOverride])
  return { scope, loading: !!id && loaded?.id!==id, error: loaded?.id===id ? loaded?.error ?? null : null }
}
