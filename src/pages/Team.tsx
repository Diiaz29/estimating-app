import Loading from '../components/Loading'
import UiIcon from '../components/UiIcon'
import { useEffect, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../lib/supabase'
import { checkedWrite } from '../lib/saveQueue'
import { useAutosave } from '../lib/useAutosave'
import { useAuth } from '../lib/auth'
import ConfirmDialog from '../components/ConfirmDialog'
import SignaturePad from '../components/SignaturePad'
import ProfileNameForm from '../components/ProfileNameForm'
import { profileName } from '../lib/profileName'
import type { Profile, Role } from '../lib/types'
import ShopWorkers from '../components/ShopWorkers'

export default function Team() {
  const { isAdmin, profile: me, refreshProfile } = useAuth()
  const [profiles, setProfiles] = useState<Profile[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [removing, setRemoving] = useState<Profile | null>(null)
  const [resetting, setResetting] = useState<Profile | null>(null)
  const [resetMessage, setResetMessage] = useState<string | null>(null)

  async function load() {
    const { data, error } = await supabase!.from('profiles').select('*').order('created_at')
    if (error) setError(error.message)
    else setProfiles(data as Profile[])
  }

  useEffect(() => {
    void load()
  }, [])

  if (!isAdmin) {
    return (
      <p className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
        Admins only.
      </p>
    )
  }
  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!profiles) return <Loading />

  async function setRole(p: Profile, role: Role) {
    const { error } = await supabase!.from('profiles').update({ role }).eq('id', p.id)
    if (error) setError(error.message)
    else void load()
  }

  async function removeUser(p: Profile) {
    setRemoving(null)
    const { error } = await supabase!.functions.invoke('delete-user', {
      body: { user_id: p.id },
    })
    if (error) {
      let message = error.message
      try {
        const ctx = (error as { context?: Response }).context
        if (ctx) {
          const body = await ctx.json()
          if (body?.error) message = body.error
        }
      } catch {
        /* keep the generic message */
      }
      setError(message)
    } else void load()
  }

  const admins = profiles.filter((p) => p.role === 'admin')

  return (
    <div className="zaid-page zaid-team space-y-4">
      <div>
        <h1 className="text-lg font-semibold tracking-tight">Team</h1>
        <p className="mt-1 text-sm text-slate-500">
          <span className="font-medium">Admin</span> — everything.{' '}
          <span className="font-medium">Estimator</span> — create and edit bids, estimates,
          contractors; no deleting. <span className="font-medium">PM</span> — manage schedules,
          order checkboxes, and receipts; everything else view-only.{' '}
          <span className="font-medium">Office</span> — set up bids and jobs, reconcile receipts, and review team time. <span className="font-medium">Viewer</span> — look, don't touch. New people start as
          estimators. <span className="font-medium">Shop</span> — Viewer access plus a shared time clock with a separate name and timer for each worker.
        </p>
      </div>

      <AddUserForm onCreated={() => void load()} />
      {resetMessage && <p role="status" className="text-sm text-emerald-700">{resetMessage}</p>}

      {me && <MySignatureCard me={profiles.find((p) => p.id === me.id) ?? me} onSaved={() => void load()} />}
      <CardsSection profiles={profiles} />
      <ShopWorkers profiles={profiles} />

      <div className="overflow-hidden rounded-lg border-2 border-slate-800 bg-white">
        {profiles.map((p, i) => {
          const lastAdmin = p.role === 'admin' && admins.length === 1
          return (
            <div
              key={p.id}
              className={`team-member-row flex flex-wrap items-center gap-3 px-4 py-3 ${i > 0 ? 'border-t border-slate-200' : ''}`}
            >
              <div className="team-member-identity min-w-0">
                <div className="text-sm font-medium">{p.email}
                {p.id === me?.id && <span className="ml-2 text-xs text-slate-400">(you)</span>}
                </div>
              </div>
              <ProfileNameForm profile={p} inline onSaved={async () => { await load(); if (p.id === me?.id) await refreshProfile() }} />
              <div className="team-role-options flex gap-1.5" role="group" aria-label={`Role for ${p.email}`}>
                {(['shop', 'viewer', 'office', 'pm', 'estimator', 'admin'] as Role[]).map((r) => (
                  <button
                    key={r}
                    aria-pressed={p.role === r}
                    disabled={lastAdmin && r !== 'admin'}
                    title={
                      lastAdmin && r !== 'admin'
                        ? 'The last admin can’t be demoted — promote someone else first.'
                        : undefined
                    }
                    onClick={() => p.role !== r && void setRole(p, r)}
                    className={`rounded-md border px-3 py-1.5 font-mono text-xs uppercase tracking-wider disabled:opacity-40 disabled:cursor-not-allowed ${
                      p.role === r
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-600 hover:border-slate-500'
                    }`}
                  >
                    {r}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() => { setResetMessage(null); setResetting(p) }}
                className="rounded-md border border-slate-300 px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-slate-100"
              >
                Reset password
              </button>
              {p.id !== me?.id && (
                <button
                  onClick={() => setRemoving(p)}
                  className="text-xs text-slate-400 hover:text-red-600"
                >
                  remove
                </button>
              )}
            </div>
          )
        })}
      </div>

      {resetting && (
        <ResetPasswordForm
          profile={resetting}
          onCancel={() => setResetting(null)}
          onReset={() => {
            setResetMessage(`Password reset for ${resetting.email}. Share the new password with them.`)
            setResetting(null)
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Remove team member"
          message={`Remove ${removing.email}'s login? They'll no longer be able to sign in. Bids and contractors they worked on are untouched.`}
          confirmLabel="Remove"
          onConfirm={() => void removeUser(removing)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  )
}

function ResetPasswordForm({ profile, onCancel, onReset }: { profile: Profile; onCancel: () => void; onReset: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    dialog.current?.showModal()
  }, [])

  async function submit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setError(null)
    if (password !== confirmation) return setError('The passwords do not match.')
    if (password.length < 8 || password.length > 128 || !password.trim()) return setError('Use between 8 and 128 characters.')
    setBusy(true)
    try {
      const { data, error: resetError } = await supabase!.functions.invoke('reset-user-password', {
        body: { user_id: profile.id, password },
      })
      if (resetError) {
        let message = resetError.message
        try {
          const response = (resetError as { context?: Response }).context
          if (response) message = (await response.json()).error ?? message
        } catch { /* keep the original error */ }
        setError(message)
      } else if (!data?.success) {
        setError('Could not reset the password. Please try again.')
      } else {
        setPassword('')
        setConfirmation('')
        onReset()
      }
    } catch {
      setError('Could not connect. Please try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <dialog ref={dialog} aria-labelledby="reset-password-title" className="team-password-dialog w-full max-w-sm rounded-xl p-6" onCancel={(e) => { e.preventDefault(); if (!busy) onCancel() }}>
      <form onSubmit={submit} className="space-y-4">
        <div>
          <h2 id="reset-password-title" className="text-lg font-semibold">Reset password</h2>
          <p className="mt-1 break-all text-sm text-slate-500">{profile.email}</p>
        </div>
        <p className="text-sm text-slate-500">Their current password will stop working. Share the new password with them after saving.</p>
        <label className="block">
          <span className="mb-1 block text-sm">New password</span>
          <input autoFocus type="password" autoComplete="new-password" required minLength={8} maxLength={128} disabled={busy} className="input w-full" value={password} onChange={(e) => setPassword(e.target.value)} />
        </label>
        <label className="block">
          <span className="mb-1 block text-sm">Confirm new password</span>
          <input type="password" autoComplete="new-password" required minLength={8} maxLength={128} disabled={busy} className="input w-full" value={confirmation} onChange={(e) => setConfirmation(e.target.value)} />
        </label>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" disabled={busy} onClick={onCancel} className="rounded-md border border-slate-300 px-4 py-2 text-sm">Cancel</button>
          <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">{busy ? 'Resetting…' : 'Reset password'}</button>
        </div>
      </form>
    </dialog>
  )
}

interface Card {
  id: string
  name: string
  owner_id: string | null
  active: boolean
  sort_order: number
}

/** Company cards / payment methods and who carries each one. Admin-only. */
function CardsSection({ profiles }: { profiles: Profile[] }) {
  const [cards, setCards] = useState<Card[]>([])
  const [newName, setNewName] = useState('')
  const [newOwner, setNewOwner] = useState('')
  const [err, setErr] = useState<string | null>(null)

  async function load() {
    const { data } = await supabase!.from('payment_methods').select('*').order('sort_order').order('name')
    setCards((data ?? []) as Card[])
  }
  useEffect(() => {
    void load()
  }, [])

  async function add(e: FormEvent) {
    e.preventDefault()
    const name = newName.trim()
    if (!name) return
    const { error } = await supabase!.from('payment_methods').insert({
      name,
      owner_id: newOwner || null,
      sort_order: (cards[cards.length - 1]?.sort_order ?? 0) + 10,
    })
    if (error) setErr(error.message.includes('duplicate') ? 'That card name already exists.' : error.message)
    else {
      setNewName('')
      setNewOwner('')
      setErr(null)
      void load()
    }
  }

  async function patch(c: Card, fields: Partial<Card>) {
    const { error } = await supabase!.from('payment_methods').update(fields).eq('id', c.id)
    if (error) setErr(error.message.includes('duplicate') ? 'That card name already exists.' : error.message)
    else void load()
  }

  async function remove(c: Card) {
    const { error } = await supabase!.from('payment_methods').delete().eq('id', c.id)
    // FK from receipts is "set null", so delete always succeeds — retire is the gentler option
    if (error) setErr(error.message)
    else void load()
  }

  const who = (id: string | null) => {
    const person = profiles.find((p) => p.id === id)
    return person ? profileName(person) : null
  }

  return (
    <section>
      <h2 className="mb-2 font-mono text-xs uppercase tracking-widest text-slate-500">
        Cards & payment methods — who carries what
      </h2>
      <div className="rounded-lg border-2 border-slate-800 bg-white">
        {cards.map((c, i) => (
          <div key={c.id} className={`construction-card-row flex flex-wrap items-center gap-2 px-4 py-2 ${i > 0 ? 'border-t border-slate-100' : ''} ${c.active ? '' : 'opacity-50'}`}>
            <input
              defaultValue={c.name}
              onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== c.name && void patch(c, { name: e.target.value.trim() })}
              onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
              className="min-w-0 flex-1 basis-40 rounded border border-transparent px-2 py-1 text-sm font-medium hover:border-slate-200 focus:border-slate-800 focus:outline-none"
            />
            <label className="flex items-center gap-1.5 text-xs text-slate-500">
              carried by
              <select
                value={c.owner_id ?? ''}
                onChange={(e) => void patch(c, { owner_id: e.target.value || null })}
                className="input mt-0 w-auto py-1 text-sm"
              >
                <option value="">— shared / nobody —</option>
                {profiles.map((p) => (
                  <option key={p.id} value={p.id}>{profileName(p)}</option>
                ))}
              </select>
            </label>
            <div className="construction-card-actions">
            <button
              onClick={() => void patch(c, { active: !c.active })}
              className="text-xs text-slate-400 hover:text-slate-900"
              title={c.active ? 'Hide from pickers; old receipts keep it' : 'Bring it back'}
            >
              {c.active ? 'retire' : 'unretire'}
            </button>
            <button onClick={() => void remove(c)} className="px-1 text-lg leading-none text-slate-300 hover:text-red-600" title="Delete — receipts on this card lose the link">
              ×
            </button>
            </div>
          </div>
        ))}
        <form onSubmit={add} className={`construction-card-row flex flex-wrap items-center gap-2 px-4 py-2.5 ${cards.length > 0 ? 'border-t border-slate-200' : ''}`}>
          <input
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder='new card — e.g. "Visa 4421"'
            className="input mt-0 min-w-0 flex-1 basis-40 py-1.5"
          />
          <label className="flex items-center gap-1.5 text-xs text-slate-500">
            carried by
          <select value={newOwner} onChange={(e) => setNewOwner(e.target.value)} className="input mt-0 w-auto py-1 text-sm">
            <option value="">— shared / nobody —</option>
            {profiles.map((p) => (
              <option key={p.id} value={p.id}>{profileName(p)}</option>
            ))}
          </select>
          </label>
          <button type="submit" disabled={!newName.trim()} className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-40">
            + Add card
          </button>
        </form>
        {err && <p className="border-t border-slate-100 px-4 py-2 text-sm text-red-600">{err}</p>}
        <p className="border-t border-slate-100 px-4 py-2 text-xs text-slate-500">
          When someone uploads a receipt it defaults to their card. One card = no picker for them.
          No card = the receipt gets flagged for the office to sort out.{' '}
          {cards.filter((c) => c.owner_id).length > 0 && (
            <>Assigned: {cards.filter((c) => c.owner_id && c.active).map((c) => `${c.name} → ${who(c.owner_id)}`).join(', ')}.</>
          )}
        </p>
      </div>
    </section>
  )
}

function AddUserForm({ onCreated }: { onCreated: () => void }) {
  const [open, setOpen] = useState(false)
  const [firstName, setFirstName] = useState('')
  const [lastName, setLastName] = useState('')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [okMsg, setOkMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    if (!firstName.trim() || !lastName.trim()) return setError('Enter first and last name.')
    setBusy(true)
    setError(null)
    const { data, error } = await supabase!.functions.invoke('create-user', {
      body: { email: email.trim().toLowerCase(), password, first_name: firstName.trim(), last_name: lastName.trim() },
    })
    setBusy(false)
    if (error) {
      // Pull the real message out of the function's response when there is one
      let message = error.message
      try {
        const ctx = (error as { context?: Response }).context
        if (ctx) {
          const body = await ctx.json()
          if (body?.error) message = body.error
        }
      } catch {
        /* keep the generic message */
      }
      setError(message)
      return
    }
    setOkMsg(`${data.email} can now sign in.`)
    setEmail('')
    setFirstName('')
    setLastName('')
    setPassword('')
    onCreated()
    setTimeout(() => setOkMsg(null), 5000)
  }

  if (!open) {
    return (
      <div className="flex items-center gap-3">
        <button
          onClick={() => setOpen(true)}
          className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-slate-700"
        >
          + Add user
        </button>
        {okMsg && <span className="text-sm font-medium text-emerald-600">{okMsg} ✓</span>}
      </div>
    )
  }

  return (
    <form
      onSubmit={handleSubmit}
      className="space-y-3 rounded-lg border-2 border-slate-800 bg-white p-4"
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-sm">First name</span>
          <input autoComplete="given-name" required maxLength={80} disabled={busy} value={firstName} onChange={e => setFirstName(e.target.value)} className="input" />
        </label>
        <label className="block">
          <span className="text-sm">Last name</span>
          <input autoComplete="family-name" required maxLength={80} disabled={busy} value={lastName} onChange={e => setLastName(e.target.value)} className="input" />
        </label>
        <label className="block">
          <span className="font-mono text-xs uppercase tracking-widest text-slate-500">Email</span>
          <input
            type="email"
            required
            autoFocus
            value={email}
            onChange={(e) => setEmail(e.target.value.toLowerCase())}
            className="input"
          />
        </label>
        <label className="block">
          <span className="font-mono text-xs uppercase tracking-widest text-slate-500">
            Temporary password (8+ characters)
          </span>
          <input
            type="text"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="input font-mono"
          />
        </label>
      </div>
      <p className="text-xs text-slate-500">
        Share the email and temporary password with them however you like — they sign in at this
        same web address.
      </p>
      {error && (
        <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>
      )}
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={() => setOpen(false)}
          className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={busy}
          className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50"
        >
          {busy ? 'Creating…' : 'Create login'}
        </button>
      </div>
    </form>
  )
}

/** Draw and save your own signature — it prints on the proposals and change
 *  orders you author. Stored on your profile as a small PNG. */
interface Signer { name: string; title: string }

function MySignatureCard({ me, onSaved }: { me: Profile; onSaved: () => void }) {
  const [drawing, setDrawing] = useState(false)
  const [drawn, setDrawn] = useState<string | null>(null)
  const { saver } = useAutosave(`signer:${me.id}`, {
    label: 'Printed name and title',
    delay: null,
    write: async ({ signer }) => {
      const { name, title } = signer as Signer
      await checkedWrite(supabase!.rpc('set_my_signature', { p_data: me.signature_data ?? '', p_name: name.trim(), p_title: title.trim() }))
      onSaved()
    },
    onDiscard: () => setSigner({ name: me.signer_name ?? '', title: me.signer_title ?? '' }),
  })
  const [signer, setSigner] = useState<Signer>(() => (saver.drafts().signer as Signer | undefined) ?? { name: me.signer_name ?? '', title: me.signer_title ?? '' })
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!saver.hasDrafts()) setSigner({ name: me.signer_name ?? '', title: me.signer_title ?? '' })
  }, [me.signer_name, me.signer_title, saver])

  function change(fields: Partial<Signer>) {
    const next = { ...signer, ...fields }
    setSigner(next)
    saver.edit({ signer: next })
  }

  /** A string replaces the saved drawing and null removes it. */
  async function save(data: string | null) {
    // The name and title go in the same write, so let theirs finish first.
    await saver.flush()
    setBusy(true)
    setMsg(null)
    const { error } = await supabase!.rpc('set_my_signature', { p_data: data ?? '', p_name: signer.name.trim(), p_title: signer.title.trim() })
    setBusy(false)
    if (error) return setMsg(error.message)
    setDrawing(false)
    setDrawn(null)
    setMsg('Saved.')
    setTimeout(() => setMsg(null), 3000)
    onSaved()
  }

  // a photo of a paper signature works too — shrink it so the profile stays small
  async function fromFile(file: File) {
    const bmp = await createImageBitmap(file)
    const scale = Math.min(1, 900 / bmp.width)
    const c = document.createElement('canvas')
    c.width = Math.round(bmp.width * scale)
    c.height = Math.round(bmp.height * scale)
    c.getContext('2d')!.drawImage(bmp, 0, 0, c.width, c.height)
    bmp.close()
    await save(c.toDataURL('image/png'))
  }

  return (
    <section className="rounded-lg border-2 border-slate-800 bg-white p-4">
      <div className="team-signature-layout flex flex-wrap items-start gap-4">
        <div className="team-signature-preview flex h-24 w-56 items-center justify-center overflow-hidden rounded border border-slate-200 bg-slate-50">
          {me.signature_data ? (
            <img src={me.signature_data} alt="Your signature" className="max-h-full max-w-full object-contain" />
          ) : (
            <span className="text-xs text-slate-400">no signature yet</span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <div className="font-semibold">Your signature</div>
          <div className="mt-0.5 text-sm text-slate-500">
            Prints in the vendor box on the work authorization and change orders you create, with your
            name and title under the line.
          </div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <label className="block">
              <span className="font-mono text-xs uppercase tracking-widest text-slate-500">Printed name</span>
              <input value={signer.name} onChange={(e) => change({ name: e.target.value })} onBlur={() => saver.leave()} placeholder="Brandon Diaz" className="input mt-0.5" />
            </label>
            <label className="block">
              <span className="font-mono text-xs uppercase tracking-widest text-slate-500">Title</span>
              <input value={signer.title} onChange={(e) => change({ title: e.target.value })} onBlur={() => saver.leave()} placeholder="Owner" className="input mt-0.5" />
            </label>
          </div>
          {drawing && (
            <div className="mt-3">
              <SignaturePad onChange={setDrawn} />
            </div>
          )}
          <div className="mt-3 flex flex-wrap items-center gap-2">
            {drawing ? (
              <>
                <button
                  onClick={() => void save(drawn)}
                  disabled={busy || !drawn}
                  className="rounded-md bg-emerald-700 px-3 py-2 text-sm font-semibold text-white hover:bg-emerald-600 disabled:bg-slate-400"
                >
                  {busy ? 'Saving…' : <><UiIcon name="check" /> Save signature</>}
                </button>
                <button onClick={() => { setDrawing(false); setDrawn(null) }} className="rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
                  Cancel
                </button>
              </>
            ) : (
              <>
                <button onClick={() => setDrawing(true)} className="rounded-md bg-slate-900 px-3 py-2 text-sm font-semibold text-white hover:bg-slate-700">
                  <UiIcon name="pen" /> {me.signature_data ? 'Draw a new one' : 'Draw signature'}
                </button>
                <label className="cursor-pointer rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-600 hover:bg-slate-100">
                  upload a photo
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    className="file-upload-input"
                    onChange={(e) => {
                      const f = e.target.files?.[0]
                      if (f) void fromFile(f)
                      e.target.value = ''
                    }}
                  />
                </label>
                {me.signature_data && (
                  <button onClick={() => void save(null)} className="text-xs text-slate-400 underline decoration-dotted hover:text-red-600">
                    remove signature
                  </button>
                )}
              </>
            )}
            {msg && <span className={`text-sm ${msg === 'Saved.' ? 'text-emerald-700' : 'text-red-600'}`}>{msg}</span>}
          </div>
        </div>
      </div>
    </section>
  )
}
