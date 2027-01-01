import { useMemo, useState } from 'react'
import { assemblyCategory, assemblyProductNumber } from '../lib/assemblySearch'
import { filterCatalog, pickerCatalog, validQuantity, type AssemblyPick } from '../lib/assemblyPicker'
import type { Assembly } from '../lib/types'
import Modal from './Modal'
import Found from './Found'
import '../assembly-picker.css'

export default function AssemblyPicker({ assemblies, room, onAdd, onClose }: {
  assemblies: Assembly[]
  room: string
  onAdd: (picks: AssemblyPick[]) => void
  onClose: () => void
}) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('')
  const [quantities, setQuantities] = useState<Record<string, string>>({})
  const [review, setReview] = useState(false)
  const catalog = useMemo(() => pickerCatalog(assemblies), [assemblies])
  const categories = [...new Set(catalog.map(assemblyCategory))]
  const selected = catalog.filter(a => quantities[a.id] !== undefined)
  const valid = selected.every(a => validQuantity(quantities[a.id]))
  const reviewing = review && selected.length > 0
  const visible = reviewing ? selected : filterCatalog(catalog, category, search)
  const find = reviewing ? '' : search
  function setQty(id: string, value?: string) {
    const next = { ...quantities }
    if (value === undefined) {
      delete next[id]
      if (!Object.keys(next).length) setReview(false)
    } else next[id] = value
    setQuantities(next)
  }
  function add() {
    if (!selected.length || !valid) return
    onAdd(selected.map(a => ({ assemblyId: a.id, quantity: Number(quantities[a.id]) })))
    onClose()
  }

  return <Modal title="Add assemblies" className="assembly-picker print:hidden" onClose={onClose}>
    <div className="assembly-filters">
      <strong>{room}</strong>
      <button type="button" aria-pressed={reviewing} className="index-secondary" disabled={!selected.length}
        onClick={() => setReview(!reviewing)}>{reviewing ? 'Back to library' : 'Review selected'} ({selected.length})</button>
      {!reviewing && <>
        <input type="search" data-modal-autofocus aria-label="Search assemblies" placeholder="Product number or name"
          className="input" value={search} onChange={e => setSearch(e.target.value)} />
        <select className="input" aria-label="Assembly category" value={category} onChange={e => setCategory(e.target.value)}>
          <option value="">All categories</option>
          {categories.map(cat => <option key={cat} value={cat}>{cat}</option>)}
        </select>
      </>}
    </div>
    <div className="assembly-results" key={JSON.stringify([reviewing, category, search])}>
      {!visible.length && <p>No matching assemblies.</p>}
      {visible.map(a => {
        const number = assemblyProductNumber(a)
        const label = [number, a.name].filter(Boolean).join(' · ')
        const qty = quantities[a.id]
        const picked = qty !== undefined
        return <div className="assembly-choice" key={a.id} data-selected={picked}>
          <label>
            <input type="checkbox" checked={picked} onChange={e => setQty(a.id, e.target.checked ? '1' : undefined)} />
            <span><Found query={find} words>{a.name}</Found><small><Found query={find} words>{[number, assemblyCategory(a)].filter(Boolean).join(' · ')}</Found></small></span>
          </label>
          <input type="number" className="input" min="0" step="any" placeholder="Qty" aria-label={'Quantity for ' + label}
            aria-invalid={picked && !validQuantity(qty)} value={qty ?? ''}
            onFocus={event => event.currentTarget.select()}
            onChange={e => setQty(a.id, e.target.value)}
            onBlur={e => { if (!e.target.value) setQty(a.id) }}
            onKeyDown={e => { if (e.key === 'Enter') add() }} />
          <span>{a.pricing_unit}</span>
        </div>
      })}
    </div>
    <div className="app-modal-actions">
      {!valid && <span role="alert">Enter a positive quantity or uncheck the item.</span>}
      <button type="button" className="index-secondary" onClick={onClose}>Cancel</button>
      <button type="button" className="index-primary" disabled={!valid || !selected.length} onClick={add}>Add selected assemblies</button>
    </div>
  </Modal>
}
