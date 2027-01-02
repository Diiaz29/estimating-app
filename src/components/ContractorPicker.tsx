import { useEffect, useId, useRef, useState } from 'react'
import type { Customer } from '../lib/types'
import UiIcon from './UiIcon'
import Found from './Found'

/** A drop-down that takes more than one contractor. It opens in place, so a
 * scrolling dialog never cuts it off. */
export default function ContractorPicker({ customers, selected, onChange, disabled }: {
  customers: Pick<Customer, 'id' | 'company'>[]
  selected: string[]
  onChange: (ids: string[]) => void
  disabled?: boolean
}) {
  const id = useId()
  const box = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [search, setSearch] = useState('')

  useEffect(() => {
    if (!open) return
    const outside = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  const words = search.trim().toLowerCase()
  const shown = customers.filter(c => c.company.toLowerCase().includes(words))
  const picked = customers.filter(c => selected.includes(c.id))
  const toggle = (customer: string) => onChange(selected.includes(customer) ? selected.filter(s => s !== customer) : [...selected, customer])
  function close() {
    setOpen(false)
    button.current?.focus()
  }

  return (
    <div ref={box} className="contractor-picker" role="group" aria-labelledby={`${id}-label`}
      onBlur={e => { if (e.relatedTarget && !e.currentTarget.contains(e.relatedTarget as Node)) setOpen(false) }}
      onKeyDown={e => { if (open && e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close() } }}>
      <p id={`${id}-label`} className="new-bid-label">Who are you bidding to?</p>
      <button ref={button} type="button" className="input contractor-picker-button" disabled={disabled} aria-expanded={open} aria-controls={`${id}-list`}
        aria-labelledby={`${id}-label ${id}-value`} onClick={() => { setSearch(''); setOpen(!open) }}>
        <span id={`${id}-value`}>{picked.length ? picked.map(c => c.company).join(', ') : 'Choose contractors'}</span>
        <UiIcon name={open ? 'up' : 'down'} />
      </button>
      {open && <div id={`${id}-list`} className="contractor-picker-list">
        <input type="search" className="input" placeholder="Search contractors" aria-label="Search contractors" autoFocus value={search}
          onChange={e => setSearch(e.target.value)}
          onKeyDown={e => {
            if (e.key !== 'Enter') return
            // Enter picks the one match. It must never create the bid.
            e.preventDefault()
            if (words && shown.length === 1) { toggle(shown[0].id); setSearch('') }
          }} />
        <ul>
          {shown.map(c => <li key={c.id}><label>
            <input type="checkbox" checked={selected.includes(c.id)} onChange={() => toggle(c.id)} />
            <span><Found query={search}>{c.company}</Found></span>
          </label></li>)}
        </ul>
        {!shown.length && <p className="detail-hint">No contractor matches “{search.trim()}”.</p>}
        <div className="contractor-picker-end">
          <span role="status">{picked.length ? `${picked.length} picked` : 'Pick as many as you need'}</span>
          <button type="button" className="index-secondary" onClick={close}>Done</button>
        </div>
      </div>}
    </div>
  )
}
