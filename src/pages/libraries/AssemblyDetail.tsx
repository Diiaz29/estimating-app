import RollingMoney from '../../components/RollingMoney'
import Loading from '../../components/Loading'
import { assemblyCategory, assemblyProductNumber } from '../../lib/assemblySearch'
import Panel from '../../components/Panel'
import UiIcon from '../../components/UiIcon'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase'
import { savesSettled } from '../../lib/autosave'
import { useAuth } from '../../lib/auth'
import { checkedWrite } from '../../lib/saveQueue'
import { useAutosave } from '../../lib/useAutosave'
import type { Assembly, AssemblyMaterial, Material } from '../../lib/types'
import { fmtCost } from '../../lib/format'
import { sentenceCase, unitWords } from '../../lib/libraryPrices'
import { ListEmpty } from '../../components/ListBits'
import ConfirmDialog from '../../components/ConfirmDialog'

export const SLOTS = ['CABINET_LAM', 'PLAM 1', 'PLAM 2', 'PLAM 3', 'PLAM 4', 'SS 1', 'SS 2', 'SS 3', 'SS 4', 'BOX']

export default function AssemblyDetail() {
  const { id } = useParams<{ id: string }>()
  const navigate = useNavigate()
  const { canEdit } = useAuth()
  const [assembly, setAssembly] = useState<Assembly | null>(null)
  const [bom, setBom] = useState<AssemblyMaterial[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [removed, setRemoved] = useState<AssemblyMaterial | null>(null)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [removeError, setRemoveError] = useState<string | null>(null)

  const { saver, invalid } = useAutosave(`assembly:${id}`, {
    label: 'Assembly details',
    // These steer prices, so a half-typed number is never used.
    delay: null,
    check: checkAssembly,
    write: fields => checkedWrite(supabase!.from('assemblies').update(fields).eq('id', id!).select('id').single()),
    onDiscard: () => void load(),
  })

  async function load() {
    await savesSettled()
    const [asmRes, bomRes, matRes] = await Promise.all([
      supabase!.from('assemblies').select('*').eq('id', id!).single(),
      supabase!.from('assembly_materials').select('*, material:materials(*)').eq('assembly_id', id!).order('created_at'),
      supabase!.from('materials').select('*').eq('active', true).order('category').order('name'),
    ])
    if (asmRes.error) setError(asmRes.error.message)
    else setAssembly({ ...asmRes.data as Assembly, ...saver.drafts() })
    if (bomRes.data) setBom(bomRes.data as AssemblyMaterial[])
    if (matRes.data) setMaterials(matRes.data as Material[])
  }

  useEffect(() => {
    void load()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  if (error && !assembly)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!assembly) return <Loading />

  const productNumber = assemblyProductNumber(assembly)
  const isEA = assembly.pricing_unit === 'EA'
  const isSF = assembly.pricing_unit === 'SF'
  const unitWord = isEA ? 'box' : isSF ? 'sq ft' : 'foot'
  const width = Number(assembly.typical_width_in) || (isSF ? 25 : 24)

  function patch(fields: Partial<Assembly>) {
    setAssembly((a) => (a ? { ...a, ...fields } : a))
    saver.edit(fields)
  }

  /** For buttons, which have no field to leave. */
  function choose(fields: Partial<Assembly>) {
    patch(fields)
    void saver.flush()
  }

  async function saveBomRow(row: AssemblyMaterial, fields: Partial<AssemblyMaterial>) {
    const { error } = await supabase!.from('assembly_materials').update(fields).eq('id', row.id)
    setError(error?.message ?? null)
    void load()
  }

  async function addBomRow(source: string) {
    const { error } = await supabase!.from('assembly_materials').insert({ assembly_id: assembly!.id, qty: 1, waste_pct: 0, ...sourceFields(source, materials) })
    setError(error?.message ?? null)
    void load()
  }

  async function removeBomRow(row: AssemblyMaterial) {
    const { error } = await supabase!.from('assembly_materials').delete().eq('id', row.id)
    setError(error?.message ?? null)
    if (!error) setRemoved(row)
    void load()
  }

  async function restoreBomRow({ id, assembly_id, material_id, slot, label, qty, waste_pct }: AssemblyMaterial) {
    const { error } = await supabase!.from('assembly_materials').insert({ id, assembly_id, material_id, slot, label, qty, waste_pct })
    setError(error?.message ?? null)
    if (!error) setRemoved(null)
    void load()
  }

  async function removeAssembly() {
    if (!assembly || busy) return
    setBusy(true)
    await saver.flush()
    setRemoveError(null)
    const { error } = await supabase!.rpc('remove_library_assembly', { p_assembly_id: assembly.id })
    setBusy(false)
    setConfirmDelete(false)
    if (error) {
      setRemoveError(error.code === 'PGRST202' ? 'Assembly removal will be available after the database update.' : error.message)
      return
    }
    navigate('/libraries/assemblies')
  }

  // rough material cost preview per unit (slots shown as "per job")
  const knownCost = bom.reduce((sum, r) => sum + (r.material?.cost != null ? Number(r.qty) * (1 + Number(r.waste_pct)) * Number(r.material.cost) : 0), 0)
  const hasSlots = bom.some((r) => r.slot)

  const number = (field: 'build_minutes' | 'install_minutes' | 'typical_width_in', label: string, extra?: Partial<Assembly>) => <Field label={label} error={invalid[field]}>
    <input type="number" step="any" min="0" inputMode="decimal" disabled={!canEdit} className="input" aria-invalid={!!invalid[field]}
      value={assembly[field] == null ? '' : Number(assembly[field])}
      onChange={event => patch({ [field]: event.target.value === '' ? null : Number(event.target.value), ...extra } as Partial<Assembly>)} />
  </Field>

  return (
    <div className="assembly" onBlur={() => saver.leave()}>
      <Link to="/libraries/assemblies" className="assembly-back"><UiIcon name="left" /> All assemblies</Link>

      <div className="split"><div className="split-main">
      <section className="assembly-card" aria-label="Assembly details">
        <div className="is-half"><Field label="Name" error={invalid.name}>
          <input value={assembly.name} onChange={event => patch({ name: event.target.value })} disabled={!canEdit} className="input assembly-name" aria-invalid={!!invalid.name} />
        </Field></div>
        <div className="assembly-fact">Category<strong>{sentenceCase(assemblyCategory(assembly))}</strong></div>
        <div className="assembly-fact">Product number<strong className="code-text">{productNumber ?? 'None yet'}</strong></div>
        <div className="is-whole"><Field label="Description">
          <textarea rows={2} value={assembly.description ?? ''} onChange={event => patch({ description: event.target.value || null })} disabled={!canEdit} className="input" />
        </Field></div>
        <fieldset disabled={!canEdit}><legend>Priced per</legend>
          <div className="assembly-units">{([['EA', 'Box'], ['LF', 'Foot'], ['SF', 'Sq ft']] as const).map(([unit, label]) =>
            <button type="button" key={unit} aria-pressed={assembly.pricing_unit === unit} onClick={() => choose({ pricing_unit: unit })}>{label}</button>)}</div>
        </fieldset>
        {number('build_minutes', `Build minutes per ${unitWord}`)}
        {number('install_minutes', `Install minutes per ${unitWord}`)}
        {(isEA || isSF) && number('typical_width_in', isSF ? 'Countertop depth, inches' : 'Usual width, inches', { width_confirmed: false })}
      </section>

      <section className="records" aria-labelledby="assembly-materials">
        <div className="records-tools"><h2 id="assembly-materials">Materials for one {unitWord}</h2>
          {canEdit && <SourceSelect label="Add a material" placeholder="Add a material or finish…" value="" materials={materials} onChange={source => void addBomRow(source)} />}
        </div>
        {error && <p role="alert" className="assembly-note is-error">{error}</p>}
        {removed && <p role="status" className="assembly-note">{removed.label ?? 'The material'} removed. <button type="button" className="records-quiet" onClick={() => void restoreBomRow(removed)}>Undo</button></p>}
        {!bom.length ? <ListEmpty title="No materials yet">Until you add materials, this assembly is priced on labor alone.</ListEmpty> : <table>
          <thead><tr><th scope="col">Material or finish</th><th scope="col" className="is-number">Quantity</th><th scope="col" className="is-number">Waste %</th><th scope="col" className="is-number">Price</th><th scope="col" className="is-number">Cost</th>{canEdit && <th scope="col"><span className="sr-only">Actions</span></th>}</tr></thead>
          <tbody>{bom.map(row => <BomRow key={row.id} row={row} materials={materials} canEdit={canEdit} onSave={fields => void saveBomRow(row, fields)} onRemove={() => void removeBomRow(row)} />)}</tbody>
        </table>}
      </section>

      </div>
      <div className="split-side is-kept">
        <Panel title={`One ${unitWord}`}>
          <dl className="panel-figures">
            <div><dt>Building</dt><dd>{Number(assembly.build_minutes)} min</dd></div>
            <div><dt>Installing</dt><dd>{Number(assembly.install_minutes)} min</dd></div>
            <div className="is-total"><dt>Materials</dt><dd><RollingMoney>{fmtCost(knownCost)}</RollingMoney></dd></div>
          </dl>
          {hasSlots && <p className="panel-text panel-foot">Plus the finishes each job picks.</p>}
        </Panel>
        {(isEA || isSF) && <Panel title={isSF ? 'Countertop depth' : 'Usual width'}>
          <p className="panel-text">{isEA ? <>Turns feet into boxes. A 12 ft run of {width} in cabinets is {Math.round(12 / (width / 12) * 10) / 10} boxes. Things counted one by one, like end panels, ignore it.</>
            : <>Turns feet into square feet. A 12 ft run {width} in deep is {Math.round(width * 10) / 10} sq ft.</>}</p>
          {!assembly.width_confirmed && <div className="assembly-width panel-foot">
            <p>Nobody has checked this {isSF ? 'depth' : 'width'} yet.</p>
            {canEdit && <button type="button" className="index-secondary" onClick={() => choose({ width_confirmed: true })}>{isSF ? 'Depth is right' : 'Width is right'}</button>}
          </div>}
        </Panel>}
        {canEdit && <p className="panel-text">If you change how it’s priced, check the minutes and quantities again.</p>}
      </div></div>

      {canEdit && <div>
        {removeError && <p role="alert" className="mb-3 text-sm text-red-700">{removeError}</p>}
        <button type="button" disabled={busy} onClick={() => setConfirmDelete(true)} className="assembly-remove">Remove this assembly</button>
      </div>}

      {confirmDelete && (
        <ConfirmDialog
          title="Remove assembly"
          message={`Remove ${assembly.name} from the library? If it has been used in a bid, it will be archived. Otherwise it will be deleted and its number can be reused.`}
          confirmLabel="Remove"
          onConfirm={() => void removeAssembly()}
          onCancel={() => setConfirmDelete(false)}
        />
      )}
    </div>
  )
}

export function checkAssembly(field: string, value: unknown): string | null {
  if (field === 'name' && !String(value ?? '').trim()) return 'Enter a name to save this.'
  if (field.endsWith('_minutes') && value === null) return 'Enter the minutes, or 0.'
  return typeof value === 'number' && value < 0 ? 'Enter zero or more.' : null
}

/** What a choice in the material list saves: a finish slot each job fills in, or one material. */
function sourceFields(source: string, materials: Material[]): Pick<AssemblyMaterial, 'material_id' | 'slot' | 'label'> {
  if (source.startsWith('slot:')) return { material_id: null, slot: source.slice(5), label: source.slice(5) }
  const id = source.slice(4)
  return { material_id: id, slot: null, label: materials.find(m => m.id === id)?.name ?? null }
}

function SourceSelect({ label, value, placeholder, materials, onChange }: { label: string; value: string; placeholder?: string; materials: Material[]; onChange: (source: string) => void }) {
  return <select aria-label={label} value={value} onChange={event => { if (event.target.value) onChange(event.target.value) }}>
    {placeholder && <option value="">{placeholder}</option>}
    <optgroup label="Finishes each job picks">{SLOTS.map(slot => <option key={slot} value={`slot:${slot}`}>{slot}</option>)}</optgroup>
    <optgroup label="Materials">{materials.map(m => <option key={m.id} value={`mat:${m.id}`}>{m.name}</option>)}</optgroup>
  </select>
}

function BomRow({ row, materials, canEdit, onSave, onRemove }: {
  row: AssemblyMaterial
  materials: Material[]
  canEdit: boolean
  onSave: (fields: Partial<AssemblyMaterial>) => void
  onRemove: () => void
}) {
  const [qty, setQty] = useState(String(Number(row.qty)))
  const [waste, setWaste] = useState(String(Math.round(Number(row.waste_pct) * 10000) / 100))

  useEffect(() => {
    setQty(String(Number(row.qty)))
    setWaste(String(Math.round(Number(row.waste_pct) * 10000) / 100))
  }, [row.qty, row.waste_pct])

  const name = row.slot ?? row.material?.name ?? row.label ?? 'this material'
  const unitCost = row.material?.cost ?? null
  const lineCost = unitCost != null ? Number(row.qty) * (1 + Number(row.waste_pct)) * unitCost : null
  // An empty or negative box goes back to what was saved instead of pricing at zero.
  const usable = (text: string) => text.trim() !== '' && Number(text) >= 0
  // A material taken out of the library stays on the assemblies that use it.
  const choices = row.material && !materials.some(m => m.id === row.material_id) ? [row.material, ...materials] : materials

  return (
    <tr>
      <td className="is-name">{canEdit
        ? <SourceSelect label={`Material: ${name}`} value={row.slot ? `slot:${row.slot}` : `mat:${row.material_id}`} materials={choices} onChange={source => onSave(sourceFields(source, choices))} />
        : <strong>{name}</strong>}</td>
      <td data-label="Quantity" className="is-number">{canEdit ? <input aria-label={`Quantity of ${name}`} type="number" step="any" min="0" inputMode="decimal" value={qty} onChange={event => setQty(event.target.value)}
        onBlur={() => { if (!usable(qty)) setQty(String(Number(row.qty))); else if (Number(qty) !== Number(row.qty)) onSave({ qty: Number(qty) }) }} /> : Number(row.qty)}</td>
      <td data-label="Waste %" className="is-number">{canEdit ? <input aria-label={`Waste percent for ${name}`} type="number" step="any" min="0" inputMode="decimal" value={waste} onChange={event => setWaste(event.target.value)}
        onBlur={() => { if (!usable(waste)) setWaste(String(Math.round(Number(row.waste_pct) * 10000) / 100)); else if (Number(waste) / 100 !== Number(row.waste_pct)) onSave({ waste_pct: Number(waste) / 100 }) }} /> : waste}</td>
      <td data-label="Price" className="is-number is-muted">{row.slot ? 'Per job' : unitCost == null ? <span className="is-due">No price</span> : <>{fmtCost(unitCost)}<small>{row.material && unitWords(row.material.unit)}</small></>}</td>
      <td data-label="Cost" className="is-number">{row.slot || lineCost == null ? '—' : fmtCost(lineCost)}</td>
      {canEdit && <td className="is-action"><button type="button" className="records-pen" onClick={onRemove} title="Take it off this assembly" aria-label={`Remove ${name}`}>×</button></td>}
    </tr>
  )
}

function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      {label}
      {children}
      {error && <small className="detail-field-error" role="alert">{error}</small>}
    </label>
  )
}
