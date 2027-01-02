import { createContext, useContext, useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './supabase'
import { setShopLogin } from './priceFree'
import { stopAlerts } from './phoneAlerts'
import { forgetJobs } from './savedJobs'
import type { Profile, Role } from './types'

interface AuthState {
  session: Session | null
  profile: Profile | null
  refreshProfile: () => Promise<void>
  isAdmin: boolean
  /** admin or estimator — may create/edit bids, estimates, contractors */
  canEdit: boolean
  /** admin, estimator, or PM — may manage schedules, order checks, receipts */
  canSchedule: boolean
  /** the people who run orders, plus the shop — may say an order arrived */
  canReceive: boolean
  /** admin, estimator, or office — may set up and edit bids/jobs (not estimates) */
  canManageBids: boolean
  /** office role: receipts + bid setup + team time, no estimates or profit */
  isOffice: boolean
  /** the shared shop login: jobs, hours and deliveries */
  isShop: boolean
  /** admin / estimator / pm see dollar amounts; office and viewer don't */
  seesMoney: boolean
  /** the account's true role (ignores view-as) */
  realRole: Role | null
  /** admin-only preview: see the app as another role (UI only) */
  viewAs: Role | null
  setViewAs: (role: Role | null) => void
  loading: boolean
}

const AuthContext = createContext<AuthState>({
  session: null,
  profile: null,
  refreshProfile: async () => {},
  isAdmin: false,
  canEdit: false,
  canSchedule: false,
  canReceive: false,
  canManageBids: false,
  isOffice: false,
  isShop: false,
  seesMoney: false,
  realRole: null,
  viewAs: null,
  setViewAs: () => {},
  loading: true,
})

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!supabase) {
      setLoading(false)
      return
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      if (!data.session) setLoading(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      // Not when a sign-in only couldn't be checked for lack of signal: that is when the copy is needed.
      if (event === 'SIGNED_OUT') void forgetJobs().catch(console.error)
      if (!s) {
        setProfile(null)
        setLoading(false)
      }
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session || !supabase) return
    let cancelled = false
    supabase
      .from('profiles')
      .select('*')
      .eq('id', session.user.id)
      .single()
      .then(({ data }) => {
        if (!cancelled) {
          setShopLogin((data as Profile | null)?.role === 'shop')
          setProfile((data as Profile) ?? null)
          setLoading(false)
        }
      })
    return () => {
      cancelled = true
    }
  }, [session])

  const [viewAs, setViewAs] = useState<Role | null>(null)
  const realRole = profile?.role ?? null
  async function refreshProfile() {
    if (!session || !supabase) return
    const { data, error } = await supabase.from('profiles').select('*').eq('id', session.user.id).single()
    if (error) throw error
    setShopLogin((data as Profile).role === 'shop')
    setProfile(data as Profile)
  }
  // view-as only applies to real admins, and only changes what the UI shows
  const role = realRole === 'admin' && viewAs ? viewAs : realRole
  return (
    <AuthContext.Provider
      value={{
        session,
        profile,
        refreshProfile,
        isAdmin: role === 'admin',
        canEdit: role === 'admin' || role === 'estimator',
        canSchedule: role === 'admin' || role === 'estimator' || role === 'pm',
        canReceive: role === 'admin' || role === 'estimator' || role === 'pm' || role === 'shop',
        canManageBids: role === 'admin' || role === 'estimator' || role === 'office',
        isOffice: role === 'office',
        isShop: role === 'shop',
        seesMoney: role === 'admin' || role === 'estimator' || role === 'pm',
        realRole,
        viewAs: realRole === 'admin' ? viewAs : null,
        setViewAs,
        loading,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}

export const useAuth = () => useContext(AuthContext)

export async function signOut() {
  await stopAlerts().catch(console.error)
  await supabase?.auth.signOut()
}
