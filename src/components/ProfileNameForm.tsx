import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { checkedWrite } from '../lib/saveQueue'
import { useAutosave } from '../lib/useAutosave'
import type { Profile } from '../lib/types'

interface Name { first: string; last: string }

export default function ProfileNameForm({ profile, onSaved, inline = false }: {
  profile: Profile
  onSaved: () => void | Promise<void>
  inline?: boolean
}) {
  // First and last name are saved together, so they are one draft.
  const { saver, invalid, status } = useAutosave(`profile-name:${profile.id}`, {
    label: 'Name',
    delay: null,
    check: (_field, value) => {
      const { first, last } = value as Name
      return first.trim() && last.trim() ? null : 'Enter first and last name to save this.'
    },
    write: async ({ name }) => {
      const { first, last } = name as Name
      await checkedWrite(supabase!.rpc('set_profile_name', {
        p_user_id: profile.id, p_first_name: first.trim(), p_last_name: last.trim(),
      }))
      await onSaved()
    },
    onDiscard: () => setName({ first: profile.first_name ?? '', last: profile.last_name ?? '' }),
  })
  const [name, setName] = useState<Name>(() => (saver.drafts().name as Name | undefined) ?? { first: profile.first_name ?? '', last: profile.last_name ?? '' })
  function change(fields: Partial<Name>) {
    const next = { ...name, ...fields }
    setName(next)
    saver.edit({ name: next })
  }

  return (
    <form onSubmit={event => { event.preventDefault(); void saver.flush() }} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) saver.leave() }}
      aria-label={`Name for ${profile.email}`} className={inline ? 'team-name-form' : 'construction-profile-name-panel space-y-4'}>
      {!inline && <div>
        <h2 className="text-base font-semibold">Your name</h2>
        <p className="text-sm text-slate-500">{profile.email}</p>
      </div>}
      {!inline && <p className="text-sm text-slate-500">Used in team lists and card assignments.</p>}
      <div className={inline ? 'team-name-fields' : 'grid gap-4 sm:grid-cols-2'}>
        <label className="block"><span className={inline ? 'sr-only' : undefined}>First name</span>
          <input className="input" placeholder={inline ? 'First name' : undefined} autoComplete="given-name" maxLength={80} aria-invalid={!!invalid.name} value={name.first} onChange={e => change({ first: e.target.value })} />
        </label>
        <label className="block"><span className={inline ? 'sr-only' : undefined}>Last name</span>
          <input className="input" placeholder={inline ? 'Last name' : undefined} autoComplete="family-name" maxLength={80} aria-invalid={!!invalid.name} value={name.last} onChange={e => change({ last: e.target.value })} />
        </label>
      </div>
      {invalid.name && <p role="alert" className="detail-field-error">{invalid.name}</p>}
      {!inline && status === 'saved' && <p className="text-sm text-emerald-700">Name saved.</p>}
    </form>
  )
}
