import Loading from '../../components/Loading'
import SaveFeedback from '../../components/SaveFeedback'
import { useSaveQueue } from '../../lib/useSaveQueue'
import { checkedWrite } from '../../lib/saveQueue'
import PriceList from '../../components/PriceList'
import { useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { supabase } from '../../lib/supabase'
import { useAuth } from '../../lib/auth'
import type { Finish } from '../../lib/types'
import { confirmPrice } from '../../components/LibraryBits'
import ConfirmDialog from '../../components/ConfirmDialog'
import Modal from '../../components/Modal'

const FINISH_UNITS = ['SQ/FT', 'SHEET']
const SLOT_OPTIONS = ['', 'CABINET_LAM', 'PLAM 1', 'PLAM 2', 'PLAM 3', 'PLAM 4', 'SS 1', 'SS 2', 'SS 3', 'SS 4']

export default function Finishes() {
  const { canEdit } = useAuth()
  const saves = useSaveQueue()
  const [finishes, setFinishes] = useState<Finish[] | null>(null)
  const [staleDays, setStaleDays] = useState(90)
  const [error, setError] = useState<string | null>(null)
  const [formTarget, setFormTarget] = useState<Finish | 'new' | null>(null)
  const [dupTarget, setDupTarget] = useState<Finish | null>(null)
  const [removing, setRemoving] = useState<Finish | null>(null)

  async function load() {
    const [finRes, setRes] = await Promise.all([
      supabase!.from('finishes').select('*').eq('active', true).order('type').order('name'),
      supabase!.from('settings').select('value').eq('key', 'price_staleness_days').single(),
    ])
    if (finRes.error) setError(finRes.error.message)
    else setFinishes(finRes.data as Finish[])
    if (setRes.data) setStaleDays(Number(setRes.data.value))
  }

  useEffect(() => {
    void load()
  }, [])

  function stillGood(f: Finish) {
    const cost_updated_at = new Date().toISOString()
    setFinishes(previous => previous!.map(row => row.id === f.id ? { ...row, cost_updated_at } : row))
    saves.queue.enqueue(`Price check for ${f.name}`, async () => { const problem = await confirmPrice('finishes', f.id); if (problem) throw new Error(problem) })
  }

  async function patch(f: Finish, fields: Partial<Finish>) {
    const changes = fields.cost !== undefined ? { ...fields, cost_updated_at: new Date().toISOString() } : fields
    if (fields.active !== false) setFinishes(previous => previous!.map(row => row.id === f.id ? { ...row, ...changes } : row))
    saves.queue.enqueue(`Finish ${f.name}`, async () => {
      await checkedWrite(supabase!.from('finishes').update(changes).eq('id', f.id).select('id').single())
      if (fields.active === false) setFinishes(previous => previous!.filter(row => row.id !== f.id))
    })
  }

  if (error && !finishes)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!finishes) return <Loading />

  return (
    <div>
      {saves.error && <SaveFeedback state={saves} retry={saves.queue.retry} />}
      {error && <p role="alert" className="save-feedback save-failed">{error}<button onClick={() => setError(null)}>Dismiss</button></p>}
      <PriceList kind="Finishes" items={finishes} staleDays={staleDays} canEdit={canEdit} addLabel="Add finish" saveNote={saves.pending ? 'Saving…' : saves.saved ? 'Saved' : ''} placeholder="Name, brand or color code"
        onAdd={() => setFormTarget('new')} onEdit={setFormTarget} onCost={(f, cost) => void patch(f, { cost })} onStillGood={stillGood}
        groupOf={f => f.type} searchText={f => `${f.brand ?? ''} ${f.color_code ?? ''} ${f.default_slot ?? ''}`}
        detail={f => (f.brand || f.color_code) && <>{f.brand}{f.brand && f.color_code && ' · '}{f.color_code && <span className="code-text">{f.color_code}</span>}</>}
        extra={{ label: 'Usual slot', of: f => f.default_slot || '—' }} />

      {dupTarget && (
        <FinishForm
          finish={dupTarget}
          duplicate
          onClose={() => setDupTarget(null)}
          onSaved={() => {
            setDupTarget(null)
            void load()
          }}
        />
      )}
      {formTarget && canEdit && (
        <FinishForm
          finish={formTarget === 'new' ? null : formTarget}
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
          title="Remove finish"
          message={`Remove ${removing.name} from the library?`}
          confirmLabel="Remove"
          onConfirm={() => {
            void patch(removing, { active: false })
            setRemoving(null)
          }}
          onCancel={() => setRemoving(null)}
        />
      )}
    </div>
  )
}

