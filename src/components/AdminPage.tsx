import type { ReactNode } from 'react'
import { useAuth } from '../lib/auth'

/** Gates a page before it mounts, so a typed or bookmarked URL is blocked too
 *  and the page never starts loading its data. */
export default function AdminPage({ children }: { children: ReactNode }) {
  const { isAdmin } = useAuth()
  if (!isAdmin) {
    return (
      <p className="rounded-lg border border-slate-200 bg-white p-6 text-sm text-slate-500">
        Admins only — this page shows costs and profit.
      </p>
    )
  }
  return children
}
