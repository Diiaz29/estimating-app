import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { notifyProjectChanged } from '../lib/projectEvents'
import { checkedWrite } from '../lib/saveQueue'
import { supabase } from '../lib/supabase'
import { useAutosave } from '../lib/useAutosave'
import UiIcon from './UiIcon'

/** The project's name in the heading, with a pencil to change it. Leaving the box or pressing Enter saves; Escape puts it back. */
export default function ProjectName({ bidId, name, canEdit }: { bidId: string; name: string; canEdit: boolean }) {
  const [typed, setTyped] = useState<string | null>(null)
  // What was just saved, shown until the reloaded project says the same
  const [saved, setSaved] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const pencil = useRef<HTMLButtonElement>(null)
  const box = useRef<HTMLTextAreaElement>(null)
  const { saver } = useAutosave(`bid-name:${bidId}`, {
    label: 'Project name',
    delay: null,
    write: async fields => {
      await checkedWrite(supabase!.from('bids').update(fields).eq('id', bidId).select('id').single())
      notifyProjectChanged()
    },
    onDiscard: () => setSaved(null),
  })
  useEffect(() => setSaved(null), [name])
  const shown = saved ?? (saver.drafts().name as string | undefined) ?? name

  function open() {
    flushSync(() => { setError(false); setTyped(shown) })
    box.current?.focus()
    box.current?.select()
  }
  function close(refocus: boolean) {
    flushSync(() => { setError(false); setTyped(null) })
    if (refocus) pencil.current?.focus()
  }
  function save(refocus: boolean) {
    if (typed === null) return
    const next = typed.trim()
    if (!next) return setError(true)
    if (next !== shown) {
      setSaved(next)
      saver.edit({ name: next })
      void saver.flush()
    }
    close(refocus)
  }

  if (typed === null) return <div className="project-title">
    <h1>{shown}</h1>
    {canEdit && <button ref={pencil} type="button" className="index-secondary project-rename" aria-label="Edit project name" title="Edit project name" onClick={open}><UiIcon name="pen" /></button>}
  </div>
  return <div className="project-title is-editing">
    <h1 className="sr-only">{shown}</h1>
    <textarea ref={box} rows={1} aria-label="Project name" aria-invalid={error} aria-describedby={error ? 'project-name-error' : undefined} value={typed}
      onChange={e => { setTyped(e.target.value.replace(/\s*\n\s*/g, ' ')); setError(false) }}
      onBlur={() => save(false)}
      onKeyDown={e => {
        if (e.nativeEvent.isComposing) return
        if (e.key === 'Enter') { e.preventDefault(); save(true) }
        if (e.key === 'Escape') { e.preventDefault(); close(true) }
      }} />
    {error && <p id="project-name-error" role="alert">Enter a project name to save this.</p>}
  </div>
}
