import Loading from '../components/Loading'
import Panel from '../components/Panel'
import UiIcon from '../components/UiIcon'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { savesSettled } from '../lib/autosave'
import { useAuth } from '../lib/auth'
import { checkedWrite } from '../lib/saveQueue'
import { useAutosave } from '../lib/useAutosave'
import type { Bid, Contact, Customer, CustomerType } from '../lib/types'
import StatusBadge from '../components/StatusBadge'
import ViewOnlyBanner from '../components/ViewOnlyBanner'
import ConfirmDialog from '../components/ConfirmDialog'
import ActionError from '../components/ActionError'
import CustomerDocs from '../components/CustomerDocs'
import { fmtDueDate, formatPhone } from '../lib/format'

export default function CustomerDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { isAdmin, canManageBids: canEdit } = useAuth()
  const [customer, setCustomer] = useState<Customer | null>(null)
  const [contacts, setContacts] = useState<Contact[]>([])
  const [bids, setBids] = useState<Bid[]>([])
  const [error, setError] = useState<string | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [problem, setProblem] = useState<string | null>(null)

  const { saver, invalid } = useAutosave(`customer:${id}`, {
    label: 'Contractor details',
    delay: 800,
    check: (field, value) => field === 'company' && !String(value ?? '').trim() ? 'Enter a company name to save this.' : null,
    write: fields => checkedWrite(supabase!.from('customers').update(fields).eq('id', id!).select('id').single()),
    onDiscard: () => void load(),
  })

  async function load() {
    await savesSettled()
    const [custRes, contactRes, bidRes] = await Promise.all([
      supabase!.from('customers').select('*').eq('id', id!).single(),
      supabase!.from('contacts').select('*').eq('customer_id', id!).order('created_at'),
      supabase!.from('bid_customers').select('bid:bids(*)').eq('customer_id', id!),
    ])
    if (custRes.error) setError(custRes.error.message)
    else setCustomer({ ...custRes.data as Customer, ...saver.drafts() })
    if (contactRes.data) setContacts(contactRes.data as Contact[])
    if (bidRes.data) {
      const list = (bidRes.data as unknown as { bid: Bid }[]).map((r) => r.bid).filter(Boolean)
      list.sort((a, b) => (b.created_at > a.created_at ? 1 : -1))
      setBids(list)
    }
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!customer) return <Loading />

  function patch(fields: Partial<Customer>) {
    setCustomer((c) => (c ? { ...c, ...fields } : c))
    saver.edit(fields)
  }

  async function remove() {
    setConfirmDelete(false)
    try {
      await saver.flush()
      await checkedWrite(supabase!.from('customers').delete().eq('id', customer!.id).select('id').single())
      navigate('/contractors')
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e))
    }
  }

  return (
    <div className="zaid-page zaid-customerdetail space-y-5" onBlur={() => saver.leave()}>
      {!canEdit && <ViewOnlyBanner />}
      {problem && <ActionError title="This contractor was not deleted." detail={problem} onDismiss={() => setProblem(null)} />}
      <Link to="/contractors" className="page-back"><UiIcon name="left" /> Contractors</Link>

      <div>
        <div className="contractor-top">
          <input aria-label="Company name" aria-invalid={!!invalid.company} readOnly={!canEdit} value={customer.company} onChange={(e) => patch({ company: e.target.value })} />
          <p>{bids.length ? <>{bids.length} {bids.length === 1 ? 'bid or job' : 'bids and jobs'}, {bids.filter(b => b.status === 'won').length} won</> : 'Nothing bid with them yet'}</p>
        </div>
        {invalid.company && <p className="detail-field-error" role="alert">{invalid.company}</p>}
      </div>

      <div className="split">
        <div className="split-main">
          <Panel title="Details">
            <div className="panel-fields">
              <label>Type
                <select value={customer.type} disabled={!canEdit} onChange={(e) => patch({ type: e.target.value as CustomerType })} className="input">
                  <option value="GC">General contractor</option>
                  <option value="direct">Direct client</option>
                  <option value="architect">Architect</option>
                </select>
              </label>
              <label>Phone
                <input value={customer.phone ?? ''} readOnly={!canEdit} onChange={(e) => patch({ phone: formatPhone(e.target.value) || null })} placeholder="(000) 000-0000" className="input" />
              </label>
              <label>Email
                <input value={customer.email ?? ''} readOnly={!canEdit} onChange={(e) => patch({ email: e.target.value.toLowerCase() || null })} className="input" />
              </label>
              <label className="is-wide">Address
                <input value={customer.address ?? ''} readOnly={!canEdit} onChange={(e) => patch({ address: e.target.value || null })} className="input" />
              </label>
              <label className="is-wide">Good to know
                <textarea rows={3} value={customer.notes ?? ''} readOnly={!canEdit} placeholder="Requires AWI premium, always bids tight…" onChange={(e) => patch({ notes: e.target.value || null })} className="input" />
              </label>
            </div>
          </Panel>

          <Panel title="Bids and jobs" note={bids.length || undefined}>
            {bids.length === 0 ? <p className="panel-text">No bids with this contractor yet.</p> : <div>
              {bids.map(b => <Link key={b.id} to={`/bids/${b.id}`} className="panel-row">
                <span className="code-text is-quiet">{b.job_number}</span>
                <strong className="is-main">{b.name}</strong>
                <StatusBadge status={b.status} />
                <span className="is-quiet tabular-nums">{b.due_at ? fmtDueDate(b.due_at).split(' · ')[0] : 'No due date'}</span>
              </Link>)}
            </div>}
          </Panel>
        </div>
        <div className="split-side">
          <ContactsSection customerId={customer.id} contacts={contacts} onChange={() => void load()} />
          <CustomerDocs customerId={customer.id} />
        </div>
      </div>

      {isAdmin && <button type="button" onClick={() => setConfirmDelete(true)} className="text-sm text-red-700 hover:underline">Delete this contractor</button>}

      {confirmDelete && (
        <ConfirmDialog
          title="Delete contractor"
          message={`Delete ${customer.company}? Their people go too.${bids.length ? ` ${bids.length === 1 ? 'One bid or job lists' : `${bids.length} bids and jobs list`} this contractor and will no longer show them.` : ''} This can't be undone.`}
          onConfirm={() => void remove()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  )
}

function ContactsSection({
  customerId,
  contacts,
  onChange,
}: {
  customerId: string
  contacts: Contact[]
  onChange: () => void
}) {
  // Office can add and edit people; the database lets only admins and estimators remove them.
  const { canManageBids, canEdit: canRemove } = useAuth()
  const [adding, setAdding] = useState(false)
  const [addError, setAddError] = useState<string | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [name, setName] = useState('')
  const [role, setRole] = useState('')
  const [phone, setPhone] = useState('')
  const [email, setEmail] = useState('')

  async function handleAdd(e: FormEvent) {
    e.preventDefault()
    setAddError(null)
    const { error } = await supabase!.from('contacts').insert({
      customer_id: customerId,
      name: name.trim(),
      role: role.trim() || null,
      phone: phone.trim() || null,
      email: email.trim() || null,
    })
    if (error) return setAddError(error.message)
    setName(''); setRole(''); setPhone(''); setEmail('')
    setAdding(false)
    onChange()
  }

  const [removing, setRemoving] = useState<Contact | null>(null)
  const [problem, setProblem] = useState<string | null>(null)

  async function removeContact(c: Contact) {
    setRemoving(null)
    setProblem(null)
    try {
      await checkedWrite(supabase!.from('contacts').delete().eq('id', c.id).select('id').single())
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e))
    }
    onChange()
  }

  return (
    <Panel title="People" action={canManageBids && <button type="button" className="index-secondary" onClick={() => setAdding((v) => !v)}>{adding ? 'Cancel' : 'Add person'}</button>}>
      {adding && (
        <form onSubmit={handleAdd} className="panel-fields contact-form">
          <input aria-label="Name" placeholder="Name" required value={name} onChange={(e) => setName(e.target.value)} className="input mt-0" autoFocus />
          <input aria-label="Role" placeholder="Role (PM, super…)" value={role} onChange={(e) => setRole(e.target.value)} className="input mt-0" />
          <input aria-label="Phone" placeholder="Phone" value={phone} onChange={(e) => setPhone(formatPhone(e.target.value))} className="input mt-0" />
          <input aria-label="Email" placeholder="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value.toLowerCase())} className="input mt-0" />
          <button type="submit" className="index-primary">Add</button>
          {addError && <p role="alert" className="detail-field-error is-wide">This person was not added. {addError}</p>}
        </form>
      )}

      {problem && <ActionError title="This person was not removed." detail={problem} onDismiss={() => setProblem(null)} />}
      {contacts.length === 0 && !adding && <p className="panel-text">No people saved for this company yet.</p>}
      {contacts.length > 0 && <div className="panel-rows">
        {contacts.map(c => editingId === c.id
          ? <ContactEditRow key={c.id} contact={c} onDone={() => { setEditingId(null); onChange() }} />
          : <div key={c.id} className="panel-row">
            <div className="is-main"><strong>{c.name}</strong>{c.role && <small>{c.role}</small>}
              {c.phone && <small><a href={`tel:${c.phone}`}>{c.phone}</a></small>}{c.email && <small><a href={`mailto:${c.email}`}>{c.email}</a></small>}</div>
            {canManageBids && <button type="button" className="records-pen" title="Edit" aria-label={`Edit ${c.name}`} onClick={() => setEditingId(c.id)}><UiIcon name="pen" /></button>}
            {canRemove && <button type="button" className="panel-remove" title="Remove" aria-label={`Remove ${c.name}`} onClick={() => setRemoving(c)}>×</button>}
          </div>)}
      </div>}

      {removing && (
        <ConfirmDialog
          title="Remove person"
          message={`Remove ${removing.name} from this company?`}
          confirmLabel="Remove"
          onConfirm={() => void removeContact(removing)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </Panel>
  )
}

function ContactEditRow({
  contact,
  onDone,
}: {
  contact: Contact
  onDone: () => void
}) {
  const { saver, invalid } = useAutosave(`contact:${contact.id}`, {
    label: 'Contact details',
    delay: 800,
    check: (field, value) => field === 'name' && !value ? 'Enter a name to save this.' : null,
    write: fields => checkedWrite(supabase!.from('contacts').update(fields).eq('id', contact.id).select('id').single()),
    onDiscard: () => setValues(asTyped(contact)),
  })
  const [values, setValues] = useState(() => asTyped({ ...contact, ...saver.drafts() }))
  function change(field: keyof typeof values, value: string) {
    setValues(current => ({ ...current, [field]: value }))
    saver.edit({ [field]: value.trim() || null })
  }

  return (
    <form
      onSubmit={async (e: FormEvent) => { e.preventDefault(); if (await saver.flush()) onDone() }}
      className="panel-fields contact-form"
    >
      <input placeholder="Name *" aria-label="Name" aria-invalid={!!invalid.name} value={values.name} onChange={(e) => change('name', e.target.value)} className="input mt-0" autoFocus />
      <input placeholder="Role" aria-label="Role" value={values.role} onChange={(e) => change('role', e.target.value)} className="input mt-0" />
      <input placeholder="Phone" aria-label="Phone" value={values.phone} onChange={(e) => change('phone', formatPhone(e.target.value))} className="input mt-0" />
      <input placeholder="Email" aria-label="Email" value={values.email} onChange={(e) => change('email', e.target.value.toLowerCase())} className="input mt-0" />
      <button type="submit" className="index-secondary">
        Done
      </button>
      {invalid.name && <p className="detail-field-error is-wide" role="alert">{invalid.name}</p>}
    </form>
  )
}

const asTyped = (contact: Contact) => ({ name: contact.name ?? '', role: contact.role ?? '', phone: contact.phone ?? '', email: contact.email ?? '' })
