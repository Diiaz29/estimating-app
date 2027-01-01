import RollingMoney from '../components/RollingMoney'
import Loading from '../components/Loading'
import ProductionScopeNotice from '../components/ProductionScopeNotice'
import SpendingRing from '../components/SpendingRing'
import EstimateTotal, { type TotalRow } from '../components/EstimateTotal'
import { spendingParts } from '../lib/finances'
import { creditNote, priceParts } from '../lib/moneyParts'
import { useProductionScope } from '../lib/useProductionScope'
import AssemblyPicker from '../components/AssemblyPicker'
import { assemblyLines, type AssemblyPick } from '../lib/assemblyPicker'
import { proposalFinishes } from '../lib/proposalFinishes'
import UiIcon from '../components/UiIcon'
import SaveFeedback from '../components/SaveFeedback'
import { useSaveQueue } from '../lib/useSaveQueue'
import { checkedWrite } from '../lib/saveQueue'
import { useEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { switchRoom } from '../lib/roomMotion'
import { Link, useLocation, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { savesSettled } from '../lib/autosave'
import { useAuth } from '../lib/auth'
import type {
  Area, AreaFinishOverride, AreaMaterialOverride, Assembly, AssemblyMaterial, Bid, BidAdders, BidFinish,
  BidMaterialOverride, ChangeOrder, Finish, LineItem, Material, Revision, Setting,
} from '../lib/types'
import { buildContext, priceBid, priceLine, priceChangeOrder, priceChangeOrderDetails, changeOrderAdderSelection, changeOrderAddedCostsTotal, baseAdderSelection, resolveMaterialId } from '../lib/pricing'
import { fmtCost, fmtDueDate, fmtMoney } from '../lib/format'
import { projectRevenue, revenueProfit } from '../lib/projectRevenue'
import { approvalToSave, loadChangeOrderCosts, readRevisions, revisionCostBasis } from '../lib/protectedCosts'
import { contractBeforeChange, cents, type BidAward } from '../lib/awardedContract'
import { loadBidAward } from '../lib/loadBidAward'
import { loadRestoreBackups, restoreEstimateVersion, restoreMessage, type RestoreBackup } from '../lib/estimateRestore'
import ConfirmDialog from '../components/ConfirmDialog'
import ViewOnlyBanner from '../components/ViewOnlyBanner'
import PhoneEstimate from '../components/PhoneEstimate'
import { usePhone } from '../lib/phone'
import PricingWarnings from '../components/PricingWarnings'
import { groupPricingWarnings, type WarningLocation } from '../lib/pricingWarnings'
import BidReviewPanel from '../components/BidReviewPanel'
import { missingFinishSlots, roomsMissingPrices } from '../lib/estimateRooms'
import { useBidReview } from '../lib/useBidReview'
import { canReviewEstimate, type ReviewAction } from '../lib/bidReview'

import '../estimate.css'
import { BASE_CABINET_LAMINATE, UPPER_CABINET_LAMINATE, cabinetLaminateLabel, cabinetLaminateSlot, slotLabel } from '../lib/cabinetLaminate'

const SLOTS = ['CABINET_LAM', 'PLAM 1', 'PLAM 2', 'PLAM 3', 'PLAM 4', 'SS 1', 'SS 2', 'SS 3', 'SS 4']

/** Plain word for a piece of hardware, from its library name. */
function hardwareLabel(name: string): string {
  const n = name.toUpperCase()
  if (n.includes('PLATE')) return 'Hinge plate'
  if (n.includes('HINGE')) return 'Hinge'
  if (n.includes('SLIDE')) return 'Slide'
  if (n.includes('PULL') || n.includes('KNOB')) return 'Pull'
  if (n.includes('LOCK')) return 'Lock'
  if (n.includes('POST')) return 'Partition post'
  if (n.includes('BRACE')) return 'Speed brace'
  if (n.includes('BRACKET')) return 'Bracket'
  if (n.includes('STANDARD')) return 'Standards'
  return name
}

/** A retired item stays listed where it is already picked, so the menu matches the price. */
const retired = (item: { active: boolean }) => item.active ? '' : ' (retired)'

/** Tells the styles how tall the side column is, so a tall one scrolls until its end shows and then stays put. */
function trackHeight(panel: HTMLElement | null) {
  if (!panel) return
  const watch = new ResizeObserver(() => panel.style.setProperty('--panel-height', `${panel.offsetHeight}px`))
  watch.observe(panel)
  return () => watch.disconnect()
}

export default function Estimate() {
  const { id } = useParams<{ id: string }>()
  const location = useLocation()
  const [restoreSuccess, setRestoreSuccess] = useState<string | null>(location.state?.restoreSuccess ?? null)
  const [restoreBackups, setRestoreBackups] = useState<RestoreBackup[]>([])
  const [backupError, setBackupError] = useState<string | null>(null)
  const [restoringBackup, setRestoringBackup] = useState<RestoreBackup | null>(null)
  const [searchParams] = useSearchParams()
  const requestedCo = searchParams.get('co')
  const { isAdmin, canEdit, session } = useAuth()
  const phone = usePhone()
  const review = useBidReview(id, canEdit)
  const reloadReview = review.reload
  const [bid, setBid] = useState<Bid | null>(null)
  const [areas, setAreas] = useState<Area[]>([])
  const [lines, setLines] = useState<LineItem[]>([])
  const [bidFinishes, setBidFinishes] = useState<BidFinish[]>([])
  const [assemblies, setAssemblies] = useState<Assembly[]>([])
  const [bom, setBom] = useState<AssemblyMaterial[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [finishes, setFinishes] = useState<Finish[]>([])
  const [settings, setSettings] = useState<Setting[]>([])
  const [overrides, setOverrides] = useState<BidMaterialOverride[]>([])
  const [areaOverrides, setAreaOverridesState] = useState<AreaMaterialOverride[]>([])
  const [areaFinishOverrides, setAreaFinishOverridesState] = useState<AreaFinishOverride[]>([])
  const [revisions, setRevisions] = useState<Revision[]>([])
  const [award, setAward] = useState<BidAward | null>(null)
  const [awardLoading, setAwardLoading] = useState(true)
  const [awardError, setAwardError] = useState<string | null>(null)
  const [changeOrders, setChangeOrders] = useState<ChangeOrder[]>([])
  const saves = useSaveQueue()
  const [actionBusy, setActionBusy] = useState(0)
  const [error, setError] = useState<string | null>(null)
  const [removingArea, setRemovingArea] = useState<Area | null>(null)
  const [removingRevision, setRemovingRevision] = useState<Revision | null>(null)
  const [removingCo, setRemovingCo] = useState<ChangeOrder | null>(null)
  const [approvingCo, setApprovingCo] = useState<ChangeOrder | null>(null)
  const [snapshotting, setSnapshotting] = useState(false)
  const [estimateSection, setEstimateSection] = useState(requestedCo ? 'changes' : 'takeoff')
  const [selectedCoId, setSelectedCoId] = useState<string | null>(requestedCo)
  const coEditorRef = useRef<HTMLElement>(null)
  const [selectedAreaId, setSelectedAreaId] = useState<string | null>(null)
  const [newAreaId, setNewAreaId] = useState<string | null>(null)
  const [removedLine, setRemovedLine] = useState<LineItem | null>(null)
  useEffect(() => {
    if (!removedLine) return
    const timer = window.setTimeout(() => setRemovedLine(null), 12000)
    return () => window.clearTimeout(timer)
  }, [removedLine])
  useEffect(() => { if (saves.saved && !saves.pending) void reloadReview() }, [saves.saved, saves.pending, reloadReview])
  useEffect(() => {
    if (estimateSection === 'changes' && selectedCoId) coEditorRef.current?.scrollIntoView({ block: 'start' })
  }, [estimateSection, selectedCoId, changeOrders.length])
  const [warningTarget, setWarningTarget] = useState<WarningLocation | null>(null)
  const showRoom = (id: string, next: string) => switchRoom(id, next !== '', () => flushSync(() => setSelectedAreaId(next)))
  function jumpToWarning(target: WarningLocation) {
    if (target.changeOrderId) {
      setSelectedCoId(target.changeOrderId)
      setEstimateSection('changes')
    } else {
      setSelectedAreaId(target.areaId)
      setEstimateSection('takeoff')
    }
    setWarningTarget({ ...target })
  }
  useEffect(() => {
    if (!warningTarget) return
    const row = document.getElementById(`estimate-line-${warningTarget.lineId}`)
    if (!row) return
    row.dataset.warningJump = 'true'
    row.focus({ preventScroll: true })
    row.scrollIntoView({ block: 'center', inline: 'nearest' })
    const timer = window.setTimeout(() => delete row.dataset.warningJump, 3500)
    return () => { window.clearTimeout(timer); delete row.dataset.warningJump }
  }, [warningTarget])

  async function loadAll() {
    setAwardLoading(true)
    await savesSettled()
    const [bidRes, areaRes, bfRes, asmRes, bomRes, matRes, finRes, setRes, ovrRes, revRes, coRes] = await Promise.all([
      supabase!.from('bids').select('*').eq('id', id!).single(),
      supabase!.from('areas').select('*').eq('bid_id', id!).order('sort_order').order('created_at'),
      supabase!.from('bid_finishes').select('*, finish:finishes(*)').eq('bid_id', id!),
      supabase!.from('assemblies').select('*').order('sort_order'),
      supabase!.from('assembly_materials').select('*'),
      supabase!.from('materials').select('*'),
      supabase!.from('finishes').select('*').order('type').order('name'),
      supabase!.from('settings').select('*'),
      supabase!.from('bid_material_overrides').select('*').eq('bid_id', id!),
      readRevisions(table => supabase!.from(table).select('id, bid_id, rev_number, note, contract_amount, tax, true_cost, profit, margin_pct, created_by, created_at').eq('bid_id', id!).not('rev_number', 'is', null).order('rev_number', { ascending: false })),
      supabase!.from('change_orders').select('*').eq('bid_id', id!).order('co_number'),
    ])
    for (const response of [bidRes, areaRes, bfRes, asmRes, bomRes, matRes, finRes, setRes, ovrRes, revRes, coRes]) if (response.error) throw new Error(response.error.message)
    let loadedLines: LineItem[] = []
    let loadedOverrides: AreaMaterialOverride[] = []
    let loadedFinishes: AreaFinishOverride[] = []
    const areaRows = (areaRes.data ?? []) as Area[]
    if (areaRows.length > 0) {
      const [lineRes, aoRes, afoRes] = await Promise.all([
        supabase!
          .from('line_items')
          .select('*')
          .in('area_id', areaRows.map((a) => a.id))
          .order('sort_order')
          .order('created_at'),
        supabase!
          .from('area_material_overrides')
          .select('*')
          .in('area_id', areaRows.map((a) => a.id)),
        supabase!
          .from('area_finish_overrides')
          .select('*, finish:finishes(*)')
          .in('area_id', areaRows.map((a) => a.id)),
      ])
      for (const response of [lineRes, aoRes, afoRes]) if (response.error) throw new Error(response.error.message)
      loadedLines = (lineRes.data ?? []) as LineItem[]
      loadedOverrides = (aoRes.data ?? []) as AreaMaterialOverride[]
      loadedFinishes = (afoRes.data ?? []) as AreaFinishOverride[]
    }
    const loadedBid = await loadChangeOrderCosts(bidRes.data as Bid)
    setBid(loadedBid)
    setAreas(areaRows)
    setLines(loadedLines)
    setAreaOverridesState(loadedOverrides)
    setAreaFinishOverridesState(loadedFinishes)
    setBidFinishes((bfRes.data ?? []) as BidFinish[])
    setAssemblies((asmRes.data ?? []) as Assembly[])
    setBom((bomRes.data ?? []) as AssemblyMaterial[])
    setMaterials((matRes.data ?? []) as Material[])
    setFinishes((finRes.data ?? []) as Finish[])
    setSettings((setRes.data ?? []) as Setting[])
    setOverrides((ovrRes.data ?? []) as BidMaterialOverride[])
    setRevisions((revRes.data ?? []) as Revision[])
    setChangeOrders((coRes.data ?? []) as ChangeOrder[])
    try { setAward(await loadBidAward(id!)); setAwardError(null) }
    catch (e) { setAward(null); setAwardError(e instanceof Error ? e.message : String(e)) }
    finally { setAwardLoading(false) }
    if (canEdit) {
      try { setRestoreBackups(await loadRestoreBackups(id!)); setBackupError(null) }
      catch (e) { setBackupError(e instanceof Error ? e.message : String(e)) }
    }
  }

  useEffect(() => {
    setError(null)
    void loadAll().catch(e => setError(e instanceof Error ? e.message : 'Could not load this estimate.'))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])

  const ctx = useMemo(() => {
    const areaMap = new Map<string, Map<string, string>>()
    for (const o of areaOverrides) {
      if (!areaMap.has(o.area_id)) areaMap.set(o.area_id, new Map())
      areaMap.get(o.area_id)!.set(o.from_material_id, o.to_material_id)
    }
    return buildContext(
      settings, assemblies, bom, materials, bidFinishes,
      new Map(overrides.map((o) => [o.from_material_id, o.to_material_id])),
      areaMap,
      areaFinishOverrides,
      bid?.shop_rate_override,
    )
  }, [settings, assemblies, bom, materials, bidFinishes, overrides, areaOverrides, areaFinishOverrides, bid?.shop_rate_override])
  const linesByArea = useMemo(() => {
    const map = new Map<string, LineItem[]>()
    for (const l of lines) {
      if (!map.has(l.area_id)) map.set(l.area_id, [])
      map.get(l.area_id)!.push(l)
    }
    return map
  }, [lines])
  const pricing = useMemo(
    () => (bid ? priceBid(bid, areas, linesByArea, ctx) : null),
    [bid, areas, linesByArea, ctx],
  )

  const { scope: jobScope, loading: scopeLoading, error: scopeError } = useProductionScope(bid, areas, bid?.status === "won", 0, changeOrders)
  const productionPricing = useMemo(() => bid && jobScope ? priceBid(bid, jobScope.areas, linesByArea, ctx) : null, [bid, jobScope, linesByArea, ctx])

  // which slots does this estimate actually use?
  const usedSlots = useMemo(() => {
    const used = new Set<string>()
    for (const l of lines) {
      if (!l.assembly_id) continue
      for (const row of ctx.bomByAssembly.get(l.assembly_id) ?? []) if (row.slot) used.add(row.slot)
    }
    return used
  }, [lines, ctx])

  // which hardware do this estimate's cabinets call for (by their standard/default material)?
  const usedHardware = useMemo(() => {
    const ids = new Set<string>()
    for (const l of lines) {
      if (!l.assembly_id) continue
      for (const row of ctx.bomByAssembly.get(l.assembly_id) ?? []) {
        if (!row.material_id) continue
        const m = materials.find((x) => x.id === row.material_id)
        if (m?.category === 'HARDWARE') ids.add(m.id)
      }
    }
    return [...ids]
      .map((mid) => materials.find((m) => m.id === mid)!)
      .sort((a, b) => a.name.localeCompare(b.name))
  }, [lines, ctx, materials])

  if (error && !bid) return <div role="alert"><p>Could not load this estimate: {error}</p><button className="index-secondary" onClick={() => { setError(null); void loadAll().catch(e => setError(String(e))) }}>Retry loading</button></div>
  if (!bid || !pricing) return <Loading />

  // ---------- mutations (optimistic where cheap) ----------
  async function addArea(co?: ChangeOrder) {
    if (saves.queue.getSnapshot().pending > 0) { setError('Save or retry pending edits before this action.'); return }
    setActionBusy(n => n + 1)
    setError(null)
    try {
    const { data, error } = await supabase!
      .from('areas')
      .insert({
        bid_id: bid!.id,
        name: `Room ${areas.filter(a => a.change_order_id === (co?.id ?? null)).length + 1}`,
        sort_order: areas.length,
        ...(co ? { change_order_id: co.id, is_alternate: true } : {}),
      })
      .select('*')
      .single()
    if (error) throw new Error(error.message)
    else { setAreas((prev) => [...prev, data as Area]); setNewAreaId(data.id); if (!co) setSelectedAreaId(data.id) }
  
    } catch (e) { setError(e instanceof Error ? e.message : 'This action could not be completed.') }
    finally { setActionBusy(n => n - 1); setSnapshotting(false) }
  }

  async function patchArea(area: Area, fields: Partial<Area>) {
    setAreas(prev => prev.map(a => a.id === area.id ? { ...a, ...fields } : a))
    saves.queue.enqueue('Room changes', async () => { await checkedWrite(supabase!.from('areas').update(fields).eq('id', area.id).select('id').single()) })
  }
  async function removeArea(area: Area) {
    setRemovingArea(null)
    setRemovedLine(null)
    saves.queue.enqueue('Delete room', async () => {
      await checkedWrite(supabase!.from('areas').delete().eq('id', area.id))
      setAreas(prev => prev.filter(a => a.id !== area.id))
      setLines(prev => prev.filter(l => l.area_id !== area.id))
    })
  }
  function addAssemblies(area: Area, picks: AssemblyPick[]) {
    if (!canEdit || !picks.length || actionBusy || snapshotting) return
    if (area.change_order_id && !changeOrders.some(co => co.id === area.change_order_id && co.status === 'draft')) return
    const batch = assemblyLines(area.id, linesByArea.get(area.id) ?? [], picks)
    setLines(prev => [...prev, ...batch])
    // Keep subsequent line edits behind this single insert. If the server saved
    // but the response was lost, retry leaves both rows and later edits intact.
    saves.queue.enqueue('Add assemblies', async () => {
      await checkedWrite(supabase!.from('line_items').upsert(batch, { onConflict: 'id', ignoreDuplicates: true }))
    })
  }

  async function addLine(area: Area, partial: Partial<LineItem>) {
    if (saves.queue.getSnapshot().pending > 0) { setError('Save or retry pending edits before this action.'); return }
    setActionBusy(n => n + 1)
    setError(null)
    try {
    const { data, error } = await supabase!
      .from('line_items')
      .insert({ area_id: area.id, sort_order: (linesByArea.get(area.id)?.length ?? 0), ...partial })
      .select('*')
      .single()
    if (error) throw new Error(error.message)
    else setLines((prev) => [...prev, data as LineItem])
  
    } catch (e) { setError(e instanceof Error ? e.message : 'This action could not be completed.') }
    finally { setActionBusy(n => n - 1); setSnapshotting(false) }
  }

  async function patchLine(line: LineItem, fields: Partial<LineItem>) {
    setLines(prev => prev.map(l => l.id === line.id ? { ...l, ...fields } : l))
    saves.queue.enqueue('Line item changes', async () => { await checkedWrite(supabase!.from('line_items').update(fields).eq('id', line.id).select('id').single()) })
  }
  async function removeLine(line: LineItem) {
    saves.queue.enqueue('Remove line item', async () => {
      await checkedWrite(supabase!.from('line_items').delete().eq('id', line.id))
      setLines(prev => prev.filter(l => l.id !== line.id))
    })
    setRemovedLine(line)
  }
  function undoRemoveLine(line: LineItem) {
    setRemovedLine(null)
    const area = areas.find(a => a.id === line.area_id)
    if (!canEdit || !area) return
    if (area.change_order_id && !changeOrders.some(co => co.id === area.change_order_id && co.status === 'draft')) return
    // Queued after the delete, so the row always comes back.
    saves.queue.enqueue('Put back line item', async () => {
      await checkedWrite(supabase!.from('line_items').upsert(line, { onConflict: 'id', ignoreDuplicates: true }))
      setLines(prev => prev.some(l => l.id === line.id) ? prev : [...prev, line].sort((a, b) => a.sort_order - b.sort_order))
    })
  }
  async function assignSlot(slot: string, finishId: string | null) {
    saves.queue.enqueue('Job finish selection', async () => {
    if (finishId) {
      await checkedWrite(supabase!.from('bid_finishes').upsert({ bid_id: bid!.id, slot, finish_id: finishId }))
    } else {
      await checkedWrite(supabase!.from('bid_finishes').delete().eq('bid_id', bid!.id).eq('slot', slot))
    }
    const { data, error: refreshError } = await supabase!.from('bid_finishes').select('*, finish:finishes(*)').eq('bid_id', bid!.id)
    if (refreshError) throw new Error(refreshError.message)
    setBidFinishes((data ?? []) as BidFinish[])
  
    })
  }

  async function duplicateArea(area: Area) {
    if (saves.queue.getSnapshot().pending > 0) { setError('Save or retry pending edits before this action.'); return }
    setActionBusy(n => n + 1)
    setError(null)
    try {
    const { data: newArea, error } = await supabase!
      .from('areas')
      .insert({
        bid_id: bid!.id,
        name: `${area.name} (copy)`,
        sheet_ref: area.sheet_ref,
        multiplier: area.multiplier,
        is_alternate: area.is_alternate,
        change_order_id: area.change_order_id,
        inclusions: area.inclusions,
        exclusions: area.exclusions,
        sort_order: areas.length,
      })
      .select('*')
      .single()
    if (error) throw new Error(error.message)
    const source = linesByArea.get(area.id) ?? []
    if (source.length > 0) {
      await checkedWrite(supabase!.from('line_items').insert(
        source.map(({ id: _id, area_id: _a, ...rest }) => ({ ...rest, area_id: newArea.id })),
      ))
    }
    // room-specific hardware + finish picks come along too
    const roomOvr = areaOverrides.filter((o) => o.area_id === area.id)
    if (roomOvr.length > 0) {
      await checkedWrite(supabase!.from('area_material_overrides').insert(
        roomOvr.map((o) => ({ area_id: newArea.id, from_material_id: o.from_material_id, to_material_id: o.to_material_id })),
      ))
    }
    const roomFin = areaFinishOverrides.filter((o) => o.area_id === area.id)
    if (roomFin.length > 0) {
      await checkedWrite(supabase!.from('area_finish_overrides').insert(
        roomFin.map((o) => ({ area_id: newArea.id, slot: o.slot, finish_id: o.finish_id })),
      ))
    }
    await loadAll()
  
    } catch (e) { setError(e instanceof Error ? e.message : 'This action could not be completed.') }
    finally { setActionBusy(n => n - 1); setSnapshotting(false) }
  }

  async function setAreaOverride(areaId: string, fromId: string, toId: string | null) {
    saves.queue.enqueue('Room hardware selection', async () => {
    if (toId) {
      await checkedWrite(supabase!
        .from('area_material_overrides')
        .upsert({ area_id: areaId, from_material_id: fromId, to_material_id: toId }))
    } else {
      await checkedWrite(supabase!
        .from('area_material_overrides')
        .delete()
        .eq('area_id', areaId)
        .eq('from_material_id', fromId))
    }
    const { data, error: refreshError } = await supabase!
      .from('area_material_overrides')
      .select('*')
      .in('area_id', areas.map((a) => a.id))
    if (refreshError) throw new Error(refreshError.message)
    setAreaOverridesState((data ?? []) as AreaMaterialOverride[])
  
    })
  }

  async function setAreaFinishOverride(areaId: string, slot: string, finishId: string | null) {
    saves.queue.enqueue('Room finish selection', async () => {
    if (finishId) {
      await checkedWrite(supabase!.from('area_finish_overrides').upsert({ area_id: areaId, slot, finish_id: finishId }))
    } else {
      await checkedWrite(supabase!.from('area_finish_overrides').delete().eq('area_id', areaId).eq('slot', slot))
    }
    const { data, error: refreshError } = await supabase!
      .from('area_finish_overrides')
      .select('*, finish:finishes(*)')
      .in('area_id', areas.map((a) => a.id))
    if (refreshError) throw new Error(refreshError.message)
    setAreaFinishOverridesState((data ?? []) as AreaFinishOverride[])
  
    })
  }

  async function setOverride(fromId: string, toId: string | null) {
    saves.queue.enqueue('Job hardware selection', async () => {
    if (toId) {
      await checkedWrite(supabase!
        .from('bid_material_overrides')
        .upsert({ bid_id: bid!.id, from_material_id: fromId, to_material_id: toId }))
    } else {
      await checkedWrite(supabase!
        .from('bid_material_overrides')
        .delete()
        .eq('bid_id', bid!.id)
        .eq('from_material_id', fromId))
    }
    const { data, error: refreshError } = await supabase!.from('bid_material_overrides').select('*').eq('bid_id', bid!.id)
    if (refreshError) throw new Error(refreshError.message)
    setOverrides((data ?? []) as BidMaterialOverride[])
  
    })
  }

  async function restoreBackup(backup: RestoreBackup) {
    setRemovedLine(null)
    if (actionBusy || saves.queue.getSnapshot().pending > 0) return
    setRestoringBackup(null)
    setActionBusy(n => n + 1)
    setError(null)
    try {
      const message = await restoreEstimateVersion(id!, backup.id, 'backup')
      setRestoreSuccess(message)
      await loadAll()
      await reloadReview()
      setEstimateSection('takeoff')
    } catch (e) { setError(e instanceof Error ? e.message : String(e)) }
    finally { setActionBusy(n => n - 1) }
  }

  async function snapshotRevision(internalReview = false) {
    if (saves.queue.getSnapshot().pending > 0) { setError('Save or retry pending edits before this action.'); return }
    setActionBusy(n => n + 1)
    setError(null)
    try {
    if (!pricing || saves.queue.getSnapshot().pending > 0 || actionBusy > 0) return
    setSnapshotting(true)
    const revNumber = (revisions[0]?.rev_number ?? 0) + 1
    // Display-ready copy of every line as priced right now — the viewer renders
    // this verbatim, so a snapshot never recalculates.
    const displayAreas = areas.map((area) => {
      const areaLines = (linesByArea.get(area.id) ?? []).map((line) => {
        const p = priceLine(line, area, ctx)
        const assembly = line.assembly_id ? ctx.assemblies.get(line.assembly_id) : undefined
        return {
          label: line.kind === 'assembly' ? assembly?.name ?? '?' : line.name ?? '',
          category: assembly?.category ?? (line.kind === 'sub' ? 'Sub-contract' : 'One-off'),
          qty: Number(line.quantity),
          entry: line.entry_mode === 'feet' ? `${line.entry_value} FT` : null,
          unit: line.kind === 'assembly' ? assembly?.pricing_unit ?? 'EA' : 'EA',
          linePrice: p.linePrice,
          // customer-facing detail: materials incl. waste and labor, at the
          // charged price (rate overrides scale the rows so they still sum)
          detail: (() => {
            if (line.kind !== 'assembly') return null
            const mult = Number(area.multiplier) * Number(line.quantity)
            const computed = p.materialPrice + p.laborPrice
            const scale = line.rate_override != null && computed > 0 ? p.linePrice / computed : 1
            const markup = ctx.settings.material_markup ?? 1
            const rate = ctx.settings.price_shop_rate ?? 0
            return {
              materials: p.bomDetail.map((r) => ({
                name: r.source,
                qty: Math.round(r.qty * (1 + r.wastePct) * mult * 100) / 100,
                unit: r.unit,
                price: r.rowCost * mult * markup * scale,
              })),
              laborHours: rate > 0 ? Math.round((p.laborPrice / rate) * 10) / 10 : 0,
              laborPrice: p.laborPrice * scale,
            }
          })(),
          note: line.note,
        }
      })
      const hardware = [
        ...new Set(
          (linesByArea.get(area.id) ?? [])
            .flatMap((l) => (l.assembly_id ? ctx.bomByAssembly.get(l.assembly_id) ?? [] : []))
            .filter((r) => r.material_id)
            .map((r) => ctx.materials.get(resolveMaterialId(ctx, area.id, r.material_id!)))
            .filter((m) => m && (m.category === 'HARDWARE' || m.category === 'EQUIPMENT'))
            .map((m) => m!.name),
        ),
      ]
      // this room's finishes as printed on its proposal block: the job list with
      // any room pick swapped in for its slot (plus room-only slots)
      const roomFinishes = proposalFinishes(
        linesByArea.get(area.id) ?? [], ctx.bomByAssembly, bidFinishes,
        areaFinishOverrides.filter(o => o.area_id === area.id), ctx.assemblies,
      )
      return {
        area_id: area.id,
        name: area.name,
        sheet_ref: area.sheet_ref,
        multiplier: Number(area.multiplier),
        is_alternate: area.is_alternate,
        change_order: area.change_order_id != null,
        inclusions: area.inclusions,
        exclusions: area.exclusions,
        total: pricing.areaTotals.get(area.id)?.price ?? 0,
        option_all_in: area.is_alternate ? pricing.alternateAllIn.get(area.id) ?? null : null,
        lines: areaLines,
        hardware,
        finishes: roomFinishes,
      }
    })
    const costBasis = revisionCostBasis(ctx.settings, pricing, bid!, areas)
    const { data: savedRevision, error } = await supabase!.from('revisions').insert({
      bid_id: bid!.id,
      rev_number: internalReview ? null : revNumber,
      contract_amount: pricing.contractAmount,
      tax: pricing.tax,
      true_cost: pricing.trueCost,
      profit: pricing.profit,
      margin_pct: pricing.marginPct,
      created_by: session?.user.email ?? null,
      snapshot: {
        display: {
          job_number: bid!.job_number,
          bid_name: bid!.name,
          areas: displayAreas,
          adders: pricing.adders.map((a) => ({ key: a.key, label: a.label, price: cents(a.price), enabled: a.enabled })),
          finishes: bidFinishes.map((bf) => ({ slot: bf.slot, name: bf.finish?.name ?? '?' })),
        },
        bid: bid,
        areas,
        lines,
        bid_finishes: bidFinishes.map(({ finish, ...bf }) => ({ ...bf, finish_name: finish?.name, finish_cost: finish?.cost })),
        overrides,
        area_overrides: areaOverrides,
        area_finish_overrides: areaFinishOverrides.map(({ finish: _finish, ...fields }) => fields),
        has_change_orders: changeOrders.length > 0,
        adders: pricing.adders,
        // Internal history only. Preserve costs at submission even if library rates change.
        costBreakdown: pricing.costBreakdown,
        installLaborCost: pricing.installLaborCost,
        installHours: pricing.installHours,
        totals: {
          cabinetTotal: pricing.cabinetTotal,
          addersTotal: pricing.addersTotal,
          contractAmount: pricing.contractAmount,
          tax: pricing.tax,
          alternatesTotal: pricing.alternatesTotal,
          // client-facing options only — draft change orders don't belong on the proposal
          alternatesAllInTotal: clientOptionsTotal,
        },
        settings: Object.fromEntries(settings.map((s) => [s.key, Number(s.value)])),
        ...(costBasis && { cost_basis: costBasis }),
      },
    }).select('id').single()
    setSnapshotting(false)
    if (error) throw new Error(error.message)
    else {
      const { data, error: refreshError } = await readRevisions(table => supabase!
        .from(table)
        .select('id, bid_id, rev_number, note, contract_amount, tax, true_cost, profit, margin_pct, created_by, created_at')
        .eq('bid_id', bid!.id)
        .not('rev_number', 'is', null).order('rev_number', { ascending: false }))
      if (refreshError) throw new Error(refreshError.message)
      setRevisions((data ?? []) as Revision[])
      return savedRevision!.id as string
    }
  
    } catch (e) { setError(e instanceof Error ? e.message : 'This action could not be completed.') }
    finally { setActionBusy(n => n - 1); setSnapshotting(false) }
  }

  async function removeRevision(rev: Revision) {
    saves.queue.enqueue('Delete revision', async () => {
    setRemovingRevision(null)
    const { error } = await supabase!.from('revisions').delete().eq('id', rev.id)
    if (error) throw new Error(error.message)
    else setRevisions((prev) => prev.filter((r) => r.id !== rev.id))
  
    })
  }

  async function reviewAction(action: ReviewAction, note?: string, estimatorId?: string) {
    if (saves.queue.getSnapshot().pending > 0 || actionBusy > 0) throw new Error('Finish saving before submitting or reviewing.')
    if (action === 'submit') {
      if (!review.context?.internal_review_submissions) {
        setError('Internal review submissions are ready for release but need the database update before use.')
        throw new Error('Internal review database update required.')
      }
      const revisionId = await snapshotRevision(true)
      if (!revisionId) throw new Error('Could not save the internal review copy. Resolve the estimate error and try again.')
      await review.transition(action, revisionId)
    } else await review.transition(action, undefined, note, estimatorId)
  }

  // ---------------- change orders ----------------

  async function addChangeOrder(title: string) {
    if (saves.queue.getSnapshot().pending > 0) { setError('Save or retry pending edits before this action.'); return }
    setActionBusy(n => n + 1)
    setError(null)
    try {
    const num = (changeOrders[changeOrders.length - 1]?.co_number ?? 0) + 1
    const { data: co, error } = await supabase!
      .from('change_orders')
      .insert({ bid_id: bid!.id, co_number: num, title, created_by: session?.user.email ?? null })
      .select('*')
      .single()
    if (error) throw new Error(error.message)
    // the CO's scope lives in its own area; draft COs price like options (excluded, all-in delta)
    await checkedWrite(supabase!.from('areas').insert({
      bid_id: bid!.id,
      name: title,
      is_alternate: true,
      change_order_id: co.id,
      sort_order: areas.length,
    }))
    const adders = { ...bid!.adders, change_orders: { ...bid!.adders.change_orders, [co.id]: { enabled: baseAdderSelection(bid!.adders) } } }
    await checkedWrite(supabase!.from('bids').update({ adders }).eq('id', bid!.id))
    await loadAll()
    setSelectedCoId(co.id)
    setEstimateSection('changes')
  
    } catch (e) { setError(e instanceof Error ? e.message : 'This action could not be completed.') }
    finally { setActionBusy(n => n - 1); setSnapshotting(false) }
  }

  function coDelta(co: ChangeOrder): number {
    return cents(priceChangeOrder(bid!, areas, linesByArea, ctx, co.id) + Number(co.price_adjustment ?? 0))
  }

  function toggleCoAdder(co: ChangeOrder, key: keyof BidAdders) {
    if (!canEdit || co.status !== 'draft') return
    const enabled = changeOrderAdderSelection(bid!, co.id)
    const adders = {
      ...bid!.adders,
      change_orders: { ...bid!.adders.change_orders, [co.id]: { enabled: { ...enabled, [key]: !enabled[key] } } },
    }
    setBid(b => b ? { ...b, adders } : b)
    saves.queue.enqueue('Change order added costs', async () => {
      await checkedWrite(supabase!.from('bids').update({ adders }).eq('id', bid!.id).select('id').single())
    })
  }

  async function setCoAdjustment(co: ChangeOrder, price_adjustment: number) {
    setChangeOrders(prev => prev.map(c => c.id === co.id ? { ...c, price_adjustment } : c))
    saves.queue.enqueue('Change order adjustment', async () => { await checkedWrite(supabase!.from('change_orders').update({ price_adjustment }).eq('id', co.id).select('id').single()) })
  }
  async function approveCo(co: ChangeOrder) {
    if (saves.queue.getSnapshot().pending > 0) { setError('Save or retry pending edits before this action.'); return }
    setActionBusy(n => n + 1)
    setError(null)
    try {
    setApprovingCo(null)
    if (!pricing) return
    const prior = contractBeforeChange(award?.bid_id === bid!.id ? award : null, changeOrders, co.id)
    if (prior == null) throw new Error('Record the accepted contract in Job Details before approving this change order.')
    const [latestAward, latestChanges] = await Promise.all([loadBidAward(bid!.id), supabase!.from('change_orders').select('*').eq('bid_id', bid!.id)])
    if (latestChanges.error) throw new Error(latestChanges.error.message)
    const latest = (latestChanges.data ?? []) as ChangeOrder[]
    if (contractBeforeChange(latestAward, latest, co.id) !== prior || latest.find(c => c.id === co.id)?.status !== 'draft') {
      await loadAll()
      throw new Error('The accepted contract or approved change orders changed. Review the updated amount before approving.')
    }
    const details = priceChangeOrderDetails(bid!, areas, linesByArea, ctx, co.id)
    const amount = cents(details.itemSubtotal + changeOrderAddedCostsTotal(details) + Number(co.price_adjustment ?? 0))
    // Store the exact quoted adder rows before moving the scope into the contract.
    // The pricing engine won't include these rows until their areas are approved.
    const adders = {
      ...bid!.adders,
      change_orders: { ...bid!.adders.change_orders, [co.id]: { enabled: changeOrderAdderSelection(bid!, co.id), approved: approvalToSave(details, ctx.settings) } },
    }
    await checkedWrite(supabase!.from('bids').update({ adders }).eq('id', bid!.id))
    await checkedWrite(supabase!
      .from('change_orders')
      .update({ status: 'approved', amount, prior_contract: prior, approved_at: new Date().toISOString() })
      .eq('id', co.id))
    for (const a of areas.filter((x) => x.change_order_id === co.id)) {
      await checkedWrite(supabase!.from('areas').update({ is_alternate: false }).eq('id', a.id))
    }
    // the CO's own price adjustment enters the contract through the bid-level adjustment
    const coAdj = Number(co.price_adjustment ?? 0)
    if (coAdj !== 0) {
      const price_adjustment = Number(bid!.price_adjustment ?? 0) + coAdj
      await checkedWrite(supabase!.from('bids').update({ price_adjustment }).eq('id', bid!.id))
    }
    await loadAll()
  
    } catch (e) { setError(e instanceof Error ? e.message : 'This action could not be completed.') }
    finally { setActionBusy(n => n - 1); setSnapshotting(false) }
  }

  async function reopenCo(co: ChangeOrder) {
    if (saves.queue.getSnapshot().pending > 0) { setError('Save or retry pending edits before this action.'); return }
    setActionBusy(n => n + 1)
    setError(null)
    try {
    await checkedWrite(supabase!
      .from('change_orders')
      .update({ status: 'draft', amount: null, prior_contract: null, approved_at: null })
      .eq('id', co.id))
    for (const a of areas.filter((x) => x.change_order_id === co.id)) {
      await checkedWrite(supabase!.from('areas').update({ is_alternate: true }).eq('id', a.id))
    }
    // pull its price adjustment back out of the contract
    const coAdj = Number(co.price_adjustment ?? 0)
    if (coAdj !== 0) {
      const price_adjustment = Number(bid!.price_adjustment ?? 0) - coAdj
      await checkedWrite(supabase!.from('bids').update({ price_adjustment }).eq('id', bid!.id))
    }
    if (bid!.adders.change_orders?.[co.id]) {
      const adders = {
        ...bid!.adders,
        change_orders: { ...bid!.adders.change_orders, [co.id]: { enabled: changeOrderAdderSelection(bid!, co.id) } },
      }
      await checkedWrite(supabase!.from('bids').update({ adders }).eq('id', bid!.id))
    }
    await loadAll()
  
    } catch (e) { setError(e instanceof Error ? e.message : 'This action could not be completed.') }
    finally { setActionBusy(n => n - 1); setSnapshotting(false) }
  }

  async function removeCo(co: ChangeOrder) {
    if (saves.queue.getSnapshot().pending > 0) { setError('Save or retry pending edits before this action.'); return }
    setActionBusy(n => n + 1)
    setError(null)
    try {
    setRemovingCo(null)
    for (const a of areas.filter((x) => x.change_order_id === co.id)) {
      await checkedWrite(supabase!.from('areas').delete().eq('id', a.id))
    }
    await checkedWrite(supabase!.from('change_orders').delete().eq('id', co.id))
    if (bid!.adders.change_orders?.[co.id]) {
      const change_orders = { ...bid!.adders.change_orders }
      delete change_orders[co.id]
      await checkedWrite(supabase!.from('bids').update({ adders: { ...bid!.adders, change_orders } }).eq('id', bid!.id))
    }
    await loadAll()
  
    } catch (e) { setError(e instanceof Error ? e.message : 'This action could not be completed.') }
    finally { setActionBusy(n => n - 1); setSnapshotting(false) }
  }

  async function toggleAdder(key: keyof BidAdders) {
    if (!canEdit) return
    const adders = { ...bid!.adders, [key]: !bid!.adders[key] }
    setBid(b => b ? { ...b, adders } : b)
    saves.queue.enqueue('Added costs', async () => { await checkedWrite(supabase!.from('bids').update({ adders }).eq('id', bid!.id).select('id').single()) })
  }
  const warningGroups = groupPricingWarnings(pricing.warnings)
  const roomsToCheck = roomsMissingPrices(pricing.warnings)
  const finishesToPick = missingFinishSlots(areas, linesByArea, ctx).size

  // client-facing options exclude draft change-order areas — those get their own CO doc
  const clientOptionsTotal = areas
    .filter((a) => a.is_alternate && !a.change_order_id)
    .reduce((s, a) => s + (pricing.alternateAllIn.get(a.id) ?? 0), 0)
  const pendingCoTotal = changeOrders
    .filter((c) => c.status === 'draft')
    .reduce((s, c) => s + coDelta(c), 0)
  const coNumberByAreaId = new Map(
    areas
      .filter((a) => a.change_order_id)
      .map((a) => [a.id, changeOrders.find((c) => c.id === a.change_order_id)?.co_number ?? null]),
  )

  const baseAreas = areas.filter(a => !a.change_order_id)
  /* '' means every room was closed on purpose */
  const activeBaseAreaId = selectedAreaId === '' ? undefined : baseAreas.some(a => a.id === selectedAreaId) ? selectedAreaId : baseAreas[0]?.id
  const currentContract = awardLoading ? null : contractBeforeChange(award?.bid_id === bid.id ? award : null, changeOrders)
  const revenue = projectRevenue(bid, award?.bid_id === bid.id ? award : null, changeOrders, revisions[0]?.contract_amount == null ? null : Number(revisions[0].contract_amount), pricing.contractAmount, !!awardError || awardLoading)
  const revenueTax = revenue.amount == null ? null : cents(bid.tax_exempt ? 0 : revenue.amount * (ctx.settings.tax_rate ?? 0))
  const jobPricing = bid.status === 'won' ? productionPricing : pricing
  const unacceptedOptionsTotal = bid.status === 'won' && jobScope && jobPricing
    ? jobScope.areas.filter(a=>a.is_alternate && !a.change_order_id).reduce((sum,a)=>sum+(jobPricing.alternateAllIn.get(a.id)??0),0)
    : clientOptionsTotal
  const jobCost = jobPricing && !jobScope?.issues.length ? jobPricing.trueCost : null
  const { profit: revenueProfitAmount, margin: revenueMargin } = revenueProfit(jobCost == null ? null : revenue.amount, jobCost ?? 0)
  const selectedCo = changeOrders.find(co => co.id === selectedCoId)
  const selectedCoAreas = areas.filter(a => a.change_order_id === selectedCo?.id)
  const selectedCoCosts = selectedCo?.status === 'draft'
    ? priceChangeOrderDetails(bid, areas, linesByArea, ctx, selectedCo.id)
    : selectedCo ? bid.adders.change_orders?.[selectedCo.id]?.approved : undefined
  const coHours = selectedCoCosts?.shopHours != null && selectedCoCosts.installHours != null
    ? { shop: selectedCoCosts.shopHours, install: selectedCoCosts.installHours, recalculated: false }
    : selectedCo ? currentCoHours(selectedCo.id) : null

  function currentCoHours(id: string) {
    const details = priceChangeOrderDetails(bid!, selectedCoAreas, linesByArea, ctx, id)
    return { shop: details.shopHours, install: details.installHours, recalculated: true }
  }

  function renderAreaCard(area: Area, readOnly = false) {
    return (
      <div key={area.id} className="takeoff-area" inert={readOnly}>
        {bid!.status === 'won' && area.is_alternate && !area.change_order_id && jobScope?.included.some(a => a.id===area.id) && <p className="rounded border border-emerald-300 bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-800">Accepted option — included in production</p>}
        <AreaCard
          area={area}
          lines={linesByArea.get(area.id) ?? []}
          assemblies={assemblies}
          ctx={ctx}
          areaTotal={pricing!.areaTotals.get(area.id)?.price ?? 0}
          optionAllIn={area.is_alternate && !area.change_order_id ? pricing!.alternateAllIn.get(area.id) ?? null : null}
          coNumber={coNumberByAreaId.get(area.id) ?? null}
          isNew={area.id === newAreaId}
          onPatch={(f) => void patchArea(area, f)}
          onRemove={() => setRemovingArea(area)}
          onDuplicate={() => void duplicateArea(area)}
          onAddAssemblies={!canEdit || readOnly || snapshotting || review.busy ? undefined : picks => addAssemblies(area, picks)}
          onAddLine={(partial) => void addLine(area, partial)}
          onPatchLine={(l, f) => void patchLine(l, f)}
          onRemoveLine={(l) => void removeLine(l)}
          onSetAreaOverride={(from, to) => void setAreaOverride(area.id, from, to)}
          onSetAreaFinish={(slot, fin) => void setAreaFinishOverride(area.id, slot, fin)}
          allMaterials={materials}
          allFinishes={finishes}
        />
      </div>
    )
  }

  const priceRows = priceParts(areas, linesByArea, ctx, pricing)
  const priceSplit = spendingParts(priceRows)
  const summaryPanel = (
      <div className="estimate-summary-panel" id="estimate-summary" tabIndex={-1}>
        <h2>{bid.status === "won" ? "Job summary" : "Bid summary"}</h2>
        <div className="estimate-summary-lines">
          <TotalCell label="Rooms" title="Every room in the base bid. Options are priced separately." value={fmtMoney(pricing.cabinetTotal)} />
          <TotalCell label="Added costs" value={fmtMoney(pricing.addersTotal)} />
          {pricing.adjustment !== 0 && (
            <TotalCell label={pricing.adjustment < 0 ? 'Discount' : 'Price add'} value={fmtMoney(pricing.adjustment)} />
          )}
          {bid.status === 'won' && <TotalCell label="Working estimate" value={fmtMoney(pricing.contractAmount)} muted />}
          {bid.status === 'won' && revenue.source === 'accepted' && <><TotalCell label="Accepted original" value={fmtMoney(revenue.original)} /><TotalCell label="Approved COs" value={fmtMoney(revenue.approvedChanges)} /></>}
          <TotalCell label={bid.status === "won" && revenue.source === "unavailable" ? "Contract unavailable" : bid.status === "won" && revenue.source !== "accepted" ? "Unconfirmed contract" : bid.status === "won" ? "Contract" : "Bid total"} value={bid.status === "won" && awardLoading ? "Loading…" : fmtMoney(revenue.amount)} strong title={revenue.note} />
          <TotalCell label={bid.tax_exempt ? 'Tax (exempt)' : 'Tax'} value={fmtMoney(revenueTax)} />
          {bid.status === "won" && jobPricing && <><TotalCell label="Production shop hrs" value={jobPricing.costBreakdown.shopHours.toFixed(1)} /><TotalCell label="Production install hrs" value={jobPricing.installHours.toFixed(1)} /></>}
          {unacceptedOptionsTotal > 0 && (
            <TotalCell
              label={bid.status === "won" ? "Unaccepted options" : "Options"}
              value={fmtMoney(unacceptedOptionsTotal)}
              title={bid.status === "won" ? "Current estimated price for options not included in the accepted scope." : "What the contract would rise by if every option were taken — cabinets plus each option’s share of install, delivery, and added costs"}
            />
          )}
          {pendingCoTotal !== 0 && (
            <TotalCell
              label="Pending COs"
              value={fmtMoney(pendingCoTotal)}
              title="Draft change orders — join the contract when approved"
            />
          )}
          {isAdmin && (
            <>
              <p className="estimate-summary-private">Only admins see this</p>
              <TotalCell label={bid.status === "won" ? "Production cost" : "True cost"} value={fmtMoney(jobCost)} muted />
              <TotalCell
                label="Proj. profit"
                value={fmtMoney(revenueProfitAmount)}
                strong
                tone={revenueProfitAmount != null && revenueProfitAmount < 0 ? 'bad' : revenueMargin != null && revenueMargin < 0.1 ? 'warn' : 'good'}
              />
              <TotalCell
                label="Margin"
                value={revenueMargin == null ? '—' : `${(revenueMargin * 100).toFixed(1)}%`}
                strong
                tone={revenueMargin != null && revenueMargin < 0 ? 'bad' : revenueMargin != null && revenueMargin < 0.1 ? 'warn' : 'good'}
                title={`Projected profit ${fmtMoney(revenueProfitAmount)} based on contract revenue less included production costs. Labor and overhead are included in the combined hourly cost rate.`}
              />
            </>
          )}
        </div>
        {isAdmin && !phone && <Link to={`/bids/${bid.id}/math`} className="index-secondary estimate-math-link print:hidden" title="See every calculation behind these numbers">Show the math</Link>}
      </div>
  )
  const pricePanel = bid.status !== 'won' && priceSplit.total > 0 && <section className="estimate-price-parts print:hidden" aria-labelledby="price-parts">
          <h2 id="price-parts">What makes up the price</h2>
          <SpendingRing parts={priceSplit.parts} total={priceSplit.total} label="rooms and added costs" />
          {creditNote(priceRows) && <p>{creditNote(priceRows)}</p>}
        </section>
  const reviewPanel = canEdit && canReviewEstimate(bid) && <BidReviewPanel missingPrices={warningGroups.missing.length} assignedEstimatorId={review.context?.assigned_estimator_id} estimators={review.context?.estimators} history={review.context?.history} bidId={bid.id} review={review.context?.review ?? null} admin={isAdmin} editor={canEdit} busy={review.busy || snapshotting} blocked={saves.pending > 0 || actionBusy > 0} stuck={!!saves.error} available={!!review.context} error={review.error} onAction={reviewAction} onRetry={() => void review.reload()} />
  const notices = <>
      {saves.error && <SaveFeedback state={saves} retry={saves.queue.retry} />}
      {restoreSuccess && <div role="status" className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 flex items-center gap-3"><p className="flex-1">{restoreSuccess}</p><button className="index-secondary" onClick={() => setRestoreSuccess(null)}>Dismiss</button></div>}
      {error && <div className="save-feedback save-failed" role="alert"><div><strong>This action could not be completed.</strong><p>The workspace is still available. Check the action before trying it again.</p><details><summary>Error details</summary>{error}</details></div><button className="index-secondary" onClick={() => setError(null)}>Dismiss message</button></div>}

      {bid.status === 'won' && (scopeLoading ? <p role="status">Loading production scope…</p> : scopeError ? <p role="alert">Could not load awarded production scope: {scopeError}. Refresh to retry.</p> : jobScope && <ProductionScopeNotice scope={jobScope} bidId={bid.id} awarded />)}
  </>

  if (phone) {
    const room = (area: Area) => ({ area, price: (area.is_alternate && !area.change_order_id ? pricing.alternateAllIn.get(area.id) : null) ?? pricing.areaTotals.get(area.id)?.price ?? 0 })
    return <PhoneEstimate bidId={bid.id} status={<>{notices}{reviewPanel}</>} summary={<>{summaryPanel}{pricePanel}</>} canEdit={canEdit} missing={warningGroups.missing.length}
      rooms={baseAreas.map(room)} linesByArea={linesByArea} ctx={ctx} adders={pricing.baseAdders}
      finishes={bidFinishes} slots={SLOTS.filter(slot => usedSlots.has(slot))} openChangeId={selectedCoId}
      changes={changeOrders.map(co => ({ co, amount: co.status === 'approved' ? Number(co.amount ?? 0) : coDelta(co), rooms: areas.filter(area => area.change_order_id === co.id).map(room) }))} />
  }

  const won = bid.status === 'won'
  const only = (show: boolean, ...list: TotalRow[]) => show ? list : []
  const warnTone = revenueMargin == null ? undefined : revenueMargin < 0 ? 'bad' as const : revenueMargin < 0.1 ? 'warn' as const : undefined
  const totalCard = <EstimateTotal heading={won ? 'Job summary' : 'Bid summary'}
    label={!won ? 'Bid total' : revenue.source === 'unavailable' ? 'Contract unavailable' : revenue.source === 'accepted' ? 'Contract' : 'Unconfirmed contract'}
    amount={won && awardLoading ? 'Loading…' : fmtMoney(revenue.amount)} parts={won ? [] : priceSplit.parts} total={priceSplit.total}
    rows={[
      { label: 'Rooms', value: fmtMoney(pricing.cabinetTotal), title: 'Every room in the base bid. Options are priced separately.' },
      { label: 'Added costs', value: fmtMoney(pricing.addersTotal) },
      ...only(pricing.adjustment !== 0, { label: pricing.adjustment < 0 ? 'Discount' : 'Price add', value: fmtMoney(pricing.adjustment) }),
      { label: bid.tax_exempt ? 'Tax (exempt)' : 'Tax', value: fmtMoney(revenueTax) },
      ...only(unacceptedOptionsTotal > 0, { label: won ? 'Unaccepted options' : 'Options', value: fmtMoney(unacceptedOptionsTotal),
        title: won ? 'Current estimated price for options not included in the accepted scope.' : 'What the contract would rise by if every option were taken, with each option’s share of install, delivery and added costs' }),
      ...only(pendingCoTotal !== 0, { label: 'Pending change orders', value: fmtMoney(pendingCoTotal), title: 'Draft change orders. They join the contract when approved.' }),
    ]}
    privateRows={only(isAdmin, { label: 'Profit', value: fmtMoney(revenueProfitAmount), tone: warnTone, title: 'Only admins see this. The contract less materials, labor and overhead.' },
      { label: 'Margin', value: revenueMargin == null ? '—' : `${(revenueMargin * 100).toFixed(1)}%`, tone: warnTone, title: 'Only admins see this.' })}
    more={[
      ...only(isAdmin, { label: won ? 'Production cost' : 'True cost', value: fmtMoney(jobCost), title: 'Only admins see this.' }),
      ...only(won, { label: 'Working estimate', value: fmtMoney(pricing.contractAmount) }),
      ...only(won && revenue.source === 'accepted', { label: 'Accepted original', value: fmtMoney(revenue.original) }, { label: 'Approved change orders', value: fmtMoney(revenue.approvedChanges) }),
      ...(won && jobPricing ? [{ label: 'Production shop hours', value: jobPricing.costBreakdown.shopHours.toFixed(1) }, { label: 'Production install hours', value: jobPricing.installHours.toFixed(1) }] : []),
    ]}
    note={won ? null : creditNote(priceRows)}
    math={isAdmin && <Link to={`/bids/${bid.id}/math`} className="index-secondary" title="See every calculation behind these numbers">Show the math</Link>}>
    {reviewPanel}
  </EstimateTotal>

  return (
    <div className="zaid-page zaid-estimate space-y-5">
      <div className="print-title flex flex-wrap items-center gap-x-3 gap-y-2">
        <Link to={`/bids/${bid.id}`} className="-my-2 shrink-0 py-2 text-sm text-slate-500 hover:text-slate-900">
          <UiIcon name="left" /> <span className="code-text">{bid.job_number}</span>
        </Link>
        <h1 className="min-w-0 flex-1 truncate text-xl font-semibold tracking-tight">
          {bid.name} — estimate
        </h1>
      </div>
      {!canEdit && <ViewOnlyBanner />}

      <div className="estimate-layout">
      <div className="estimate-main space-y-5">
      {notices}
      <div className="estimate-section-toolbar">
      <nav className="estimate-section-tabs index-tabs" aria-label="Estimate sections">
{([['takeoff', 'Rooms'], ['finishes', 'Finishes & hardware'], ['costs', 'Added costs'], ['changes', 'Change orders'], ['revisions', 'Revisions']] as const).map(([key, label]) => <button key={key} aria-pressed={estimateSection === key} onClick={() => setEstimateSection(key)}>{label}{key === 'finishes' && finishesToPick > 0 && <span className="estimate-tab-flag">{finishesToPick} to pick</span>}{key === 'changes' && changeOrders.length > 0 && <span>{changeOrders.length}</span>}{key === 'revisions' && revisions.length > 0 && <span>{revisions.length}</span>}</button>)}
</nav>
<label className="mobile-estimate-section">Section<select value={estimateSection} onChange={event => setEstimateSection(event.target.value)}><option value="takeoff">Rooms</option><option value="finishes">Finishes &amp; hardware{finishesToPick > 0 && ` (${finishesToPick} to pick)`}</option><option value="costs">Added costs</option><option value="changes">Change orders</option><option value="revisions">Revisions ({revisions.length})</option></select></label>
        {canEdit && !saves.error && <p className="estimate-save-state print:hidden" role="status">
          {saves.pending > 0 || actionBusy > 0 ? 'Saving…' : saves.saved ? <><UiIcon name="check" /> All changes saved</> : null}
        </p>}
      </div>

<div aria-busy={actionBusy > 0} inert={actionBusy > 0} className="estimate-sections">
<div hidden={estimateSection !== 'takeoff'} className="estimate-section-content">
      <PricingWarnings groups={warningGroups} canEdit={canEdit} coNumbers={coNumberByAreaId}
        disabled={saves.pending > 0 || actionBusy > 0 || snapshotting || !!saves.error}
        onJump={jumpToWarning} onRefresh={loadAll} onError={setError} />
      {baseAreas.map(area => {
        const open = area.id === activeBaseAreaId
        const count = linesByArea.get(area.id)?.length ?? 0
        const name = area.name || 'Unnamed room'
        return <div key={area.id} id={`room-${area.id}`} className={open ? 'estimate-room is-open' : 'estimate-room print:hidden'}>
          {open
            ? <button type="button" className="room-toggle print:hidden" aria-expanded aria-label={`Close ${name}`} onClick={() => showRoom(area.id, '')}><UiIcon name="down" /></button>
            : <button type="button" className="room-toggle" aria-expanded={false} onClick={() => showRoom(area.id, area.id)}>
              <UiIcon name="right" />
              <span className="room-toggle-name">{name}{roomsToCheck.has(area.id) && <span className="room-nav-flag" title="Something in this room has no price"><UiIcon name="warning" /><span className="sr-only">Missing a price</span></span>}
                <small>{roomFacts(area, count)}</small></span>
              <span className="room-toggle-price">{fmtMoney(pricing.areaTotals.get(area.id)?.price ?? 0)}</span>
            </button>}
          <div className="room-body" hidden={!open}>{renderAreaCard(area, !canEdit)}</div>
        </div>
      })}
      {canEdit && baseAreas.length > 0 && <button type="button" className="index-secondary print:hidden" onClick={() => void addArea()}>+ Add room</button>}

      {baseAreas.length === 0 && <div className="estimate-empty">
        <h2>{canEdit ? 'Add the first room' : 'No rooms yet'}</h2>
        <p>{canEdit ? 'Price the job one room at a time. Add a room, then add its cabinets, countertops and anything else it needs.' : 'Rooms and prices show here once the estimate is started.'}</p>
        {canEdit && <button type="button" className="index-primary" onClick={() => void addArea()}>Add a room</button>}
      </div>}

</div>
<div hidden={estimateSection !== 'finishes'} className="estimate-section-content">      {/* Finish slots + job hardware */}
      {usedSlots.size === 0 && usedHardware.length === 0 && <div className="estimate-empty">
        <h2>Nothing to pick yet</h2>
        <p>Laminates, countertop finishes and hardware show here once a room has cabinets or tops that use them.</p>
      </div>}
      {(usedSlots.size > 0 || usedHardware.length > 0) && (
        <section className="estimate-panel rounded-lg border-2 border-slate-800 bg-white p-4">
          <div className="estimate-panel-head">
            <h2 className="sr-only">Finishes &amp; hardware for the whole job</h2>
            <p>These apply to every room. To use something different in one room, open that room, then Room details.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {SLOTS.filter((s) => usedSlots.has(s)).map((slot) => {
              const current = bidFinishes.find((bf) => bf.slot === slot)
              return (
                <label key={slot} className="block" title={slot}>
                  <span className={`estimate-field-label ${current ? '' : 'is-missing'}`}>
                    {slotLabel(slot)}{!current && ' · not picked'}
                  </span>
                  <select
                    value={current?.finish_id ?? ''}
                    onChange={(e) => void assignSlot(slot, e.target.value || null)}
                    className="input"
                  >
                    <option value="">Pick a finish</option>
                    {finishes
                      .filter((f) => f.id === current?.finish_id || (f.active && (slot.startsWith('SS') ? f.type === 'Solid surface' : f.type === 'Laminate')))
                      .map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.name}
                          {f.brand ? ` · ${f.brand}` : ''} ({fmtCost(f.cost)}/{f.unit}){retired(f)}
                        </option>
                      ))}
                  </select>
                </label>
              )
            })}
            {usedHardware.map((std) => {
              const override = overrides.find((o) => o.from_material_id === std.id)
              const current = override?.to_material_id ?? std.id
              const options = materials
                .filter((m) => m.id === current || m.id === std.id || (m.active && m.category === 'HARDWARE'))
                .sort((a, b) => a.name.localeCompare(b.name))
              return (
                <label key={std.id} className="block" title={`Standard: ${std.name}`}>
                  <span className="estimate-field-label">
                    {hardwareLabel(std.name)}
                    {override && <span className="ml-1 text-violet-700 font-semibold">· swapped</span>}
                  </span>
                  <select
                    value={current}
                    onChange={(e) => void setOverride(std.id, e.target.value === std.id ? null : e.target.value)}
                    className="input"
                  >
                    {options.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id === std.id ? `${m.name} (standard)` : m.name} — {fmtCost(m.cost)}{retired(m)}
                      </option>
                    ))}
                  </select>
                </label>
              )
            })}
          </div>
          <p className="mt-2 text-xs text-slate-500">
            The price, order sheet and proposal all follow these picks. If a pull or hinge isn't listed, add it under Libraries, Materials first.
          </p>
        </section>
      )}

      {/* Job material swaps */}
      <MaterialSwaps materials={materials} overrides={overrides} onSet={(f, t) => void setOverride(f, t)} />

