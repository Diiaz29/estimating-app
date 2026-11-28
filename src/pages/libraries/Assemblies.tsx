import { assemblyCategory, assemblyProductNumber, matchesAssembly } from '../../lib/assemblySearch'
import LibraryCategories from '../../components/LibraryCategories'
import Modal from '../../components/Modal'
import UiIcon from '../../components/UiIcon'
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import type { Assembly } from '../../lib/types'
import { GroupTitle } from '../../components/LibraryBits'

const categoryNumbers = new Map([
  ['Base Cabinets', '10'],
  ['Wall Cabinets', '20'],
  ['Tall Cabinets', '30'],
  ['Countertops', '40'],
  ['Panels and Finished Ends', '50'],
  ['Hardware and Accessories', '60'],
  ['Custom Millwork', '70'],
  ['Hoover Systems', '900'],
  ['Sphero', '910'],
])

export default function Assemblies() {
  const { canEdit } = useAuth()
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const [assemblies, setAssemblies] = useState<Assembly[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [addingCategory, setAddingCategory] = useState(false)
  const [savedCategories, setSavedCategories] = useState<string[]>([])
  const [categoriesAvailable, setCategoriesAvailable] = useState(false)

  async function load() {
    const [library, categories] = await Promise.all([
      supabase!.from('assemblies').select('*').eq('active', true).order('sort_order').order('name'),
      supabase!.from('assembly_categories').select('name').order('name'),
    ])
    if (library.error) {
      setError(library.error.message)
      return
    }
    if (categories.error && !['42P01', 'PGRST205'].includes(categories.error.code)) {
      setError(categories.error.message)
      return
    }
    setAssemblies(library.data as Assembly[])
    setSavedCategories((categories.data ?? []).map(row => row.name))
    setCategoriesAvailable(!categories.error)
  }

  useEffect(() => {
    void load()
  }, [])

  // copy the assembly AND its bill of materials
  async function duplicate(a: Assembly) {
    // removed items are only hidden, so their names are still taken — number past them
    const { data: nameRows } = await supabase!
      .from('assemblies')
      .select('name')
      .ilike('name', `${a.name} COPY%`)
    const taken = new Set((nameRows ?? []).map((r) => r.name))
    let copyName = `${a.name} COPY`
    for (let n = 2; taken.has(copyName); n++) copyName = `${a.name} COPY ${n}`

    const { data, error } = await supabase!
      .from('assemblies')
      .insert({
        category: a.category,
        name: copyName,
        description: a.description,
        pricing_unit: a.pricing_unit,
        build_minutes: a.build_minutes,
        install_minutes: a.install_minutes,
        typical_width_in: a.typical_width_in,
        width_confirmed: a.width_confirmed,
        sort_order: a.sort_order,
      })
      .select('id')
      .single()
    if (error) {
      setError(error.message)
      return
    }
    const { data: bomRows } = await supabase!
      .from('assembly_materials')
      .select('material_id, slot, label, qty, waste_pct')
      .eq('assembly_id', a.id)
    if (bomRows && bomRows.length > 0) {
      await supabase!.from('assembly_materials').insert(bomRows.map((r) => ({ ...r, assembly_id: data.id })))
    }
    void load()
  }

  const grouped = useMemo(() => {
    const map = new Map<string, Assembly[]>(savedCategories.map(name => [name, []]))
    for (const a of assemblies ?? []) {
      const category = assemblyCategory(a)
      if (!map.has(category)) map.set(category, [])
      map.get(category)!.push(a)
    }
    for (const items of map.values()) {
      items.sort((a, b) => {
        const first = assemblyProductNumber(a)
        const second = assemblyProductNumber(b)
        if (!first) return second ? 1 : 0
        if (!second) return -1
        return first.localeCompare(second)
      })
    }
    return [...map.entries()].sort(([a], [b]) => a.localeCompare(b))
  }, [assemblies, savedCategories])

  const sidebarCategories = grouped
    .map(([name, items]) => ({ name, count: items.length, number: categoryNumbers.get(name) }))
    .sort((a, b) => Number(a.number ?? Infinity) - Number(b.number ?? Infinity) || a.name.localeCompare(b.name))

  const selectedCategory = grouped.some(([category]) => category === categoryFilter) ? categoryFilter : null
  const visibleGroups = grouped
    .filter(([category]) => selectedCategory === null || category === selectedCategory)
    .map(([category, items]) => ({ category, items: items.filter(a => matchesAssembly(a, query)) }))
    .filter(({ items }) => !query.trim() || items.length > 0)

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!assemblies) return <p className="text-sm text-slate-500">Loading…</p>

  const unconfirmed = assemblies.filter((a) => a.pricing_unit === 'EA' && !a.width_confirmed).length

  return (
    <div className="zaid-page zaid-assemblies">
      <div className="flex flex-wrap items-center gap-3">
        <p className="text-sm text-slate-500">
          Cabinet types with their labor minutes and bill of materials. Priced per box (EA) or per
          foot (LF).
        </p>
        {canEdit && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button type="button" className="index-secondary" onClick={() => setAddingCategory(true)}>+ Add category</button>
            <button type="button" className="index-primary" onClick={() => setAdding(true)}>+ Add assembly</button>
          </div>
        )}
      </div>

      {unconfirmed > 0 && (
        <p className="mt-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-800">
          <span className="font-semibold">{unconfirmed} cabinet types</span> have proposed typical
          widths that came from the spreadsheet conversion — open each one, check the width and the
          per-box quantities, and hit <span className="font-semibold">Confirm width</span>.
        </p>
      )}

      <div className="library-workspace">
        <LibraryCategories
          categories={sidebarCategories}
          selected={selectedCategory}
          onSelect={setCategoryFilter}
        />
        <div className="library-records">
      <input type="search" aria-label="Search assemblies" placeholder="Search by product number or name"
        className="input mt-0 mb-3 w-full max-w-sm" value={query} onChange={e => setQuery(e.target.value)} />
      {visibleGroups.length === 0 && query.trim() && <p className="py-2 text-sm text-slate-500">No matching assemblies.</p>}
      {visibleGroups.map(({ category, items }) => (
        <section key={category} id={`library-${category}`}>
          <GroupTitle>{category}</GroupTitle>
          {items.length === 0 ? <p className="py-2 text-sm text-slate-500">No assemblies in this category yet.</p> : (
          <div className="overflow-hidden rounded-lg border-2 border-slate-800 bg-white">
            {items.map((a, i) => {
              const productNumber = assemblyProductNumber(a)
              return (
                <Link
                  key={a.id}
                  to={`/libraries/assemblies/${a.id}`}
                  className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3 hover:bg-slate-50 ${i > 0 ? 'border-t border-slate-200' : ''}`}
                >
                  <span className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                    {a.pricing_unit}
                  </span>
                  <span className="flex min-w-0 flex-1 basis-40 flex-wrap items-baseline gap-x-2">
                    {productNumber && <span className="font-mono text-xs tabular-nums text-slate-500">{productNumber}</span>}
                    <span className="min-w-0 truncate text-sm font-medium">{a.name}</span>
                  </span>
                  <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                    {Number(a.build_minutes)} min build · {Number(a.install_minutes)} min install
                  </span>
                  {a.pricing_unit === 'EA' && (
                    <span
                      className={`whitespace-nowrap rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                        a.width_confirmed
                          ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                          : 'border-amber-400 bg-amber-50 text-amber-800'
                      }`}
                    >
                      {a.typical_width_in ? `${Number(a.typical_width_in)}"` : '?'} {a.width_confirmed ? '✓' : 'unconfirmed'}
                    </span>
                  )}
                  {canEdit && (
                    <button
                      onClick={(e) => {
                        e.preventDefault()
                        e.stopPropagation()
                        void duplicate(a)
                      }}
                      title="Duplicate this assembly with its bill of materials"
                      className="text-slate-300 hover:text-slate-900"
                    >
                      <UiIcon name="copy" />
                    </button>
                  )}
                </Link>
              )
            })}
          </div>
          )}
        </section>
      ))}
      </div></div>

      {addingCategory && (
        <AddAssemblyCategoryForm
          existing={grouped.map(([name]) => name)}
          available={categoriesAvailable}
          onClose={() => setAddingCategory(false)}
          onCreated={name => {
            setSavedCategories(current => [...current, name])
            setCategoryFilter(name)
            setAddingCategory(false)
          }}
        />
      )}

      {adding && (
        <AddAssemblyForm
          categories={grouped.map(([name]) => name)}
          initialCategory={selectedCategory}
          onClose={() => setAdding(false)}
          onCreated={() => {
            setAdding(false)
            void load()
          }}
        />
      )}
    </div>
  )
}

