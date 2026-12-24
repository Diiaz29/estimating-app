import { useEffect, useState, useSyncExternalStore } from 'react'
import { autosaveSummary, hasUnsavedEdits, saveEverything, subscribeAutosaves } from '../lib/autosave'

const WORDS = { idle: '', waiting: 'Saving…', saving: 'Saving…', saved: 'All changes saved', invalid: 'Fix the marked field to save it', failed: 'Not saved' }

/** The one place that says whether edits are saved, on every page. */
export default function SaveStatus() {
  const { status } = useSyncExternalStore(subscribeAutosaves, autosaveSummary)
  // "Saved" clears itself, so it never speaks for a page that saves another way.
  const [seen, setSeen] = useState(false)
  useEffect(() => {
    setSeen(false)
    if (status !== 'saved') return
    const timer = setTimeout(() => setSeen(true), 4000)
    return () => clearTimeout(timer)
  }, [status])

  useEffect(() => {
    const leaving = (event: BeforeUnloadEvent) => {
      if (!hasUnsavedEdits()) return
      void saveEverything()
      event.preventDefault()
      event.returnValue = ''
    }
    const saveNow = () => void saveEverything()
    const hidden = () => { if (document.visibilityState === 'hidden') saveNow() }
    window.addEventListener('beforeunload', leaving)
    window.addEventListener('online', saveNow)
    document.addEventListener('visibilitychange', hidden)
    return () => {
      window.removeEventListener('beforeunload', leaving)
      window.removeEventListener('online', saveNow)
      document.removeEventListener('visibilitychange', hidden)
    }
  }, [])

  return <span className={`save-status is-${status}`} role="status">{status === 'saved' && seen ? '' : WORDS[status]}</span>
}

/** Stays on screen, even on another page, until the edit is saved or dropped. */
export function SaveFailed() {
  const { failed } = useSyncExternalStore(subscribeAutosaves, autosaveSummary)
  if (!failed.length) return null
  const labels = failed.map(saver => saver.options.label).join(' and ')
  return <div className="save-bar save-bar-failed print:hidden" role="alert">
    <div>
      <strong>{labels} did not save</strong>
      <p>What you typed is kept. Check your connection, then try again.</p>
      <details><summary>Error details</summary>{failed.map(saver => saver.getSnapshot().error).join(' ')}</details>
    </div>
    <button type="button" className="index-secondary" onClick={() => failed.forEach(saver => saver.discard())}>Discard</button>
    <button type="button" className="index-primary" onClick={() => failed.forEach(saver => void saver.flush())}>Try again</button>
  </div>
}