</div>
<div hidden={estimateSection !== 'costs'} className="estimate-section-content">      {/* Adders */}
      <section className="estimate-panel rounded-lg border-2 border-slate-800 bg-white">
        <div className="estimate-panel-head">
          <h2 className={bid.status === 'won' ? undefined : 'sr-only'}>{bid.status === 'won' ? 'Added costs in the original estimate' : 'Added costs'}</h2>
          <p>Worked out from {pricing.costBreakdown.shopHours.toFixed(1)} shop hours
            {Number(bid.labor_heads ?? 0) > 0 && <> ({(pricing.costBreakdown.shopHours / Number(bid.labor_heads)).toFixed(1)} per person)</>}, {pricing.baseAdderFacts.installHours.toFixed(1)} install
            hours, {Math.round(pricing.baseAdderFacts.lfTotal)} linear feet and {Number(bid.distance_miles ?? 0)} miles.</p>
        </div>
        {bid.status === 'won' && jobPricing && <p className="px-4 py-2 text-sm text-slate-600 border-b border-slate-200"><strong>Production labor:</strong> {jobPricing.costBreakdown.shopHours.toFixed(1)} shop hrs · {jobPricing.installHours.toFixed(1)} install hrs (includes accepted options and approved COs).</p>}
        {pricing.baseAdders.map((a) => (
          <label key={a.key} className="adder-row">
            <input type="checkbox" checked={a.enabled} disabled={!canEdit} onChange={() => void toggleAdder(a.key)} />
            <span className={a.enabled ? undefined : 'adder-off'}>{a.label}</span>
            <span className={a.enabled ? undefined : 'adder-off'}>{a.enabled ? fmtMoney(a.price) : a.price ? `Would add ${fmtMoney(a.price)}` : 'Not included'}</span>
          </label>
        ))}
        {pricing.approvedChangeOrderAddersTotal !== 0 && (
          <div className="flex items-center gap-3 border-t border-slate-200 px-4 py-2 text-sm">
            <span className="flex-1">Approved change orders — added costs</span>
            <span className="font-semibold tabular-nums">{fmtMoney(pricing.approvedChangeOrderAddersTotal)}</span>
          </div>
        )}
        {canEdit && (
          <HiddenAdjRow
            amount={Number(bid.hidden_adjustment ?? 0)}
            onSave={(hidden_adjustment) => {
              setBid((b) => (b ? { ...b, hidden_adjustment } : b))
              saves.queue.enqueue('Baked-in adjustment', async () => { await checkedWrite(supabase!.from('bids').update({ hidden_adjustment }).eq('id', bid.id).select('id').single()) })
            }}
          />
        )}
        {canEdit && (
          <AdjustmentRow
            amount={Number(bid.price_adjustment ?? 0)}
            note={bid.adjustment_note}
            visible={bid.adjustment_visible}
            onSave={(price_adjustment, adjustment_note) => {
              setBid((b) => (b ? { ...b, price_adjustment, adjustment_note } : b))
              saves.queue.enqueue('Bid adjustment', async () => { await checkedWrite(supabase!.from('bids').update({ price_adjustment, adjustment_note }).eq('id', bid.id).select('id').single()) })
            }}
            onToggleVisible={() => {
              const adjustment_visible = !bid.adjustment_visible
              setBid((b) => (b ? { ...b, adjustment_visible } : b))
              saves.queue.enqueue('Adjustment visibility', async () => { await checkedWrite(supabase!.from('bids').update({ adjustment_visible }).eq('id', bid.id).select('id').single()) })
            }}
          />
        )}
      </section>
      {isAdmin && (
        <ShopRateOverride
          key={bid.id}
          rate={bid.shop_rate_override}
          defaultRate={Number(settings.find(setting => setting.key === 'price_shop_rate')?.value ?? 0)}
          disabled={snapshotting || actionBusy > 0 || !!saves.error}
          onSave={shop_rate_override => {
            setBid(current => current ? { ...current, shop_rate_override } : current)
            saves.queue.enqueue('Shop hourly rate', async () => {
              await checkedWrite(supabase!.from('bids').update({ shop_rate_override }).eq('id', bid.id).select('id').single())
            })
          }}
        />
      )}

