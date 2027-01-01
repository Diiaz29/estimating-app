import RollingMoney from '../components/RollingMoney'
import Loading from '../components/Loading'
import { orderCoverage, sheetChecks, type OrderCheck } from '../lib/orderCoverage'
import { loadMaterialRequests, type RequestInput } from '../lib/materialRequests'
import { loadInventory } from '../lib/shopInventory'
import { errorMessage } from '../lib/loadResults'
import Panel from '../components/Panel'
import { ListGroup } from '../components/ListBits'
import SheetRequests from '../components/SheetRequests'
import ProductionScopeNotice from '../components/ProductionScopeNotice'
import { useProductionScope } from '../lib/useProductionScope'
import UiIcon from '../components/UiIcon'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import { resolveLaminateSlot } from '../lib/cabinetLaminate'
import type {
  Area, AreaFinishOverride, AreaMaterialOverride, Assembly, AssemblyMaterial, Bid, BidFinish, BidMaterialOverride,
  Finish, LineItem, Material,
} from '../lib/types'
import { fmtCost, fmtMoney } from '../lib/format'
import '../text-effects.css'

interface PurchaseRow {
  key: string
  name: string
  unit: string
  supplier: string
  rawQty: number
  buyQty: number
  unitCost: number | null
  total: number | null
}

/** Whole units you can't buy fractions of. */
const WHOLE_UNITS = new Set(['EACH', 'SHEET', 'GALLON', 'PER BOX'])

async function loadPurchasing(user: string) {
  const [requests, stock] = await Promise.all([loadMaterialRequests(user), loadInventory(user)])
  if (requests.preview || stock.preview) throw new Error('Shared orders or inventory unavailable.')
  return { orders: requests.rows, inventory: stock.rows }
}

