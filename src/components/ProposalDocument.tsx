import { useState, type ReactNode } from 'react'
import { LOGO_URL } from '../lib/branding'
import { fmtMoney, partyLabels } from '../lib/format'
import { agreementScope, finishLines, scopeWording } from '../lib/proposalDocument'
import type { Contact, Customer } from '../lib/types'
import VendorSignature from './VendorSignature'

/** Everything the printed document needs, from either live pricing or a locked snapshot. */
export interface ProposalData {
  refLabel: string
  sourceLabel: string
  isLocked: boolean
  presentedAt: Date
  areas: {
    name: string
    sheet_ref: string | null
    multiplier: number
    is_alternate: boolean
    total: number
    includes: string
    inclusions: string | null
    exclusions: string | null
    hardware: string[]
    finishes: { slot: string; name: string }[]
    breakdown: {
      label: string
      qtyLabel: string
      price: number
      materials: { name: string; qty: number; unit: string | null; price: number }[]
      laborHours: number
      laborPrice: number
    }[]
  }[]
  finishes: { slot: string; name: string }[]
  addersDetail: { label: string; price: number; enabled: boolean }[]
  base: number
  install: number
  delivery: number
  alternates: number
  adjustment: number
  adjustmentNote: string | null
  contract: number
  tax: number
  taxExempt: boolean
  inclusions: string | null
  exclusions: string | null
  drawingsDate: string | null
  installIncluded: boolean
  deliveryIncluded: boolean
}