</div>
<div hidden={estimateSection !== 'changes'} className="estimate-section-content">      {/* Change orders */}
      {(changeOrders.length > 0 || canEdit) && (
        <section className="estimate-panel rounded-lg border-2 border-slate-800 bg-white">
          <div className="estimate-panel-head">
            <h2 className="sr-only">Change orders</h2>
            <p>Work added or changed after the contract. Each one gets its own estimate and stays out of the contract until you approve it.</p>
          </div>
          <div className="border-b border-slate-200 px-4 py-3 flex flex-wrap items-center gap-4 text-sm">
            {awardError ? <p role="alert">Could not load accepted contract: {awardError}</p> : currentContract == null ? <p className="text-amber-800 flex-1">Set the accepted proposal and options in Job Details before printing or approving a change order.</p> : <><div><p className="text-xs text-slate-500">Accepted original contract</p><strong>{fmtMoney(Number(award!.contract_amount))}</strong></div><div><p className="text-xs text-slate-500">Current contract (incl. approved COs)</p><strong>{fmtMoney(currentContract)}</strong></div></>}
            <Link to={`/bids/${bid.id}#awarded-contract`} className="index-secondary ml-auto">Awarded contract details</Link>
          </div>
          {changeOrders.map((co, i) => {
            const amount = co.status === 'approved' ? Number(co.amount ?? 0) : coDelta(co)
            return (
              <div
                key={co.id}
                className={`flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-sm ${i > 0 ? 'border-t border-slate-100' : ''}`}
              >
                <span className="font-mono text-xs font-semibold">CO #{co.co_number}</span>
                <button type="button" className="min-w-0 flex-1 basis-40 truncate text-left font-medium hover:underline" onClick={() => setSelectedCoId(co.id)}>{co.title}</button>
                <span
                  className={`rounded border px-1.5 py-0.5 font-mono text-[10px] uppercase tracking-wider ${
                    co.status === 'approved'
                      ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                      : 'border-amber-400 bg-amber-50 text-amber-800'
                  }`}
                >
                  {co.status === 'approved' ? <>approved <UiIcon name="check" /></> : 'draft'}
                </span>
                <button type="button" aria-pressed={selectedCo?.id === co.id} onClick={() => setSelectedCoId(selectedCo?.id === co.id ? null : co.id)} className="index-secondary">
                  {co.status === 'approved' || !canEdit ? 'View estimate' : 'Edit estimate'}
                </button>
                {co.status === 'approved' && Number(co.price_adjustment ?? 0) !== 0 && (
                  <span className="text-xs text-slate-400">incl. {fmtMoney(Number(co.price_adjustment))} adj</span>
                )}
                <span className="font-semibold tabular-nums">{fmtMoney(amount)}</span>
                <Link
                  to={`/bids/${bid.id}/co/${co.id}`}
                  className="rounded-md border-2 border-slate-900 px-2.5 py-0.5 text-xs font-semibold text-slate-900 hover:bg-slate-900 hover:text-white"
                >
                  CO doc <UiIcon name="right" />
                </Link>
                {canEdit && co.status === 'draft' && (
                  <>
                    <button
                      onClick={() => setApprovingCo(co)}
                      disabled={currentContract == null || actionBusy > 0 || saves.pending > 0}
                      className="rounded-md border border-emerald-600 px-2.5 py-0.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50"
                      title="Client signed — lock the numbers and fold this into the contract"
                    >
                      Approve
                    </button>
                    <button onClick={() => setRemovingCo(co)} className="text-xs text-slate-300 hover:text-red-600">
                      remove
                    </button>
                  </>
                )}
                {canEdit && co.status === 'approved' && (
                  <button
                    onClick={() => void reopenCo(co)}
                    className="text-xs text-slate-400 hover:text-slate-900"
                    title="Pull it back out of the contract and unlock the numbers"
                  >
                    reopen
                  </button>
                )}
              </div>
            )
          })}
          {canEdit && (
            <NewCoRow first={changeOrders.length === 0} onAdd={(title) => void addChangeOrder(title)} />
          )}
        </section>
      )}
      {selectedCo && (
        <section ref={coEditorRef} className="mt-4 space-y-4 scroll-mt-4" aria-label={`Change order ${selectedCo.co_number} estimate`}>
          <div className="estimate-co-card rounded-lg border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-[11px] uppercase tracking-widest text-slate-500">CO #{selectedCo.co_number} · {selectedCo.status}</p>
                <h2 className="text-xl font-semibold">{selectedCo.title} — estimate</h2>
                <p className="mt-1 text-sm text-slate-500">{selectedCo.status === 'draft' ? 'Add rooms, assemblies, one-off items and subcontract quotes just like a normal estimate.' : 'Approved scope is locked. Reopen the change order before editing.'}</p>
              </div>
              <div className="text-right">
                <p className="text-xs text-slate-500">Change order total · before tax</p>
                <p className="text-xl font-semibold tabular-nums"><RollingMoney>{fmtMoney(selectedCo.status === 'approved' ? Number(selectedCo.amount ?? 0) : coDelta(selectedCo))}</RollingMoney></p>
              </div>
            </div>
            {coHours && (
              <div className="mt-3 flex flex-wrap items-baseline gap-x-5 gap-y-1 border-t border-slate-200 pt-3 text-sm tabular-nums">
                <span className="font-semibold">Estimated hours · CO #{selectedCo.co_number}</span>
                <span>Shop labor <strong>{coHours.shop.toFixed(2)} hrs</strong></span>
                <span>Install <strong>{coHours.install.toFixed(2)} hrs</strong></span>
                <span>Total <strong>{(coHours.shop + coHours.install).toFixed(2)} hrs</strong></span>
                {coHours.install > 0 && selectedCoCosts?.adders.some(a => a.key === 'install' && !a.enabled) && (
                  <span className="text-xs text-slate-600">Install excluded from price</span>
                )}
                {coHours.recalculated && <span className="text-xs text-slate-500">Based on current assembly times</span>}
              </div>
            )}
            {selectedCo.status === 'draft' && canEdit && (
              <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-slate-200 pt-3">
                <span className="text-xs text-slate-500">Optional adjustment (discount or credit)</span>
                <CoAdjInput key={selectedCo.id} value={Number(selectedCo.price_adjustment ?? 0)} onSave={v => void setCoAdjustment(selectedCo, v)} />
              </div>
            )}
          </div>
          <section className="estimate-co-card rounded-lg border border-slate-300 bg-white" aria-label="Change order added costs">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200 px-4 py-3">
              <div>
                <h3 className="font-semibold">Added costs — CO #{selectedCo.co_number}</h3>
                <p className="mt-1 text-xs text-slate-500">Only the additional costs caused by this scope are charged here. These switches do not change the original bid.</p>
              </div>
              {selectedCoCosts && <span className="font-semibold tabular-nums">{fmtMoney(changeOrderAddedCostsTotal(selectedCoCosts))}</span>}
            </div>
            {selectedCoCosts ? (
              <>
                <div className="flex items-center justify-between gap-3 px-4 py-2 text-sm">
                  <span>Millwork &amp; item subtotal</span><span className="tabular-nums">{fmtMoney(selectedCoCosts.itemSubtotal)}</span>
                </div>
                {selectedCoCosts.adders.map(a => (
                  <div key={a.key} className="flex items-center gap-3 border-t border-slate-100 px-4 py-2">
                    <button type="button" role="switch" aria-checked={a.enabled} aria-label={a.label}
                      disabled={!canEdit || selectedCo.status === 'approved'}
                      onClick={() => toggleCoAdder(selectedCo, a.key)}
                      title={a.enabled ? 'Included — tap to exclude' : 'Excluded — tap to include'}
                      className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${a.enabled ? 'bg-slate-900' : 'bg-slate-300'} disabled:cursor-default`}>
                      <span className={`block h-4 w-4 rounded-full bg-white transition-transform ${a.enabled ? 'translate-x-4' : 'translate-x-0.5'}`} />
                    </button>
                    <span className={`flex-1 text-sm ${a.enabled ? '' : 'adder-off'}`}>{a.label}</span>
                    <span className={`text-sm tabular-nums ${a.enabled ? '' : 'adder-off'}`}>{!a.enabled && 'Not included · '}{fmtMoney(a.price)}</span>
                  </div>
                ))}
                <div className="flex items-center justify-between gap-3 border-t border-slate-300 px-4 py-2 text-sm font-semibold">
                  <span>Included added costs</span><span className="tabular-nums">{fmtMoney(changeOrderAddedCostsTotal(selectedCoCosts))}</span>
                </div>
              </>
            ) : (
              <p className="px-4 py-3 text-sm text-slate-500">This older approved change order has no saved added-cost breakdown. Its approved amount is unchanged.</p>
            )}
          </section>
          {selectedCoAreas.map(area => renderAreaCard(area, !canEdit || selectedCo.status === 'approved'))}
          {canEdit && selectedCo.status === 'draft' && (
            <button onClick={() => void addArea(selectedCo)} className="index-secondary">
              + Add room to change order
            </button>
          )}
        </section>
      )}


</div>
<div hidden={estimateSection !== 'revisions'} className="estimate-section-content">      {/* Revisions */}
      <section className="estimate-panel rounded-lg border-2 border-slate-800 bg-white">
        <div className="estimate-panel-head">
          <h2 className="sr-only">Revisions</h2>
          <p>Each price you sent, locked in. Library price changes never touch these.</p>
        </div>
        {revisions.length === 0 ? (
          <p className="px-4 py-3 text-sm text-slate-500">
            No client revisions yet. Approve and sign the proposal to create a numbered revision.
          </p>
        ) : (
          revisions.map((r, i) => (
            <Link
              key={r.id}
              to={`/bids/${bid.id}/revisions/${r.id}`}
              onClick={event => { if (saves.queue.getSnapshot().pending > 0 || actionBusy > 0) { event.preventDefault(); setError("Finish saving current edits before opening a revision.") } }}
              className={`flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-2.5 hover:bg-slate-50 ${i > 0 ? 'border-t border-slate-100' : ''}`}
            >
              <span className="font-mono text-xs font-semibold">R{r.rev_number}</span>
              <span className="text-xs text-slate-500">{fmtDueDate(r.created_at)}</span>
              <span className="text-xs text-slate-400">{r.created_by}</span>
              <span className="text-xs text-slate-400 underline decoration-dotted">{canEdit ? "open / restore" : "open"}</span>
              <span className="ml-auto text-sm font-semibold tabular-nums">{fmtMoney(Number(r.contract_amount))}</span>
              {isAdmin && r.margin_pct != null && (
                <span className="w-14 text-right text-xs text-slate-500 tabular-nums">
                  {(Number(r.margin_pct) * 100).toFixed(1)}%
                </span>
              )}
              {isAdmin && (
                <button
                  onClick={(e) => {
                    e.preventDefault()
                    setRemovingRevision(r)
                  }}
                  className="-my-2 -mr-2 inline-flex h-10 w-10 items-center justify-center text-xl leading-none text-slate-300 hover:text-red-600 sm:my-0 sm:mr-0 sm:h-auto sm:w-auto sm:text-base"
                  title="Delete this snapshot"
                >
                  <UiIcon name="close" />
                </button>
              )}
            </Link>
          ))
        )}
      </section>
      {canEdit && (restoreBackups.length > 0 || backupError) && <section className="estimate-panel rounded-lg border-2 border-slate-800 bg-white mt-4">
        <div className="estimate-panel-head"><h2>Working backups</h2>
        <p>Open a numbered revision above to restore it. Every restore automatically saves your current working estimate here, so you can undo it.</p></div>
        {backupError && <p role="alert" className="px-4 py-2 text-red-700">{backupError}</p>}
        {restoreBackups.map(backup => <div key={backup.id} className="border-t border-slate-200 px-4 py-3 flex flex-wrap items-center gap-3"><div className="flex-1"><strong className="text-sm">Saved before restoring {backup.source_label}</strong><p className="text-xs text-slate-500">{new Date(backup.created_at).toLocaleString()}</p></div><button className="index-secondary" disabled={actionBusy > 0 || saves.pending > 0} onClick={() => setRestoringBackup(backup)}>Restore backup</button></div>)}
      </section>}

</div>
</div>
      </div>
      <aside ref={trackHeight} className="estimate-side" aria-label="Totals">
        {totalCard}
      </aside>
      </div>

      <div className="estimate-dock print:hidden">
        <div role="status">{removedLine && <div className="estimate-undo">
          <span>Removed {removedLine.kind === 'assembly' ? ctx.assemblies.get(removedLine.assembly_id ?? '')?.name ?? 'item' : removedLine.name || 'item'}</span>
          <button type="button" className="index-secondary" onClick={() => undoRemoveLine(removedLine)}>Undo</button>
          <button type="button" className="estimate-undo-close" aria-label="Dismiss" onClick={() => setRemovedLine(null)}><UiIcon name="close" /></button>
        </div>}</div>
        <button type="button" className="estimate-phone-total" onClick={() => {
          const panel = document.getElementById('estimate-summary')
          panel?.scrollIntoView({ block: 'start' })
          panel?.focus({ preventScroll: true })
        }}>
          <span>{bid.status === 'won' ? 'Contract' : 'Bid total'}<small>See summary</small></span>
          <strong>{fmtMoney(revenue.amount)}</strong>
        </button>
      </div>

      {restoringBackup && <ConfirmDialog title="Restore working backup?" message={restoreMessage} confirmLabel="Restore backup" onCancel={() => setRestoringBackup(null)} onConfirm={() => void restoreBackup(restoringBackup)} />}
      {removingArea && (
        <ConfirmDialog
          title="Delete room"
          message={`Delete ${removingArea.name} and its ${linesByArea.get(removingArea.id)?.length ?? 0} line items?`}
          onConfirm={() => void removeArea(removingArea)}
          onCancel={() => setRemovingArea(null)}
        />
      )}
      {removingRevision && (
        <ConfirmDialog
          title="Delete snapshot"
          message={`Delete R${removingRevision.rev_number} (${fmtMoney(Number(removingRevision.contract_amount))})? If this price was sent to a customer, you lose your record of it.`}
          onConfirm={() => void removeRevision(removingRevision)}
          onCancel={() => setRemovingRevision(null)}
        />
      )}
      {removingCo && (
        <ConfirmDialog
          title="Remove change order"
          message={`Remove CO #${removingCo.co_number} — ${removingCo.title}? Its rooms and line items go too.`}
          confirmLabel="Remove"
          onConfirm={() => void removeCo(removingCo)}
          onCancel={() => setRemovingCo(null)}
        />
      )}
      {approvingCo && (
        <ConfirmDialog
          title="Approve change order"
          message={`Approve CO #${approvingCo.co_number} for ${fmtMoney(coDelta(approvingCo))}? The amount locks and the contract rises to ${fmtMoney(cents((currentContract ?? 0) + coDelta(approvingCo)))}. Do this after the client signs the CO doc.`}
          confirmLabel="Approve"
          onConfirm={() => void approveCo(approvingCo)}
          onCancel={() => setApprovingCo(null)}
        />
      )}
    </div>
  )
}

/** Discount / add on one change order — negative cuts the CO price. */
function CoAdjInput({ value, onSave }: { value: number; onSave: (v: number) => void }) {
  const [draft, setDraft] = useState(value === 0 ? '' : String(value))
  useEffect(() => setDraft(value === 0 ? '' : String(value)), [value])
  function commit() {
    const v = parseLooseMoney(draft)
    if (!Number.isNaN(v) && v !== value) onSave(v)
  }
  const timer = useRef<number | undefined>(undefined)
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      commitRef.current()
    },
    [],
  )
  return (
    <label className="flex items-center gap-1" title="Price adjustment for this change order — negative for a discount. Prints on the CO doc.">
      <span className="font-mono text-[10px] uppercase tracking-wider text-slate-400">adj $</span>
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        onChange={(e) => {
          setDraft(e.target.value)
          window.clearTimeout(timer.current)
          timer.current = window.setTimeout(() => commitRef.current(), 600)
        }}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        placeholder="0"
        className="w-24 rounded border border-slate-200 px-1.5 py-1 text-right text-base tabular-nums focus:border-slate-800 sm:text-sm"
      />
    </label>
  )
}

/** One-line form to open a new change order. */
function NewCoRow({ first, onAdd }: { first: boolean; onAdd: (title: string) => void }) {
  const [title, setTitle] = useState('')
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!title.trim()) return
        onAdd(title.trim())
        setTitle('')
      }}
      className={`flex flex-wrap items-center gap-2 px-4 py-2.5 ${first ? '' : 'border-t border-slate-100'}`}
    >
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="What changed? (e.g. Added reception closet)"
        className="input mt-0 min-w-0 flex-1 basis-56 py-1.5"
      />
      <button
        type="submit"
        disabled={!title.trim()}
        className="rounded-md bg-slate-900 px-3 py-1.5 text-sm font-semibold text-white hover:bg-slate-700 disabled:opacity-40"
      >
        + New change order
      </button>
    </form>
  )
}

