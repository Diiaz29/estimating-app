import { useEffect, useState } from 'react'
import type { Bid } from './types'
import { loadWorkingEstimateTotals } from './workingEstimates'

export function useJobEstimateTotals(bids: Bid[] | null, recordedValues: ReadonlyMap<string, number>, enabled: boolean) {
  const [totals, setTotals] = useState<ReadonlyMap<string, number>>(new Map())
  const [error, setError] = useState(false)

  useEffect(() => {
    let current = true
    const missing = enabled ? (bids ?? []).filter(bid => bid.status === 'won' && bid.bid_value == null && !recordedValues.has(bid.id)) : []
    setTotals(new Map())
    setError(false)
    if (missing.length) {
      void loadWorkingEstimateTotals(missing, { requireLineItems: true }).then(values => {
        if (current) setTotals(values)
      }).catch(() => {
        if (current) setError(true)
      })
    }
    return () => { current = false }
  }, [bids, recordedValues, enabled])

  return { totals, error }
}