function FinishForm({
  finish, duplicate = false, onCopy, onRemove, onClose, onSaved,
}: {
  finish: Finish | null
  duplicate?: boolean
  onCopy?: () => void
  onRemove?: () => void
  onClose: () => void
  onSaved: () => void
}) {
  const [type, setType] = useState(finish?.type ?? 'Laminate')
  const [name, setName] = useState(duplicate && finish ? `${finish.name} COPY` : finish?.name ?? '')
  const [brand, setBrand] = useState(finish?.brand ?? '')
  const [colorCode, setColorCode] = useState(finish?.color_code ?? '')
  const [unit, setUnit] = useState(finish?.unit ?? 'SQ/FT')
  const [cost, setCost] = useState(finish?.cost == null ? '' : String(finish.cost))
  const [slot, setSlot] = useState(finish?.default_slot ?? '')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  async function handleSubmit(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const fields = {
      type,
      name: name.trim(),
      brand: brand.trim().toUpperCase() || null,
      color_code: colorCode.trim() || null,
      unit,
      cost: cost === '' ? null : Number(cost),
      default_slot: slot || null,
    }
    const { error } = finish && !duplicate
      ? await supabase!.from('finishes').update(fields).eq('id', finish.id).select('id').single()
      : await supabase!.from('finishes').insert(fields)
    if (error) {
      setError(error.message.includes('duplicate') ? 'A finish with that name already exists.' : error.message)
      setBusy(false)
    } else onSaved()
  }

  return (
    <Modal title={duplicate ? 'Copy finish' : finish ? 'Edit finish' : 'Add finish'} onClose={onClose}>
        <form onSubmit={handleSubmit} className="space-y-4 p-5">
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Type</span>
              <select value={type} onChange={(e) => setType(e.target.value)} className="input">
                <option>Laminate</option>
                <option>Solid surface</option>
              </select>
            </label>
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Name</span>
              <input value={name} onChange={(e) => setName(e.target.value)} required autoFocus className="input" placeholder="Designer White D354" />
            </label>
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Brand</span>
              <input value={brand} onChange={(e) => setBrand(e.target.value)} className="input" placeholder="WILSONART" />
            </label>
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Mfr color code</span>
              <input value={colorCode} onChange={(e) => setColorCode(e.target.value)} className="input" placeholder="D354-60" />
            </label>
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Unit</span>
              <select value={unit} onChange={(e) => setUnit(e.target.value)} className="input">
                {FINISH_UNITS.map((u) => (
                  <option key={u}>{u}</option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Cost ($)</span>
              <input type="number" step="any" min="0" value={cost} onChange={(e) => setCost(e.target.value)} className="input" />
            </label>
            <label className="block col-span-2">
              <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Usual slot (optional)</span>
              <select value={slot} onChange={(e) => setSlot(e.target.value)} className="input">
                {SLOT_OPTIONS.map((s) => (
                  <option key={s} value={s}>
                    {s === '' ? '— none —' : s}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {error && <p className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
          <div className="flex flex-wrap items-center justify-end gap-3">
            {onRemove && <button type="button" onClick={onRemove} className="modal-quiet modal-quiet-danger">Remove</button>}
            {onCopy && <button type="button" onClick={onCopy} className="modal-quiet mr-auto">Make a copy</button>}
            <button type="button" onClick={onClose} className="index-secondary">Cancel</button>
            <button type="submit" disabled={busy} className="index-primary">
              {busy ? 'Saving…' : finish && !duplicate ? 'Save changes' : 'Add'}
            </button>
          </div>
        </form>
    </Modal>
  )
}
