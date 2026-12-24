import Loading from '../components/Loading'
import UiIcon from '../components/UiIcon'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { savesSettled } from '../lib/autosave'
import { useAuth } from '../lib/auth'
import { usePhone } from '../lib/phone'
import type {
  Area, AreaFinishOverride, AreaMaterialOverride, Assembly, AssemblyMaterial, Bid, BidCustomer, BidFinish,
  BidMaterialOverride, ChangeOrder, LineItem, Material, Profile, Setting,
} from '../lib/types'
import { buildContext, priceChangeOrderDetails, changeOrderAddedCostsTotal, resolveMaterialId } from '../lib/pricing'
import { contractBeforeChange, cents, type BidAward } from '../lib/awardedContract'
import { loadBidAward } from '../lib/loadBidAward'
import { fmtMoney, partyLabels } from '../lib/format'
import { CHANGE_ORDER_STEPS, changeOrderStep, changeWording, contractBeforeLabel } from '../lib/changeOrderDocument'
import { finishLines, scopeWording } from '../lib/proposalDocument'
import { longDate } from '../lib/longDate'
import { checkedWrite } from '../lib/saveQueue'
import { Letterhead, Line, Section, SummaryRow } from '../components/CustomerPaper'
import ConfirmDialog from '../components/ConfirmDialog'
import VendorSignature from '../components/VendorSignature'
import { proposalFinishes } from '../lib/proposalFinishes'
import '../proposal.css'

/** Printable change order: original contract, the change, new contract, signatures.
 *  Draft COs price live; approved COs print their locked numbers. */
