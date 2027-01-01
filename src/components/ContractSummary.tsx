import RollingMoney from './RollingMoney'
import { fmtMoney } from '../lib/format'
import type { jobSummary } from '../lib/jobReporting'

export default function ContractSummary({ summary, loading, error }: {
  summary: ReturnType<typeof jobSummary>
  loading: boolean
  error: string | null
}) {
  if (error || loading) return <span>{error ? 'Contract amounts unavailable' : 'Loading contracts…'}</span>
  return <>
    <strong><RollingMoney>{summary.confirmedCount ? fmtMoney(summary.confirmedValue) : '—'}</RollingMoney> confirmed</strong>
    {summary.estimateCount > 0 && <span>{fmtMoney(summary.estimateValue)} estimated</span>}
    {summary.unavailable > 0 && <small>{summary.unavailable} without a value</small>}
  </>
}
