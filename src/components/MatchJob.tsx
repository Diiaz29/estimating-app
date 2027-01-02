import { useState } from 'react'
import { ListSearch } from './ListBits'
import Modal from './Modal'
import Found from './Found'
import '../finances.css'

export interface MatchChoice { id: string; name: string; about: string; /** Already matched to something else, so it can't be chosen here. */ taken?: string }

/** Choosing the one thing that goes with another: a job on the other side, or a receipt for a purchase. */
export default function MatchJob({ title, description, choices, current, saving, error, onPick, onNone, noneLabel, findLabel = 'Find a job', nothing = 'No job matches that name.', onClose }: {
  title: string; description: string; choices: MatchChoice[]; current?: string; saving: boolean; error: string | null
  onPick: (id: string) => void; onNone?: () => void; noneLabel?: string; findLabel?: string; nothing?: string; onClose: () => void
}) {
  const [text, setText] = useState('')
  const find = text.trim().toLowerCase()
  const shown = choices.filter(c => `${c.name} ${c.about}`.toLowerCase().includes(find))
  return <Modal title={title} description={description} onClose={onClose} className="match-job">
    <ListSearch label={findLabel} placeholder={findLabel} value={text} onChange={setText} />
    {shown.length ? <ul>{shown.map(c => <li key={c.id}><button type="button" disabled={saving || !!c.taken} aria-pressed={c.id === current} onClick={() => onPick(c.id)}>
      <b><Found query={text}>{c.name}</Found></b><span>{c.taken ? `Already matched to ${c.taken}` : c.id === current ? `${c.about}, matched now` : c.about}</span></button></li>)}</ul> : <p className="fin-quiet">{nothing}</p>}
    {error && <p className="fin-quiet" role="alert">{error}</p>}
    <div className="app-modal-actions">{onNone && <button type="button" className="index-secondary" disabled={saving} onClick={onNone}>{noneLabel}</button>}
      <button type="button" className="index-secondary" onClick={onClose}>Close</button></div>
  </Modal>
}