const longDate = (date: Date) => date.toLocaleDateString(undefined, { month: 'long', day: 'numeric', year: 'numeric' })
const textLines = (text?: string) => (text ?? '').split('\n').map(line => line.trim()).filter(Boolean)
const sentenceCase = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/** The paper a customer gets: the estimate, then the agreement they sign. */
export default function ProposalDocument({ data, company, projectName, projectAddress, client, contact, termsSummary, paymentTerms, conditions, goodUntil, mark, showDetail, signature }: {
  data: ProposalData
  company: { name: string; address: string; phone: string; email: string; web: string }
  projectName: string
  projectAddress: string | null
  client?: Customer
  contact?: Contact
  termsSummary?: string
  paymentTerms?: string
  conditions?: string
  goodUntil: Date | null
  /** printed across every page of a copy that must not go to a customer */
  mark: 'DRAFT' | 'INTERNAL REVIEW' | null
  showDetail: boolean
  signature: { src?: string | null; name?: string | null; title?: string | null; signedAt: string | null } | null
}) {
  const [logoOk, setLogoOk] = useState(true) // logo carries the name, so text name hides when it loads
  const hasLogo = logoOk && !!LOGO_URL
  const party = partyLabels(client?.type)
  const clientName = client?.company ?? `[${party.short.toUpperCase()} NAME]`
  const presentedOn = longDate(data.presentedAt)
  const total = data.contract + (data.taxExempt ? 0 : data.tax)
  const added = data.addersDetail.filter(a => a.enabled)
  const notAdded = data.addersDetail.filter(a => !a.enabled)
  const options = data.areas.filter(a => a.is_alternate)
  const taxRate = data.taxExempt || data.contract <= 0 ? 0 : data.tax / data.contract
  const withTax = (amount: number) => amount * (1 + taxRate)
  const logo = (className: string) => <img src={LOGO_URL!} alt={company.name} className={`${className} w-auto max-w-[20rem] object-contain`} onError={() => setLogoOk(false)} />
  const warning = mark && <p className="mb-4 border-2 border-[#b45309] px-3 py-2 text-[13px] font-semibold text-[#92400e]">
    {mark === 'DRAFT' ? 'DRAFT. Prices are not locked and can still change.' : 'INTERNAL REVIEW. Not for customers.'}</p>

  return (
    <div className="light-doc proposal-doc mx-auto max-w-[7.7in] bg-white p-8 text-[13px] leading-normal text-slate-900 shadow-lg print:max-w-none print:p-0 print:shadow-none">
      {mark && <div className={`proposal-watermark ${mark === 'DRAFT' ? '' : 'is-long'}`} aria-hidden="true">{mark}</div>}
      {warning}
      <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b-2 border-slate-900 pb-4">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          {hasLogo ? logo('h-20') : <div className="text-2xl font-bold tracking-tight">{company.name}</div>}
          <div className="text-[12px] text-slate-600">
            {company.address && <div>{company.address}</div>}
            <div>{[company.phone, company.email].filter(Boolean).join(' · ')}</div>
            {company.web && <div>{company.web}</div>}
          </div>
        </div>
        <div className="sm:text-right print:text-right">
          <div className="text-[13px] text-slate-600">Millwork Estimate</div>
          <div className="text-[16px] font-semibold tabular-nums">{data.refLabel}</div>
        </div>
      </header>

      <div className="mt-4 grid gap-6 sm:grid-cols-[minmax(0,1fr)_17.5rem] print:grid-cols-[minmax(0,1fr)_17.5rem]">
        <div className="min-w-0">
          <h2 className="text-[20px] font-bold leading-tight">{projectName}</h2>
          {projectAddress && <div className="mt-0.5">{projectAddress}</div>}
          <div className="mt-3 text-[12px] text-slate-600">Prepared for</div>
          <div className="font-semibold">{clientName}</div>
          {contact && <div>{contact.name}</div>}
          {contact?.email && <div className="break-words">{contact.email}</div>}
          {(contact?.phone || client?.phone) && <div>{contact?.phone ?? client?.phone}</div>}
        </div>
        <div className="border border-slate-400 bg-slate-100 px-4 py-3">
          <div className="text-[12px] text-slate-600">Estimated total</div>
          <div className="text-[26px] font-bold leading-tight tabular-nums">{fmtMoney(data.contract)}</div>
          <div className="text-[12px] text-slate-600">{data.taxExempt ? 'Tax exempt' : 'Not including tax'}</div>
          {goodUntil && <div className="mt-2 border-t border-slate-300 pt-2">Price good until <b>{longDate(goodUntil)}</b></div>}
        </div>
      </div>

      <p className="mt-3 text-[12px] text-slate-600">
        Presented {presentedOn}
        {data.drawingsDate && <>. Based on the architect's drawing set dated {longDate(new Date(data.drawingsDate + 'T12:00'))}</>}.
      </p>

      <table className="mt-2 w-full border-y border-slate-900">
        <tbody>
          {data.alternates > 0 && <SummaryRow label="Options (priced separately below)" value={fmtMoney(data.alternates)} />}
          {data.adjustment !== 0 && <SummaryRow label={data.adjustmentNote ?? (data.adjustment < 0 ? 'Discount' : 'Adjustment')} value={fmtMoney(data.adjustment)} />}
          <SummaryRow strong label={<>Estimated total, not including tax<span className="block text-[12px] font-normal">{sentenceCase(scopeWording(data.installIncluded, data.deliveryIncluded))}</span></>} value={fmtMoney(data.contract)} />
          <SummaryRow label={data.taxExempt ? 'Tax exempt, certificate on file' : 'Sales tax, collected unless you provide a Texas resale or tax-exempt certificate'} value={data.taxExempt ? '—' : fmtMoney(data.tax)} />
          <SummaryRow strong label="Total including tax" value={fmtMoney(total)} />
        </tbody>
      </table>

      {showDetail && added.length > 0 && (
        <div className="mt-4 text-[12px]">
          <h3 className="font-semibold">Added costs, included in the total above</h3>
          {added.map(a => <DetailRow key={a.label} label={a.label} value={fmtMoney(a.price)} />)}
          {notAdded.length > 0 && <div className="border-t border-slate-300 py-0.5 text-slate-600">Not included: {notAdded.map(a => a.label).join('; ')}</div>}
        </div>
      )}

      <div className="mt-2">
        {data.areas.map((area, i) => (
          <section key={i} className={`border-b border-slate-300 py-2 ${showDetail ? '' : 'break-inside-avoid'}`}>
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 break-after-avoid">
              <h3 className="text-[14px] font-semibold">
                {i + 1}. {area.name}{area.multiplier > 1 && ` (${area.multiplier} units)`}
                {area.is_alternate && <span className="text-violet-700"> Option</span>}
              </h3>
              {area.sheet_ref && <span className="text-[12px] text-slate-600">Drawing {area.sheet_ref}</span>}
            </div>
            <Line label="Includes" text={area.includes} />
            {showDetail && area.breakdown.length > 0 && (
              <div className="my-1.5 break-before-avoid text-[12px]">
                {area.breakdown.map((l, j) => (
                  <div key={j} className="break-inside-avoid">
                    <DetailRow strong label={`${l.label}, ${l.qtyLabel}`} value={fmtMoney(l.price)} />
                    {[...l.materials].sort((x, y) => x.name.localeCompare(y.name)).map((m, k) =>
                      <DetailRow key={k} indent label={`${m.name}, ${m.qty}${m.unit ? ` ${m.unit}` : ''}`} value={fmtMoney(m.price)} />)}
                    {l.laborPrice > 0 && <DetailRow indent label={`Shop labor and fabrication, ${l.laborHours} hrs`} value={fmtMoney(l.laborPrice)} />}
                  </div>
                ))}
              </div>
            )}
            <Line label="Also includes" text={area.inclusions} />
            <Line label="Finishes" text={finishLines(area.finishes).join('; ')} />
            <Line label="Hardware" text={area.hardware.join('; ')} />
            <Line label="Not included" text={area.exclusions} />
            {area.is_alternate && <Line label="Option price (all costs included)" text={fmtMoney(area.total)} />}
          </section>
        ))}
      </div>

      {(data.inclusions || data.exclusions) && <div className={data.inclusions && data.exclusions ? 'grid gap-x-8 sm:grid-cols-2 print:grid-cols-2' : ''}>
        {data.inclusions && <Block title="Included for the whole job"><p className="whitespace-pre-wrap">{data.inclusions}</p></Block>}
        {data.exclusions && <Block title="Not included"><p className="whitespace-pre-wrap">{data.exclusions}</p></Block>}
      </div>}
      {textLines(termsSummary).length > 0 && <Block title="Terms">
        <ul className="list-disc pl-5">{textLines(termsSummary).map((t, i) => <li key={i}>{t}</li>)}</ul>
        <p className="mt-1 text-[12px] text-slate-600">The full terms are in the Work Authorization Agreement that follows.</p>
      </Block>}

      {/* ---------- Work Authorization ---------- */}
      <div className="mt-10 break-before-page text-[12px] leading-snug print:text-[11.5px] print:mt-0">
        {/* on paper the watermark already marks this page */}
        <div className="print:hidden">{warning}</div>
        <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b-2 border-slate-900 pb-2">
          {hasLogo && logo('h-14')}
          <div>
            <h2 className="text-[18px] font-bold leading-tight">Work Authorization Agreement</h2>
            <div className="mt-0.5 text-slate-600">{[hasLogo ? '' : company.name, company.address, company.phone, company.email].filter(Boolean).join(' · ')}</div>
          </div>
        </header>

        <dl className="mt-2 grid gap-x-8 sm:grid-cols-2 print:grid-cols-2">
          <WaRow k="Date" v={presentedOn} />
          <WaRow k="Agreement no." v={data.refLabel} />
          <WaRow k="Issued to" v={clientName} />
          <WaRow k={`${party.short} address`} v={client?.address} />
          <WaRow wide k={`${party.short} contact`} v={contact && [contact.name, contact.email, contact.phone].filter(Boolean).join(' / ')} />
          <WaRow k="Project" v={projectName} />
          <WaRow k="Project address" v={projectAddress} />
          <WaRow wide k="Estimate ref" v={`${company.name} Est. # ${data.refLabel}, ${presentedOn}`} />
        </dl>

        <Section title="Scope of work">
          <p>{agreementScope(company.name, data.installIncluded, data.deliveryIncluded)}</p>
          {data.inclusions && <p className="mt-1"><b>Also included:</b> <span className="whitespace-pre-wrap">{data.inclusions}</span></p>}
          {data.exclusions && <p className="mt-1"><b>Exclusions:</b> <span className="whitespace-pre-wrap">{data.exclusions}</span></p>}
        </Section>

        <Section title="Contract amount">
          <table className="w-full border-y border-slate-900">
            <tbody>
              <SummaryRow strong label={`Contract Amount (Lump Sum${options.length > 0 ? ', base bid' : ''})`} value={fmtMoney(data.contract)} />
              <SummaryRow label="Tax" value={data.taxExempt ? 'exempt' : fmtMoney(data.tax)} />
              <SummaryRow strong label={`Total including tax${options.length > 0 ? ', base bid' : ''}`} value={fmtMoney(total)} />
              {options.map((o, i) => (
                <tr key={i} className="break-inside-avoid border-t border-slate-300">
                  <td className="py-1.5 pr-2">
                    <span className="mr-2 inline-block h-3.5 w-3.5 translate-y-0.5 border-2 border-slate-900" />
                    <span className="mr-1 inline-block w-12 translate-y-[3px] border-b-2 border-slate-900" />
                    <span className="mr-2 text-[11px] text-slate-600">initial</span>
                    <b>Option, {o.name}:</b> add {fmtMoney(o.total)}{!data.taxExempt && ' + tax'}
                  </td>
                  <td className="py-1.5 text-right tabular-nums">total with option: <b>{fmtMoney(withTax(data.contract + o.total))}</b></td>
                </tr>
              ))}
            </tbody>
          </table>
          {options.length > 0 && <p className="mt-1 text-slate-600">
            Check and initial the option(s) accepted. The checked total becomes the Contract
            Amount{options.length > 1 ? '. If more than one option is accepted, their add prices combine' : ''}.
          </p>}
        </Section>

        {textLines(paymentTerms).length > 0 && <Section title="Payment terms"><Bullets lines={textLines(paymentTerms)} /></Section>}
        {textLines(conditions).length > 0 && <Section title="Conditions"><Bullets lines={textLines(conditions)} /></Section>}

        <div className="break-inside-avoid">
          <Section title="Acceptance">
            <p>By signing below, both parties accept the terms set forth in this Work Authorization Agreement.</p>
            <div className="mt-2 grid grid-cols-2 gap-8">
              <VendorSignature companyName={company.name} signatureSrc={signature?.src} signerName={signature?.name} signerTitle={signature?.title}
                date={signature?.signedAt ? new Date(signature.signedAt).toLocaleDateString() : presentedOn} />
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

function SummaryRow({ label, value, strong }: { label: ReactNode; value: string; strong?: boolean }) {
  return <tr className={`border-t border-slate-300 first:border-t-0 ${strong ? 'font-semibold' : ''}`}>
    <td className="py-1.5 pr-4">{label}</td>
    <td className="py-1.5 text-right align-top tabular-nums">{value}</td>
  </tr>
}

function DetailRow({ label, value, strong, indent }: { label: string; value: string; strong?: boolean; indent?: boolean }) {
  return <div className={`flex justify-between gap-4 border-t border-slate-200 py-0.5 ${strong ? 'font-semibold' : ''} ${indent ? 'pl-4 text-slate-600' : ''}`}>
    <span>{label}</span><span className="tabular-nums">{value}</span>
  </div>
}

function Line({ label, text }: { label: string; text: string | null }) {
  return text ? <p className="mt-0.5"><b>{label}:</b> <span className="whitespace-pre-wrap">{text}</span></p> : null
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-3 break-inside-avoid"><h3 className="mb-0.5 text-[14px] font-semibold">{title}</h3>{children}</section>
}

function WaRow({ k, v, wide }: { k: string; v?: string | null; wide?: boolean }) {
  return v ? <div className={`flex gap-2 border-b border-slate-200 py-0.5 ${wide ? 'sm:col-span-2 print:col-span-2' : ''}`}>
    <dt className="w-24 flex-none text-slate-600">{k}</dt>
    <dd className="min-w-0 break-words">{v}</dd>
  </div> : null
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-2.5"><h3 className="mb-0.5 text-[13px] font-semibold">{title}</h3>{children}</section>
}

function Bullets({ lines }: { lines: string[] }) {
  return <ul className="list-disc space-y-px pl-5">{lines.map((l, i) => <li key={i}>{l}</li>)}</ul>
}
