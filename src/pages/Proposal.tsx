import { cents } from '../lib/awardedContract'
import Loading from '../components/Loading'
import { MarkProposalSent } from '../components/FollowUps'
import { useProjectNavigation } from '../components/ProjectNavigation'
import { useProjectRevenue } from '../lib/useProjectRevenue'
import { canReviewEstimate } from '../lib/bidReview'
import { proposalFinishes } from '../lib/proposalFinishes'
import { useEffect, useMemo, useState } from 'react'
import { Link, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { savesSettled } from '../lib/autosave'
import { readRevisions } from '../lib/protectedCosts'
import type {
  Area, AreaFinishOverride, AreaMaterialOverride, Assembly, AssemblyMaterial, Bid, BidCustomer, BidFinish,
  BidMaterialOverride, Contact, LineItem, Material, Profile, Setting,
} from '../lib/types'
import { buildContext, priceBid, priceLine, resolveMaterialId } from '../lib/pricing'
import { fmtDueDate, fmtMoney } from '../lib/format'
import { PROPOSAL_STEPS, priceGoodUntil, proposalStep } from '../lib/proposalDocument'
import { wasSent } from '../lib/proposalFollowUps'
import { checkedWrite } from '../lib/saveQueue'
import { useAuth } from '../lib/auth'
import BidReviewPanel from '../components/BidReviewPanel'
import ConfirmDialog from '../components/ConfirmDialog'
import { setFullVersion, usePhone } from '../lib/phone'
import ProposalDocument, { type ProposalData } from '../components/ProposalDocument'
import UiIcon from '../components/UiIcon'
import { fetchReviewContext, useBidReview } from '../lib/useBidReview'
import '../proposal.css'

interface SnapshotRevision {
  created_by?: string | null
  id: string
  rev_number: number | null
  contract_amount: number
  tax: number
  created_at: string
  snapshot: {
    display?: {
      finishes_used_only?: boolean
      areas: {
        name: string
        sheet_ref: string | null
        multiplier: number
        is_alternate: boolean
        change_order?: boolean
        total: number
        option_all_in?: number | null
        lines: {
          label: string
          qty: number
          entry: string | null
          unit: string
          linePrice?: number
          detail?: { materials: { name: string; qty: number; unit: string | null; price: number }[]; laborHours: number; laborPrice: number } | null
        }[]
        hardware?: string[]
        /** per-room effective finish list (newer snapshots); older ones fall back to the job list */
        finishes?: { slot: string; name: string }[] | string[]
        inclusions?: string | null
        exclusions?: string | null
      }[]
      adders: { key?: string; label: string; price: number; enabled: boolean }[]
      finishes: { slot: string; name: string }[]
    }
    totals?: {
      cabinetTotal: number
      addersTotal: number
      contractAmount: number
      tax: number
      alternatesTotal: number
      alternatesAllInTotal?: number
    }
    bid?: Bid
  }
}

const INSTALLISH = new Set(['install', 'per_diem', 'lodging'])
const isInstallish = (a: { key?: string; label: string }) =>
  a.key ? INSTALLISH.has(a.key) : /^(Install|Per diem|Lodging)/.test(a.label)
const isDelivery = (a: { key?: string; label: string }) =>
  a.key ? a.key === 'delivery' : a.label.startsWith('Delivery')

type KeptSignature = Pick<Profile, 'signer_name' | 'signer_title'> & { revision_id: string; signature_data: string; signed_at: string }

export default function Proposal() {
  const { id } = useParams<{ id: string }>()
  const { setProjectStatus } = useProjectNavigation()
  const phone = usePhone()
  const [bid, setBid] = useState<Bid | null>(null)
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
  const [contacts, setContacts] = useState<Contact[]>([])
  const [revisions, setRevisions] = useState<SnapshotRevision[]>([])
  const [source, setSource] = useState<string | null>(null) // revision id or 'live'
  const [terms, setTerms] = useState<Record<string, string>>({})
  // People sign as themselves only, so nobody else's signature is even loaded.
  const { session, canManageBids, canEdit, isAdmin, seesMoney } = useAuth()
  const review = useBidReview(id, canEdit)
  const userId = session?.user.id
  const [ownSignature, setOwnSignature] = useState<Pick<Profile, 'signature_data' | 'signer_name' | 'signer_title'> | null>(null)
  const [signed, setSigned] = useState(false) // goes on only when the signed-in admin adds it
  const [revisionToApprove, setRevisionToApprove] = useState<SnapshotRevision | null>(null)
  const [reviewPrintError, setReviewPrintError] = useState<string | null>(null)
  const [keptSignatures, setKeptSignatures] = useState<KeptSignature[]>([])
  const [confirmDraft, setConfirmDraft] = useState(false)
  const [savedCopy, setSavedCopy] = useState<string | null>(null) // the version last sent to print here
  const [detailError, setDetailError] = useState(false)
  const [params, setParams] = useSearchParams()
  useEffect(() => { setSigned(false) }, [source])
  const [showDetail, setShowDetail] = useState(false) // bids.detail_breakdown
  useEffect(() => {
    let current = true
    setOwnSignature(null)
    setSigned(false)
    if (!userId) return
    void supabase!.from('profiles').select('signature_data, signer_name, signer_title').eq('id', userId).maybeSingle()
      .then(({ data }) => { if (current) setOwnSignature(data) })
    return () => { current = false }
  }, [userId])
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    ;(async () => {
      await savesSettled()
      const [bidRes, areaRes, asmRes, bomRes, matRes, bfRes, ovrRes, setRes, gcRes, revRes, termRes] =
        await Promise.all([
          supabase!.from('bids').select('*').eq('id', id!).single(),
          supabase!.from('areas').select('*').eq('bid_id', id!).order('sort_order'),
          supabase!.from('assemblies').select('*'),
          supabase!.from('assembly_materials').select('*'),
          supabase!.from('materials').select('*'),
          supabase!.from('bid_finishes').select('*, finish:finishes(*)').eq('bid_id', id!),
          supabase!.from('bid_material_overrides').select('*').eq('bid_id', id!),
          supabase!.from('settings').select('*'),
          supabase!.from('bid_customers').select('*, customer:customers(*)').eq('bid_id', id!),
          readRevisions(table => supabase!.from(table).select('id, rev_number, contract_amount, tax, created_at, created_by, snapshot').eq('bid_id', id!).order('rev_number', { ascending: false })),
          supabase!.from('text_settings').select('key, value'),
        ])
      if (bidRes.error) return setError(bidRes.error.message)
      setBid(bidRes.data as Bid)
      setShowDetail((bidRes.data as Bid).detail_breakdown)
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
      setTerms(Object.fromEntries(((termRes.data ?? []) as { key: string; value: string }[]).map((t) => [t.key, t.value])))
      const revRows = ((revRes.data ?? []) as SnapshotRevision[]).filter((r) => r.snapshot?.display)
      setRevisions(revRows)
      setSource(current => current ?? revRows.find(r => r.rev_number !== null)?.id ?? 'live')
      const gcRows = (gcRes.data ?? []) as BidCustomer[]
      setGcs(gcRows)
      if (gcRows.length) {
        const { data } = await supabase!
          .from('contacts').select('*').in('customer_id', gcRows.map(g => g.customer_id)).order('created_at')
        setContacts((data ?? []) as Contact[])
      }
    })()
  }, [id])

  // Signing an internal review creates a numbered client snapshot. Load that
  // exact frozen payload before displaying its signature or printing it.
  const reviewedRevisionId = review.context?.review?.revision_id
  const reviewVersion = review.context?.review?.version
  // Signatures of versions that went to the customer before the estimate changed.
  useEffect(() => {
    if (reviewVersion == null) { setKeptSignatures([]); return }
    let cancelled = false
    void supabase!.from('proposal_signatures').select('revision_id, signature_data, signer_name, signer_title, signed_at').eq('bid_id', id!)
      .then(({ data, error }) => {
        if (cancelled) return
        // Before the database update there are none to show.
        if (error && error.code !== 'PGRST205') setReviewPrintError('Could not check for the signature on an earlier version. Reload before printing.')
        setKeptSignatures((data ?? []) as KeptSignature[])
      })
    return () => { cancelled = true }
  }, [id, reviewVersion])
  useEffect(() => {
    if (!reviewedRevisionId) return
    let cancelled = false
    void readRevisions(table => supabase!.from(table)
      .select('id, rev_number, contract_amount, tax, created_at, created_by, snapshot')
      .eq('bid_id', id!).eq('id', reviewedRevisionId).single())
      .then(({ data, error }) => {
        if (cancelled) return
        if (error || !data) { setReviewPrintError('Could not load the reviewed proposal. Reload before printing.'); return }
        const row = data as SnapshotRevision
        setRevisions(previous => [row, ...previous.filter(r => r.id !== row.id)])
        setSource(row.id)
      })
    return () => { cancelled = true }
  }, [id, reviewedRevisionId])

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

  const data: ProposalData | null = useMemo(() => {
    if (!bid || !pricing) return null
    const rev = revisions.find((r) => r.id === source)
    if (rev?.snapshot.display && rev.snapshot.totals) {
      const d = rev.snapshot.display
      const t = rev.snapshot.totals
      const snapBid = rev.snapshot.bid
      // the hidden adjustment spreads across base-room prices so a client who
      // adds the breakdown up lands exactly on the contract amount
      const hidden = Number(snapBid?.hidden_adjustment ?? 0)
      const k = hidden !== 0 && t.cabinetTotal > 0 ? (t.cabinetTotal + hidden) / t.cabinetTotal : 1
      const install = d.adders.filter((a) => a.enabled && isInstallish(a)).reduce((s, a) => s + a.price, 0)
      const delivery = d.adders.filter((a) => a.enabled && isDelivery(a)).reduce((s, a) => s + a.price, 0)
      return {
        refLabel: rev.rev_number === null ? `${bid.job_number} — Internal review` : `${bid.job_number} R${rev.rev_number}`,
        sourceLabel: rev.rev_number === null ? 'Internal review copy. Signing it creates the customer version.' : `Locked ${fmtDueDate(rev.created_at)}`,
        isLocked: true,
        // the proposal is dated when the price was locked, not when it's printed
        presentedAt: new Date(rev.created_at),
        // draft change orders never print on the proposal — they get their own CO doc
        areas: d.areas.filter((a) => !(a.is_alternate && a.change_order)).map((a) => ({
          name: a.name,
          sheet_ref: a.sheet_ref,
          multiplier: a.multiplier,
          is_alternate: a.is_alternate,
          // option prices are all-in (older snapshots only stored the cabinet-work total)
          total: a.is_alternate ? a.option_all_in ?? a.total : a.total,
          includes: a.lines.map((l) => `${l.label} (${l.entry ?? `${Math.round(l.qty * 1000) / 1000} ${l.unit}`})`).join('; '),
          inclusions: a.inclusions ?? null,
          exclusions: a.exclusions ?? null,
          hardware: a.hardware ?? [],
          finishes: Array.isArray(a.finishes) && ((d.finishes_used_only && a.finishes.length === 0) || typeof a.finishes[0] === 'object')
            ? (a.finishes as { slot: string; name: string }[])
            : d.finishes,
          breakdown: a.lines.map((l) => {
            const s = a.is_alternate ? 1 : k
            return {
              label: l.label,
              qtyLabel: l.entry
                ? Number.isNaN(parseFloat(l.entry))
                  ? a.multiplier > 1 ? `${l.entry} × ${a.multiplier}` : l.entry
                  : `${Math.round(parseFloat(l.entry) * a.multiplier * 100) / 100} LF`
                : `${Math.round(l.qty * a.multiplier * 1000) / 1000} ${l.unit}`,
              price: (l.linePrice ?? 0) * s,
              materials: (l.detail?.materials ?? []).map((mrow) => ({ ...mrow, price: mrow.price * s })),
              laborHours: l.detail?.laborHours ?? 0,
              laborPrice: (l.detail?.laborPrice ?? 0) * s,
            }
          }),
        })),
        finishes: d.finishes,
        addersDetail: d.adders.map((ad) => ({ label: ad.label, price: ad.price, enabled: ad.enabled })),
        base: t.contractAmount - install - delivery,
        install,
        delivery,
        alternates: t.alternatesAllInTotal ?? t.alternatesTotal,
        adjustment: snapBid?.adjustment_visible === false ? 0 : Number(snapBid?.price_adjustment ?? 0),
        adjustmentNote: snapBid?.adjustment_note ?? null,
        contract: t.contractAmount,
        tax: Number(rev.tax),
        taxExempt: snapBid?.tax_exempt ?? bid.tax_exempt,
        inclusions: snapBid?.inclusions ?? bid.inclusions,
        exclusions: snapBid?.exclusions ?? bid.exclusions,
        drawingsDate: snapBid?.drawings_date ?? bid.drawings_date,
        installIncluded: d.adders.find(a => a.key === 'install')?.enabled ?? (snapBid?.adders ?? bid.adders).install,
        deliveryIncluded: d.adders.find(a => a.key === 'delivery')?.enabled ?? (snapBid?.adders ?? bid.adders).delivery,
      }
    }
    // live
    const adder = (key: string) => {
      const a = pricing.adders.find((x) => x.key === key)
      return a?.enabled ? cents(a.price) : 0
    }
    const install = adder('install') + adder('per_diem') + adder('lodging')
    const delivery = adder('delivery')
    // spread the hidden adjustment across base-room prices in the breakdown
    const hidden = Number(bid.hidden_adjustment ?? 0)
    const kLive = hidden !== 0 && pricing.cabinetTotal > 0 ? (pricing.cabinetTotal + hidden) / pricing.cabinetTotal : 1
    return {
      refLabel: bid.job_number,
      sourceLabel: 'These prices can still change.',
      isLocked: false,
      presentedAt: new Date(),
      // draft change orders never print on the proposal — they get their own CO doc
      areas: areas.filter((a) => !(a.is_alternate && a.change_order_id)).map((area) => {
        const areaLines = linesByArea.get(area.id) ?? []
        const hardware = [
          ...new Set(
            areaLines
              .flatMap((l) => (l.assembly_id ? ctx.bomByAssembly.get(l.assembly_id) ?? [] : []))
              .filter((r) => r.material_id)
              .map((r) => ctx.materials.get(resolveMaterialId(ctx, area.id, r.material_id!)))
              .filter((m) => m && (m.category === 'HARDWARE' || m.category === 'EQUIPMENT'))
              .map((m) => m!.name),
          ),
        ]
        // the job finish list with this room's picks swapped in for their slots
        const roomFinishes = proposalFinishes(
          linesByArea.get(area.id) ?? [], ctx.bomByAssembly, bidFinishes,
          areaFinishOverrides.filter(o => o.area_id === area.id), ctx.assemblies,
        )
        return {
          name: area.name,
          sheet_ref: area.sheet_ref,
          multiplier: Number(area.multiplier),
          is_alternate: area.is_alternate,
          // option rooms print their all-in price: cabinets + their share of added costs
          total: area.is_alternate
            ? pricing.alternateAllIn.get(area.id) ?? pricing.areaTotals.get(area.id)?.price ?? 0
            : pricing.areaTotals.get(area.id)?.price ?? 0,
          inclusions: area.inclusions,
          exclusions: area.exclusions,
          includes: areaLines
            .map((l) => {
              const asm = l.assembly_id ? ctx.assemblies.get(l.assembly_id) : undefined
              const qty = l.entry_mode === 'feet' ? `${l.entry_value} LF` : `${Number(l.quantity)} ${asm?.pricing_unit ?? 'EA'}`
              return `${asm?.name ?? l.name} (${qty})`
            })
            .join('; '),
          hardware,
          finishes: roomFinishes,
          breakdown: areaLines.map((l) => {
            const p = priceLine(l, area, ctx)
            const asm = l.assembly_id ? ctx.assemblies.get(l.assembly_id) : undefined
            // the price covers every unit of the room, so the qty does too
            const m = Number(area.multiplier)
            const qtyLabel = l.entry_mode === 'feet'
              ? `${Math.round(Number(l.entry_value) * m * 100) / 100} LF`
              : `${Number(l.quantity) * m} ${asm?.pricing_unit ?? 'EA'}`
            const mult = Number(area.multiplier) * Number(l.quantity)
            const computed = p.materialPrice + p.laborPrice
            const scale = l.rate_override != null && computed > 0 ? p.linePrice / computed : 1
            const markup = ctx.settings.material_markup ?? 1
            const rate = ctx.settings.price_shop_rate ?? 0
            const s = area.is_alternate ? 1 : kLive
            return {
              label: asm?.name ?? l.name ?? '',
              qtyLabel,
              price: p.linePrice * s,
              materials:
                l.kind === 'assembly'
                  ? p.bomDetail.map((r) => ({
                      name: r.source,
                      qty: Math.round(r.qty * (1 + r.wastePct) * mult * 100) / 100,
                      unit: r.unit,
                      price: r.rowCost * mult * markup * scale * s,
                    }))
                  : [],
              laborHours: l.kind === 'assembly' && rate > 0 ? Math.round((p.laborPrice / rate) * 10) / 10 : 0,
              laborPrice: l.kind === 'assembly' ? p.laborPrice * scale * s : 0,
            }
          }),
        }
      }),
      finishes: bidFinishes.map((bf) => ({
        slot: bf.slot,
        name: `${bf.finish?.name ?? ''}${bf.finish?.color_code ? ` ${bf.finish.color_code}` : ''}`,
      })),
      addersDetail: pricing.adders.map((a) => ({ label: a.label, price: a.price, enabled: a.enabled })),
      base: cents(pricing.contractAmount - install - delivery),
      install,
      delivery,
      alternates: areas
        .filter((a) => a.is_alternate && !a.change_order_id)
        .reduce((s, a) => s + (pricing.alternateAllIn.get(a.id) ?? 0), 0),
      adjustment: bid.adjustment_visible ? pricing.adjustment : 0,
      adjustmentNote: bid.adjustment_note,
      contract: pricing.contractAmount,
      tax: pricing.tax,
      taxExempt: bid.tax_exempt,
      inclusions: bid.inclusions,
      exclusions: bid.exclusions,
      drawingsDate: bid.drawings_date,
      installIncluded: pricing.adders.find(a => a.key === 'install')?.enabled ?? bid.adders.install,
      deliveryIncluded: pricing.adders.find(a => a.key === 'delivery')?.enabled ?? bid.adders.delivery,
    }
  }, [bid, pricing, revisions, source, areas, linesByArea, ctx, bidFinishes, areaFinishOverrides])

  const { revenue: currentRevenue, loading: currentRevenueLoading } = useProjectRevenue(bid, pricing?.contractAmount ?? 0, seesMoney)
  const lockedRev = revisions.find((r) => r.id === source)
  const reviewRecord = review.context?.review
  const requiresBidReview = !!bid && canReviewEstimate(bid) && (bid.status !== 'won' || !revisions.some(r => r.rev_number != null))
  const matchesReview = !!reviewRecord && reviewRecord.revision_id === source
  const reviewedSignature = matchesReview && reviewRecord.stage === 'signed' ? reviewRecord : null
  const keptSignature = reviewedSignature ? null : keptSignatures.find(kept => kept.revision_id === source) ?? null
  const signatureVisible = !!reviewedSignature || !!keptSignature || (!requiresBidReview && !reviewRecord && signed)
  const canSignReviewed = isAdmin && matchesReview && reviewRecord?.stage === 'approved' && !!review.context && !review.error
  const canSignLegacy = isAdmin && !requiresBidReview && !reviewRecord && !!review.context && !review.error
  const canApproveExisting = isAdmin && !!bid && canReviewEstimate(bid) && lockedRev?.rev_number != null
    && !(matchesReview && (reviewRecord?.stage === 'approved' || reviewRecord?.stage === 'signed'))
  // A signed proposal shows the signature stored when it was signed.
  const signer = reviewedSignature ?? keptSignature ?? ownSignature

  async function printProposal() {
    setConfirmDraft(false)
    setReviewPrintError(null)
    if (lockedRev?.rev_number === null) {
      setReviewPrintError('Sign the approved proposal to create its client version before printing.'); return
    }
    if (reviewRecord) {
      try {
        const latest = await fetchReviewContext(id!)
        if (latest.review?.version !== reviewRecord.version) throw new Error('The review status changed. Reload the proposal before printing.')
      } catch (e) { setReviewPrintError(e instanceof Error ? e.message : 'Could not verify the proposal review status.'); return }
    }
    window.print()
    setSavedCopy(source)
  }

  // Saving this on a bid in review counts as an estimate change and clears its
  // approval and signature, so there it only applies to the copy on screen.
  const keepsReview = !!reviewRecord && reviewRecord.stage !== 'changes_requested'
  async function changeDetail(on: boolean) {
    setShowDetail(on)
    setDetailError(false)
    if (keepsReview || (canEdit && !review.context)) return
    try { await checkedWrite(supabase!.from('bids').update({ detail_breakdown: on }).eq('id', id!).select('id').single()) }
    catch { setDetailError(true) }
  }

  // Company identity lives in Settings → Company (text_settings table)
  const COMPANY = {
    name: terms.company_name ?? '',
    address: terms.company_address ?? '',
    phone: terms.company_phone ?? '',
    email: terms.company_email ?? '',
    web: terms.company_web ?? '',
  }

  // Each contractor on the bid gets their own copy. Won work goes to the one it was won through.
  const chosen = gcs.find(g => g.customer_id === params.get('to')) ?? gcs.find(g => g.won_through) ?? gcs[0]
  const client = chosen?.customer
  const contact = contacts.find(c => c.customer_id === chosen?.customer_id)

  // Saved-PDF filename comes from the page title: "ESTIMATE 26-002 R1 - JOB NAME",
  // plus the contractor when there is more than one copy to tell apart.
  const fileName = bid && data && ['ESTIMATE ' + data.refLabel + (data.isLocked ? '' : ' DRAFT'), bid.name.toUpperCase(), ...(gcs.length > 1 && client ? [client.company.toUpperCase()] : [])].join(' - ')
  useEffect(() => {
    if (fileName) document.title = fileName
    return () => {
      document.title = COMPANY.name || 'Estimating'
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fileName])

  if (error)
    return <p className="rounded-lg border border-red-200 bg-red-50 p-4 text-sm text-red-700">{error}</p>
  if (!bid || !data) return <Loading />

  const internal = lockedRev?.rev_number === null
  const finished = !!lockedRev && !internal
  const bidding = ['received', 'working', 'sent'].includes(bid.status) && !bid.completed_at
  const inReview = canEdit && (requiresBidReview || !!reviewRecord)
  const stage = reviewRecord?.stage ?? null
  const sent = reviewedSignature && lockedRev?.rev_number != null
    ? wasSent(bid, { number: lockedRev.rev_number, signedAt: reviewedSignature.signed_at }) : bid.status === 'sent'
  const step = proposalStep({ stage, sent, saved: savedCopy === source })
  const showSteps = inReview && bidding && !!review.context
  // One main button at a time: saving leads only when it is the step, or there are no steps.
  const saveLeads = finished && (!inReview || (step === 2 && matchesReview) || (!reviewRecord && step === PROPOSAL_STEPS.length))

  const saveButton = !internal && <button type="button" className={saveLeads ? 'index-primary' : 'index-secondary'}
    onClick={() => finished ? void printProposal() : setConfirmDraft(true)}>{finished ? 'Save PDF or print' : 'Print a draft'}</button>
  // Signing, saving and sending happen on a computer. A phone can read and approve.
  const actions = phone ? <>
    {reviewRecord && !matchesReview && reviewRecord.revision_id && <button type="button" className="index-primary" onClick={() => setSource(reviewRecord.revision_id)}>Show the version in review</button>}
  </> : <>
    {reviewRecord && !matchesReview && reviewRecord.revision_id && <button type="button" className="index-primary" onClick={() => setSource(reviewRecord.revision_id)}>Show the version in review</button>}
    {canSignReviewed && ownSignature?.signature_data && <button type="button" className="index-primary" disabled={review.busy} onClick={() => void review.transition('sign').catch(() => {})}>Sign approved proposal</button>}
    {canSignLegacy && signer?.signature_data && <button type="button" className="index-secondary" onClick={() => setSigned(!signed)}>{signed ? 'Remove my signature' : 'Add my signature'}</button>}
    {!reviewRecord && inReview && review.context && step === 0 && <Link className={!bidding || (canApproveExisting && review.context.approve_existing_revision) ? 'index-secondary' : 'index-primary'} to={`/bids/${bid.id}/estimate`}>Open estimate to submit</Link>}
    {canApproveExisting && review.context?.approve_existing_revision && <button type="button" className={!reviewRecord && step === 0 ? 'index-primary' : 'index-secondary'} disabled={review.busy || !!review.error}
      onClick={() => setRevisionToApprove(lockedRev!)}>Approve R{lockedRev!.rev_number} for signature</button>}
    {saveButton}
    {canEdit && !review.busy && !review.error && reviewedSignature && lockedRev?.rev_number != null && bid.id === id && bidding &&
      <MarkProposalSent key={lockedRev.id} bid={bid} primary={step === 3} revision={{ id: lockedRev.id, number: lockedRev.rev_number, signedAt: reviewedSignature.signed_at }}
        defaultDays={Number(settings.find(s => s.key === 'followup_days')?.value ?? 7)}
        onSent={sentAt => {
          setBid(current => current?.id === bid.id ? { ...current, status: 'sent', sent_at: sentAt } : current)
          setProjectStatus(bid.id, 'sent')
        }} />}
  </>
  const [status, help] = !inReview ? [finished ? `R${lockedRev!.rev_number} is ready to save or print` : 'No locked version yet', finished ? 'Its prices are locked.' : 'These prices can still change.']
    : !review.context ? ['Checking the review status', '']
      : step === PROPOSAL_STEPS.length ? ['This proposal was sent', 'If the price changes, submit the estimate for review again.']
        : bid.status === 'won' ? ['This job has no approved proposal', 'If you need a signed copy, submit the estimate for review.']
        : ['Submit the estimate for review', 'An admin approves and signs it before it goes to the customer.']

  return (
    <div className="zaid-page zaid-proposal proposal-page">
      {revisionToApprove && <ConfirmDialog title={`Approve existing R${revisionToApprove.rev_number}?`}
        message={`Approve the saved R${revisionToApprove.rev_number} for ${fmtMoney(Number(revisionToApprove.contract_amount))}, exactly as displayed. This replaces the current review selection and clears its signature status. Signing is a separate step and will keep R${revisionToApprove.rev_number}; no new revision will be created.`}
        confirmLabel="Approve for signature" onCancel={() => setRevisionToApprove(null)}
        onConfirm={() => { const revisionId = revisionToApprove.id; setRevisionToApprove(null); void review.transition('approve_existing', revisionId).catch(() => {}) }} />}
      {confirmDraft && <ConfirmDialog title="Print a draft?" confirmLabel="Print draft"
        message="These prices are not locked and can still change, so don't send this copy to a customer. Every page is marked DRAFT."
        onCancel={() => setConfirmDraft(false)} onConfirm={() => void printProposal()} />}

      <section className="proposal-bar print:hidden" aria-label="Proposal steps">
        {showSteps && <ol className="proposal-steps">{PROPOSAL_STEPS.map((name, i) => <li key={name} className={i < step ? 'is-done' : i === step ? 'is-current' : undefined} aria-current={i === step ? 'step' : undefined}>
          <span>{i < step ? <><UiIcon name="check" /><span className="sr-only">Done: </span></> : i + 1}</span>{name}
        </li>)}</ol>}
        {inReview && reviewRecord
          ? <BidReviewPanel assignedEstimatorId={review.context?.assigned_estimator_id} estimators={review.context?.estimators} history={review.context?.history} bidId={bid.id} review={reviewRecord} admin={isAdmin} editor={false} busy={review.busy} blocked={!matchesReview} available={!!review.context} error={review.error}
            onAction={async (action, note, estimatorId) => { await review.transition(action, undefined, note, estimatorId) }} onRetry={() => void review.reload()}>{actions}</BidReviewPanel>
          : <div className="bid-review-panel">
            <div className="review-panel-summary"><strong>{status}</strong>{help && <p>{help}</p>}</div>
            <div className="review-panel-actions">{actions}</div>
            {review.error && <p role="alert">{review.error} <button type="button" className="index-secondary" onClick={() => void review.reload()}>Reload review status</button></p>}
          </div>}
        {phone && canEdit && <p className="proposal-note phone-view-only">Sign, save and send proposals on a computer, or <button type="button" onClick={() => setFullVersion(true)}>open the full version</button>.</p>}
        {(canSignReviewed || canSignLegacy) && !phone && !ownSignature?.signature_data && <p className="proposal-note">Add your signature on the <Link to="/team">Team page</Link> before signing this proposal.</p>}
        {reviewPrintError && <p className="proposal-note" role="alert">{reviewPrintError} <button type="button" className="index-secondary" onClick={() => window.location.reload()}>Reload proposal</button></p>}
        <div className="proposal-options">
          <label>Version
            <select value={source ?? 'live'} onChange={(e) => setSource(e.target.value)} className="input">
              {revisions.filter(r => r.rev_number !== null || r.id === reviewRecord?.revision_id).map((r) => (
                <option key={r.id} value={r.id}>{r.rev_number === null ? 'Internal review' : `R${r.rev_number}`}, {fmtMoney(Number(r.contract_amount))} (locked)</option>
              ))}
              <option value="live">Current estimate (not locked)</option>
            </select>
            <small>{data.sourceLabel}</small>
          </label>
          {gcs.length > 1 && <label>Addressed to
            <select value={chosen?.customer_id} className="input" onChange={e => setParams(p => { p.set('to', e.target.value); return p }, { replace: true })}>
              {gcs.map(g => <option key={g.customer_id} value={g.customer_id}>{g.customer?.company}</option>)}
            </select>
            {!phone && <small>Save one copy for each contractor.</small>}
          </label>}
          {canManageBids && !phone && <label className="proposal-check">
            <input type="checkbox" checked={showDetail} onChange={e => void changeDetail(e.target.checked)} />
            <span>Show the price breakdown<small>Lists each item's materials and labor at the charged price, plus added costs.{keepsReview && ' Applies to this copy only, so the review is not affected.'}</small></span>
          </label>}
        </div>
        {keptSignature && lockedRev && <p className="proposal-note" role="status">R{lockedRev.rev_number} was signed{keptSignature.signer_name && ` by ${keptSignature.signer_name}`} on {fmtDueDate(keptSignature.signed_at)}, so it still prints signed. The estimate changed since then, and those changes are not in this version.</p>}
        {detailError && <p className="proposal-note" role="alert">The breakdown setting shows here but could not be saved. Try again.</p>}
        {!client && <p className="proposal-note" role="status">No contractor is on this {bid.status === 'won' ? 'job' : 'bid'} yet. <Link to={`/bids/${bid.id}`}>Add one on Details</Link> so the proposal has a name on it.</p>}
        {bid.status === 'won' && seesMoney && <p className="proposal-note">Current job contract: <strong>{currentRevenueLoading ? 'Loading…' : fmtMoney(currentRevenue?.amount)}</strong>. {currentRevenueLoading ? '' : currentRevenue?.note} This page shows its own saved version. <Link to={`/bids/${bid.id}#awarded-contract`}>Awarded contract details</Link></p>}
      </section>

      <ProposalDocument data={data} company={COMPANY} projectName={bid.name} projectAddress={bid.address} client={client} contact={contact}
        termsSummary={terms.proposal_terms_summary} paymentTerms={terms.wa_payment_terms} conditions={terms.wa_conditions}
        goodUntil={priceGoodUntil([terms.proposal_terms_summary, terms.wa_conditions], data.presentedAt)}
        mark={internal ? 'INTERNAL REVIEW' : data.isLocked ? null : 'DRAFT'} showDetail={showDetail}
        signature={signatureVisible && signer ? { src: signer.signature_data, name: signer.signer_name, title: signer.signer_title, signedAt: (reviewedSignature ?? keptSignature)?.signed_at ?? null } : null} />
    </div>
  )
}
