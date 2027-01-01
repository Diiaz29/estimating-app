import Loading from '../components/Loading'
import { useEffect, useState } from 'react'
import type { FormEvent, MouseEvent } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { savesSettled } from '../lib/autosave'
import { useAuth } from '../lib/auth'
import type { Customer, CustomerType } from '../lib/types'
import { ListEmpty, ListGroup, ListSearch, ListViews } from '../components/ListBits'
import Found from '../components/Found'

type View = CustomerType | 'all'
const GROUP_LABEL: Record<CustomerType, string> = { GC: 'General contractors', direct: 'Direct clients', architect: 'Architects' }
const TYPES = Object.keys(GROUP_LABEL) as CustomerType[]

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
  const [view, setView] = useState<View>('all')
  const navigate = useNavigate()
  const all = customers ?? []
  const visible = all.filter(c => (view === 'all' || c.type === view) && `${c.company} ${c.email ?? ''} ${c.phone ?? ''}`.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => a.company.localeCompare(b.company, undefined, { numeric: true }))
  const clear = () => { setSearch(''); setView('all') }
  function openRow(event: MouseEvent<HTMLTableRowElement>, id: string) {
    if ((event.target as HTMLElement).closest('a,button') || window.getSelection()?.toString()) return
    navigate(`/contractors/${id}`)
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
        <div><h1 className="text-xl font-semibold tracking-tight">Contractors & clients</h1><p>Companies you bid to and work with.</p></div>
        {canEdit && (
          <button
            onClick={() => setShowNew(true)}
            className="index-primary"
          >
            + Add contractor / client
          </button>
        )}
      </div>

      {!customers ? <Loading /> : <section className="records open-list contact-list" aria-label="Contractors and clients">
        <ListViews label="Which contacts to show" view={view} onChange={setView}
          views={[{ key: 'all', label: 'All', count: all.length }, ...TYPES.map(key => ({ key, label: GROUP_LABEL[key], count: all.filter(c => c.type === key).length }))]} />
        <div className="records-tools">
          <ListSearch label="Search contractors and clients" placeholder="Company, email or phone" value={search} onChange={setSearch} />
          {search && <button type="button" className="index-secondary" onClick={() => setSearch('')}>Clear</button>}
        </div>
        {!visible.length ? <ListEmpty title={all.length ? 'No contacts match' : 'No contractors yet'} action={all.length ? <button type="button" className="index-secondary" onClick={clear}>Show everyone</button> : undefined}>
          {all.length ? 'Try another name, or look under All.' : 'Add the general contractors you bid to most.'}
        </ListEmpty> : <table>
          <thead><tr><th scope="col">Company</th><th scope="col">Phone</th><th scope="col">Email</th><th scope="col" className="is-extra">Notes</th></tr></thead>
          {TYPES.map(type => [type, visible.filter(c => c.type === type)] as const).filter(([, list]) => list.length).map(([type, list]) => <ListGroup key={type} columns={4} title={GROUP_LABEL[type]} note={list.length}>
            {list.map(c => <tr key={c.id} className="is-link" onClick={event => openRow(event, c.id)}>
              <td className="is-name"><Link to={`/contractors/${c.id}`}><Found query={search}>{c.company}</Found></Link></td>
              <td data-label="Phone">{c.phone ? <a href={`tel:${c.phone}`}><Found query={search}>{c.phone}</Found></a> : <span className="is-muted">No phone yet</span>}</td>
              <td data-label="Email">{c.email ? <a href={`mailto:${c.email}`}><Found query={search}>{c.email}</Found></a> : <span className="is-muted">No email yet</span>}</td>
              <td data-label="Notes" className="is-extra is-muted">{c.notes && <span className="records-note">{c.notes}</span>}</td>
            </tr>)}
          </ListGroup>)}
        </table>}
      </section>}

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
