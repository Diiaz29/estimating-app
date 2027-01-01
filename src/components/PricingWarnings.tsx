import { useState } from 'react'
import { confirmPrice } from './LibraryBits'
import UiIcon from './UiIcon'
import type { groupPricingWarnings, PriceRef, WarningLocation } from '../lib/pricingWarnings'
import '../pricing-warnings.css'

export default function PricingWarnings({ groups, canEdit, disabled, onJump, onRefresh, onError, coNumbers }: {
  groups: ReturnType<typeof groupPricingWarnings>
  canEdit: boolean
  disabled: boolean
  onJump: (location: WarningLocation) => void
  onRefresh: () => Promise<void>
  onError: (message: string) => void
  coNumbers: Map<string, number | null>
}) {
  const [busy, setBusy] = useState(false)
  const { missing, stale } = groups
  if (!missing.length && !stale.length) return null
  const refs = stale.flatMap(issue => issue.ref ? [issue.ref] : [])
  async function confirm(prices: PriceRef[]) {
    setBusy(true)
    try {
      const errors = await Promise.all(prices.map(ref => confirmPrice(ref.table, ref.id)))
      const error = errors.find(Boolean)
      if (error) onError(error)
      else await onRefresh()
    } catch (err) {
      onError(err instanceof Error ? err.message : 'Could not verify the prices. Please retry.')
    } finally { setBusy(false) }
  }
  return <details className="estimate-warnings print:hidden">
    <summary><UiIcon name="warning" /> <span className={missing.length ? 'is-missing' : undefined}>{[
      missing.length > 0 && `${missing.length} missing ${missing.length === 1 ? 'price' : 'prices'}`,
      stale.length > 0 && `${stale.length} older ${stale.length === 1 ? 'price' : 'prices'}`,
    ].filter(Boolean).join(' and ')} to check</span>
    </summary>
    {([['Missing prices, quotes or selections', missing], ['Older prices', stale]] as const).map(([title, issues]) => issues.length > 0 &&
      <section key={title} aria-label={title}>
        <div className="warning-heading">
          {/* The line above already says it when there is only one kind */}
          <h3 className={missing.length && stale.length ? undefined : 'sr-only'}>{title}</h3>
          {issues === stale && canEdit && refs.length > 1 &&
            <button type="button" className="index-secondary" disabled={busy || disabled} onClick={() => void confirm(refs)}>Confirm all {refs.length} prices</button>}
        </div>
        <p>{issues === missing ? 'These items may be underpriced. Choose a line to review it.' : 'Check supplier prices before confirming. Confirmation updates the library date without changing the amount.'}</p>
        <ul>{issues.map(({ key, message, locations, ref }) => <li key={key}>
          <div className="warning-heading">
            <strong>{message}</strong>
            {issues === stale && canEdit && ref && <button type="button" className="index-secondary" disabled={busy || disabled} onClick={() => void confirm([ref])}>Still good</button>}
          </div>
          <div className="warning-locations">
            {[...locations.values()].map(target => {
              const co = coNumbers.get(target.areaId)
              return <button key={target.lineId} type="button" disabled={disabled || busy} onClick={() => onJump(target)}>
                {co != null ? `CO #${co} · ` : ''}{target.areaName || 'Unnamed area'}{target.sheetRef && ' · ' + target.sheetRef} · {target.position}. {target.item}
              </button>
            })}
          </div>
        </li>)}</ul>
      </section>
    )}
  </details>
}
