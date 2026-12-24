import Loading from '../components/Loading'
import ProductionScopeNotice from '../components/ProductionScopeNotice'
import { useProductionScope } from '../lib/useProductionScope'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type {
  Area, AreaFinishOverride, AreaMaterialOverride, Assembly, AssemblyMaterial, Bid, BidFinish, BidMaterialOverride,
  ChangeOrder, LineItem, Material, Setting,
} from '../lib/types'
import { buildContext, priceBid, priceChangeOrder } from '../lib/pricing'
import { useProjectRevenue } from '../lib/useProjectRevenue'
import { revenueProfit } from '../lib/projectRevenue'
import { loadChangeOrderCosts } from '../lib/protectedCosts'
import { cents } from '../lib/awardedContract'
import { fmtMoney } from '../lib/format'
import { costRateBreakdown, jobLaborCostRows } from '../lib/costAllocation'

/** Printable internal budget sheet — the V9 BUDGET page, computed live.
 *  Price side, cost side, and the bottom line. Admin eyes only. */
export default function Budget() {
  const { id } = useParams<{ id: string }>()
  const { isAdmin } = useAuth()
  const [bid, setBid] = useState<Bid | null>(null)
  const [changeOrders, setChangeOrders] = useState<ChangeOrder[]>([])
  const [areas, setAreas] = useState<Area[]>([])
  const [lines, setLines] = useState<LineItem[]>([])
  const [assemblies, setAssemblies] = useState<Assembly[]>([])
  const [bom, setBom] = useState<AssemblyMaterial[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [bidFinishes, setBidFinishes] = useState<BidFinish[]>([])
  const [overrides, setOverrides] = useState<BidMaterialOverride[]>([])
  const [areaOverrides, setAreaOverrides] = useState<AreaMaterialOverride[]>([])
  const [areaFinishOverrides, setAreaFinishOverrides] = useState<AreaFinishOverride[]>([])
  const [settings, setSettings] = useState<Setting[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    if (!isAdmin) return
    let current = true
    setLoading(true)
    setError(null)
    ;(async () => {
      const [bidRes, areaRes, asmRes, bomRes, matRes, bfRes, ovrRes, setRes, coRes] = await Promise.all([
        supabase!.from('bids').select('*').eq('id', id!).single(),
        supabase!.from('areas').select('*').eq('bid_id', id!).order('sort_order'),
        supabase!.from('assemblies').select('*'),
        supabase!.from('assembly_materials').select('*'),
        supabase!.from('materials').select('*'),
        supabase!.from('bid_finishes').select('*, finish:finishes(*)').eq('bid_id', id!),
        supabase!.from('bid_material_overrides').select('*').eq('bid_id', id!),
        supabase!.from('settings').select('*'),
        supabase!.from('change_orders').select('*').eq('bid_id', id!),
      ])
      if (!current) return
      for (const result of [bidRes, areaRes, asmRes, bomRes, matRes, bfRes, ovrRes, setRes, coRes]) if (result.error) throw new Error(result.error.message)
      setChangeOrders((coRes.data ?? []) as ChangeOrder[])
      const loadedBid = await loadChangeOrderCosts(bidRes.data as Bid)
      if (!current) return
      setBid(loadedBid)
      const areaRows = (areaRes.data ?? []) as Area[]
      setAreas(areaRows)
      if (areaRows.length > 0) {
        const [lineRes, aoRes, afoRes] = await Promise.all([
          supabase!.from('line_items').select('*').in('area_id', areaRows.map((a) => a.id)).order('sort_order'),
          supabase!.from('area_material_overrides').select('*').in('area_id', areaRows.map((a) => a.id)),
          supabase!.from('area_finish_overrides').select('*, finish:finishes(*)').in('area_id', areaRows.map((a) => a.id)),
        ])
        if (!current) return
        for (const result of [lineRes, aoRes, afoRes]) if (result.error) throw new Error(result.error.message)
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
    })().catch(e => { if (current) setError(e instanceof Error ? e.message : String(e)) }).finally(() => { if (current) setLoading(false) })
    return () => { current = false }
  }, [id, isAdmin])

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
  const { scope, loading: scopeLoading, error: scopeError } = useProductionScope(bid, areas, isAdmin)
  const pricing = useMemo(
    () => (bid && scope ? priceBid(bid, scope.areas, linesByArea, ctx) : null),
    [bid, scope, linesByArea, ctx],
  )

  const { revenue, loading: contractLoading } = useProjectRevenue(bid, pricing?.contractAmount ?? 0, isAdmin)

  if (!isAdmin) {
    return (
      <p className="rounded-lg border-2 border-dashed border-slate-300 bg-white p-6 text-center text-sm text-slate-500">
        Admins only.
      </p>
    )
  }
  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (scopeError) return <p role="alert">Could not load production scope: {scopeError}. Refresh to retry.</p>
  if (loading || !bid || !pricing || !scope || scopeLoading || contractLoading || !revenue) return <Loading />

  const cb = pricing.costBreakdown
  const enabledAdders = pricing.adders.filter((a) => a.enabled)
  const today = new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
  const contractAmount = revenue.amount
  const tax = contractAmount == null ? null : cents(bid.tax_exempt ? 0 : contractAmount * (ctx.settings.tax_rate ?? 0))
  const totalWithTax = contractAmount == null || tax == null ? null : cents(contractAmount + tax)
  const { profit, margin } = revenueProfit(scope.issues.length ? null : contractAmount, pricing.trueCost)
  const rates = costRateBreakdown(ctx.settings)
  const installCost = pricing.installLaborCost
  const laborRows = jobLaborCostRows(ctx.settings, cb.shopLabor, installCost)

  return (
    <div className="zaid-page zaid-budget max-w-3xl space-y-4 pb-10 print:max-w-none print:pb-0">
      <div className="flex items-center gap-3 print:hidden">
        <h2 className="text-lg font-semibold tracking-tight">Budget sheet</h2>
        <span className="text-sm text-slate-500">internal — never leaves the shop</span>
        <button
          disabled={scope.issues.length > 0}
          onClick={() => window.print()}
          className="ml-auto rounded-md bg-slate-900 px-4 py-1.5 text-sm font-semibold text-white hover:bg-slate-700"
        >
          Print
        </button>
      </div>

      <div className="light-doc rounded-lg border-2 border-slate-900 bg-white p-6 print:rounded-none print:border-0 print:p-0">
        {/* Title block */}
        <header className="border-b-4 border-slate-900 pb-2">
          <div className="flex items-baseline gap-3">
            <span className="code-text text-sm text-slate-500">{bid.job_number}</span>
            <h2 className="text-xl font-bold tracking-tight">{bid.name}</h2>
            <span className="ml-auto font-mono text-[10px] uppercase tracking-widest text-slate-500">
              Budget · {today}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap gap-x-5 text-[11px] text-slate-500">
            <span>{Math.round(pricing.lfTotal)} LF</span>
            <span>{pricing.installHours.toFixed(1)} install hrs</span>
            <span>{cb.shopHours.toFixed(1)} shop hrs</span>
            <span>{Number(bid.distance_miles ?? 0)} mi</span>
            {bid.tax_exempt && <span>tax exempt</span>}
          </div>
        </header>
        <div className="mt-3"><ProductionScopeNotice scope={scope} bidId={bid.id} awarded={bid.status === "won"} /></div>

        <div className="mt-4 grid gap-6 sm:grid-cols-2 print:grid-cols-2">
          {/* Price side */}
          <section>
            <h3 className="mb-1.5 font-mono text-[11px] uppercase tracking-widest text-slate-500">
              {bid.status === "won" ? "Contract revenue" : "Price — what the customer pays"}
            </h3>
            <table className="w-full text-sm">
              <tbody>
                {bid.status === 'won' && revenue.source === 'accepted' ? <>
                  <Row label="Accepted original contract" value={revenue.original} />
                  {changeOrders.filter(co => co.status === 'approved').map(co => <Row key={co.id} label={`Approved CO #${co.co_number} — ${co.title}`} value={co.amount == null ? null : Number(co.amount)} />)}
                </> : <>
                {scope.included.map((a) => (
                  <Row
                    key={a.id}
                    label={`${a.name}${Number(a.multiplier) > 1 ? ` (×${Number(a.multiplier)})` : ''}`}
                    value={pricing.areaTotals.get(a.id)?.price ?? 0}
                  />
                ))}
                <Row label="Cabinet work" value={pricing.cabinetTotal} bold rule />
                {enabledAdders.map((a) => (
                  <Row key={a.key} label={a.label} value={a.price} />
                ))}
                {pricing.adjustment !== 0 && (
                  <Row
                    label={bid.adjustment_note ?? (pricing.adjustment < 0 ? 'Discount' : 'Price add')}
                    value={pricing.adjustment}
                  />
                )}
                </>}
                {bid.status === 'won' && revenue.source !== 'accepted' && <Row label="Working estimate (not accepted contract)" value={pricing.contractAmount} muted />}
                <Row label="Contract amount" value={contractAmount} bold rule />
                <Row label={bid.tax_exempt ? 'Tax (exempt)' : 'Tax'} value={tax} />
                <Row label="Total with tax" value={totalWithTax} bold />
                {(() => {
                  const optionsAllIn = scope.areas
                    .filter((a) => a.is_alternate && !a.change_order_id)
                    .reduce((s, a) => s + (pricing.alternateAllIn.get(a.id) ?? 0), 0)
                  const pendingCos = changeOrders
                    .filter(co => co.status === 'draft')
                    .reduce((sum, co) => sum + priceChangeOrder(bid, scope.areas, linesByArea, ctx, co.id) + Number(co.price_adjustment ?? 0), 0)
                  return (
                    <>
                      {optionsAllIn > 0 && <Row label={bid.status === 'won' ? "Unaccepted options (not in production)" : "Options, all-in (not in contract)"} value={optionsAllIn} muted />}
                      {pendingCos !== 0 && <Row label="Pending change orders (not in contract)" value={pendingCos} muted />}
                    </>
                  )
                })()}
              </tbody>
            </table>
            <p className="mt-2 text-xs text-slate-500">{revenue.note} {bid.status === 'won' && revenue.source !== 'accepted' && <Link className="underline print:hidden" to={`/bids/${bid.id}#awarded-contract`}>Review awarded contract</Link>}</p>
          </section>

          {/* Cost side */}
          <section>
            <h3 className="mb-1.5 font-mono text-[11px] uppercase tracking-widest text-slate-500">
              Cost — what it takes to build
            </h3>
            <table className="w-full text-sm">
              <tbody>
                <Row label="Materials at cost" value={cb.materials} />
                {laborRows.map(row => <Row key={row.label} label={row.label} value={row.estimated} />)}
                <Row label="Install fuel" value={cb.install - installCost} />
                <Row label="Delivery" value={cb.delivery} />
                <Row label="Travel (per diem + lodging)" value={cb.travel} />
                <Row label="Subcontractors" value={cb.subs} />
                <Row label="Other (one-offs, punch, GC, insurance)" value={cb.other} />
                <Row label="True cost" value={pricing.trueCost} bold rule />
              </tbody>
            </table>

            {/* Bottom line */}
            <div className="mt-4 overflow-hidden rounded-md border-2 border-slate-900 print:mt-6">
              <div className="flex items-baseline justify-between px-3 py-1.5 text-sm">
                <span>Contract</span>
                <span className="tabular-nums">{fmtMoney(contractAmount)}</span>
              </div>
              <div className="flex items-baseline justify-between px-3 py-1.5 text-sm">
                <span>− True cost</span>
                <span className="tabular-nums">{fmtMoney(pricing.trueCost)}</span>
              </div>
              <div className="flex items-center border-t-2 border-slate-900 bg-slate-100 px-3 py-2">
                <span className="font-semibold">Projected profit</span>
                <span className="ml-auto text-right">
                  <span className="block text-lg font-bold leading-tight tabular-nums">{fmtMoney(profit)}</span>
                  <span className="block text-xs font-semibold text-slate-500">
                    {margin != null ? `${(margin * 100).toFixed(1)}% margin` : '—'}
                  </span>
                </span>
              </div>
            </div>
            {bid.status === "won" && <p className="mt-2 text-xs text-slate-500">Profit uses contract revenue less estimated production costs for base rooms, accepted options, and approved change orders, at current library cost rates.</p>}
            <p className="mt-2 text-[10px] leading-snug text-slate-500">
              {rates ? `Labor ${fmtMoney(rates.labor)}/hr · Overhead ${fmtMoney(rates.overhead)}/hr. Both are included in total cost.` : 'Labor and overhead use the combined hourly cost rate. Set their split in Settings → Overhead.'}
            </p>
          </section>
        </div>
      </div>
    </div>
  )
}

function Row({
  label, value, bold, rule, muted,
}: {
  label: string
  value: number | null
  bold?: boolean
  rule?: boolean
  muted?: boolean
}) {
  return (
    <tr className={`${rule ? 'border-t-2 border-slate-900' : 'border-t border-slate-100'} ${muted ? 'text-slate-400' : ''}`}>
      <td className={`py-1 pr-2 ${bold ? 'font-semibold' : ''}`}>{label}</td>
      <td className={`py-1 text-right tabular-nums ${bold ? 'font-semibold' : ''}`}>{fmtMoney(value)}</td>
    </tr>
  )
}
