import { supabase } from './supabase'
import type { ReviewQueueItem } from './bidReview'
export const reviewAlertKey = (r: Pick<ReviewQueueItem, 'bid_id' | 'version'>) => r.bid_id + ':' + r.version
const previewKey = (userId: string) => 'review-dismissals-preview:' + userId
function preview(userId: string): string[] {
  try { const value: unknown = JSON.parse(localStorage.getItem(previewKey(userId)) ?? '[]'); return Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [] } catch { return [] }
}
const missingTable = (code?: string) => code === 'PGRST205' || code === '42P01'
export async function loadReviewDismissals(userId: string): Promise<Set<string>> {
  const keys = new Set<string>()
  for (let offset = 0; ; offset += 500) {
    const { data, error } = await supabase!.from('review_notification_dismissals').select('bid_id,review_version').eq('user_id', userId).order('bid_id').order('review_version').range(offset, offset + 499)
    if (error) {
      if (missingTable(error.code)) return new Set(import.meta.env.DEV ? preview(userId) : [])
      throw new Error(error.message)
    }
    for (const row of data ?? []) keys.add(row.bid_id + ':' + row.review_version)
    if (!data || data.length < 500) return keys
  }
}
export async function setReviewDismissed(userId: string, review: Pick<ReviewQueueItem, 'bid_id' | 'version'>, dismissed: boolean) {
  const query = dismissed
    ? supabase!.from('review_notification_dismissals').upsert({ user_id: userId, bid_id: review.bid_id, review_version: review.version }, { onConflict: 'user_id,bid_id,review_version', ignoreDuplicates: true })
    : supabase!.from('review_notification_dismissals').delete().eq('user_id', userId).eq('bid_id', review.bid_id).eq('review_version', review.version)
  const { error } = await query
  if (error) {
    if (!import.meta.env.DEV || !missingTable(error.code)) throw new Error(error.message)
    const keys = new Set(preview(userId)); const key = reviewAlertKey(review)
    if (dismissed) keys.add(key); else keys.delete(key)
    localStorage.setItem(previewKey(userId), JSON.stringify([...keys]))
  }
  window.dispatchEvent(new Event('bid-review-updated'))
}
