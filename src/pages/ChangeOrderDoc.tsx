import Loading from '../components/Loading'
import UiIcon from '../components/UiIcon'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../lib/auth'
import type {
  Area, AreaFinishOverride, AreaMaterialOverride, Assembly, AssemblyMaterial, Bid, BidCustomer, BidFinish,
  BidMaterialOverride, ChangeOrder, LineItem, Material, Profile, Setting,
} from '../lib/types'
import { buildContext, priceChangeOrderDetails, changeOrderAddedCostsTotal, resolveMaterialId } from '../lib/pricing'
import { contractBeforeChange, cents, type BidAward } from '../lib/awardedContract'
import { loadBidAward } from '../lib/loadBidAward'
import { fmtMoney, partyLabels } from '../lib/format'
import { LOGO_URL } from '../lib/branding'
import VendorSignature from '../components/VendorSignature'
import { proposalFinishes } from '../lib/proposalFinishes'

/** Printable change order: original contract, the change, new contract, signatures.
 *  Draft COs price live; approved COs print their locked numbers. */
export default function ChangeOrderDoc() {
  const { id, coId } = useParams<{ id: string; coId: string }>()
  const { canEdit, session } = useAuth()
  const [signers, setSigners] = useState<Profile[]>([])
  const [signed, setSigned] = useState(false)
  useEffect(() => {
    supabase!.from('profiles').select('id, email, role, created_at, signature_data, signer_name, signer_title').then(({ data }) => setSigners((data ?? []) as Profile[]))
  }, [])
  const [bid, setBid] = useState<Bid | null>(null)
  const [award, setAward] = useState<BidAward | null>(null)
  const [changes, setChanges] = useState<ChangeOrder[]>([])
  const [contractLoaded, setContractLoaded] = useState(false)
  const [co, setCo] = useState<ChangeOrder | null>(null)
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
  const [gcs, setGcs] = useState<BidCustomer[]>([])
  const [company, setCompany] = useState<Record<string, string>>({})
  const [descDraft, setDescDraft] = useState('')
  const [logoOk, setLogoOk] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    setContractLoaded(false)
    ;(async () => {
      const [bidRes, coRes, areaRes, asmRes, bomRes, matRes, bfRes, ovrRes, setRes, gcRes, coTextRes] =
        await Promise.all([
          supabase!.from('bids').select('*').eq('id', id!).single(),
          supabase!.from('change_orders').select('*').eq('id', coId!).eq('bid_id', id!).single(),
          supabase!.from('areas').select('*').eq('bid_id', id!).order('sort_order'),
          supabase!.from('assemblies').select('*'),
          supabase!.from('assembly_materials').select('*'),
          supabase!.from('materials').select('*'),
          supabase!.from('bid_finishes').select('*, finish:finishes(*)').eq('bid_id', id!),
          supabase!.from('bid_material_overrides').select('*').eq('bid_id', id!),
          supabase!.from('settings').select('*'),
          supabase!.from('bid_customers').select('*, customer:customers(*)').eq('bid_id', id!),
          supabase!.from('text_settings').select('key, value').eq('group_name', 'Company'),
        ])
      const [accepted, coList] = await Promise.all([loadBidAward(id!), supabase!.from('change_orders').select('*').eq('bid_id', id!)])
      if (coList.error) throw new Error(coList.error.message)
      setAward(accepted)
      setChanges((coList.data ?? []) as ChangeOrder[])
      setContractLoaded(true)
      if (bidRes.error) return setError(bidRes.error.message)
      if (coRes.error) return setError(coRes.error.message)
      setBid(bidRes.data as Bid)
      const coRow = coRes.data as ChangeOrder
      setCo(coRow)
      setDescDraft(coRow.description ?? '')
      const areaRows = (areaRes.data ?? []) as Area[]
      setAreas(areaRows)
      if (areaRows.length > 0) {
        const [lineRes, aoRes, afoRes] = await Promise.all([
          supabase!.from('line_items').select('*').in('area_id', areaRows.map((a) => a.id)).order('sort_order'),
          supabase!.from('area_material_overrides').select('*').in('area_id', areaRows.map((a) => a.id)),
          supabase!.from('area_finish_overrides').select('*, finish:finishes(*)').in('area_id', areaRows.map((a) => a.id)),
        ])
        setLines((lineRes.data ?? []) as LineItem[])
        setAreaOverrides((aoRes.data ?? []) as AreaMaterialOverride[])
        setAreaFinishOverrides((afoRes.data ?? []) as AreaFinishOverride[])
      }
      setAssemblies((asmRes.data ?? []) as Assembly[])
      setBom((bomRes.data ?? []) as AssemblyMaterial[])
      setMaterials((matRes.data ?? []) as Material[])
      setBidFinishes((bfRes.data ?? []) as BidFinish[])
      setOverrides((ovrRes.data ?? []) as BidMaterialOverride[])
      setSettings((setRes.data ?? []) as Setting[])
      setGcs((gcRes.data ?? []) as BidCustomer[])
      setCompany(Object.fromEntries(((coTextRes.data ?? []) as { key: string; value: string }[]).map((t) => [t.key, t.value])))
    })().catch(e => setError(e instanceof Error ? e.message : String(e)))
  }, [id, coId])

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

  useEffect(() => {
    if (bid && co) document.title = `CHANGE ORDER ${co.co_number} ${bid.job_number} - ${bid.name.toUpperCase()}`
  }, [bid, co])

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!bid || !co || !contractLoaded) return <Loading />

  // the vendor signer is whoever created the CO (fall back to the signed-in user)
  const signer = co.created_by
    ? signers.find((p) => p.email === co.created_by)
    : signers.find((p) => p.id === session?.user.id)
  const coAreas = areas.filter((a) => a.change_order_id === co.id)
  const approved = co.status === 'approved'
  const coAdj = Number(co.price_adjustment ?? 0)
  const coCosts = approved
    ? bid.adders.change_orders?.[co.id]?.approved
    : priceChangeOrderDetails(bid, areas, linesByArea, ctx, co.id)
  // draft: live numbers; approved: the numbers locked at approval
  const amount = approved
    ? Number(co.amount ?? 0)
    : cents(coCosts!.itemSubtotal + changeOrderAddedCostsTotal(coCosts!) + coAdj)
  const prior = approved ? (co.prior_contract == null ? null : Number(co.prior_contract)) : contractBeforeChange(award, changes, co.id)
  if (prior == null) return <div className="rounded-lg border border-amber-400 bg-white p-5 space-y-3"><h1 className="text-lg font-semibold">Accepted contract required</h1><p>Record the accepted proposal and options in Job Details before printing a change order. The app will not use the live estimate as your original contract.</p><Link className="index-primary" to={`/bids/${bid.id}#awarded-contract`}>Go to awarded contract</Link><Link className="index-secondary ml-2" to={`/bids/${bid.id}/estimate?co=${co.id}`}>Back to change order</Link></div>
  const newContract = cents(prior + amount)

  const gc = (gcs.find((g) => g.won_through) ?? gcs[0])?.customer
  const party = partyLabels(gc?.type)
  const namePlaceholder = `[${party.short.toUpperCase()} NAME]`
  const docDate = approved && co.approved_at ? new Date(co.approved_at) : new Date()
  const dateLabel = docDate.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })

  const scopeAreas = coAreas.map(area => {
    const areaLines = linesByArea.get(area.id) ?? []
    return {
      area,
      includes: areaLines.map(line => {
        const asm = line.assembly_id ? ctx.assemblies.get(line.assembly_id) : undefined
        // Same per-room quantity convention as the normal estimate; the
        // heading indicates how many identical units the scope covers.
        const qty = line.entry_mode === 'feet'
          ? `${line.entry_value} LF`
          : `${Number(line.quantity)} ${asm?.pricing_unit ?? 'EA'}`
        return `${asm?.name ?? line.name ?? 'Item'} (${qty})`
      }).join('; '),
      finishes: proposalFinishes(areaLines, ctx.bomByAssembly, bidFinishes, areaFinishOverrides.filter(o => o.area_id === area.id), ctx.assemblies),
      hardware: [...new Set(areaLines
        .flatMap(l => l.assembly_id ? ctx.bomByAssembly.get(l.assembly_id) ?? [] : [])
        .filter(r => r.material_id)
        .map(r => ctx.materials.get(resolveMaterialId(ctx, area.id, r.material_id!)))
        .filter(m => m && (m.category === 'HARDWARE' || m.category === 'EQUIPMENT'))
        .map(m => m!.name))],
    }
  }).filter(({ area, includes }) => includes || area.inclusions || area.exclusions)

  // Match the estimate's included-scope wording without disclosing the
  // dollar allocation. Legacy approved COs have no saved selection.
  const installIncluded = coCosts?.adders.some(a => a.key === 'install' && a.enabled)
  const deliveryIncluded = coCosts?.adders.some(a => a.key === 'delivery' && a.enabled)
  const scopeWording = !coCosts || !scopeAreas.some(a => a.includes) ? null
    : installIncluded && deliveryIncluded ? 'millwork furnished, delivered & installed'
    : deliveryIncluded ? 'millwork furnished & delivered — installation by others'
    : installIncluded ? 'millwork furnished & installed — delivery by others'
    : 'millwork furnished only — customer pickup at our shop, installation by others'

  async function saveDescription() {
    const description = descDraft.trim() || null
    setCo((c) => (c ? { ...c, description } : c))
    await supabase!.from('change_orders').update({ description }).eq('id', co!.id)
  }

  return (
    <div className="zaid-page zaid-changeorderdoc max-w-3xl space-y-4 pb-10 print:max-w-none print:pb-0">
      <div className="flex flex-wrap items-center gap-3 print:hidden">
        <Link to={`/bids/${bid.id}/estimate?co=${co.id}`} className="text-sm text-slate-500 hover:text-slate-900">
          <UiIcon name="left" /> {approved ? 'View change order estimate' : 'Edit change order estimate'}
        </Link>
        {!approved && (
          <span className="rounded-full border border-amber-400 bg-amber-50 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-amber-800">
            Draft — numbers are live until approved
          </span>
        )}
        {signer?.signature_data && (
          signed ? (
            <span className="ml-auto flex items-center gap-2 text-sm">
              <span className="rounded-full border border-emerald-400 bg-emerald-50 px-3 py-1 font-mono text-[11px] uppercase tracking-wider text-emerald-800">Signed</span>
              <button onClick={() => setSigned(false)} className="text-xs text-slate-500 underline decoration-dotted hover:text-slate-900">remove</button>
            </span>
          ) : (
            <button
              onClick={() => setSigned(true)}
              title="Put your signature in the vendor box"
              className="ml-auto rounded-md bg-slate-900 px-4 py-1.5 text-sm font-semibold text-white hover:bg-slate-700"
            >
              Sign
            </button>
          )
        )}
        <button
          onClick={() => window.print()}
          className={`rounded-md bg-slate-900 px-4 py-1.5 text-sm font-semibold text-white hover:bg-slate-700 ${signer?.signature_data ? '' : 'ml-auto'}`}
        >
          Print / save PDF
        </button>
      </div>

      {canEdit && !approved && (
        <label className="block print:hidden">
          <span className="font-mono text-[11px] uppercase tracking-widest text-slate-500">
            Description — prints on the document
          </span>
          <textarea
            rows={2}
            value={descDraft}
            onChange={(e) => setDescDraft(e.target.value)}
            onBlur={() => void saveDescription()}
            placeholder="Why the change: field condition, owner request, drawing revision…"
            className="input"
          />
        </label>
      )}

      <div className="light-doc mx-auto max-w-[7.7in] bg-white p-8 text-[13px] leading-snug text-slate-900 shadow-lg print:max-w-none print:p-0 print:shadow-none">
        {/* Match the customer-facing millwork estimate letterhead. */}
        <header className="flex items-start justify-between gap-3 border-b-4 border-slate-900 pb-3">
          <div className="flex items-center gap-4">
            {logoOk && LOGO_URL ? (
              <img src={LOGO_URL} alt={company.company_name ?? ''} className="h-24 w-auto max-w-[20rem] object-contain" onError={() => setLogoOk(false)} />
            ) : (
              <div className="text-2xl font-bold tracking-tight">{company.company_name ?? ''}</div>
            )}
            <div className="text-[11px] leading-relaxed text-slate-500">
              {company.company_address}
              <br />
              {[company.company_phone, company.company_email].filter(Boolean).join(' · ')}
              <br />
              {company.company_web}
            </div>
          </div>
          <div className="shrink-0 text-right">
            <div className="font-mono text-[11px] uppercase tracking-widest text-slate-500">Millwork Estimate</div>
            <div className="font-mono text-sm font-semibold">Change order #{co.co_number}</div>
            <div className="font-mono text-[11px] text-slate-500">{bid.job_number}</div>
          </div>
        </header>

        <table className="mt-4 w-full border-2 border-slate-900 text-[12px]">
          <tbody>
            <tr className="divide-x-2 divide-slate-900 border-b-2 border-slate-900 bg-slate-100 font-mono text-[10px] uppercase tracking-wider">
              <td className="px-2 py-1">Client</td>
              <td className="px-2 py-1">Prepared by</td>
              <td className="px-2 py-1">Project</td>
              <td className="px-2 py-1">Reference</td>
            </tr>
            <tr className="divide-x-2 divide-slate-900 align-top">
              <td className="w-1/4 px-2 py-1.5">
                <div className="font-semibold">{gc?.company ?? namePlaceholder}</div>
                {gc?.phone && <div>{gc.phone}</div>}
              </td>
              <td className="w-1/4 px-2 py-1.5">
                <div className="font-semibold">{company.company_name ?? ''}</div>
                <div>{company.company_phone}</div>
                <div className="break-all">{company.company_email}</div>
              </td>
              <td className="w-1/4 px-2 py-1.5">
                <div className="font-semibold">{bid.name}</div>
                {bid.address && <div>{bid.address}</div>}
              </td>
              <td className="w-1/4 px-2 py-1.5">Est. # {bid.job_number}<br />Change order #{co.co_number}</td>
            </tr>
          </tbody>
        </table>

        <div className="mt-2 text-[12px]"><b>Presented on:</b> {dateLabel}</div>

        <SectionHead>Description of Change</SectionHead>
        <p className="font-semibold">{co.title}</p>
        {co.description && <p className="mt-0.5 whitespace-pre-wrap">{co.description}</p>}

        {/* Customer-facing total, like a regular estimate: all selected added
            costs are included in the price but never itemized here. */}
        <table className="mt-3 w-full border-2 border-slate-900 text-[12px]">
          <tbody>
            <tr className="border-b border-slate-300">
              <td className="px-2 py-1">{changes.some(c => c.id !== co.id && c.status === 'approved' && (!approved || (c.approved_at ?? '') < (co.approved_at ?? ''))) ? 'Contract Amount Before This Change Order' : 'Original Contract Amount'}</td>
              <td className="px-2 py-1 text-right tabular-nums">{fmtMoney(prior)}</td>
            </tr>
            {coAdj !== 0 && (
              <tr className="border-b border-slate-300">
                <td className="px-2 py-1">{coAdj < 0 ? 'Discount' : 'Price adjustment'} (included in change order total)</td>
                <td className="px-2 py-1 text-right tabular-nums">{fmtMoney(coAdj)}</td>
              </tr>
            )}
            <tr className="border-b border-slate-300 bg-slate-100 font-semibold">
              <td className="px-2 py-1.5">
                CHANGE ORDER TOTAL ({amount < 0 ? 'DEDUCT' : 'ADD'}) — {scopeWording && <>{scopeWording} — </>}NOT INCLUDING TAXES
              </td>
              <td className="px-2 py-1.5 text-right tabular-nums">{fmtMoney(amount)}</td>
            </tr>
            <tr className="border-t-2 border-slate-900 bg-slate-100 font-semibold">
              <td className="px-2 py-1.5">NEW CONTRACT AMOUNT</td>
              <td className="px-2 py-1.5 text-right tabular-nums">{fmtMoney(newContract)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-0.5 text-[10px] text-slate-600">
          {bid.tax_exempt
            ? 'Tax exempt — certificate on file.'
            : 'Amounts exclude sales tax; tax applies to the new contract amount.'}{' '}
          All other terms of the referenced agreement remain unchanged.
        </p>

        {/* Estimate-style scope blocks: what is included, not how the price
            is allocated to assemblies, labor or other charges. */}
        <div className="mt-4 space-y-3">
          {scopeAreas.map(({ area, includes, finishes, hardware }, index) => (
            <div key={area.id} className="break-inside-avoid border-2 border-slate-900">
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-400 bg-slate-100 px-2 py-1 text-[12px] font-semibold">
                Item {index + 1} | {area.name} | {Number(area.multiplier)} Unit{Number(area.multiplier) !== 1 ? 's' : ''}
                <span className="ml-auto font-normal">Drawing Ref: <b>{area.sheet_ref ?? '—'}</b></span>
              </div>
              <div className="space-y-0.5 px-2 py-1.5 text-[12px]">
                {includes && <div><b>Includes{Number(area.multiplier) > 1 ? ' (per unit)' : ''}:</b> {includes}</div>}
                {area.inclusions && <div><b>Also includes:</b> <span className="whitespace-pre-wrap">{area.inclusions}</span></div>}
                {finishes.length > 0 && <div><b>Finishes:</b> {finishes.map(f => `${f.slot}: ${f.name}`).join('; ')}</div>}
                {hardware.length > 0 && <div><b>Hardware:</b> {hardware.join('; ')}</div>}
                {area.exclusions && <div><b>Exclusions:</b> <span className="whitespace-pre-wrap">{area.exclusions}</span></div>}
              </div>
            </div>
          ))}
        </div>

        <SectionHead>Acceptance</SectionHead>
        <p>
          By signing below, both parties agree to the change in scope and contract amount described
          in this Change Order.
        </p>
        <div className="mt-4 grid grid-cols-2 gap-8 break-inside-avoid">
          <VendorSignature
            companyName={company.company_name ?? ''}
            signatureSrc={signed ? signer?.signature_data : null}
            signerName={signed ? signer?.signer_name : null}
            signerTitle={signed ? signer?.signer_title : null}
            date={new Date().toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })}
          />
          <div>
            <div className="font-semibold">{party.signer} — {gc?.company ?? namePlaceholder}</div>
            <div className="mt-8 border-t-2 border-slate-900 pt-0.5 text-[9px] uppercase tracking-wider text-slate-500">
              Signature / Printed Name / Title / Date
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function SectionHead({ children }: { children: React.ReactNode }) {
  return (
    <h2 className="mb-1 mt-4 border-b-2 border-slate-900 pb-0.5 font-mono text-[10px] uppercase tracking-widest text-slate-600">
      {children}
    </h2>
  )
}
