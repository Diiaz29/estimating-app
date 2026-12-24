import Loading from '../components/Loading'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { savesSettled } from '../lib/autosave'
import { useAuth } from '../lib/auth'
import type { Customer, CustomerType } from '../lib/types'
import UiIcon from '../components/UiIcon'

const TYPE_LABEL: Record<CustomerType, string> = {
  GC: 'General contractor',
  direct: 'Direct client',
  architect: 'Architect',
}

export default function Customers() {
  const { canManageBids: canEdit } = useAuth()
  const [customers, setCustomers] = useState<Customer[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [showNew, setShowNew] = useState(false)
  const [search, setSearch] = useState('')
  const [typeFilter, setTypeFilter] = useState<CustomerType | null>(null)
  const [sort, setSort] = useState<{ key: 'company' | 'type'; descending: boolean }>({ key: 'company', descending: false })
  const visible = (customers ?? []).filter(c => (!typeFilter || c.type === typeFilter) &&
    c.company.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => (a[sort.key] ?? '').localeCompare(b[sort.key] ?? '', undefined, { numeric: true }) * (sort.descending ? -1 : 1))
  function sortBy(key: typeof sort.key) {
    setSort(current => ({ key, descending: current.key === key ? !current.descending : false }))
  }

  async function load() {
    await savesSettled()
    const { data, error } = await supabase!.from('customers').select('*').order('company')
    if (error) setError(error.message)
    else setCustomers(data as Customer[])
  }

  useEffect(() => {
    void load()
  }, [])

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>

  return (
    <div className="zaid-page zaid-customers space-y-4">
      <div className="project-heading">
        <div><h1 className="text-lg font-semibold tracking-tight">Contractors & clients</h1><p>Companies you bid to and work with.</p></div>
        {canEdit && (
          <button
            onClick={() => setShowNew(true)}
            className="index-primary"
          >
            + Add contractor / client
          </button>
        )}
      </div>

      <div className="project-workspace construction-register construction-contact-register"><div className="project-index-column">
        <div className="project-index-tools">
          <nav className="index-tabs" aria-label="Contact types">
            {([null, 'GC', 'direct', 'architect'] as const).map(type => <button key={type ?? 'all'} aria-pressed={typeFilter === type} onClick={() => setTypeFilter(type)}>{type ? TYPE_LABEL[type] : 'All contacts'}<span>{(customers ?? []).filter(c => !type || c.type === type).length}</span></button>)}
          </nav>
          <div className="construction-register-filters">
            <label className="construction-register-filter"><span>Search</span><span className="index-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg><input type="search" aria-label="Search contractors and clients" placeholder="Find a company" value={search} onChange={e => setSearch(e.target.value)} /></span></label>
            {(search || typeFilter) && <button className="index-secondary construction-clear-filters" onClick={() => { setSearch(''); setTypeFilter(null) }}>Clear filters</button>}
          </div>
        </div>
        <div className="construction-register-caption"><span>{visible.length} {visible.length === 1 ? 'contact' : 'contacts'}</span></div>
      {!customers ? (
        <Loading />
      ) : customers.length === 0 ? (
        <p className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
          No contractors yet. Add the GCs you bid to most.
        </p>
      ) : (
        <div className="construction-table-scroll"><table className="responsive-record-table construction-register-table construction-contact-table">
          <thead><tr>{(['company', 'type'] as const).map(key => <th key={key} scope="col" aria-sort={sort.key === key ? sort.descending ? 'descending' : 'ascending' : 'none'}><button onClick={() => sortBy(key)}>{key === 'company' ? 'Company' : 'Type'} <UiIcon name={sort.key === key ? sort.descending ? 'down' : 'up' : 'sort'} /></button></th>)}<th scope="col">Phone</th><th scope="col">Email</th><th scope="col">Notes</th><th scope="col">Actions</th></tr></thead>
          <tbody>{visible.map(c => <tr key={c.id}>
            <td data-label="Contractor"><Link to={`/contractors/${c.id}`} className="construction-contact-company">{c.company}</Link></td>
            <td data-label="Type">{TYPE_LABEL[c.type]}</td><td data-label="Phone">{c.phone || '—'}</td><td data-label="Email">{c.email || '—'}</td><td data-label="Notes">{c.notes || '—'}</td>
            <td data-label="Actions"><Link className="index-secondary" to={`/contractors/${c.id}`}>Details</Link></td>
          </tr>)}</tbody>
        </table></div>
      )}

      {customers && customers.length > 0 && visible.length === 0 && <div className="index-empty"><h2>No matching contacts</h2><p>Try another company name or contact type.</p><button className="index-secondary" onClick={() => { setSearch(''); setTypeFilter(null) }}>Clear filters</button></div>}
      </div></div>

      {showNew && (
        <NewCustomerForm
          onClose={() => setShowNew(false)}
          onCreated={() => {
            setShowNew(false)
            void load()
          }}
        />
      )}
    </div>
  )
}

function NewCustomerForm({ onClose, onCreated }: { onClose: () => void; onCreated: () => void }) {
  const [company, setCompany] = useState('')
  const [type, setType] = useState<CustomerType>('GC')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase!.from('customers').insert({ company: company.trim(), type })
    if (error) {
      setError(error.message)
      setBusy(false)
    } else onCreated()
  }

  return (
    <div className="fixed inset-0 z-30 flex items-end sm:items-center justify-center bg-slate-900/40 p-0 sm:p-6">
      <div className="w-full max-w-md rounded-t-xl sm:rounded-xl border-2 border-slate-800 bg-white">
        <div className="flex items-center justify-between border-b-2 border-slate-800 px-5 py-3">
          <h2 className="font-semibold">Add contractor / client</h2>
          <button onClick={onClose} className="text-slate-400 hover:text-slate-700 text-xl leading-none">×</button>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <label className="block">
            <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Company</span>
            <input value={company} onChange={(e) => setCompany(e.target.value)} required autoFocus className="input" />
          </label>
          <div>
            <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Type</span>
            <div className="mt-1 flex gap-1.5">
              {(Object.keys(TYPE_LABEL) as CustomerType[]).map((t) => (
                <button
                  type="button"
                  key={t}
                  onClick={() => setType(t)}
                  className={`flex-1 rounded-md border px-2 py-2 text-xs font-medium ${
                    type === t
                      ? 'border-slate-900 bg-slate-900 text-white'
                      : 'border-slate-300 bg-white text-slate-600 hover:border-slate-500'
                  }`}
                >
                  {TYPE_LABEL[t]}
                </button>
              ))}
            </div>
          </div>
          {error && (
            <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
          )}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">
              {busy ? 'Adding…' : 'Add'}
            </button>
          </div>
        </form>
      </div>
    </div>
  )
}
