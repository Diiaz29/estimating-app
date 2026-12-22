import { createContext, useContext } from 'react'
import type { ReviewQueueItem } from './bidReview'
export const ReviewNotifications = createContext({ items: [] as ReviewQueueItem[], archivedIds: null as ReadonlySet<string> | null, loading: true, error: null as string | null, reload: () => {} })
export const useReviewNotifications = () => useContext(ReviewNotifications)