/** Manual discount / add on the whole bid — a pure price move, no cost behind it. */
/** "$-1,500" -> -1500; "" -> 0; junk -> NaN. Typed dollars are never strict. */
function parseLooseMoney(s: string): number {
  const clean = s.replace(/[^0-9.-]/g, '')
  return clean === '' ? 0 : Number(clean)
}

/** A price add that never prints — folded silently into the contract. For
 *  recovering a cost (insurance, rush fees) a client would push back on. */
function HiddenAdjRow({ amount, onSave }: { amount: number; onSave: (v: number) => void }) {
  const [draft, setDraft] = useState(amount === 0 ? '' : String(amount))
  useEffect(() => setDraft(amount === 0 ? '' : String(amount)), [amount])
  function commit() {
    const v = parseLooseMoney(draft)
    if (!Number.isNaN(v) && v !== amount) onSave(v)
  }
  const timer = useRef<number | undefined>(undefined)
  const commitRef = useRef(commit)
  commitRef.current = commit
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      commitRef.current()
    },
    [],
  )
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 px-4 py-2">
      <span className="text-sm font-medium">Baked-in adjustment</span>
      <span className="min-w-0 flex-1 basis-48 text-xs text-slate-400">
        Goes into the total without its own line on the proposal.
      </span>
      <div className="flex items-center gap-1">
        <span className="text-xs text-slate-400">$</span>
        <input
          type="text"
          inputMode="decimal"
          value={draft}
          onChange={(e) => {
            setDraft(e.target.value)
            window.clearTimeout(timer.current)
            timer.current = window.setTimeout(() => commitRef.current(), 600)
          }}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          placeholder="0"
          className={`w-28 rounded border px-2 py-1 text-right text-base tabular-nums focus:border-slate-800 sm:text-sm ${
            amount !== 0 ? 'border-violet-500 bg-violet-50' : 'border-slate-200'
          }`}
        />
      </div>
    </div>
  )
}

