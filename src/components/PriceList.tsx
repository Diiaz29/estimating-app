import { useState, type ReactNode } from 'react'
import { fmtCost } from '../lib/format'
import { checkedAgo, priceState, sentenceCase, unitWords, type Priced } from '../lib/libraryPrices'
import { ListEmpty, ListGroup, ListSearch, ListViews } from './ListBits'
import UiIcon from './UiIcon'
import Found from './Found'
import '../libraries.css'

export interface PriceItem extends Priced { id: string; name: string; unit: string }
type View = 'all' | 'old' | 'missing'
const NO_IDS: ReadonlySet<string> = new Set()

/** Materials, hardware and finishes: find an item, keep its price right. */
export default function PriceList<T extends PriceItem>({ kind, items, staleDays, canEdit, addLabel, onAdd, onEdit, onCost, onStillGood, groupOf, detail, extra, searchText, placeholder, saveNote }: {
  kind: string
  items: T[]
  staleDays: number
  canEdit: boolean
  addLabel: string
  onAdd: () => void
  onEdit: (item: T) => void
  onCost: (item: T, cost: number | null) => void
  onStillGood: (item: T) => void
  groupOf: (item: T) => string
  detail: (item: T) => ReactNode
  extra: { label: string; of: (item: T) => ReactNode }
  searchText: (item: T) => string
  placeholder: string
  /** "Saving" or "Saved", next to the count */
  saveNote: string
}) {
  const [search, setSearch] = useState('')
  const [chosenView, setView] = useState<View>('all')
  const [chosenGroup, setGroup] = useState('')
  // A price that was just fixed stays in place until the tab changes, so the
  // next one to check doesn't jump under the pointer.
  const [kept, setKept] = useState(NO_IDS)
  const keep = (item: T) => setKept(current => new Set(current).add(item.id))

  const stateOf = (item: T) => priceState(item, staleDays)
  const old = items.filter(item => stateOf(item) === 'old').length
  const missing = items.filter(item => stateOf(item) === 'missing').length
  const groups = [...new Set(items.map(groupOf))]
  const group = groups.includes(chosenGroup) ? chosenGroup : ''
  const terms = search.trim().toLowerCase().split(/\s+/)
  const shown = items.filter(item => (chosenView === 'all' || stateOf(item) === chosenView || kept.has(item.id))
    && (!group || groupOf(item) === group)
    && terms.every(term => `${item.name} ${groupOf(item)} ${searchText(item)}`.toLowerCase().includes(term)))
  const narrowed = !!search.trim() || !!group
  const columns = canEdit ? 5 : 4

  return <>
    <div className="records-head">
      <p className="records-intro">
        <strong>{missing ? `${missing} without a price` : old ? `${old} to check` : 'Prices are up to date'}</strong>
        {missing > 0 && old > 0 && <span>{old} to check with the supplier</span>}
        <span>{items.length} in all</span>
        <span role="status">{saveNote}</span>
      </p>
      {canEdit && <div><button type="button" className="index-primary" onClick={onAdd}>{addLabel}</button></div>}
    </div>
    <section className="records open-list price-list" aria-label={kind}>
      <ListViews label="Which prices to show" view={chosenView} onChange={next => { setKept(NO_IDS); setView(next) }}
        views={[{ key: 'all', label: 'All', count: items.length }, { key: 'old', label: 'Check price', count: old }, { key: 'missing', label: 'No price', count: missing }]} />
      <div className="records-tools">
        <ListSearch label={`Search ${kind.toLowerCase()}`} placeholder={placeholder} value={search} onChange={setSearch} />
        {groups.length > 1 && <select aria-label="Category" value={group} onChange={event => setGroup(event.target.value)}>
          <option value="">Every category</option>{groups.map(name => <option key={name} value={name}>{sentenceCase(name)}</option>)}
        </select>}
        {narrowed && <button type="button" className="index-secondary" onClick={() => { setSearch(''); setGroup('') }}>Clear</button>}
      </div>
      {!shown.length ? <ListEmpty title={narrowed ? 'Nothing matches' : chosenView === 'old' ? 'No prices to check' : chosenView === 'missing' ? 'Everything has a price' : 'Nothing here yet'}>
        {narrowed ? 'Check the spelling, or look under All.' : chosenView === 'old' ? `A price comes back here ${staleDays} days after it was last set or confirmed.` : chosenView === 'missing' ? 'Items without a price can’t be priced into a bid, so they would show up here.' : 'Add the first one to use it in a bid.'}
      </ListEmpty> : <table>
        <thead><tr><th scope="col">Name</th><th scope="col" className="is-number">Price</th><th scope="col">{extra.label}</th><th scope="col">Last checked</th>{canEdit && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
        {groups.filter(name => shown.some(item => groupOf(item) === name)).map(name => <ListGroup key={name} columns={columns} title={sentenceCase(name)} note={shown.filter(item => groupOf(item) === name).length}>
          {shown.filter(item => groupOf(item) === name).map(item => {
            const state = stateOf(item)
            const more = detail(item)
            return <tr key={item.id}>
              <td className="is-name"><strong><Found query={search} words>{item.name}</Found></strong>{more && <small>{typeof more === 'string' ? <Found query={search} words>{more}</Found> : more}</small>}</td>
              <td className="is-number is-end">{canEdit ? <CostCell label={`Price of ${item.name}`} value={item.cost} onSave={cost => { keep(item); onCost(item, cost) }} /> : fmtCost(item.cost)}<small>{unitWords(item.unit)}</small></td>
              <td data-label={extra.label} className="is-muted">{extra.of(item)}</td>
              <td data-label="Last checked"><span className="price-age"><span className={state === 'old' ? 'is-due' : 'is-muted'}>{state === 'missing' ? 'Never priced' : checkedAgo(item.cost_updated_at)}</span>
                {canEdit && state === 'old' && <button type="button" className="records-quiet" title="The supplier still charges this" aria-label={`${item.name} still costs ${fmtCost(item.cost)}`} onClick={() => { keep(item); onStillGood(item) }}>Still good</button>}</span></td>
              {canEdit && <td className="is-action"><button type="button" className="records-pen" title={`Edit ${kind.toLowerCase()}`} aria-label={`Edit ${item.name}`} onClick={() => onEdit(item)}><UiIcon name="pen" /></button></td>}
            </tr>
          })}
        </ListGroup>)}
      </table>}
    </section>
  </>
}

/** Click a price to change just the number. Enter or clicking away saves, Escape puts it back. */
function CostCell({ value, onSave, label }: { label: string; value: number | null; onSave: (value: number | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null)
  if (draft === null) return <button type="button" className={`price-button${value == null ? ' is-missing' : ''}`} title="Change this price"
    aria-label={`${label}: ${value == null ? 'not set' : fmtCost(value)}`} onClick={() => setDraft(value == null ? '' : String(value))}>{value == null ? 'Set price' : fmtCost(value)}</button>
  return <input autoFocus className="price-input" type="number" step="any" min="0" inputMode="decimal" aria-label={label} value={draft}
    onFocus={event => event.target.select()} onChange={event => setDraft(event.target.value)}
    onBlur={event => {
      if (!event.currentTarget.reportValidity()) return
      const next = draft === '' ? null : Number(draft)
      setDraft(null)
      if (next !== value) onSave(next)
    }}
    onKeyDown={event => { if (event.key === 'Enter') event.currentTarget.blur(); if (event.key === 'Escape') setDraft(null) }} />
}
