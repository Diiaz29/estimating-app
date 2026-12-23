import { loadReviewDismissals, reviewAlertKey } from '../lib/reviewDismissals'
import { loadBidArchives } from '../lib/bidArchives'
import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { useLocation } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { estimatorAttentionCount, reviewAttentionCount, type ReviewQueueItem } from '../lib/bidReview'
import { ReviewNotifications, useReviewNotifications } from '../lib/reviewNotificationsContext'

export function BidReviewNotificationsProvider({ children }: { children: ReactNode }) {
  const { canEdit, isAdmin, session } = useAuth()
  const currentUserId = session?.user.id
  const { pathname } = useLocation()
  const [items, setItems] = useState<ReviewQueueItem[]>([])
  const [archiveStatus, setArchiveStatus] = useState<{ path: string; ids: ReadonlySet<string> } | null>(null)
  const archivedIds = archiveStatus?.path === pathname ? archiveStatus.ids : null
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const request = useRef(0)
  const cancel = useCallback(() => { request.current += 1 }, [])
  const reload = useCallback(async () => {
    const current = ++request.current
    if (!canEdit) { setArchiveStatus(null); setItems([]); setLoading(false); setError(null); return }
    try {
      const archiveRequest = loadBidArchives().then(archives => {
        if (request.current === current) setArchiveStatus(archives.available ? { path: pathname, ids: archives.ids } : null)
        return archives
      }, error => {
        if (request.current === current) setArchiveStatus(null)
        throw error
      })
      const [archives, dismissed] = await Promise.all([archiveRequest, isAdmin && currentUserId ? loadReviewDismissals(currentUserId) : Promise.resolve(new Set<string>())])
      if (request.current !== current) return
      const { data, error: loadError } = await supabase!.from('bid_reviews').select('*, bid:bids(id,job_number,name,status,completed_at,assignment:bid_estimator_assignments(estimator_id)), submitter:profiles!bid_reviews_submitted_by_fkey(first_name,last_name,email), revision:revisions(rev_number,contract_amount)').order('submitted_at')
      if (request.current !== current) return
      setLoading(false)
      setError(loadError ? 'Review notifications are unavailable. Please retry.' : null)
      if (!loadError) setItems(((data ?? []) as unknown as ReviewQueueItem[]).filter(item => !archives.ids.has(item.bid_id) && !dismissed.has(reviewAlertKey(item))))
    } catch { if (request.current === current) { setLoading(false); setError('Review notifications are unavailable. Please retry.') } }
  }, [canEdit, isAdmin, currentUserId, pathname])
  useEffect(() => {
    void reload()
    const refresh = () => { if (document.visibilityState === 'visible') void reload() }
    const timer = window.setInterval(refresh, 30000)
    window.addEventListener('focus', refresh)
    window.addEventListener('bid-review-updated', refresh)
    return () => { cancel(); clearInterval(timer); window.removeEventListener('focus', refresh); window.removeEventListener('bid-review-updated', refresh) }
  }, [reload, cancel])
  return <ReviewNotifications.Provider value={{ items, archivedIds, loading, error, reload: () => void reload() }}>{children}</ReviewNotifications.Provider>
}
export function ReviewNotificationBadge() {
  const { isAdmin, canEdit, session } = useAuth()
  const { items, error } = useReviewNotifications()
  const count = isAdmin ? reviewAttentionCount(items) : estimatorAttentionCount(items, session?.user.id)
  return canEdit && !error ? <ReviewCountBadge count={count} /> : null
}
export function ReviewCountBadge({ count }: { count: number }) {
  return count > 0 ? <span className="review-count" aria-label={`${count} bids need your attention`}>{count}</span> : null
}