function AdjustmentRow({
  amount, note, visible, onSave, onToggleVisible,
}: {
  amount: number
  note: string | null
  visible: boolean
  onSave: (amount: number, note: string | null) => void
  onToggleVisible: () => void
}) {
  const [amtDraft, setAmtDraft] = useState(amount === 0 ? '' : String(amount))
  const [noteDraft, setNoteDraft] = useState(note ?? '')

  useEffect(() => setAmtDraft(amount === 0 ? '' : String(amount)), [amount])
  useEffect(() => setNoteDraft(note ?? ''), [note])

  function commit() {
    const v = parseLooseMoney(amtDraft)
    if (Number.isNaN(v)) return
    if (v !== amount || (noteDraft.trim() || null) !== note) onSave(v, noteDraft.trim() || null)
  }

  // saves as you type (debounced) and when the row unmounts — leaving the
  // page mid-edit must never lose the adjustment
  const timer = useRef<number | undefined>(undefined)
  const commitRef = useRef(commit)
  commitRef.current = commit
  function touch() {
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => commitRef.current(), 600)
  }
  useEffect(
    () => () => {
      window.clearTimeout(timer.current)
      commitRef.current()
    },
    [],
  )

  return (
    <div className="flex flex-wrap items-center gap-3 border-t-2 border-slate-200 px-4 py-2">
      <span className="text-sm font-medium">Price adjustment</span>
      <input
        value={noteDraft}
        onChange={(e) => {
          setNoteDraft(e.target.value)
          touch()
        }}
        onBlur={commit}
        placeholder="reason — shows on the proposal (e.g. Preferred-customer discount)"
        className="min-w-0 flex-1 basis-48 rounded border border-slate-200 px-2 py-1 text-base focus:border-slate-800 sm:text-sm"
      />
      <div className="flex items-center gap-1">
        <span className="text-xs text-slate-400">$</span>
        <input
          type="text"
          inputMode="decimal"
          value={amtDraft}
          onChange={(e) => {
            setAmtDraft(e.target.value)
            touch()
          }}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
          placeholder="0"
          title="Negative for a discount, positive to add price"
          className="w-28 rounded border border-slate-200 px-2 py-1 text-right text-base tabular-nums focus:border-slate-800 sm:text-sm"
        />
      </div>
      {amount !== 0 && (
        <button
          onClick={onToggleVisible}
          title={
            visible
              ? 'Prints as its own line on the proposal — tap to fold it silently into the total'
              : 'Hidden — folded into the proposal total. Tap to print it as its own line.'
          }
          className={`rounded-md border px-2 py-1 text-xs font-medium ${
            visible
              ? 'border-slate-300 text-slate-600 hover:bg-slate-100'
              : 'border-violet-500 bg-violet-50 text-violet-800'
          }`}
        >
          {visible ? 'Shown on proposal' : 'Hidden on proposal'}
        </button>
      )}
    </div>
  )
}

