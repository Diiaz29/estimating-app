import ProductionScopeNotice from '../components/ProductionScopeNotice'
import { useProductionScope } from '../lib/useProductionScope'
import { useEffect, useMemo, useState } from 'react'
import { useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type {
  Area, AreaFinishOverride, AreaMaterialOverride, Assembly, AssemblyMaterial, Bid, BidFinish, BidMaterialOverride, ChangeOrder, LineItem, Material, Setting,
} from '../lib/types'
import { buildContext, priceBid } from '../lib/pricing'
import { useProjectRevenue } from '../lib/useProjectRevenue'
import { revenueProfit } from '../lib/projectRevenue'
import { loadChangeOrderCosts } from '../lib/protectedCosts'
import { fmtMoney } from '../lib/format'
import { actualsLaborCosts } from '../lib/actuals'
import { watchLoggedHours } from '../lib/watchLoggedHours'
import { effectiveHours, loadLoggedHours, type LoggedHours } from '../lib/actualsHours'
import { costRateBreakdown, jobLaborCostRows } from '../lib/costAllocation'
import LoadError from '../components/LoadError'
import SaveFeedback from '../components/SaveFeedback'
import { requireLoaded, errorMessage } from '../lib/loadResults'
import { useSaveQueue } from '../lib/useSaveQueue'
import { writeActualsFields, type ActualsEdit } from '../lib/actualsWrite'
import ActualsPrintSheet from '../components/ActualsPrintSheet'
import { jobCostRows } from '../lib/moneyParts'
import type { BookCategory } from '../lib/bookCategories'
import JobCosts, { type JobReceipt } from '../components/JobCosts'
import JobMoney, { BookCosts, useJobBooks } from '../components/JobMoney'
import { contractBreakdown } from '../lib/contractBreakdown'

interface JobActuals {
  bid_id: string
  material_cost: number | null
  shop_hours: number | null
  install_hours: number | null
  delivery_cost: number | null
  travel_cost: number | null
  sub_cost: number | null
  other_cost: number | null
  notes: string | null
}

const EMPTY: Omit<JobActuals, 'bid_id'> = {
  material_cost: null, shop_hours: null, install_hours: null, delivery_cost: null,
  travel_cost: null, sub_cost: null, other_cost: null, notes: null,
}

export default function Actuals() {
  const { id } = useParams<{ id: string }>()
  const { isAdmin: isAdminRole, isOffice, session } = useAuth()
  // office handles the receipts and hour actuals, so they get this page too
  const isAdmin = isAdminRole || isOffice
  const [bid, setBid] = useState<Bid | null>(null)
  const [areas, setAreas] = useState<Area[]>([])
  const [lines, setLines] = useState<LineItem[]>([])
  const [areaOverrides, setAreaOverrides] = useState<AreaMaterialOverride[]>([])
  const [areaFinishOverrides, setAreaFinishOverrides] = useState<AreaFinishOverride[]>([])
  const [assemblies, setAssemblies] = useState<Assembly[]>([])
  const [bom, setBom] = useState<AssemblyMaterial[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [bidFinishes, setBidFinishes] = useState<BidFinish[]>([])
  const [overrides, setOverrides] = useState<BidMaterialOverride[]>([])
  const [settings, setSettings] = useState<Setting[]>([])
  const [changeOrders, setChangeOrders] = useState<ChangeOrder[]>([])
  const [actuals, setActuals] = useState<JobActuals | null>(null)
  const [logged, setLogged] = useState<LoggedHours | null>(null)
  const [timeError, setTimeError] = useState<string | null>(null)
  const [receipts, setReceipts] = useState<JobReceipt[]>([])
  const [categories, setCategories] = useState<BookCategory[]>([])
  const [error, setError] = useState<string | null>(null)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [receiptRefreshError, setReceiptRefreshError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [reload, setReload] = useState(0)
  const [showPrintPreview, setShowPrintPreview] = useState(false)
  const saves = useSaveQueue()

  async function loadReceipts() {
    const { data, error } = await supabase!
      .from('receipts')
      .select('*')
      .eq('bid_id', id!)
      .order('created_at', { ascending: false })
    if (error) { setReceiptRefreshError(error.message); return }
    setReceiptRefreshError(null)
    setReceipts((data ?? []) as JobReceipt[])
  }

  useEffect(() => {
    if (!isAdmin) return
    let cancelled = false
    setLoading(true)
    setLoadError(null)
    ;(async () => {
      try {
        const [bidRes, areaRes, asmRes, bomRes, matRes, bfRes, ovrRes, setRes, actRes, recRes, hours, coRes, catRes] =
          await Promise.all([
            supabase!.from('bids').select('*').eq('id', id!).single(),
            supabase!.from('areas').select('*').eq('bid_id', id!).order('sort_order'),
            supabase!.from('assemblies').select('*'),
            supabase!.from('assembly_materials').select('*'),
            supabase!.from('materials').select('*'),
            supabase!.from('bid_finishes').select('*, finish:finishes(*)').eq('bid_id', id!),
            supabase!.from('bid_material_overrides').select('*').eq('bid_id', id!),
            supabase!.from('settings').select('*'),
            supabase!.from('job_actuals').select('*').eq('bid_id', id!).maybeSingle(),
            supabase!.from('receipts').select('*').eq('bid_id', id!).order('created_at', { ascending: false }),
            loadLoggedHours(supabase!, id!),
            // only an admin sees what the customer pays
            isAdminRole ? supabase!.from('change_orders').select('*').eq('bid_id', id!).order('co_number') : Promise.resolve({ data: [], error: null }),
            supabase!.from('quickbooks_categories').select('*').order('sort_order'),
          ])
        requireLoaded({ Project: bidRes, Areas: areaRes, Assemblies: asmRes, Recipes: bomRes, Materials: matRes, Finishes: bfRes, Overrides: ovrRes, Settings: setRes, 'Actual hours': actRes, Receipts: recRes, 'Change orders': coRes, Categories: catRes })
        if (cancelled) return
        const loadedBid = await loadChangeOrderCosts(bidRes.data as Bid)
        if (cancelled) return
        setBid(loadedBid)
        const areaRows = (areaRes.data ?? []) as Area[]
        setAreas(areaRows)
        if (areaRows.length > 0) {
          const [lineRes, aoRes, afoRes] = await Promise.all([
            supabase!.from('line_items').select('*').in('area_id', areaRows.map((a) => a.id)),
            supabase!.from('area_material_overrides').select('*').in('area_id', areaRows.map((a) => a.id)),
            supabase!.from('area_finish_overrides').select('*, finish:finishes(*)').in('area_id', areaRows.map((a) => a.id)),
          ])
          requireLoaded({ 'Line items': lineRes, 'Area materials': aoRes, 'Area finishes': afoRes })
          if (cancelled) return
          setLines((lineRes.data ?? []) as LineItem[])
          setAreaOverrides((aoRes.data ?? []) as AreaMaterialOverride[])
          setAreaFinishOverrides((afoRes.data ?? []) as AreaFinishOverride[])
        } else { setLines([]); setAreaOverrides([]); setAreaFinishOverrides([]) }
        setAssemblies((asmRes.data ?? []) as Assembly[])
        setBom((bomRes.data ?? []) as AssemblyMaterial[])
        setMaterials((matRes.data ?? []) as Material[])
        setBidFinishes((bfRes.data ?? []) as BidFinish[])
        setOverrides((ovrRes.data ?? []) as BidMaterialOverride[])
        setSettings((setRes.data ?? []) as Setting[])
        setActuals((actRes.data as JobActuals) ?? { bid_id: id!, ...EMPTY })
        setChangeOrders(coRes.data as ChangeOrder[])
        setLogged(hours)
        setTimeError(null)
        setReceipts((recRes.data ?? []) as JobReceipt[])
        setCategories((catRes.data ?? []) as BookCategory[])
      } catch (error) { if (!cancelled) setLoadError(errorMessage(error)) }
      finally { if (!cancelled) setLoading(false) }
    })()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, isAdmin, isAdminRole, reload])

  useEffect(() => {
    if (!isAdmin || !id || loading || loadError || actuals?.bid_id !== id) return
    return watchLoggedHours(
      () => loadLoggedHours(supabase!, id),
      hours => {
        setLogged(hours)
        setTimeError(null)
      },
      err => setTimeError(errorMessage(err)),
    )
  }, [id, isAdmin, loading, loadError, actuals?.bid_id])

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
  const { scope, loading: scopeLoading, error: scopeError } = useProductionScope(bid, areas, isAdmin, reload)
  const pricing = useMemo(
    () => (bid && scope ? priceBid(bid, scope.areas, linesByArea, ctx) : null),
    [bid, scope, linesByArea, ctx],
  )

  const qb = useJobBooks(id, isAdminRole && bid?.status === 'won')
  const { revenue, loading: contractLoading } = useProjectRevenue(bid, pricing?.contractAmount ?? 0, isAdminRole, reload, true)

  if (!isAdmin) {
    return (
      <p className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
        Admins only — this page shows real profit.
      </p>
    )
  }
  if (receiptRefreshError) return <><SaveFeedback state={saves} retry={saves.queue.retry} explanation="" /><LoadError subject="updated receipts" error={receiptRefreshError} retry={() => void loadReceipts()} /></>
  if (loadError) return <LoadError subject="job costs" error={loadError} retry={() => setReload(n => n + 1)} />
  if (scopeError) return <LoadError subject="production scope" error={scopeError} retry={() => setReload(n => n+1)} />
  if (loading || scopeLoading || !scope || !bid || !pricing || !actuals || !logged) return <p role="status" className="text-sm text-slate-500">Loading job costs…</p>

  const s = ctx.settings
  const cb = pricing.costBreakdown
  const a = { ...actuals, ...effectiveHours(actuals, logged) }
  const labor = actualsLaborCosts(s, a.shop_hours, a.install_hours,
    pricing.installHours, cb.install, bid.adders.install, pricing.installLaborCost)
  const shopRate = labor.rate
  const estInstallLabor = labor.estimatedInstallLabor
  const estFuel = labor.estimatedFuel
  const estTravel = cb.travel + estFuel
  const contractAmount = contractLoading ? null : revenue?.amount ?? null

  async function save(fields: ActualsEdit) {
    if (!bid) return
    const bidId = bid.id
    setActuals(previous => previous ? { ...previous, ...fields } : previous)
    // A partial upsert preserves every untouched field, including on retry.
    saves.queue.enqueue('Actual costs', () => writeActualsFields(supabase!, bidId, session?.user.email ?? null, fields))
  }

  const missingAmounts = receipts.filter((r) => r.amount == null).length

  const actShopLabor = labor.shopLabor
  const actInstallLabor = labor.installLabor
  const rates = costRateBreakdown(s)
  const laborRows = jobLaborCostRows(s, cb.shopLabor, estInstallLabor,
    a.shop_hours == null ? null : actShopLabor, a.install_hours == null ? null : actInstallLabor)
  // Money comes ONLY from receipts and hours — nothing is typed twice
  const costRows = jobCostRows({ materials: cb.materials, delivery: cb.delivery, travel: estTravel, subs: cb.subs, other: cb.other }, receipts, laborRows)
  const actTotal = costRows.reduce((sum, row) => sum + (row.actual ?? 0), 0)
  const actualOf = (from: string) => costRows.find(row => row.from === from)?.actual ?? null
  const anyEntered = receipts.length > 0 || a.shop_hours != null || a.install_hours != null

  const estTotal = cb.materials + cb.shopLabor + labor.estimatedInstallCost + cb.delivery + cb.travel + cb.subs + cb.other
  const estimatedRevenue = revenueProfit(scope.issues.length ? null : contractAmount, estTotal)
  const actualRevenue = revenueProfit(contractAmount, actTotal)
  const contractRows = isAdminRole && revenue && !contractLoading
    ? contractBreakdown({ bid, scope, linesByArea, ctx, pricing, revenue, changeOrders }) : []
  const facts = [`${Math.round(pricing.lfTotal)} LF`, `${Number(bid.distance_miles ?? 0)} miles from the shop`, ...(bid.tax_exempt ? ['tax exempt'] : [])].join(' · ')

  return (
    <div className="zaid-page zaid-actuals max-w-3xl space-y-5 print:max-w-none print:space-y-0">
      <div className="space-y-5 print:hidden">
      {error && <div className="save-feedback save-failed" role="alert"><div><strong>The receipt action did not complete.</strong><p>Check the receipt and try again. Your edits are still here.</p><details><summary>Error details</summary>{error}</details></div><button className="index-secondary" onClick={() => setError(null)}>Dismiss</button></div>}
      <div className="flex flex-wrap items-center justify-end gap-3">
        <div className="mr-auto"><SaveFeedback state={saves} retry={saves.queue.retry} explanation="" /></div>
        <button type="button" className="index-secondary" aria-expanded={showPrintPreview} aria-controls="actuals-print-preview" onClick={() => setShowPrintPreview(value => !value)}>{showPrintPreview ? 'Back to costs' : 'Print preview'}</button>
        <button type="button" className="index-primary" disabled={!!timeError || saves.pending > 0 || !!saves.error || !!receiptRefreshError || (isAdminRole && contractLoading) || scope.issues.length > 0} onClick={() => { if (saves.queue.getSnapshot().pending === 0 && !saves.queue.getSnapshot().error) window.print() }}>Print or save PDF</button>
      </div>
      {(saves.pending > 0 || saves.error) && <p className="text-sm text-slate-500">Printing is available once your changes are saved.</p>}
      {timeError && <p role="alert">Showing the last available hours. Retrying automatically. {timeError}</p>}
      </div>

      <div className={showPrintPreview ? 'hidden' : 'space-y-5 print:hidden'}>

      {scope.issues.length > 0 && <ProductionScopeNotice scope={scope} bidId={bid.id} awarded={false} />}
      {/* the money story stays with real admins — office only works the cost side */}
      {isAdminRole && <JobMoney bidId={bid.id} contract={contractAmount} loading={contractLoading} qb={qb} rows={contractRows} facts={facts}
        note={bid.status === 'won' && !contractLoading && revenue && revenue.source !== 'accepted' ? revenue.note : undefined}
        estimated={{ cost: estTotal, ...estimatedRevenue }} soFar={anyEntered ? { cost: actTotal, ...actualRevenue } : null} />}

      <JobCosts bidId={bid.id} rows={costRows} receipts={receipts} categories={categories} estimated={estTotal} total={anyEntered ? actTotal : null}
        hours={{ shop: { estimated: cb.shopHours, manual: actuals.shop_hours, logged: logged.shop }, install: { estimated: pricing.installHours, manual: actuals.install_hours, logged: logged.field } }}
        hoursOff={!!timeError} onHours={(which, value) => void save(which === 'shop' ? { shop_hours: value } : { install_hours: value })}
        overheadNote={rates ? `Each recorded hour includes ${fmtMoney(rates.labor)} labor and ${fmtMoney(rates.overhead)} overhead.` : ''}
        laborNote={[!rates && `Each recorded hour uses ${fmtMoney(shopRate)} for labor and overhead. Set their split in Settings, Overhead.`,
          (logged.site_visit != null || logged.punch_list != null) && `Not counted here: ${logged.site_visit ?? 0} site visit hours and ${logged.punch_list ?? 0} punch list hours.`].filter(Boolean).join(' ') || null}
        userEmail={session?.user.email ?? null} onChange={() => void loadReceipts()} onError={setError}>
        <BookCosts qb={qb} receipts={receipts.reduce((sum, r) => sum + Number(r.amount ?? 0), 0)} />
        <details className="job-how"><summary>How these numbers are worked out</summary>
          <p className="job-quiet">Expenses come from receipts. Shop and install hours come from team time unless you enter a total yourself.{bid.status === 'won' && ' Estimated costs use the accepted rooms and approved change orders at today’s library prices.'}{isAdminRole && estimatedRevenue.profit != null && ` That left an estimated profit of ${fmtMoney(estimatedRevenue.profit)}.`}</p>
          {bid.status === 'won' && <ProductionScopeNotice scope={{ ...scope, issues: [] }} bidId={bid.id} awarded />}</details>
      </JobCosts>

      <section className="job-card"><label className="job-notes"><h2>Notes</h2>
        <textarea rows={3} aria-label="Notes about what happened on this job" defaultValue={a.notes ?? ''} onBlur={(e) => (e.target.value || null) !== a.notes && void save({ notes: e.target.value || null })}
          placeholder="Install ran long because…" className="input" /></label></section>
      </div>
      <div id="actuals-print-preview" className={showPrintPreview ? 'block' : 'hidden print:block'}>
        <ActualsPrintSheet jobNumber={bid.job_number ?? ''} jobName={bid.name}
          rows={[
            { label: 'Materials', estimated: cb.materials, actual: actualOf('materials') },
            ...laborRows,
            { label: 'Delivery', estimated: cb.delivery, actual: actualOf('delivery') },
            { label: 'Travel — fuel, per diem, hotel', estimated: estTravel, actual: actualOf('travel') },
            { label: 'Subcontractors', estimated: cb.subs, actual: actualOf('subs') },
            { label: 'Other — one-offs, punch, GC, insurance', estimated: cb.other, actual: actualOf('other') },
          ]}
          estimatedTotal={estTotal} actualTotal={anyEntered ? actTotal : null}
          shopHours={a.shop_hours} installHours={a.install_hours} laborRate={shopRate}
          estimatedShopHours={cb.shopHours} estimatedInstallHours={pricing.installHours}
          costSettings={s}
          contract={contractAmount} acceptedOriginal={revenue?.source === "accepted" ? revenue.original : null} approvedChanges={revenue?.source === "accepted" ? revenue.approvedChanges : null} showProfit={isAdminRole} contractNote={contractLoading ? "Loading contract revenue…" : revenue?.note && revenue.note + (bid.status === "won" ? " Estimated costs use accepted production scope at current library rates." : "")} liveContract={revenue?.source === "working"}
          scopeNote={bid.status === "won" ? `Production scope: ${scope.acceptedCount} accepted option room(s), ${scope.approvedCount} approved change order(s).` : undefined} scopeIssues={scope.issues} receiptCount={receipts.length} missingAmounts={missingAmounts} notes={a.notes} contractRows={contractRows} facts={facts} />
      </div>
    </div>
  )
}