function AddAssemblyForm({
  categories,
  initialCategory,
  onClose,
  onCreated,
}: {
  categories: string[]
  initialCategory: string | null
  onClose: () => void
  onCreated: () => void
}) {
  const [name, setName] = useState('')
  const [category, setCategory] = useState(initialCategory ?? categories[0] ?? 'Base Cabinets')
  const [pricingUnit, setPricingUnit] = useState<'EA' | 'LF' | 'SF'>('EA')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase!.from('assemblies').insert({
      name: name.trim(),
      category,
      pricing_unit: pricingUnit,
      sort_order: 999,
    })
    if (error) {
      setError(error.message.includes('duplicate') ? 'That assembly already exists in this category.' : error.message)
      setBusy(false)
    } else onCreated()
  }

  return (
    <Modal title="Add assembly" onClose={onClose}>
        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <label className="block">
            <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus className="input" />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Category</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="input">
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <div>
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Priced per</span>
              <div className="mt-1 flex gap-1.5">
                {(['EA', 'LF', 'SF'] as const).map((u) => (
                  <button
                    type="button"
                    key={u}
                    aria-pressed={pricingUnit === u}
                    onClick={() => setPricingUnit(u)}
                    className={`flex-1 rounded-md border px-2 py-2 text-xs font-medium ${
                      pricingUnit === u
                        ? 'border-slate-900 bg-slate-900 text-white'
                        : 'border-slate-300 bg-white text-slate-600 hover:border-slate-500'
                    }`}
                  >
                    {u === 'EA' ? 'Box (EA)' : u === 'LF' ? 'Foot (LF)' : 'Sq ft (SF)'}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <p className="text-xs text-slate-500">Labor minutes, width, and the bill of materials are set on the next screen.</p>
          {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">
              {busy ? 'Adding…' : 'Add'}
            </button>
          </div>
        </form>
    </Modal>
  )
}

function AddAssemblyCategoryForm({ existing, available, onClose, onCreated }: {
  existing: string[]
  available: boolean
  onClose: () => void
  onCreated: (name: string) => void
}) {
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit(event: FormEvent) {
    event.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || busy || !available) return
    if (existing.some(category => category.toLowerCase() === trimmed.toLowerCase())) {
      setError('A category with this name already exists.')
      return
    }
    setBusy(true)
    setError(null)
    const result = await supabase!.from('assembly_categories').insert({ name: trimmed })
    setBusy(false)
    if (result.error) {
      setError(result.error.code === '23505' ? 'A category with this name already exists.' : result.error.message)
      return
    }
    onCreated(trimmed)
  }

  return (
    <Modal title="Add assembly category" onClose={onClose}>
      <form onSubmit={submit} className="space-y-4 p-5">
        <label className="block text-sm font-medium">
          Category name
          <input className="input mt-1" value={name} onChange={event => { setName(event.target.value); setError(null) }}
            placeholder="For example, Panels and finished ends" required maxLength={80} autoFocus disabled={busy} />
        </label>
        {!available && <p role="status" className="text-sm text-slate-500">Category saving will be available after the database update.</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="index-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="index-primary" disabled={!available || busy || !name.trim()}>{busy ? 'Adding…' : 'Add category'}</button>
        </div>
      </form>
    </Modal>
  )
}