function TotalCell({
  label, value, strong, muted, tone, title,
}: {
  label: string; value: string; strong?: boolean; muted?: boolean; tone?: 'good' | 'warn' | 'bad'; title?: string
}) {
  const toneCls = tone === 'bad' ? 'text-red-600' : tone === 'warn' ? 'text-amber-600' : tone === 'good' ? 'text-emerald-700' : ''
  return (
    <div className={`flex min-w-fit flex-1 flex-col whitespace-nowrap px-3 py-2 sm:min-w-[7.5rem] ${muted ? 'bg-slate-50' : ''}`} title={title}>
      <span className="text-xs uppercase tracking-widest text-slate-400">{label}</span>
      <span className={`tabular-nums ${strong ? 'text-xl font-semibold' : 'text-sm'} ${toneCls}`}>{strong ? <RollingMoney>{value}</RollingMoney> : value}</span>
    </div>
  )
}

// ---------------- Job material swaps ----------------

function MaterialSwaps({
  materials, overrides, onSet,
}: {
  materials: Material[]
  overrides: BidMaterialOverride[]
  onSet: (fromId: string, toId: string | null) => void
}) {
  const [adding, setAdding] = useState(false)
  const [fromId, setFromId] = useState('')
  const byId = new Map(materials.map((m) => [m.id, m]))
  const active = materials.filter((m) => m.active)
  // hardware swaps live in the "Job finishes & hardware" panel; this section covers the rest
  const nonHardware = overrides.filter((o) => byId.get(o.from_material_id)?.category !== 'HARDWARE')

  if (nonHardware.length === 0 && !adding) {
    return (
      <button
        onClick={() => setAdding(true)}
        className="index-secondary"
        title="For example prefinished ply boxes instead of melamine"
      >
        + Swap a sheet material for this job
      </button>
    )
  }

  return (
    <section className="rounded-lg border-2 border-slate-800 bg-white p-4">
      <h2 className="mb-2 font-mono text-[11px] uppercase tracking-widest text-slate-500">
        Sheet-material swaps — this job only
      </h2>
      <div className="space-y-2">
        {nonHardware.map((o) => (
          <div key={o.from_material_id} className="flex flex-wrap items-center gap-2 text-sm">
            <span className="rounded border border-slate-300 bg-slate-50 px-2 py-1 text-xs">
              {byId.get(o.from_material_id)?.name ?? '?'}
            </span>
            <span className="text-slate-400"><UiIcon name="right" /></span>
            <select
              value={o.to_material_id}
              onChange={(e) => onSet(o.from_material_id, e.target.value)}
              className="input mt-0 w-full min-w-0 max-w-full py-1.5 sm:w-auto"
            >
              {materials.filter((m) => m.active || m.id === o.to_material_id).map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name} ({fmtCost(m.cost)}){retired(m)}
                </option>
              ))}
            </select>
            <button onClick={() => onSet(o.from_material_id, null)} className="-my-1 px-2 py-2 text-xs text-slate-400 hover:text-red-600 sm:my-0 sm:p-0">
              remove
            </button>
          </div>
        ))}
        {adding ? (
          <div className="flex flex-wrap items-center gap-2 text-sm">
            <select value={fromId} onChange={(e) => setFromId(e.target.value)} className="input mt-0 w-full min-w-0 max-w-full py-1.5 sm:w-auto">
              <option value="">Swap out…</option>
              {active
                .filter((m) => m.category !== 'HARDWARE' && !overrides.some((o) => o.from_material_id === m.id))
                .map((m) => (
                  <option key={m.id} value={m.id}>{m.name}</option>
                ))}
            </select>
            {fromId && (
              <>
                <span className="text-slate-400"><UiIcon name="right" /></span>
                <select
                  defaultValue=""
                  onChange={(e) => {
                    if (e.target.value) {
                      onSet(fromId, e.target.value)
                      setFromId('')
                      setAdding(false)
                    }
                  }}
                  className="input mt-0 w-full min-w-0 max-w-full py-1.5 sm:w-auto"
                >
                  <option value="">Swap in…</option>
                  {active
                    .filter((m) => m.id !== fromId)
                    .map((m) => (
                      <option key={m.id} value={m.id}>{m.name} ({fmtCost(m.cost)})</option>
                    ))}
                </select>
              </>
            )}
            <button onClick={() => { setAdding(false); setFromId('') }} className="-my-1 px-2 py-2 text-xs text-slate-400 hover:text-slate-700 sm:my-0 sm:p-0">
              cancel
            </button>
          </div>
        ) : (
          <button onClick={() => setAdding(true)} className="text-xs text-slate-500 hover:text-slate-900 hover:underline">
            + Add another swap
          </button>
        )}
      </div>
    </section>
  )
}