export default function ChangeOrderDoc() {
  const { id, coId } = useParams<{ id: string; coId: string }>()
  const { canEdit, session } = useAuth()
  // People sign as themselves only, so nobody else's signature is even loaded.
  const userId = session?.user.id
  const [signer, setSigner] = useState<Pick<Profile, 'signature_data' | 'signer_name' | 'signer_title'> | null>(null)
  const [signed, setSigned] = useState(false)
  useEffect(() => {
    setSigner(null)
    setSigned(false)
    if (!userId) return
    let current = true
    void supabase!.from('profiles').select('signature_data, signer_name, signer_title').eq('id', userId).maybeSingle()
      .then(({ data }) => { if (current) setSigner(data) })
    return () => { current = false }
  }, [userId])
  const phone = usePhone()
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
  const [saveError, setSaveError] = useState(false)
  const [savedCopy, setSavedCopy] = useState(false) // sent to print from this page
  const [confirmEmpty, setConfirmEmpty] = useState(false)

  useEffect(() => {
    setContractLoaded(false)
    ;(async () => {
      await savesSettled()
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
      // A failed read would price the change without it, so nothing prints unless everything loaded.
      const failed = [bidRes, coRes, areaRes, asmRes, bomRes, matRes, bfRes, ovrRes, setRes, gcRes, coTextRes, coList].find(r => r.error)
      if (failed?.error) throw new Error(failed.error.message)
      setAward(accepted)
      setChanges((coList.data ?? []) as ChangeOrder[])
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
        const lineFailed = [lineRes, aoRes, afoRes].find(r => r.error)
        if (lineFailed?.error) throw new Error(lineFailed.error.message)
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
      setContractLoaded(true)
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
    return () => { document.title = company.company_name || 'Estimating' }
  }, [bid, co, company.company_name])

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!bid || !co || !contractLoaded) return <Loading />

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

  const client = (gcs.find((g) => g.won_through) ?? gcs[0])?.customer
  const party = partyLabels(client?.type)
  const clientName = client?.company ?? `[${party.short.toUpperCase()} NAME]`
  const docDate = longDate(approved && co.approved_at ? new Date(co.approved_at) : new Date())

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
  const included = (key: string) => !!coCosts?.adders.some(a => a.key === key && a.enabled)
  const scope = coCosts && scopeAreas.some(a => a.includes) ? scopeWording(included('install'), included('delivery')) : null
  const priced = amount !== 0 || scopeAreas.length > 0
  const step = changeOrderStep({ approved, priced, saved: savedCopy })
  const estimatePath = `/bids/${bid.id}/estimate?co=${co.id}`
  const editing = canEdit && !approved && !phone
  const description = editing ? descDraft.trim() : co.description
  const reference = `${bid.job_number} CO ${co.co_number}`

  async function saveDescription(): Promise<boolean> {
    const next = descDraft.trim() || null
    if (!editing || next === (co!.description ?? null)) return true
    try {
      await checkedWrite(supabase!.from('change_orders').update({ description: next }).eq('id', co!.id).select('id').single())
      setCo((c) => (c ? { ...c, description: next } : c))
      setSaveError(false)
      return true
    } catch {
      setSaveError(true)
      return false
    }
  }

  async function print() {
    setConfirmEmpty(false)
    if (!(await saveDescription())) return // the paper and the record must say the same thing
    window.print()
    setSavedCopy(true)
  }

  const [status, help] = approved
    ? ['Approved and in the contract', 'The price is locked. Reopen it on the estimate if it has to change.']
    : step === 0 ? ['Nothing is priced yet', 'Add the work to this change order, then come back to save the PDF.']
      : [step === 1 ? 'Ready to send to the customer' : 'Waiting for the customer to sign', 'Approve the change once the customer has signed it. The price can still move until then, so save a new PDF if you edit the estimate.']

  return (
    <div className="zaid-page zaid-changeorderdoc proposal-page">
      {confirmEmpty && <ConfirmDialog title="Print an empty change order?" confirmLabel="Print anyway"
        message="No work or price has been added, so the customer would see a change of $0.00."
        onCancel={() => setConfirmEmpty(false)} onConfirm={() => void print()} />}

      <section className="proposal-bar print:hidden" aria-label="Change order steps">
        {canEdit && <ol className="proposal-steps">{CHANGE_ORDER_STEPS.map((name, i) => <li key={name} className={i < step ? 'is-done' : i === step ? 'is-current' : undefined} aria-current={i === step ? 'step' : undefined}>
          <span>{i < step ? <><UiIcon name="check" /><span className="sr-only">Done: </span></> : i + 1}</span>{name}
        </li>)}</ol>}
        <div className="bid-review-panel">
          <div className="review-panel-summary"><strong>{status}</strong>{canEdit && !phone && <p>{help}</p>}</div>
          <div className="review-panel-actions">
            <Link className={editing && step !== 1 ? 'index-primary' : 'index-secondary'} to={estimatePath}>
              {!editing ? 'View estimate' : step === 0 ? 'Add the work' : step === 2 ? 'Approve on the estimate' : 'Edit estimate'}
            </Link>
            {!phone && <button type="button" className={step === 1 || !editing ? 'index-primary' : 'index-secondary'} onClick={() => priced ? void print() : setConfirmEmpty(true)}>Save PDF or print</button>}
          </div>
        </div>
        {!phone && (editing || signer?.signature_data) && <div className="proposal-options">
          {editing && <label className="change-order-reason">Reason for the change
            <textarea rows={3} value={descDraft} onChange={(e) => setDescDraft(e.target.value)} onBlur={() => void saveDescription()} className="input"
              placeholder="Field condition, owner request, drawing revision" />
            <small>Prints under the title. Saves when you leave the box.</small>
          </label>}
          {signer?.signature_data && <label className="proposal-check">
            <input type="checkbox" checked={signed} onChange={e => setSigned(e.target.checked)} />
            <span>Add my signature<small>Signs this copy for {company.company_name || 'the company'}. Leave it off to sign by hand.</small></span>
          </label>}
        </div>}
        {saveError && <p className="proposal-note" role="alert">The reason could not be saved. It has to save before you can print. <button type="button" className="index-secondary" onClick={() => void saveDescription()}>Try again</button></p>}
        {!client && <p className="proposal-note" role="status">No contractor is on this job yet. <Link to={`/bids/${bid.id}`}>Add one on Details</Link> so the change order has a name on it.</p>}
        {gcs.length > 1 && !gcs.some(g => g.won_through) && <p className="proposal-note" role="status">This job has several contractors, and this copy is addressed to {clientName}. <Link to={`/bids/${bid.id}`}>Mark who you won it through</Link> if that is wrong.</p>}
      </section>

      <div className="light-doc proposal-doc mx-auto max-w-[7.7in] bg-white p-8 text-[13px] leading-normal text-slate-900 shadow-lg print:max-w-none print:p-0 print:shadow-none">
        <Letterhead title="Change Order" reference={reference} logoOk={logoOk} onLogoError={() => setLogoOk(false)}
          company={{ name: company.company_name ?? '', address: company.company_address ?? '', phone: company.company_phone ?? '', email: company.company_email ?? '', web: company.company_web ?? '' }} />

        <div className="mt-4 grid gap-6 sm:grid-cols-[minmax(0,1fr)_17.5rem] print:grid-cols-[minmax(0,1fr)_17.5rem]">
          <div className="min-w-0">
            <h2 className="text-[20px] font-bold leading-tight">{co.title}</h2>
            <div className="mt-0.5">{bid.name}</div>
            {bid.address && <div>{bid.address}</div>}
            <div className="mt-3 text-[12px] text-slate-600">Prepared for</div>
            <div className="font-semibold">{clientName}</div>
            {client?.phone && <div>{client.phone}</div>}
          </div>
          <div className="border border-slate-400 bg-slate-100 px-4 py-3">
            <div className="text-[12px] text-slate-600">{changeWording(amount)}</div>
            <div className="text-[26px] font-bold leading-tight tabular-nums">{fmtMoney(Math.abs(amount))}</div>
            <div className="text-[12px] text-slate-600">{bid.tax_exempt ? 'Tax exempt' : 'Not including tax'}</div>
            <div className="mt-2 border-t border-slate-300 pt-2">New contract amount <b className="tabular-nums">{fmtMoney(newContract)}</b></div>
          </div>
        </div>
        <p className="mt-3 text-[12px] text-slate-600">{approved ? 'Approved' : 'Presented'} {docDate}. Changes estimate {bid.job_number}.</p>

        {description && <Section title="Reason for the change"><p className="whitespace-pre-wrap">{description}</p></Section>}

        {/* All selected added costs are in the price but never itemized here. */}
        <table className="mt-3 w-full border-y border-slate-900">
          <tbody>
            <SummaryRow label={contractBeforeLabel(co, changes)} value={fmtMoney(prior)} />
            <SummaryRow strong label={<>Change order total, not including tax{scope && <span className="block text-[12px] font-normal">{scope.charAt(0).toUpperCase() + scope.slice(1)}</span>}
              {coAdj !== 0 && <span className="block text-[12px] font-normal">Includes {coAdj < 0 ? 'a discount' : 'a price adjustment'} of {fmtMoney(Math.abs(coAdj))}</span>}</>} value={fmtMoney(amount)} />
            <SummaryRow strong label="New contract amount" value={fmtMoney(newContract)} />
          </tbody>
        </table>
        <p className="mt-1 text-[12px] text-slate-600">
          {bid.tax_exempt
            ? 'Tax exempt, certificate on file.'
            : 'Amounts exclude sales tax; tax applies to the new contract amount.'}
        </p>

        {/* What is included, not how the price is allocated. */}
        <div className="mt-2">
          {scopeAreas.map(({ area, includes, finishes, hardware }, index) => {
            const units = Number(area.multiplier)
            return <section key={area.id} className="break-inside-avoid border-b border-slate-300 py-2">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4">
                <h3 className="text-[14px] font-semibold">{index + 1}. {area.name}{units > 1 && ` (${units} units)`}</h3>
                {area.sheet_ref && <span className="text-[12px] text-slate-600">Drawing {area.sheet_ref}</span>}
              </div>
              <Line label={units > 1 ? 'Includes, per unit' : 'Includes'} text={includes} />
              <Line label="Also includes" text={area.inclusions} />
              <Line label="Finishes" text={finishLines(finishes).join('; ')} />
              <Line label="Hardware" text={hardware.join('; ')} />
              <Line label="Not included" text={area.exclusions} />
            </section>
          })}
        </div>

        <div className="break-inside-avoid">
          <Section title="Acceptance">
            <p>By signing below, both parties agree to the change in scope and contract amount described in this Change Order. All other terms of the referenced agreement remain unchanged.</p>
            <div className="mt-2 grid grid-cols-2 gap-8">
              <VendorSignature
                companyName={company.company_name ?? ''}
                signatureSrc={signed ? signer?.signature_data : null}
                signerName={signed ? signer?.signer_name : null}
                signerTitle={signed ? signer?.signer_title : null}
                date={longDate(new Date())}
              />
              <div>
                <div className="font-semibold">{party.signer} — {clientName}</div>
                <div className="mt-8 border-t-2 border-slate-900 pt-0.5 text-[9px] uppercase tracking-wider text-slate-500">
                  Signature / Printed Name / Title / Date
                </div>
              </div>
            </div>
          </Section>
        </div>
      </div>
    </div>
  )
}
