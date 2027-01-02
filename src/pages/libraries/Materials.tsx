import Loading from '../../components/Loading'
import SaveFeedback from '../../components/SaveFeedback'
import { useSaveQueue } from '../../lib/useSaveQueue'
import { checkedWrite } from '../../lib/saveQueue'
import PriceList from '../../components/PriceList'
import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import type { Material } from '../../lib/types'
import { confirmPrice } from '../../components/LibraryBits'
import ConfirmDialog from '../../components/ConfirmDialog'
import Modal from '../../components/Modal'

export const MATERIAL_UNITS = ['EACH', 'SHEET', 'SQ/FT', 'LF', 'GALLON']
const GENERAL_CATEGORIES = ['WOOD PANEL', 'QUARTZ', 'CONSUMABLES']
const HARDWARE_CATEGORIES = ['HARDWARE', 'EQUIPMENT']

export default function Materials({ mode = 'general' }: { mode?: 'general' | 'hardware' }) {
  const { canEdit } = useAuth()
  const saves = useSaveQueue()
  const [materials, setMaterials] = useState<Material[] | null>(null)
  const [staleDays, setStaleDays] = useState(90)
  const [error, setError] = useState<string | null>(null)
  const [formTarget, setFormTarget] = useState<Material | 'new' | null>(null)
  const [dupTarget, setDupTarget] = useState<Material | null>(null)
  const [removing, setRemoving] = useState<Material | null>(null)

  async function load() {
    const [matRes, setRes] = await Promise.all([
      supabase!.from('materials').select('*').eq('active', true).order('category').order('name'),
      supabase!.from('settings').select('value').eq('key', 'price_staleness_days').single(),
    ])
    if (matRes.error) setError(matRes.error.message)
    else setMaterials(matRes.data as Material[])
    if (setRes.data) setStaleDays(Number(setRes.data.value))
  }

  useEffect(() => {
    void load()
  }, [])

  const items = useMemo(() => (materials ?? []).filter(m => HARDWARE_CATEGORIES.includes(m.category) === (mode === 'hardware')), [materials, mode])

  async function saveCost(m: Material, cost: number | null) {
    const cost_updated_at = new Date().toISOString()
    setMaterials(previous => previous!.map(row => row.id === m.id ? { ...row, cost, cost_updated_at } : row))
    saves.queue.enqueue(`Price for ${m.name}`, () => checkedWrite(supabase!.from('materials').update({ cost, cost_updated_at }).eq('id', m.id).select('id').single()))
  }

  function stillGood(m: Material) {
    const cost_updated_at = new Date().toISOString()
    setMaterials(previous => previous!.map(row => row.id === m.id ? { ...row, cost_updated_at } : row))
    saves.queue.enqueue(`Price check for ${m.name}`, async () => { const problem = await confirmPrice('materials', m.id); if (problem) throw new Error(problem) })
  }

  async function remove(m: Material) {
    setRemoving(null)
    const { error } = await supabase!.from('materials').update({ active: false }).eq('id', m.id)
    if (error) setError(error.message)
    void load()
  }

  if (error && !materials)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!materials) return <Loading />

  return (
    <div>
      {saves.error && <SaveFeedback state={saves} retry={saves.queue.retry} />}
      {error && <p role="alert" className="save-feedback save-failed">{error}<button onClick={() => setError(null)}>Dismiss</button></p>}
      <PriceList key={mode} kind={mode === 'hardware' ? 'Hardware' : 'Materials'} items={items} staleDays={staleDays} canEdit={canEdit}
        addLabel={mode === 'hardware' ? 'Add hardware' : 'Add material'} saveNote={saves.pending ? 'Saving…' : saves.saved ? 'Saved' : ''} placeholder="Name or supplier"
        onAdd={() => setFormTarget('new')} onEdit={setFormTarget} onCost={(m, cost) => void saveCost(m, cost)} onStillGood={stillGood}
        groupOf={m => m.category} detail={m => m.notes} searchText={m => `${m.supplier ?? ''} ${m.notes ?? ''}`}
        extra={{ label: 'Supplier', of: m => m.supplier || '—' }} />

      {dupTarget && canEdit && (
        <MaterialForm
          key={`copy-${dupTarget.id}`}
          material={dupTarget}
          duplicate
          categories={
            mode === 'hardware'
              ? HARDWARE_CATEGORIES
              : [...new Set([...GENERAL_CATEGORIES, ...materials.map((m) => m.category)])].filter(
                  (c) => !HARDWARE_CATEGORIES.includes(c),
                )
          }
          onClose={() => setDupTarget(null)}
          onSaved={() => {
            setDupTarget(null)
            void load()
          }}
        />
      )}
      {formTarget && canEdit && (
        <MaterialForm
          material={formTarget === 'new' ? null : formTarget}
          categories={
            mode === 'hardware'
              ? HARDWARE_CATEGORIES
              : [...new Set([...GENERAL_CATEGORIES, ...materials.map((m) => m.category)])].filter(
                  (c) => !HARDWARE_CATEGORIES.includes(c),
                )
          }
          onCopy={formTarget === 'new' ? undefined : () => { setDupTarget(formTarget); setFormTarget(null) }}
          onRemove={formTarget === 'new' ? undefined : () => { setRemoving(formTarget); setFormTarget(null) }}
          onClose={() => setFormTarget(null)}
          onSaved={() => {
            setFormTarget(null)
            void load()
          }}
        />
      )}
      {removing && (
        <ConfirmDialog
          title="Remove material"
          message={`Remove ${removing.name} from the library? Assemblies that already use it keep it, but nobody can pick it for new work.`}
          confirmLabel="Remove"
          onConfirm={() => void remove(removing)}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  )
}

function MaterialForm({
  material,
  categories,
  duplicate = false,
  onCopy,
  onRemove,
  onClose,
  onSaved,
}: {
  material: Material | null
  categories: string[]
  duplicate?: boolean
  onCopy?: () => void
  onRemove?: () => void
  onClose: () => void
  onSaved: () => void
}) {
  const [name, setName] = useState(duplicate && material ? `${material.name} COPY` : material?.name ?? '')
  const [category, setCategory] = useState(material?.category ?? categories[0] ?? 'WOOD PANEL')
  const [unit, setUnit] = useState(material?.unit ?? 'EACH')
  const [cost, setCost] = useState(material?.cost == null ? '' : String(material.cost))
  const [supplier, setSupplier] = useState(material?.supplier ?? '')
  const [notes, setNotes] = useState(material?.notes ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const unitOptions = MATERIAL_UNITS.includes(unit) ? MATERIAL_UNITS : [unit, ...MATERIAL_UNITS]

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const fields = {
      name: name.trim().toUpperCase(),
      category,
      unit,
      cost: cost === '' ? null : Number(cost),
      supplier: supplier.trim().toUpperCase() || null,
      notes: notes.trim() || null,
    }
    const { error } = material && !duplicate
      ? await supabase!.from('materials').update(fields).eq('id', material.id)
      : await supabase!.from('materials').insert(fields)
    if (error) {
      setError(error.message.includes('duplicate') ? 'A material with that name already exists.' : error.message)
      setBusy(false)
    } else onSaved()
  }

  return (
    <Modal title={duplicate ? 'Copy material' : material ? 'Edit material' : 'Add material'} onClose={onClose}>
        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <label className="block">
            <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Name</span>
            <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus className="input" placeholder={`3/4" WHITE MELAMINE (4'X8')`} />
          </label>
          <div className="grid grid-cols-3 gap-3">
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Category</span>
              <select value={category} onChange={(e) => setCategory(e.target.value)} className="input">
                {categories.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Unit</span>
              <select value={unit} onChange={(e) => setUnit(e.target.value)} className="input">
                {unitOptions.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Cost ($)</span>
              <input type="number" step="any" min="0" value={cost} onChange={(e) => setCost(e.target.value)} className="input" />
            </label>
          </div>
          <label className="block">
            <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Supplier</span>
            <input value={supplier} onChange={(e) => setSupplier(e.target.value)} className="input" />
          </label>
          <label className="block">
            <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Notes</span>
            <input value={notes} onChange={(e) => setNotes(e.target.value)} className="input" placeholder="Sold 100/pack · price varies by grade…" />
          </label>
          {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {onRemove && <button type="button" onClick={onRemove} className="modal-quiet modal-quiet-danger">Remove</button>}
            {onCopy && <button type="button" onClick={onCopy} className="modal-quiet mr-auto">Make a copy</button>}
            <button type="button" onClick={onClose} className="index-secondary">Cancel</button>
            <button type="submit" disabled={busy} className="index-primary">
              {busy ? 'Saving…' : material && !duplicate ? 'Save changes' : 'Add'}
            </button>
          </div>
        </form>
    </Modal>
  )
}
