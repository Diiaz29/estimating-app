import type { ReactNode } from 'react'
import { LOGO_URL } from '../lib/branding'

/** The pieces every customer document shares, so they read as one company's paper. */
export interface PaperCompany { name: string; address: string; phone: string; email: string; web: string }

export function Letterhead({ company, title, reference, logoOk, onLogoError }: { company: PaperCompany; title: string; reference: string; logoOk: boolean; onLogoError: () => void }) {
  return <header className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3 border-b-2 border-slate-900 pb-4">
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
      {logoOk && LOGO_URL ? <img src={LOGO_URL} alt={company.name} className="h-20 w-auto max-w-[20rem] object-contain" onError={onLogoError} />
        : <div className="text-2xl font-bold tracking-tight">{company.name}</div>}
      <div className="text-[12px] text-slate-600">
        {company.address && <div>{company.address}</div>}
        <div>{[company.phone, company.email].filter(Boolean).join(' · ')}</div>
        {company.web && <div>{company.web}</div>}
      </div>
    </div>
    <div className="sm:text-right print:text-right">
      <div className="text-[13px] text-slate-600">{title}</div>
      <div className="text-[16px] font-semibold tabular-nums">{reference}</div>
    </div>
  </header>
}

export function SummaryRow({ label, value, strong }: { label: ReactNode; value: string; strong?: boolean }) {
  return <tr className={`border-t border-slate-300 first:border-t-0 ${strong ? 'font-semibold' : ''}`}>
    <td className="py-1.5 pr-4">{label}</td>
    <td className="py-1.5 text-right align-top tabular-nums">{value}</td>
  </tr>
}

export function Line({ label, text }: { label: string; text: string | null }) {
  return text ? <p className="mt-0.5"><b>{label}:</b> <span className="whitespace-pre-wrap">{text}</span></p> : null
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return <section className="mt-2.5"><h3 className="mb-0.5 text-[13px] font-semibold">{title}</h3>{children}</section>
}