export default function OrderSheet() {
  const { id } = useParams<{ id: string }>()
  const { session, canSchedule } = useAuth()
  const [bid, setBid] = useState<Bid | null>(null)
  const [areas, setAreas] = useState<Area[]>([])
  const [lines, setLines] = useState<LineItem[]>([])
  const [assemblies, setAssemblies] = useState<Pick<Assembly, 'id' | 'category'>[]>([])
  const [bom, setBom] = useState<AssemblyMaterial[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [bidFinishes, setBidFinishes] = useState<BidFinish[]>([])
  const [overrides, setOverrides] = useState<BidMaterialOverride[]>([])
  const [areaOverrides, setAreaOverrides] = useState<AreaMaterialOverride[]>([])
  const [areaFinishOverrides, setAreaFinishOverrides] = useState<AreaFinishOverride[]>([])
  const [checks, setChecks] = useState<OrderCheck[]>([])
  const [purchases, setPurchases] = useState<Awaited<ReturnType<typeof loadPurchasing>> | null>(null)
  const [requesting, setRequesting] = useState(false)
  const [updating, setUpdating] = useState(false)
  const [notice, setNotice] = useState('')
  const staff = canSchedule && session && bid?.status === 'won' && !bid.completed_at ? session.user.id : null
  useEffect(() => {
    let current = true
    if (staff) void loadPurchasing(staff).then(result => {
      if (current) setPurchases(result)
    }).catch(e => { if (current) setNotice(errorMessage(e)) })
    return () => { current = false }
  }, [staff])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let current = true
    setLoading(true)
    ;(async () => {
      const [bidRes, areaRes, assemblyRes, bomRes, matRes, bfRes, ovrRes, chkRes] = await Promise.all([
        supabase!.from('bids').select('*').eq('id', id!).single(),
        supabase!.from('areas').select('*').eq('bid_id', id!),
        supabase!.from('assemblies').select('id, category'),
        supabase!.from('assembly_materials').select('*'),
        supabase!.from('materials').select('*'),
        supabase!.from('bid_finishes').select('*, finish:finishes(*)').eq('bid_id', id!),
        supabase!.from('bid_material_overrides').select('*').eq('bid_id', id!),
        supabase!.from('order_checks').select('item_key, checked_at').eq('bid_id', id!),
      ])
      if (!current) return
      for (const result of [bidRes,areaRes,assemblyRes,bomRes,matRes,bfRes,ovrRes,chkRes]) if (result.error) throw new Error(result.error.message)
      setBid(bidRes.data as Bid)
      const areaRows = (areaRes.data ?? []) as Area[]
      setAreas(areaRows)
      if (areaRows.length > 0) {
        const [lineRes, aoRes, afoRes] = await Promise.all([
          supabase!.from('line_items').select('*').in('area_id', areaRows.map((a) => a.id)),
          supabase!.from('area_material_overrides').select('*').in('area_id', areaRows.map((a) => a.id)),
          supabase!.from('area_finish_overrides').select('*, finish:finishes(*)').in('area_id', areaRows.map((a) => a.id)),
        ])
        if (!current) return
        for (const result of [lineRes,aoRes,afoRes]) if (result.error) throw new Error(result.error.message)
        setLines((lineRes.data ?? []) as LineItem[])
        setAreaOverrides((aoRes.data ?? []) as AreaMaterialOverride[])
        setAreaFinishOverrides((afoRes.data ?? []) as AreaFinishOverride[])
      }
      setAssemblies(assemblyRes.data ?? [])
      setBom((bomRes.data ?? []) as AssemblyMaterial[])
      setMaterials((matRes.data ?? []) as Material[])
      setBidFinishes((bfRes.data ?? []) as BidFinish[])
      setOverrides((ovrRes.data ?? []) as BidMaterialOverride[])
      setChecks(chkRes.data ?? [])
    })().catch(e => {if(current) setError(e instanceof Error ? e.message : String(e))}).finally(()=>{if(current)setLoading(false)})
    return () => {current=false}
  }, [id])

  const { scope, loading: scopeLoading, error: scopeError } = useProductionScope(bid, areas)
  const { groups, warnings } = useMemo(() => {
    const warnings = new Set<string>()
    if (!bid || !scope) return { groups: [], warnings }
    const areaById = new Map(scope.included.map((a) => [a.id, a]))
    const bomByAsm = new Map<string, AssemblyMaterial[]>()
    for (const r of bom) {
      if (!bomByAsm.has(r.assembly_id)) bomByAsm.set(r.assembly_id, [])
      bomByAsm.get(r.assembly_id)!.push(r)
    }
    const categories = new Map(assemblies.map(a => [a.id, a.category]))
    const matById = new Map(materials.map((m) => [m.id, m]))
    const finBySlot = new Map(bidFinishes.map((bf) => [bf.slot, bf.finish!]))
    const areaFinOvr = new Map<string, Map<string, Finish>>()
    for (const o of areaFinishOverrides) {
      if (!o.finish) continue
      if (!areaFinOvr.has(o.area_id)) areaFinOvr.set(o.area_id, new Map())
      areaFinOvr.get(o.area_id)!.set(o.slot, o.finish)
    }
    const ovr = new Map(overrides.map((o) => [o.from_material_id, o.to_material_id]))
    const areaOvr = new Map<string, Map<string, string>>()
    for (const o of areaOverrides) {
      if (!areaOvr.has(o.area_id)) areaOvr.set(o.area_id, new Map())
      areaOvr.get(o.area_id)!.set(o.from_material_id, o.to_material_id)
    }

    // aggregate quantities
    const agg = new Map<string, PurchaseRow>()
    for (const line of lines) {
      const area = areaById.get(line.area_id)
      if (!area || area.is_alternate) continue
      if (line.kind === 'manual') warnings.add(area.name + ' · Check one-off item ' + (line.name || 'without a name'))
      if (line.kind !== 'assembly' || !line.assembly_id) continue
      const mult = Number(line.quantity) * Number(area.multiplier)
      for (const row of bomByAsm.get(line.assembly_id) ?? []) {
        const qty = Number(row.qty) * (1 + Number(row.waste_pct)) * mult
        let key: string, name: string, unit: string, supplier: string, cost: number | null
        if (row.slot) {
          // room finish pick beats the job-wide assignment
          const areaPicks = areaFinOvr.get(area.id)
          const finishSlot = resolveLaminateSlot(row.slot, categories.get(line.assembly_id), areaPicks)
          const fin = areaPicks?.get(finishSlot) ?? finBySlot.get(row.slot)
          if (!fin) { warnings.add(area.name + ' · Missing finish ' + finishSlot); continue }
          key = `fin:${fin.id}`
          name = `${fin.name}${fin.color_code ? ` (${fin.color_code})` : ''}`
          unit = fin.unit
          supplier = fin.brand ?? 'FINISHES'
          cost = fin.cost == null ? null : Number(fin.cost)
        } else if (row.material_id) {
          // room's pick beats the job-wide pick
          const effId = areaOvr.get(area.id)?.get(row.material_id) ?? ovr.get(row.material_id) ?? row.material_id
          const mat = matById.get(effId)
          if (!mat) { warnings.add(area.name + ' · Missing material'); continue }
          key = `mat:${mat.id}`
          name = mat.name
          unit = mat.unit
          supplier = mat.supplier ?? 'OTHER'
          cost = mat.cost == null ? null : Number(mat.cost)
        } else continue
        const existing = agg.get(key)
        if (existing) existing.rawQty += qty
        else agg.set(key, { key, name, unit, supplier, rawQty: qty, buyQty: 0, unitCost: cost, total: null })
      }
    }
    for (const row of agg.values()) {
      row.buyQty = WHOLE_UNITS.has(row.unit) ? Math.ceil(row.rawQty - 1e-9) : Math.round(row.rawQty * 10) / 10
      row.total = row.unitCost == null ? null : row.buyQty * row.unitCost
    }
    // group by supplier
    const map = new Map<string, PurchaseRow[]>()
    for (const row of [...agg.values()].sort((a, b) => a.name.localeCompare(b.name))) {
      if (!map.has(row.supplier)) map.set(row.supplier, [])
      map.get(row.supplier)!.push(row)
    }
    return { groups: [...map.entries()].sort((a, b) => a[0].localeCompare(b[0])), warnings }
  }, [bid, scope, lines, assemblies, bom, materials, bidFinishes, overrides, areaOverrides, areaFinishOverrides])

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (scopeError) return <p role="alert">Could not load production scope: {scopeError}. Refresh to retry.</p>
  if (loading || scopeLoading || !bid || !scope) return <Loading />

  const manual = sheetChecks(checks)
  async function toggleCheck(row: PurchaseRow) {
    if (!scope || scope.issues.length || updating) return
    setUpdating(true)
    const key = manual.get(row.key)?.key
    try {
      const table = supabase!.from('order_checks')
      const item_key = row.key + '@' + row.buyQty
      const result = key
        ? await table.delete().eq('bid_id', bid!.id).eq('item_key', key)
        : await table.upsert({ bid_id: bid!.id, item_key, checked_by: session?.user.email ?? null })
      if (result.error) throw new Error(result.error.message)
      if (key) setChecks(checks.filter(row => row.item_key !== key))
      else {
        const saved = await supabase!.from('order_checks').select('item_key, checked_at').eq('bid_id', bid!.id)
        if (saved.error) throw new Error('Check saved. Refresh to see updated quantities.')
        setChecks(saved.data)
      }
      setNotice('')
    } catch (e) { setNotice(errorMessage(e)) }
    finally { setUpdating(false) }
  }

  const allRows = groups.flatMap(([, rows]) => rows)
  const coverage = staff && purchases ? orderCoverage(bid.id, allRows, purchases.orders, purchases.inventory, checks) : []
  const byKey = new Map(coverage.map(row => [row.key, row]))
  async function addRequests(inputs: RequestInput[]) {
    if (!staff || !scope || scope.issues.length) return
    const [latest, currentChecks] = await Promise.all([
      loadPurchasing(staff),
      supabase!.from('order_checks').select('item_key, checked_at').eq('bid_id', id!),
    ])
    if (currentChecks.error) throw new Error(currentChecks.error.message)
    const updated = orderCoverage(id!, allRows, latest.orders, latest.inventory, currentChecks.data)
    if (updated.some((row, i) => row.detail !== coverage[i].detail || row.remaining !== coverage[i].remaining)) {
      throw new Error('Purchasing details changed. Refresh the page and review quantities again.')
    }
    const result = await supabase!.from('material_requests').insert(inputs)
    if (result.error) throw new Error(result.error.message)
    setRequesting(false)
    setPurchases(null)
    setNotice('Added ' + inputs.length + (inputs.length === 1 ? ' request.' : ' requests.'))
    try { setPurchases(await loadPurchasing(staff)) }
    catch { setNotice('Requests saved. Refresh to see updated quantities.') }
  }

  const grandTotal = allRows.reduce((s, r) => s + (r.total ?? 0), 0)
  const done = allRows.filter(r => byKey.get(r.key)?.fullyOrdered ?? manual.has(r.key)).length

  return (
    <div className="zaid-page zaid-ordersheet space-y-5">
      <div>
        <Link to={`/bids/${bid.id}`} className="page-back print:hidden"><UiIcon name="left" /> {bid.name}</Link>
        <h1 className="print-title text-xl font-semibold tracking-tight">
          <span className="mr-2 code-text text-sm text-slate-500">{bid.job_number}</span>{bid.name} — order sheet
        </h1>
      </div>

      <ProductionScopeNotice scope={scope} bidId={bid.id} awarded={bid.status === "won"} />
      {notice && <p role="status" className="text-sm print:hidden">{notice}</p>}
      {staff && requesting && <SheetRequests job={bid} rows={coverage} onClose={() => setRequesting(false)} onSave={addRequests} />}

      <div className={groups.length ? 'split' : ''}>
        {groups.length === 0 ? <Panel title="Nothing to order yet">
          <p className="panel-text">Materials show up here once the estimate has cabinets or countertops.</p>
          <Link className="index-secondary panel-foot inline-flex print:hidden" to={`/bids/${bid.id}/estimate`}>Open estimate</Link>
        </Panel> : <section className="open-list order-sheet-list" aria-label="Materials to buy">
          <table className="phone-cards w-full text-sm">
            <thead><tr>
              <th><span className="sr-only">Ordered</span></th><th>Item</th><th className="is-number">Need</th><th className="is-number">Buy</th><th>Unit</th><th className="is-number">Unit cost</th><th className="is-number">Total</th>
            </tr></thead>
            {groups.map(([supplier, rows]) => <ListGroup key={supplier} title={supplier} note={fmtMoney(rows.reduce((sum, r) => sum + (r.total ?? 0), 0))} columns={7}>
                  {rows.map((r) => {
                    const info = byKey.get(r.key)
                    const checked = manual.has(r.key)
                    const ordered = info?.fullyOrdered ?? checked
                    const tracked = ordered && !checked
                    return (
                      <tr key={r.key}>
                        <td data-label="Ordered" className="sheet-check">
                          <input
                            type="checkbox"
                            aria-label={'Ordered ' + r.name}
                            checked={ordered || checked}
                            disabled={tracked || !canSchedule || updating || scope.issues.length > 0}
                            onChange={() => void toggleCheck(r)}
                                                        title={tracked ? 'Update this purchase in Material orders' : checked ? 'Clear manual checkmark' : 'Tick when ordered'}
                          />
                        </td>
                        <td className="is-wide">
                          <span className={`sheet-name ${ordered ? 'sheet-done' : ''}`}>{r.name}</span>
                          {info?.detail && <small className="sheet-detail print:hidden">{info.checkedShort && <strong>Review quantity · </strong>}{info.detail}</small>}
                        </td>
                        <td data-label="Need" className="is-number">
                          {Math.round(r.rawQty * 100) / 100}
                        </td>
                        <td data-label="Buy" className="is-number">{r.buyQty}</td>
                        <td data-label="Unit">{r.unit}</td>
                        <td data-label="Unit cost" className="is-number">{fmtCost(r.unitCost)}</td>
                        <td data-label="Total" className="is-number">{r.total == null ? '—' : fmtMoney(r.total)}</td>
                      </tr>
                    )
                  })}
            </ListGroup>)}
          </table>
        </section>}

        {groups.length > 0 && <div className="split-side is-kept">
          <Panel title="To buy">
            <dl className="panel-figures">
              <div><dt>Items ordered</dt><dd>{done} of {allRows.length}</dd></div>
              <div className="is-total"><dt>Estimated total</dt><dd><RollingMoney>{fmtMoney(grandTotal)}</RollingMoney></dd></div>
            </dl>
            {staff && <button type="button" className="index-primary panel-foot print:hidden" disabled={updating || !!scope.issues.length || !purchases} onClick={() => setRequesting(true)}>Request materials</button>}
            {staff && <p className="panel-text panel-foot print:hidden">Items ordered through <Link to={'/material-orders?job=' + bid.id} className="underline">Material orders</Link> check themselves off. Check off anything you bought another way.</p>}
          </Panel>
          {!!warnings.size && <Panel title="Check before ordering" note={warnings.size} className="print:hidden">
            <p className="panel-text">These are not on the list.</p>
            <ul className="panel-rows">{[...warnings].map(w => <li key={w} className="panel-row">{w}</li>)}</ul>
          </Panel>}
          <details className="panel-text print:hidden"><summary>How this list is made</summary>
            <p>It takes the materials in each cabinet times how many you’re building, and rounds whole items up. It counts the base rooms, accepted options and approved change orders. Drafts, options nobody accepted and one-off items are left out.</p>
            {bid.status === 'won' && checks.length > 0 && <p>If the job changes, look at the items you already checked, because the amounts may be different.</p>}
          </details>
        </div>}
      </div>
    </div>
  )
}
