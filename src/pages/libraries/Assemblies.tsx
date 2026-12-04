import { assemblyMinutesPerPerson, storeBuildMinutes, storeInstallMinutes } from '../../lib/assemblyMinutes'
import { assemblyCategory, assemblyProductNumber, formatAssemblyNumber, matchesAssembly } from '../../lib/assemblySearch'
import { nextAssemblyNumber, previewAssemblyNumberSeries, type AssemblyNumberSeries } from '../../lib/assemblyNumberSeries'
import ConfirmDialog from '../../components/ConfirmDialog'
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

type PreviewAssembly = Assembly & { product_number: string }

export default function Assemblies() {
  const { canEdit } = useAuth()
  const [query, setQuery] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const [assemblies, setAssemblies] = useState<Assembly[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [categoryEditor, setCategoryEditor] = useState<{ original?: AssemblyNumberSeries } | null>(null)
  const [savedCategories, setSavedCategories] = useState<string[]>([])
  const [categoriesAvailable, setCategoriesAvailable] = useState(false)
  const [series, setSeries] = useState<AssemblyNumberSeries[]>([])
  const [numberingPreview, setNumberingPreview] = useState(false)
  const [previewAssemblies, setPreviewAssemblies] = useState<PreviewAssembly[]>([])
  const [removingPreview, setRemovingPreview] = useState<PreviewAssembly | null>(null)
  const [savedNumber, setSavedNumber] = useState<string | null>(null)

  async function load() {
    const [library, categories, numbering, prefixSupport, removeSupport] = await Promise.all([
      supabase!.from('assemblies').select('*').eq('active', true).order('sort_order').order('name'),
      supabase!.from('assembly_categories').select('name').order('name'),
      supabase!.from('assembly_number_series').select('*').order('prefix'),
      supabase!.from('assembly_categories').select('prefix').limit(1),
      import.meta.env.DEV && canEdit ? supabase!.rpc('remove_library_assembly', { p_assembly_id: null }) : null,
    ])
    if (library.error) {
      setError(library.error.message)
      return
    }
    if (categories.error && !['42P01', 'PGRST205'].includes(categories.error.code)) {
      setError(categories.error.message)
      return
    }
    const names = (categories.data ?? []).map(row => row.name)
    const preview = Boolean(import.meta.env.DEV && numbering.error && ['42P01', 'PGRST205'].includes(numbering.error.code))
    if (preview) {
      const numbers = await supabase!.from('assemblies').select('product_number').not('product_number', 'is', null)
      if (numbers.error) {
        setError(numbers.error.message)
        return
      }
      const initialSeries = previewAssemblyNumberSeries(names, numbers.data.map(row => row.product_number))
      setSeries(current => initialSeries.map(row => {
        const previous = current.find(item => item.prefix === row.prefix && item.category === row.category)
        return { ...row, last_number: Math.max(row.last_number, previous?.last_number ?? 0) }
      }))
    } else if (numbering.error && !['42P01', 'PGRST205'].includes(numbering.error.code)) {
      setError(numbering.error.message)
      return
    } else {
      setSeries(numbering.data ?? [])
    }
    const prefixPreview = Boolean(import.meta.env.DEV && prefixSupport.error && ['42703', 'PGRST204'].includes(prefixSupport.error.code))
    const removalPreview = removeSupport?.error?.code === 'PGRST202'
    setNumberingPreview(preview || prefixPreview || removalPreview)
    setAssemblies(library.data as Assembly[])
    setSavedCategories(names)
    setCategoriesAvailable(!categories.error && (!prefixSupport.error || prefixPreview))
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
    const taken = new Set([...(nameRows ?? []), ...previewAssemblies].map(row => row.name))
    let copyName = `${a.name} COPY`
    for (let n = 2; taken.has(copyName); n++) copyName = `${a.name} COPY ${n}`

    const originalSeries = a.product_number?.split('-')[0]
    if (numberingPreview) {
      const currentSeries = series.find(row => row.prefix === originalSeries)
      const number = currentSeries ? nextAssemblyNumber(currentSeries) : null
      if (number) savePreviewAssembly({ ...a, id: crypto.randomUUID(), name: copyName, product_number: number })
      return
    }

    const { data, error } = await supabase!
      .from('assemblies')
      .insert({
        category: a.category,
        number_series: originalSeries,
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

  function savePreviewAssembly(row: PreviewAssembly) {
    const [prefix, suffix] = row.product_number.split('-')
    setPreviewAssemblies(current => [...current, row])
    setSeries(current => current.map(item => item.prefix === prefix ? {
      ...item,
      last_number: Math.max(item.last_number, Number(suffix)),
      available_numbers: item.available_numbers?.filter(number => number !== Number(suffix)),
    } : item))
    setSavedNumber(row.product_number)
  }

  function removePreviewAssembly(row: PreviewAssembly) {
    const [prefix, suffix] = row.product_number.split('-')
    setPreviewAssemblies(current => current.filter(item => item.id !== row.id))
    setSeries(current => current.map(item => {
      if (item.prefix !== prefix) return item
      const available = [...(item.available_numbers ?? []), Number(suffix)]
      return available.length === item.last_number
        ? { ...item, available_numbers: [], last_number: 0 }
        : { ...item, available_numbers: available }
    }))
    setSavedNumber(null)
    setRemovingPreview(null)
  }

  const grouped = useMemo(() => {
    const map = new Map<string, Assembly[]>(savedCategories.map(name => [name, []]))
    for (const a of [...(assemblies ?? []), ...previewAssemblies]) {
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
    return [...map.entries()]
      .map(([name, items]) => {
        const prefix = categoryNumbers.get(name) ?? series.find(row => row.category === name)?.prefix
        return [name, items, prefix] as const
      })
      .sort(([a, , aPrefix], [b, , bPrefix]) => Number(aPrefix ?? Infinity) - Number(bPrefix ?? Infinity) || a.localeCompare(b))
  }, [assemblies, savedCategories, previewAssemblies, series])

  const sidebarCategories = grouped.map(([name, items, prefix]) => ({
    name, count: items.length, number: prefix?.padStart(3, '0'),
  }))

  const selectedCategory = grouped.some(([category]) => category === categoryFilter) ? categoryFilter : null
  const editableCategory = selectedCategory && !categoryNumbers.has(selectedCategory)
    ? series.find(row => row.category === selectedCategory && row.subcategory === null)
    : undefined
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
          Build and install minutes are per person, for one assembly unit.
        </p>
        {canEdit && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            {editableCategory && (
              <button type="button" className="index-secondary" onClick={() => setCategoryEditor({ original: editableCategory })}>Edit category</button>
            )}
            <button type="button" className="index-secondary" onClick={() => setCategoryEditor({})}>+ Add category</button>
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

      {savedNumber && <p role="status" className="mt-3 text-sm text-slate-500">
        {numberingPreview ? 'Preview assembly added as' : 'Assembly added as'} {formatAssemblyNumber(savedNumber)}.
      </p>}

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
              const previewRow = previewAssemblies.find(row => row.id === a.id)
              return (
                <div
                  key={a.id}
                  className={`relative flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3 hover:bg-slate-50 ${i > 0 ? 'border-t border-slate-200' : ''}`}
                >
                  <span className="rounded border border-slate-300 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px] text-slate-500">
                    {a.pricing_unit}
                  </span>
                  {previewRow ? (
                    <span className="flex min-w-0 flex-1 basis-40 flex-wrap items-baseline gap-x-2">
                      {productNumber && <span className="font-mono text-xs tabular-nums text-slate-500">{productNumber}</span>}
                      <span className="min-w-0 truncate text-sm font-medium">{a.name}</span>
                      <span className="text-xs text-slate-500">Preview</span>
                    </span>
                  ) : (
                    <Link to={`/libraries/assemblies/${a.id}`}
                      className="flex min-w-0 flex-1 basis-40 flex-wrap items-baseline gap-x-2 before:absolute before:inset-0 focus-visible:underline">
                      {productNumber && <span className="font-mono text-xs tabular-nums text-slate-500">{productNumber}</span>}
                      <span className="min-w-0 truncate text-sm font-medium">{a.name}</span>
                    </Link>
                  )}
                  {canEdit && !previewRow ? (
                    <AssemblyMinutesEditor assembly={a} onSaved={minutes => {
                      setAssemblies(current => current?.map(row => row.id === a.id ? { ...row, ...minutes } : row) ?? null)
                    }} />
                  ) : (
                    <span className="text-xs text-slate-500 tabular-nums whitespace-nowrap">
                      {assemblyMinutesPerPerson(a).build} min build per person · {assemblyMinutesPerPerson(a).install} min install per person
                    </span>
                  )}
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
                  {previewRow && <button type="button" className="relative z-10 text-xs text-red-600" onClick={event => {
                    event.preventDefault()
                    setRemovingPreview(previewRow)
                  }}>Remove preview assembly</button>}
                  {canEdit && !previewRow && series.length > 0 && (
                    <button
                      type="button"
                      onClick={() => void duplicate(a)}
                      title="Duplicate this assembly with its bill of materials"
                      className="relative z-10 text-slate-300 hover:text-slate-900"
                    >
                      <UiIcon name="copy" />
                    </button>
                  )}
                </div>
              )
            })}
          </div>
          )}
        </section>
      ))}
      </div></div>

      {removingPreview && <ConfirmDialog
        title="Remove preview assembly"
        message={`Delete ${removingPreview.name} and make its product number available again?`}
        onConfirm={() => removePreviewAssembly(removingPreview)}
        onCancel={() => setRemovingPreview(null)}
      />}

      {categoryEditor && (
        <AssemblyCategoryForm
          original={categoryEditor.original}
          hasAssemblies={grouped.some(([name, items]) => name === categoryEditor.original?.category && items.length > 0)}
          existing={grouped.map(([name]) => name)}
          available={categoriesAvailable}
          series={series}
          preview={numberingPreview}
          onClose={() => setCategoryEditor(null)}
          onSaved={(name, prefix) => {
            const original = categoryEditor.original
            setCategoryEditor(null)
            setQuery('')
            setCategoryFilter(name)
            if (original && !numberingPreview) { void load(); return }
            setSavedCategories(current => {
              const others = current.filter(category => category !== original?.category)
              return name ? [...others, name] : others
            })
            setSeries(current => {
              const others = current.filter(row => row.prefix !== original?.prefix)
              return name && prefix ? [...others, { prefix, category: name, subcategory: null, last_number: original?.last_number ?? 0, available_numbers: original?.available_numbers }] : others
            })
            if (original && name) {
              const rename = <T extends Assembly>(row: T) => row.category === original.category ? { ...row, category: name } : row
              setAssemblies(current => current?.map(rename) ?? null)
              setPreviewAssemblies(current => current.map(rename))
            }
          }}
        />
      )
}

      {adding && (
        <AddAssemblyForm
          categories={grouped.map(([name]) => name)}
          initialCategory={selectedCategory}
          series={series}
          preview={numberingPreview}
          existingNames={[...(assemblies ?? []), ...previewAssemblies]}
          onClose={() => setAdding(false)}
          onCreated={(number, category, previewRow) => {
            setAdding(false)
            setCategoryFilter(category)
            setQuery('')
            setSavedNumber(number)
            if (previewRow) savePreviewAssembly(previewRow)
            else void load()
          }}
        />
      )}
    </div>
  )
}