// ---------------- Area card ----------------

/** A room in a few words: "Drawing A4.1 · 4 items · 6 the same · Option" */
function roomFacts(area: Area, count: number) {
  return [area.sheet_ref && `Drawing ${area.sheet_ref}`, count === 0 ? 'Empty' : `${count} ${count === 1 ? 'item' : 'items'}`,
    Number(area.multiplier) > 1 && `${Number(area.multiplier)} rooms the same`, area.is_alternate && !area.change_order_id && 'Option'].filter(Boolean).join(' · ')
}

function AreaCard({
  area, isNew, lines, assemblies, ctx, areaTotal, optionAllIn, coNumber, onPatch, onRemove, onDuplicate, onAddLine, onAddAssemblies, onPatchLine, onRemoveLine,
  onSetAreaOverride, allMaterials, onSetAreaFinish, allFinishes,
}: {
  area: Area
  isNew: boolean
  lines: LineItem[]
  assemblies: Assembly[]
  ctx: ReturnType<typeof buildContext>
  areaTotal: number
  optionAllIn: number | null
  coNumber: number | null
  onPatch: (fields: Partial<Area>) => void
  onRemove: () => void
  onDuplicate: () => void
  onAddLine: (partial: Partial<LineItem>) => void
  onAddAssemblies?: (picks: AssemblyPick[]) => void
  onPatchLine: (line: LineItem, fields: Partial<LineItem>) => void
  onRemoveLine: (line: LineItem) => void
  onSetAreaOverride: (fromId: string, toId: string | null) => void
  onSetAreaFinish: (slot: string, finishId: string | null) => void
  allMaterials: Material[]
  allFinishes: Finish[]
}) {
  const [name, setName] = useState(area.name)
  const [sheetRef, setSheetRef] = useState(area.sheet_ref ?? '')
  const [pickerOpen, setPickerOpen] = useState(false)
  const [detailsOpen, setDetailsOpen] = useState(false)
  const [inclusions, setInclusions] = useState(area.inclusions ?? '')
  const [exclusions, setExclusions] = useState(area.exclusions ?? '')

  // hardware this room's cabinets call for (by standard material)
  const roomHardware = useMemo(() => {
    const ids = new Set<string>()
    for (const l of lines) {
      if (!l.assembly_id) continue
      for (const row of ctx.bomByAssembly.get(l.assembly_id) ?? []) {
        if (!row.material_id) continue
        const m = ctx.materials.get(row.material_id)
        if (m && (m.category === 'HARDWARE' || m.category === 'EQUIPMENT')) ids.add(m.id)
      }
    }
    return [...ids].map((id) => ctx.materials.get(id)!).sort((a, b) => a.name.localeCompare(b.name))
  }, [lines, ctx])
  const areaOvr = ctx.areaOverrides.get(area.id)
  const roomSwapCount = roomHardware.filter((std) => areaOvr?.has(std.id)).length

  // finish slots this room's cabinets/tops actually use (laminate, solid surface)
  const roomSlots = useMemo(() => {
    const used = new Set<string>()
    for (const l of lines) {
      if (!l.assembly_id) continue
      for (const row of ctx.bomByAssembly.get(l.assembly_id) ?? []) {
        if (!row.slot) continue
        used.add(row.slot)
        const cabinetSlot = row.slot === 'CABINET_LAM' && cabinetLaminateSlot(ctx.assemblies.get(l.assembly_id)?.category)
        if (cabinetSlot) used.add(cabinetSlot)
      }
    }
    return [SLOTS[0], BASE_CABINET_LAMINATE, UPPER_CABINET_LAMINATE, ...SLOTS.slice(1)].filter(s => used.has(s))
  }, [lines, ctx])
  const areaFinOvr = ctx.areaFinishOverrides.get(area.id)
  const roomFinishCount = roomSlots.filter((s) => areaFinOvr?.has(s)).length

  const changed = roomFinishCount + roomSwapCount + (area.inclusions ? 1 : 0) + (area.exclusions ? 1 : 0)

  useEffect(() => setName(area.name), [area.name])
  useEffect(() => setSheetRef(area.sheet_ref ?? ''), [area.sheet_ref])
  useEffect(() => setInclusions(area.inclusions ?? ''), [area.inclusions])
  useEffect(() => setExclusions(area.exclusions ?? ''), [area.exclusions])

  const isCo = coNumber != null
  // A room you just added is waiting for its name.
  const [naming, setNaming] = useState(isNew)
  const nameRef = useRef<HTMLInputElement>(null)
  const pencilRef = useRef<HTMLButtonElement>(null)
  useEffect(() => { if (isNew) setNaming(true) }, [isNew])
  useEffect(() => { if (naming) { nameRef.current?.focus(); nameRef.current?.select() } }, [naming])
  /** Leaving the box or pressing Enter keeps the name; Escape, or an empty box, puts the old one back. */
  function endNaming(keep: boolean, refocus: boolean) {
    const next = name.trim()
    if (keep && next) {
      setName(next)
      if (next !== area.name) onPatch({ name: next })
    } else setName(area.name)
    flushSync(() => setNaming(false))
    if (refocus) pencilRef.current?.focus()
  }
  return (
    <section
      className={`rounded-lg border-2 bg-white ${
        isCo ? 'border-amber-600' : area.is_alternate ? 'border-violet-700' : 'border-slate-800'
      }`}
    >
      <div className="room-head">
        <div className="room-head-title flex items-start gap-3">
          {naming
            ? <input
                ref={nameRef}
                value={name}
                aria-label="Room name"
                onChange={(e) => setName(e.target.value)}
                onBlur={() => endNaming(true, false)}
                onKeyDown={(e) => {
                  if (e.nativeEvent.isComposing) return
                  if (e.key === 'Enter' || e.key === 'Escape') { e.preventDefault(); endNaming(e.key === 'Enter', true) }
                }}
                className="room-name min-w-0 flex-1 font-semibold"
              />
            : <div className="room-title">
                <h3>{name || 'Unnamed area'}</h3>
                <button ref={pencilRef} type="button" className="index-secondary room-rename print:hidden" aria-label={`Rename ${name || 'room'}`} title="Rename room" onClick={() => setNaming(true)}><UiIcon name="pen" /></button>
              </div>}
          <p className="room-price text-right font-semibold tabular-nums">
            <RollingMoney>{fmtMoney(areaTotal)}</RollingMoney>
            {area.is_alternate && optionAllIn != null && (
              <small title="What the contract rises by if this is accepted: cabinets plus this room's share of install, delivery and added costs.">
                {fmtMoney(optionAllIn)} with added costs
              </small>
            )}
          </p>
        </div>
        <p className="room-facts">{roomFacts(area, lines.length)}{isCo && <> <span className="room-co" title={area.is_alternate
              ? 'Draft change order. Joins the contract when it is approved.'
              : 'Approved change order. Counted in the contract.'}>
              CO #{coNumber}{!area.is_alternate && <> <UiIcon name="check" /></>}
            </span></>}</p>
      </div>

      {lines.length === 0 && <p className="room-empty">Nothing in this room yet.</p>}
      {lines.length > 0 && (
        <div className="overflow-x-auto">
          <table className="estimate-items-table w-full text-sm">
            <thead><tr><th scope="col" className="px-3 text-left sm:px-4">Assembly / item</th><th scope="col" className="px-1 text-right">Qty</th><th scope="col" className="px-1 text-center">Unit</th><th scope="col" className="hidden px-2 text-right sm:table-cell">Unit price</th><th scope="col" className="px-1 text-right sm:px-2">Total</th><th scope="col"><span className="sr-only">Actions</span></th></tr></thead>
            <tbody>
              {lines.map((line) => (
                <LineRow
                  key={line.id}
                  line={line}
                  area={area}
                  ctx={ctx}
                  onPatch={(f) => onPatchLine(line, f)}
                  onRemove={() => onRemoveLine(line)}
                />
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="room-add flex flex-wrap gap-2 print:hidden">
        {pickerOpen && onAddAssemblies && <AssemblyPicker room={[area.name, area.sheet_ref].filter(Boolean).join(' · ')} assemblies={assemblies}
          onAdd={onAddAssemblies} onClose={() => setPickerOpen(false)} />}
        <button type="button" disabled={!onAddAssemblies} onClick={() => setPickerOpen(true)} className="index-secondary room-add-main">+ Cabinets &amp; countertops</button>
        <button type="button" onClick={() => onAddLine({ kind: 'manual', name: 'One-off item', quantity: 1 })} className="room-quiet">+ One-off item</button>
        <button type="button" onClick={() => onAddLine({ kind: 'sub', name: 'Sub-contract (quote)', quantity: 1 })} className="room-quiet">+ Sub quote</button>
        <button type="button" className="room-quiet room-details-toggle" aria-expanded={detailsOpen} onClick={() => setDetailsOpen(v => !v)}>
          Room details{changed > 0 && <em>{changed} changed</em>} <UiIcon name={detailsOpen ? 'up' : 'down'} />
        </button>
      </div>

      {detailsOpen && <div className="room-details print:hidden">
        <div className="room-fields flex flex-wrap items-center gap-3">
          <label>
            Drawing
            <input
              value={sheetRef}
              onChange={(e) => setSheetRef(e.target.value)}
              onBlur={() => (sheetRef || null) !== area.sheet_ref && onPatch({ sheet_ref: sheetRef || null })}
              placeholder="02/I6.01"
              title="Which drawing or elevation this room comes from"
              className="w-28"
            />
          </label>
          <label title="How many rooms are exactly like this one. The price is multiplied by this number.">
            Identical rooms
            <input
              type="number"
              min="1"
              value={Number(area.multiplier)}
              onChange={(e) => onPatch({ multiplier: Math.max(1, Number(e.target.value) || 1) })}
              className="w-16 text-right"
            />
          </label>
          {!isCo && (
            <label className="room-option" title="Priced separately. Not counted in the base bid.">
              <input type="checkbox" checked={area.is_alternate} onChange={() => onPatch({ is_alternate: !area.is_alternate })} />
              Price as an option
            </label>
          )}
        </div>
      {roomSlots.length > 0 && (
        <div className="room-panel">
          <h3>Finishes</h3>
          <p className="room-panel-help">Finishes picked here replace the whole-job pick, in this room only.</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {roomSlots.map((slot) => {
              const cabinetDefault = cabinetLaminateLabel(slot) ? areaFinOvr?.get('CABINET_LAM') ?? ctx.finishBySlot.get('CABINET_LAM') : undefined
              const jobPick = ctx.finishBySlot.get(slot)
              const inheritedOption = cabinetLaminateLabel(slot)
                ? cabinetDefault ? `Use cabinet laminate (${cabinetDefault.name})` : 'Use cabinet laminate (unassigned)'
                : jobPick ? `${jobPick.name} (job pick)` : '— same as job (unassigned) —'
              const current = areaFinOvr?.get(slot)?.id ?? ''
              const options = allFinishes
                .filter((fin) => fin.id === current || (fin.active && (slot.startsWith('SS') ? fin.type === 'Solid surface' : fin.type === 'Laminate')))
                .sort((a, b) => a.name.localeCompare(b.name))
              return (
                <label key={slot} className="block" title={slot}>
                  <span className="estimate-field-label">
                    {slotLabel(slot)}
                    {areaFinOvr?.has(slot) && <span className="ml-1 font-semibold text-violet-700">· this room</span>}
                  </span>
                  <select
                    value={current}
                    onChange={(e) => onSetAreaFinish(slot, e.target.value || null)}
                    className="input mt-0.5 py-1.5"
                  >
                    <option value="">{inheritedOption}</option>
                    {options.map((fin) => (
                      <option key={fin.id} value={fin.id}>
                        {fin.name}{fin.color_code ? ` ${fin.color_code}` : ''} — {fmtCost(fin.cost)}{retired(fin)}
                      </option>
                    ))}
                  </select>
                </label>
              )
            })}
          </div>
        </div>
      )}

      {roomHardware.length > 0 && (
        <div className="room-panel">
          <h3>Hardware</h3>
          <p className="room-panel-help">Hardware picked here replaces the whole-job pick, in this room only.</p>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {roomHardware.map((std) => {
              const jobDefault = ctx.materialOverrides.get(std.id) ?? std.id
              const current = areaOvr?.get(std.id) ?? jobDefault
              const options = allMaterials
                .filter((m) => m.id === current || m.id === jobDefault || (m.active && (m.category === 'HARDWARE' || m.category === 'EQUIPMENT')))
                .sort((a, b) => a.name.localeCompare(b.name))
              return (
                <label key={std.id} className="block" title={`Standard: ${std.name}`}>
                  <span className="estimate-field-label">
                    {std.name}
                    {areaOvr?.has(std.id) && <span className="ml-1 font-semibold text-violet-700">· this room</span>}
                  </span>
                  <select
                    value={current}
                    onChange={(e) => onSetAreaOverride(std.id, e.target.value === jobDefault ? null : e.target.value)}
                    className="input mt-0.5 py-1.5"
                  >
                    {options.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.id === jobDefault ? `${m.name} (job default)` : m.name} — {fmtCost(m.cost)}{retired(m)}
                      </option>
                    ))}
                  </select>
                </label>
              )
            })}
          </div>
        </div>
      )}

        <div className="room-panel grid gap-3 sm:grid-cols-2">
          <label className="block">
            <span className="estimate-field-label">
              Inclusions
            </span>
            <textarea
              rows={3}
              value={inclusions}
              onChange={(e) => setInclusions(e.target.value)}
              onBlur={() => (inclusions.trim() || null) !== area.inclusions && onPatch({ inclusions: inclusions.trim() || null })}
              placeholder="Shows on this room's block on the proposal…"
              className="input"
            />
          </label>
          <label className="block">
            <span className="estimate-field-label">
              Exclusions
            </span>
            <textarea
              rows={3}
              value={exclusions}
              onChange={(e) => setExclusions(e.target.value)}
              onBlur={() => (exclusions.trim() || null) !== area.exclusions && onPatch({ exclusions: exclusions.trim() || null })}
              placeholder="NIC items for this room only…"
              className="input"
            />
          </label>
        </div>
        <div className="room-tools flex">
          <button type="button" className="room-quiet" onClick={onDuplicate} title="Copy this room with everything in it"><UiIcon name="copy" /> Copy room</button>
          <button type="button" className="room-quiet is-delete" onClick={onRemove}><UiIcon name="close" /> Delete room</button>
        </div>
      </div>}

    </section>
  )
}

// ---------------- Line row ----------------

/** Markup % for one sub quote. Blank = the Settings sub markup. */
function SubMarkupInput({ value, fallback, onSave }: { value: number | null; fallback: number; onSave: (v: number | null) => void }) {
  const toPct = (f: number) => String(Math.round((f - 1) * 10000) / 100)
  const [draft, setDraft] = useState(value == null ? '' : toPct(Number(value)))
  useEffect(() => setDraft(value == null ? '' : toPct(Number(value))), [value])
  function commit() {
    const clean = draft.replace(/[^0-9.-]/g, '')
    const next = clean === '' ? null : 1 + Number(clean) / 100
    if (next != null && Number.isNaN(next)) return
    if (next !== (value == null ? null : Number(value))) onSave(next)
  }
  return (
    <label
      className="mt-0.5 flex items-center justify-end gap-1 font-mono text-[10px] font-normal text-slate-400"
      title="Markup for this quote only — leave blank to use the default from Settings"
    >
      markup
      <input
        type="text"
        inputMode="decimal"
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        placeholder={toPct(fallback)}
        className={`w-12 rounded border px-1 py-0.5 text-right text-xs tabular-nums focus:border-slate-800 ${
          value != null ? 'border-violet-500 bg-violet-50 text-violet-800' : 'border-slate-200'
        }`}
      />
      %
    </label>
  )
}

function LineRow({
  line, area, ctx, onPatch, onRemove,
}: {
  line: LineItem
  area: Area
  ctx: ReturnType<typeof buildContext>
  onPatch: (fields: Partial<LineItem>) => void
  onRemove: () => void
}) {
  const assembly = line.assembly_id ? ctx.assemblies.get(line.assembly_id) : undefined
  const p = priceLine(line, area, ctx)
  const [qtyDraft, setQtyDraft] = useState('')
  const [nameDraft, setNameDraft] = useState(line.name ?? '')
  const [priceDraft, setPriceDraft] = useState(line.unit_price == null ? '' : String(line.unit_price))
  const [showWarn, setShowWarn] = useState(false)

  useEffect(() => setNameDraft(line.name ?? ''), [line.name])
  useEffect(() => setPriceDraft(line.unit_price == null ? '' : String(line.unit_price)), [line.unit_price])

  const isFeet = line.entry_mode === 'feet'
  const isSF = assembly?.pricing_unit === 'SF'
  const widthFt = assembly?.typical_width_in ? Number(assembly.typical_width_in) / 12 : isSF ? 25 / 12 : 2
  // EA: feet of run ÷ width = boxes · SF: feet of run × depth = square feet
  const feetToQty = (ft: number) => (isSF ? ft * widthFt : ft / widthFt)
  const qtyToFeet = (q: number) => (isSF ? q / widthFt : q * widthFt)
  const displayQty = isFeet ? (line.entry_value ?? qtyToFeet(Number(line.quantity))) : Number(line.quantity)

  useEffect(() => setQtyDraft(String(Math.round(displayQty * 1000) / 1000)), [displayQty])

  function commitQty() {
    const v = Number(qtyDraft)
    if (Number.isNaN(v) || v < 0) return
    if (isFeet) onPatch({ entry_value: v, quantity: feetToQty(v) })
    else onPatch({ quantity: v, entry_value: null })
  }

  const canUseFeet = line.kind === 'assembly' && (assembly?.pricing_unit === 'EA' || isSF)
  const unitLabel =
    line.kind === 'assembly' ? (isFeet ? 'FT' : assembly?.pricing_unit ?? 'EA') : line.kind === 'sub' ? 'quote' : 'EA'

  return (
    <tr id={`estimate-line-${line.id}`} tabIndex={-1} className="border-t border-slate-100">
      <td className="px-3 py-1.5 sm:px-4">
        {line.kind === 'assembly' ? (
          <span title={assembly?.category ?? undefined}>{assembly?.name ?? '?'}</span>
        ) : (
          <input
            aria-label={`Item name in ${area.name}`}
            value={nameDraft}
            onChange={(e) => setNameDraft(e.target.value)}
            onBlur={() => nameDraft !== line.name && onPatch({ name: nameDraft })}
            className="w-full min-w-24 rounded border border-slate-200 px-2 py-1 text-base focus:border-slate-800 sm:min-w-32 sm:text-sm"
          />
        )}
        {p.warnings.length > 0 && (
          // tooltips never show on touch — tapping the glyph prints the warnings under the name
          <button
            onClick={() => setShowWarn((v) => !v)}
            className="-my-2 ml-0.5 px-2 py-2 align-middle text-amber-500"
            title={p.warnings.map((w) => w.message).join('\n')}
          >
            <UiIcon name="warning" />
          </button>
        )}
        {showWarn && p.warnings.length > 0 && (
          <div className="mt-0.5 text-[11px] leading-snug text-amber-600">
            {p.warnings.map((w) => w.message).join(' · ')}
          </div>
        )}
        {/* on phones the rate column is hidden for every row, so manual/sub prices move here */}
        {line.kind !== 'assembly' && (
          <div className="mt-1 sm:hidden">
            <input
              type="number" step="any" min="0"
              aria-label={`Unit price for ${assembly?.name ?? line.name ?? 'line item'} in ${area.name}`}
              value={priceDraft}
              onChange={(e) => setPriceDraft(e.target.value)}
              onBlur={() => onPatch({ unit_price: priceDraft === '' ? null : Number(priceDraft) })}
              placeholder={line.kind === 'sub' ? 'quote $' : 'price $'}
              className="w-28 rounded border border-slate-200 px-1.5 py-1 text-right text-base tabular-nums focus:border-slate-800"
            />
          </div>
        )}
      </td>
      <td className="w-20 px-1 py-1.5 text-right whitespace-nowrap sm:w-24 sm:px-2">
        <input
          type="number" step="any" min="0"
          aria-label={`Quantity for ${assembly?.name ?? line.name ?? 'line item'} in ${area.name}`}
          value={qtyDraft}
          onChange={(e) => setQtyDraft(e.target.value)}
          onBlur={commitQty}
          data-line-qty
          onKeyDown={(e) => {
            if (e.key !== 'Enter') return
            // Enter saves this quantity and moves down the column, like a spreadsheet.
            const next = e.currentTarget.closest('tr')?.nextElementSibling?.querySelector<HTMLInputElement>('[data-line-qty]')
            if (next) { next.focus(); next.select() }
            else e.currentTarget.blur()
          }}
          className="w-16 rounded border border-slate-200 px-1.5 py-1 text-right text-base tabular-nums focus:border-slate-800 sm:w-20 sm:text-sm"
        />
      </td>
      <td className="w-12 px-1 py-1.5 text-center">
        {canUseFeet ? (
          <button
            onClick={() => {
              if (isFeet) onPatch({ entry_mode: 'unit', entry_value: null, quantity: Math.round(Number(line.quantity) * 1000) / 1000 })
              else onPatch({ entry_mode: 'feet', entry_value: qtyToFeet(Number(line.quantity)) })
            }}
            className="ml-1 w-10 rounded border border-slate-300 px-1 py-2 font-mono text-[10px] uppercase text-slate-500 hover:border-slate-800 sm:w-8 sm:py-1"
            title={
              isFeet
                ? isSF
                  ? `Entered in feet of run — converts at ${assembly!.typical_width_in ?? 25}″ deep. Tap for square feet.`
                  : `Entered in feet — converts at ${assembly!.typical_width_in}″ per box. Tap for boxes.`
                : 'Tap to enter this run in feet instead'
            }
          >
            {unitLabel}
          </button>
        ) : (
          <span className="ml-1 inline-block w-10 text-center font-mono text-[10px] uppercase text-slate-400 sm:w-8">{unitLabel}</span>
        )}
        {isFeet && (
          <div className="mt-0.5 font-mono text-[10px] text-slate-400">
            = {(Number(line.quantity)).toFixed(2)} {isSF ? 'SF' : 'boxes'}
          </div>
        )}
      </td>
      {/* rate/price column is desktop-only — hidden for EVERY row kind on phones so
          mixed cabinet/one-off tables keep their columns aligned */}
      <td className="hidden w-28 px-2 py-1.5 text-right tabular-nums whitespace-nowrap sm:table-cell">
        {line.kind === 'assembly' ? (
          <span className="text-xs text-slate-500" title="Computed: materials × markup + shop labor">
            {Number(line.quantity) > 0 ? fmtCost(p.linePrice / (Number(line.quantity) * Number(area.multiplier))) : '—'}
            /{assembly?.pricing_unit ?? 'EA'}
          </span>
        ) : (
          <input
            type="number" step="any" min="0"
            aria-label={`Unit price for ${assembly?.name ?? line.name ?? 'line item'} in ${area.name}`}
            value={priceDraft}
            onChange={(e) => setPriceDraft(e.target.value)}
            onBlur={() => onPatch({ unit_price: priceDraft === '' ? null : Number(priceDraft) })}
            placeholder={line.kind === 'sub' ? 'quote $' : 'price $'}
            className="w-24 rounded border border-slate-200 px-1.5 py-1 text-right text-sm tabular-nums focus:border-slate-800"
          />
        )}
      </td>
      <td className="w-24 px-1 py-1.5 text-right font-medium tabular-nums whitespace-nowrap sm:w-28 sm:px-2">
        {fmtMoney(p.linePrice)}
        {line.kind === 'sub' && (
          <SubMarkupInput
            value={line.markup_override ?? null}
            fallback={ctx.settings.sub_markup ?? 1}
            onSave={(markup_override) => onPatch({ markup_override })}
          />
        )}
      </td>
      <td className="w-10 px-0 py-0 text-right sm:w-8 sm:px-3 sm:py-1.5">
        <button
          onClick={onRemove}
          aria-label={`Remove ${assembly?.name ?? line.name ?? 'line item'}`}
          className="inline-flex h-10 w-9 items-center justify-center text-xl leading-none text-slate-300 hover:text-red-600 sm:h-auto sm:w-auto sm:text-sm"
        >
          <UiIcon name="close" />
        </button>
      </td>
    </tr>
  )
}

function ShopRateOverride({ rate, defaultRate, disabled, onSave }: {
  rate: number | null | undefined
  defaultRate: number
  disabled: boolean
  onSave: (rate: number | null) => void
}) {
  const [draft, setDraft] = useState(rate == null ? '' : String(rate))
  const value = draft === '' ? null : Number(draft)
  const problem = value !== null && !(value > 0 && value < 1_000_000) ? 'Enter a rate above zero, or leave this blank.' : null
  function save() {
    if (rate !== undefined && !disabled && !problem && value !== rate) onSave(value)
  }
  return (
    <div className="estimate-shop-rate-panel">
      <form className="flex flex-wrap items-end gap-3" onSubmit={event => {
        event.preventDefault()
        save()
      }}>
        <label className="text-sm">
          Shop labor charge ($/hr)
          <input type="number" min="0.01" max="999999.99" step="0.01" className="input mt-1 block w-40"
            value={draft} placeholder={defaultRate.toFixed(2)} disabled={disabled || rate === undefined}
            aria-describedby="shop-rate-help" aria-invalid={!!problem} onChange={event => setDraft(event.target.value)} onBlur={save} />
        </label>
        {rate != null && (
          <button type="button" className="index-secondary" disabled={disabled} onClick={() => { setDraft(''); onSave(null) }}>Use company rate</button>
        )}
        {problem && <p role="alert" className="detail-field-error basis-full text-sm">{problem}</p>}
        <p id="shop-rate-help" className="basis-full text-sm">
          {rate === undefined
            ? 'Saving this rate will be available after the database update.'
            : 'Company default: ' + fmtMoney(defaultRate) + '/hr. Leave blank to use it. The rate saves when you leave the box.'}
        </p>
      </form>
    </div>
  )
}
