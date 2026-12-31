import Loading from '../components/Loading'
import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { usePhone } from '../lib/phone'
import { checkedWrite } from '../lib/saveQueue'
import { useAutosave } from '../lib/useAutosave'
import PlansSection from '../components/PlansSection'
import { JOB_BASICS, priceFree, type JobBasics } from '../lib/priceFree'

/** Plans tab: uploads + the drawings date the proposal cites. Viewer lives in the plan room. */
export default function Plans() {
  const { id } = useParams<{ id: string }>()
  const { canEdit } = useAuth()
  const phone = usePhone()
  const [bid, setBid] = useState<JobBasics | null>(null)
  const [error, setError] = useState<string | null>(null)

  const { saver, invalid } = useAutosave(`bid-drawings:${id}`, {
    label: 'Drawings date',
    delay: 800,
    check: (_field, value) => value && !/^20/.test(String(value)) ? 'Check the year.' : null,
    write: fields => checkedWrite(supabase!.from('bids').update(fields).eq('id', id!).select('id').single()),
    onDiscard: load,
  })
  function load() {
    supabase!
      .from(priceFree('bids'))
      .select(JOB_BASICS)
      .eq('id', id!)
      .single()
      .then(({ data, error }) => {
        if (error) setError(error.message)
        else setBid({ ...data as unknown as JobBasics, ...saver.drafts() })
      })
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(load, [id])

  function saveDrawingsDate(value: string) {
    const drawings_date = value || null
    setBid((b) => (b ? { ...b, drawings_date } : b))
    saver.edit({ drawings_date })
  }

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!bid) return <Loading />

  return (
    <div className="zaid-page zaid-plans max-w-3xl space-y-5">
      <div>
        <h1 className="print-title text-xl font-semibold tracking-tight">
          <span className="mr-2 code-text text-sm text-slate-500">{bid.job_number}</span>
          {bid.name} — plans
        </h1>
      </div>

      <label className="block max-w-xs" hidden={phone}>
        <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">
          Architect drawings dated
        </span>
        <span className="flex items-center gap-2">
          <input
            type="date"
            value={bid.drawings_date ?? ''}
            onChange={(e) => saveDrawingsDate(e.target.value)}
            onBlur={() => saver.leave()}
            disabled={!canEdit}
            className="input"
          />
        </span>
        {invalid.drawings_date && <small className="detail-field-error" role="alert">{invalid.drawings_date}</small>}
        <span className="mt-1 block text-xs text-slate-500">
          Cited on the proposal so everyone knows which drawing set was priced.
        </span>
      </label>

      <PlansSection bidId={bid.id} />
    </div>
  )
}