type AssemblyMinutes = Pick<Assembly, 'build_minutes' | 'install_minutes'>

function AssemblyMinutesEditor({ assembly, onSaved }: {
  assembly: Assembly
  onSaved: (minutes: AssemblyMinutes) => void
}) {
  const [draft, setDraft] = useState<{ build: string; install: string } | null>(null)
  const [busy, setBusy] = useState(false)
  const [saved, setSaved] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const minutes = assemblyMinutesPerPerson(assembly)
  const values = draft ?? { build: String(minutes.build), install: String(minutes.install) }
  const build = Number(values.build)
  const install = Number(values.install)
  const valid = values.build !== '' && values.install !== '' &&
    Number.isFinite(build) && Number.isFinite(install) && build >= 0 && install >= 0
  const changes: Partial<AssemblyMinutes> = {}
  if (build !== minutes.build) changes.build_minutes = storeBuildMinutes(build)
  if (install !== minutes.install) changes.install_minutes = storeInstallMinutes(install)
  const dirty = Object.keys(changes).length > 0

  function change(field: 'build' | 'install', value: string) {
    setDraft({ ...values, [field]: value })
    setSaved(false)
    setError(null)
  }

  async function save(event: FormEvent) {
    event.preventDefault()
    if (!dirty || !valid || busy) return
    setBusy(true)
    setError(null)
    try {
      const result = await supabase!.from('assemblies').update(changes).eq('id', assembly.id)
        .select('build_minutes, install_minutes').single()
      if (result.error) throw new Error(result.error.message)
      onSaved(result.data)
      setDraft(null)
      setSaved(true)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Try saving again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <form className="relative z-10 flex flex-wrap items-end gap-x-2 gap-y-1" onSubmit={save}>
      <label className="block text-xs text-slate-500">
        Build min / head
        <input type="number" min="0" step="any" required className="input mt-1 w-20 tabular-nums"
          aria-label={`Build minutes per shop head for ${assembly.name}`} value={values.build}
          disabled={busy} onChange={event => change('build', event.target.value)} />
      </label>
      <label className="block text-xs text-slate-500">
        Install min / head
        <input type="number" min="0" step="any" required className="input mt-1 w-20 tabular-nums"
          aria-label={`Install minutes per install head for ${assembly.name}`} value={values.install}
          disabled={busy} onChange={event => change('install', event.target.value)} />
      </label>
      <button type="submit" className="index-secondary whitespace-nowrap" disabled={!dirty || !valid || busy}
        aria-label={`Save minutes for ${assembly.name}`}>
        {busy ? 'Saving…' : saved ? 'Saved' : 'Save'}
      </button>
      {saved && <span role="status" className="sr-only">Minutes saved for {assembly.name}.</span>}
      {error && <p role="alert" className="basis-full text-xs text-red-700">Could not save minutes. {error}</p>}
    </form>
  )
}

function AddAssemblyForm({
  categories,
  initialCategory,
  series,
  preview,
  existingNames,
  onClose,
  onCreated,
}: {
  categories: string[]
  initialCategory: string | null
  series: AssemblyNumberSeries[]
  preview: boolean
  existingNames: Pick<Assembly, 'category' | 'name'>[]
  onClose: () => void
  onCreated: (number: string, category: string, previewRow?: PreviewAssembly) => void
}) {
  const [name, setName] = useState('')
  const [category, setCategory] = useState(initialCategory ?? categories[0] ?? 'Base Cabinets')
  const [subcategory, setSubcategory] = useState('')
  const [pricingUnit, setPricingUnit] = useState<'EA' | 'LF' | 'SF'>('EA')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const categorySeries = series.filter(row => row.category === category)
  const hasSubcategories = categorySeries.some(row => row.subcategory !== null)
  const selectedSeries = hasSubcategories ? categorySeries.find(row => row.prefix === subcategory) : categorySeries[0]
  const nextNumber = selectedSeries ? nextAssemblyNumber(selectedSeries) : null

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    const trimmed = name.trim()
    if (!trimmed || !selectedSeries || !nextNumber || busy) return
    setError(null)
    const fields = { name: trimmed, category, pricing_unit: pricingUnit, sort_order: 999 }

    if (preview) {
      if (existingNames.some(row => row.category === category && row.name === trimmed)) {
        setError('That assembly already exists in this category.')
        return
      }
      onCreated(nextNumber, category, {
        ...fields,
        id: crypto.randomUUID(),
        product_number: nextNumber,
        description: null,
        build_minutes: 0,
        install_minutes: 0,
        typical_width_in: null,
        width_confirmed: false,
        active: true,
      })
      return
    }

    setBusy(true)
    const { data, error } = await supabase!.from('assemblies')
      .insert({ ...fields, number_series: selectedSeries.prefix })
      .select('product_number')
      .single()
    setBusy(false)
    if (error) {
      setError(error.code === '23505' && error.message.includes('category_name')
        ? 'That assembly already exists in this category.' : error.message)
      return
    }
    onCreated(data.product_number, category)
  }

  return (
    <Modal title="Add assembly" onClose={onClose}>
        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <label className="block">
            <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus className="input" />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Category</span>
              <select value={category} onChange={(e) => { setCategory(e.target.value); setSubcategory(''); setError(null) }} className="input" disabled={busy}>
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            {hasSubcategories && (
              <label className="block">
                <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Subcategory</span>
                <select className="input" value={subcategory} required disabled={busy}
                  onChange={event => { setSubcategory(event.target.value); setError(null) }}>
                  <option value="">Choose a subcategory</option>
                  {categorySeries.map(row => <option key={row.prefix} value={row.prefix}>{row.prefix.padStart(3, '0')} · {row.subcategory}</option>)}
                </select>
              </label>
            )}
            <div className="sm:col-span-2">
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
          {nextNumber && <p role="status" className="text-sm text-slate-500">Next product number <strong className="font-mono">{formatAssemblyNumber(nextNumber)}</strong></p>}
          {!categorySeries.length && <p role="status" className="text-sm text-slate-500">Product numbering is unavailable for this category.</p>}
          {selectedSeries && !nextNumber && <p role="status" className="text-sm text-slate-500">This product number sequence is full.</p>}
          {preview && <p className="text-xs text-slate-500">Preview assemblies disappear when you refresh the page.</p>}
          {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={onClose} className="rounded-md border border-slate-300 px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
              Cancel
            </button>
            <button type="submit" disabled={busy || !name.trim() || !nextNumber} className="rounded-md bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-50">
              {busy ? 'Adding…' : 'Add'}
            </button>
          </div>
        </form>
    </Modal>
  )
}

function AssemblyCategoryForm({ original, hasAssemblies, existing, available, series, preview, onClose, onSaved }: {
  original?: AssemblyNumberSeries
  hasAssemblies: boolean
  existing: string[]
  available: boolean
  series: AssemblyNumberSeries[]
  preview: boolean
  onClose: () => void
  onSaved: (name: string | null, prefix: string | null) => void
}) {
  const [name, setName] = useState(original?.category ?? '')
  const [prefix, setPrefix] = useState(original?.prefix.padStart(3, '0') ?? '')
  const [confirmingDelete, setConfirmingDelete] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const normalizedPrefix = prefix.replace(/^0(?=[0-9]{2}$)/, '')
  const validPrefix = /^(8[0-9]|9[0-9]|[1-9][0-9]{2})$/.test(normalizedPrefix)
  const prefixInUse = series.some(row => row.prefix === normalizedPrefix && row.prefix !== original?.prefix)
  const prefixLocked = Boolean(original && original.last_number > 0)
  const canDelete = Boolean(original && !hasAssemblies && !prefixLocked)
  const canSave = available && !busy && Boolean(name.trim()) && validPrefix && !prefixInUse

  async function save(nextName: string | null, nextPrefix: string | null) {
    if (preview) {
      onSaved(nextName, nextPrefix)
      return
    }

    setBusy(true)
    setError(null)
    const result = original
      ? await supabase!.rpc('manage_custom_assembly_category', {
          p_name: original.category, p_expected_prefix: original.prefix,
          p_new_name: nextName, p_new_prefix: nextPrefix,
        })
      : await supabase!.from('assembly_categories').insert({ name: nextName, prefix: nextPrefix })
    setBusy(false)
    if (result.error) {
      if (result.error.code === '23505') {
        setError(result.error.message.includes('assembly_number_series_pkey')
          ? 'This prefix is already in use.'
          : 'A category with this name already exists.')
      } else setError(result.error.message)
      return
    }
    onSaved(nextName, nextPrefix)
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (!canSave) return
    const trimmed = name.trim()
    if (existing.some(category => category !== original?.category && category.toLowerCase() === trimmed.toLowerCase())) {
      setError('A category with this name already exists.')
      return
    }
    await save(trimmed, normalizedPrefix)
  }

  if (confirmingDelete && original) {
    return (
      <Modal title="Delete assembly category" onClose={busy ? () => {} : onClose}>
        <div className="space-y-4 p-5">
          <p>Delete {original.category} from the Assembly Library?</p>
          {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" className="index-secondary" disabled={busy} onClick={() => { setConfirmingDelete(false); setError(null) }}>Cancel</button>
            <button type="button" className="modal-danger" disabled={busy} onClick={() => void save(null, null)}>{busy ? 'Deleting…' : 'Delete category'}</button>
          </div>
        </div>
      </Modal>
    )
  }

  return (
    <Modal title={original ? 'Edit assembly category' : 'Add assembly category'} onClose={busy ? () => {} : onClose}>
      <form onSubmit={submit} className="space-y-4 p-5">
        <label className="block text-sm font-medium">
          Category name
          <input className="input mt-1" value={name} onChange={event => { setName(event.target.value); setError(null) }}
            placeholder="For example, Architectural panels" required maxLength={80} autoFocus disabled={busy} />
        </label>
        <label className="block text-sm font-medium">
          Product number prefix
          <input className="input mt-1" value={prefix} inputMode="numeric" placeholder="For example, 105"
            required maxLength={3} disabled={busy} readOnly={prefixLocked} aria-describedby="assembly-prefix-help"
            onChange={event => { setPrefix(event.target.value); setError(null) }} />
        </label>
        <p id="assembly-prefix-help" className="text-sm text-slate-500">
          {prefixLocked ? 'This prefix is locked because product numbers have been assigned.'
            : prefixInUse ? 'This prefix is already in use.'
              : validPrefix ? `The first assembly will be ${formatAssemblyNumber(normalizedPrefix + '-001')}.`
                : 'Choose an unused prefix from 080 to 999. Prefixes 010 to 079 are reserved for standard categories.'}
        </p>
        {original && !canDelete && <p className="text-sm text-slate-500">Only empty categories with unused product numbers can be deleted.</p>}
        {preview && <p className="text-xs text-slate-500">Category changes in this preview disappear when you refresh.</p>}
        {!available && <p role="status" className="text-sm text-slate-500">Category saving will be available after the database update.</p>}
        {error && <p role="alert" className="text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          {canDelete && <button type="button" className="modal-danger mr-auto" disabled={busy || !available}
            onClick={() => { setConfirmingDelete(true); setError(null) }}>Delete category</button>}
          <button type="button" className="index-secondary" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="submit" className="index-primary" disabled={!canSave}>
            {busy ? 'Saving…' : original ? 'Save changes' : 'Add category'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
