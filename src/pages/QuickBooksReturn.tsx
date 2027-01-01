import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { ListEmpty } from '../components/ListBits'
import Loading from '../components/Loading'
import { supabase } from '../lib/supabase'
import '../records.css'

/** Where QuickBooks sends an admin back after they sign in there. It hands the one-time code to the server and moves on. */
export default function QuickBooksReturn() {
  const [search] = useSearchParams()
  const go = useNavigate()
  const sent = useRef(false)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    if (sent.current) return
    sent.current = true
    const code = search.get('code'), state = search.get('state'), realmId = search.get('realmId')
    if (!code || !state || !realmId) {
      setProblem(search.get('error') === 'access_denied' ? 'You closed the QuickBooks sign-in before finishing. Nothing was connected.' : 'QuickBooks didn’t send back what SpotOn needs. Nothing was connected.')
      return
    }
    void supabase!.functions.invoke<{ status?: string }>('quickbooks-connect', { body: { action: 'finish', code, state, realmId } }).then(async ({ data, error }) => {
      if (data?.status === 'connected') { go('/finances', { replace: true }); return }
      const said = await (error?.context as Response | undefined)?.json?.().catch(() => null) as { error?: string } | null
      setProblem(said?.error ?? 'QuickBooks couldn’t be connected. Start again from Accounting.')
    })
  }, [search, go])
  return problem
    ? <div className="records"><ListEmpty title="QuickBooks isn’t connected" action={<Link className="index-primary" to="/finances">Back to Accounting</Link>}>{problem}</ListEmpty></div>
    : <Loading />
}
