import Loading from '../../components/Loading'
import { assemblyCategory, assemblyProductNumber, formatAssemblyNumber, matchesAssembly } from '../../lib/assemblySearch'
import { nextAssemblyNumber, previewAssemblyNumberSeries, type AssemblyNumberSeries } from '../../lib/assemblyNumberSeries'
import ConfirmDialog from '../../components/ConfirmDialog'
import { ListEmpty, ListGroup, ListSearch, ListViews } from '../../components/ListBits'
import Modal from '../../components/Modal'
import UiIcon from '../../components/UiIcon'
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { Link } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { savesSettled } from '../../lib/autosave'
import { useAuth } from '../../lib/auth'
import { checkedWrite } from '../../lib/saveQueue'
import { useAutosave } from '../../lib/useAutosave'
import { checkAssembly } from './AssemblyDetail'
import type { Assembly } from '../../lib/types'
import { sentenceCase } from '../../lib/libraryPrices'
import Found from '../../components/Found'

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
  const [view, setView] = useState<'all' | 'width'>('all')
  const [categoryFilter, setCategoryFilter] = useState<string | null>(null)
  const [assemblies, setAssemblies] = useState<Assembly[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [copyError, setCopyError] = useState<string | null>(null)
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
    await savesSettled()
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
    setCopyError(null)
    const { data: nameRows, error: nameError } = await supabase!
      .from('assemblies')
      .select('name')
      .ilike('name', `${a.name} COPY%`)
    if (nameError) {
      setCopyError(`${a.name} wasn’t copied. ${nameError.message}`)
      return
    }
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

    // read the materials first, so a failed read leaves no half-made copy behind
    const { data: bomRows, error: bomError } = await supabase!
      .from('assembly_materials')
      .select('material_id, slot, label, qty, waste_pct')
      .eq('assembly_id', a.id)
    if (bomError) {
      setCopyError(`${a.name} wasn’t copied. ${bomError.message}`)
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
      setCopyError(`${a.name} wasn’t copied. ${error.message}`)
      return
    }
    if (bomRows.length > 0) {
      const { error: materialsError } = await supabase!.from('assembly_materials').insert(bomRows.map((r) => ({ ...r, assembly_id: data.id })))
      if (materialsError) setCopyError(`${copyName} was added without its materials, so it will price too low. Open it to add them, or remove it. ${materialsError.message}`)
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

  const selectedCategory = grouped.some(([category]) => category === categoryFilter) ? categoryFilter : null
  const editableCategory = selectedCategory && !categoryNumbers.has(selectedCategory)
    ? series.find(row => row.category === selectedCategory && row.subcategory === null)
    : undefined
  const needsWidth = (a: Assembly) => a.pricing_unit === 'EA' && !a.width_confirmed
  // A category you picked shows even when it's empty, so there is somewhere to add to.
  const visibleGroups = grouped
    .filter(([category]) => selectedCategory === null || category === selectedCategory)
    .map(([category, items, prefix]) => ({ category, prefix, items: items.filter(a => matchesAssembly(a, query) && (view === 'all' || needsWidth(a))) }))
    .filter(({ items }) => items.length > 0)

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!assemblies) return <Loading />

  const total = assemblies.length + previewAssemblies.length
  const unconfirmed = assemblies.filter(needsWidth).length
  const narrowed = !!query.trim() || view !== 'all'

  return (
    <div>
      <div className="records-head">
        <p className="records-intro">
          <strong>{total} {total === 1 ? 'assembly' : 'assemblies'}</strong>
          {unconfirmed > 0 && <span>{unconfirmed} with a width to check</span>}
        </p>
        {canEdit && <div>
          <button type="button" className="index-secondary" onClick={() => setCategoryEditor({})}>Add category</button>
          <button type="button" className="index-primary" onClick={() => setAdding(true)}>Add assembly</button>
        </div>}
      </div>
      {copyError && <p role="alert" className="assembly-note is-error">{copyError}</p>}
      {savedNumber && <p role="status" className="records-alert">
        {numberingPreview ? 'Preview assembly added as' : 'Assembly added as'} <span className="code-text">{formatAssemblyNumber(savedNumber)}</span>.
      </p>}
      <section className="records open-list assembly-list" aria-label="Assemblies">
        <ListViews label="Which assemblies to show" view={view} onChange={setView} views={[{ key: 'all', label: 'All', count: total }, { key: 'width', label: 'Check width', count: unconfirmed }]} />
        <div className="records-tools">
          <ListSearch label="Search assemblies" placeholder="Name or product number" value={query} onChange={setQuery} />
          <select aria-label="Category" value={selectedCategory ?? ''} onChange={event => setCategoryFilter(event.target.value || null)}>
            <option value="">Every category</option>
            {grouped.map(([name, items, prefix]) => <option key={name} value={name}>{prefix ? `${prefix.padStart(3, '0')} · ` : ''}{sentenceCase(name)} ({items.length})</option>)}
          </select>
          {canEdit && editableCategory && <button type="button" className="index-secondary" onClick={() => setCategoryEditor({ original: editableCategory })}>Edit category</button>}
          {(narrowed || selectedCategory) && <button type="button" className="index-secondary" onClick={() => { setQuery(''); setCategoryFilter(null); setView('all') }}>Clear</button>}
        </div>
        {visibleGroups.length === 0 ? <ListEmpty title={narrowed ? view === 'width' && !query.trim() ? 'Every width is checked' : 'No assemblies match' : selectedCategory ? 'This category is empty' : 'No assemblies yet'}
          action={!narrowed && canEdit ? <button type="button" className="index-secondary" onClick={() => setAdding(true)}>Add assembly</button> : undefined}>
          {narrowed ? view === 'width' && !query.trim() ? 'New cabinets show up here until someone checks how wide they usually are.' : 'Check the spelling, or choose another category.' : 'An assembly is a cabinet, top or panel with its materials and labor, ready to add to a bid.'}
        </ListEmpty> : <table>
          <thead><tr>
            <th scope="col">Assembly</th><th scope="col">Priced per</th><th scope="col" className="is-number">Build min</th><th scope="col" className="is-number">Install min</th><th scope="col">Usual width</th>
            {canEdit && <th scope="col"><span className="sr-only">Actions</span></th>}
          </tr></thead>
          {visibleGroups.map(({ category, prefix, items }) => <ListGroup key={category} columns={canEdit ? 6 : 5} title={sentenceCase(category)}
            note={<>{prefix && <><span className="code-text">{prefix.padStart(3, '0')}</span>, </>}{items.length}</>}>
            {items.map(a => {
              const productNumber = assemblyProductNumber(a)
              const previewRow = previewAssemblies.find(row => row.id === a.id)
              return <tr key={a.id}>
                <td className="is-name">
                  {previewRow ? <strong><Found query={query} words>{a.name}</Found></strong> : <Link to={`/libraries/assemblies/${a.id}`}><Found query={query} words>{a.name}</Found></Link>}
                  {(productNumber || previewRow) && <small>{productNumber && <span className="code-text"><Found query={query} words>{productNumber}</Found></span>}{previewRow && ' Preview'}</small>}
                </td>
                <td data-label="Priced per">{a.pricing_unit === 'EA' ? 'Box' : a.pricing_unit === 'LF' ? 'Foot' : 'Sq ft'}</td>
                {canEdit && !previewRow ? <AssemblyMinutesEditor assembly={a} onSaved={minutes => {
                  setAssemblies(current => current?.map(row => row.id === a.id ? { ...row, ...minutes } : row) ?? null)
                }} /> : <><td data-label="Build min" className="is-number">{Number(a.build_minutes)}</td><td data-label="Install min" className="is-number">{Number(a.install_minutes)}</td></>}
                <td data-label="Usual width">{a.pricing_unit !== 'EA' ? <span className="is-muted">—</span> : <>{a.typical_width_in ? `${Number(a.typical_width_in)} in` : 'Not set'}{!a.width_confirmed && <small className="is-due">Check width</small>}</>}</td>
                {canEdit && <td className="is-action">
                  {previewRow ? <button type="button" className="records-quiet" onClick={() => setRemovingPreview(previewRow)}>Remove preview</button>
                    : series.length > 0 && <button type="button" className="records-pen" onClick={() => void duplicate(a)} title="Make a copy with its materials" aria-label={`Copy ${a.name}`}><UiIcon name="copy" /></button>}
                </td>}
              </tr>
            })}
          </ListGroup>)}
        </table>}
        <details className="records-more"><summary>How this works</summary>
          <p>Build and install minutes are the total labor for one unit, not per person. They save as you leave the box, and new estimates use them right away.</p>
          <p>The usual width turns feet of cabinets into a number of boxes. Open an assembly to check its width and materials.</p>
        </details>
      </section>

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
  onSaved: (minutes: Partial<AssemblyMinutes>) => void
}) {
  const { saver, invalid } = useAutosave(`assembly:${assembly.id}`, {
    label: `Minutes for ${assembly.name}`,
    delay: null,
    check: checkAssembly,
    write: async fields => {
      await checkedWrite(supabase!.from('assemblies').update(fields).eq('id', assembly.id).select('id').single())
      onSaved(fields)
    },
    onDiscard: () => setTyped({}),
  })
  // What is in the boxes, kept as typed so "1." can become "1.5".
  const [typed, setTyped] = useState<Record<string, string>>(() =>
    Object.fromEntries(Object.entries(saver.drafts()).map(([field, value]) => [field, String(value ?? '')])))
  const box = (field: keyof AssemblyMinutes, label: string, name: string) => (
    <td data-label={label} className="is-number">
      <input type="number" min="0" step="any" inputMode="decimal" className="assembly-minutes"
        aria-label={`${name} for ${assembly.name}`} aria-invalid={!!invalid[field]}
        value={typed[field] ?? String(Number(assembly[field]))}
        onChange={event => {
          const { value } = event.target
          setTyped(current => ({ ...current, [field]: value }))
          saver.edit({ [field]: value === '' ? null : Number(value) })
        }}
        onBlur={() => saver.leave()}
        onKeyDown={event => { if (event.key === 'Enter') void saver.flush() }} />
      {invalid[field] && <small role="alert" className="detail-field-error">{invalid[field]}</small>}
    </td>
  )

  return <>{box('build_minutes', 'Build min', 'Build minutes')}{box('install_minutes', 'Install min', 'Install minutes')}</>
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
                    {u === 'EA' ? 'Box' : u === 'LF' ? 'Foot' : 'Sq ft'}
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
