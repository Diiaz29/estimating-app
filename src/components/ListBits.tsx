import type { ReactNode } from 'react'
import '../records.css'
import '../open-list.css'

/** The search box used above every list. */
export function ListSearch({ label, placeholder, value, onChange }: { label: string; placeholder: string; value: string; onChange: (value: string) => void }) {
  return <label className="index-search"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5" /><path d="m16 16 4.5 4.5" /></svg>
    <input type="search" aria-label={label} placeholder={placeholder} value={value} onChange={event => onChange(event.target.value)} /></label>
}

export interface ListView<T extends string> { key: T; label: string; count?: number }

/** Which part of a list to show, with how many are in each. */
export function ListViews<T extends string>({ label, views, view, onChange }: { label: string; views: ListView<T>[]; view: T; onChange: (view: T) => void }) {
  return <nav className="index-tabs" aria-label={label}>
    {views.map(({ key, label, count }) => <button key={key} type="button" aria-pressed={view === key} onClick={() => onChange(key)}>{label}{count !== undefined && <span>{count}</span>}</button>)}
  </nav>
}

/** One card of rows inside a table marked `open-list`, under a heading of its own when the list has several. */
export function ListGroup({ title, note, columns, children }: { title?: ReactNode; note?: ReactNode; columns: number; children: ReactNode }) {
  return <>
    {title && <tbody className="list-title"><tr><th colSpan={columns} scope="colgroup">{title}{note != null && <span>{note}</span>}</th></tr></tbody>}
    <tbody className="list-card">{children}</tbody>
  </>
}

export function ListEmpty({ title, children, action }: { title: string; children: ReactNode; action?: ReactNode }) {
  return <div className="records-empty"><h2>{title}</h2><p>{children}</p>{action}</div>
}
