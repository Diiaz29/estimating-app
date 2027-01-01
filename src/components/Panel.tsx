import type { ReactNode } from 'react'
import '../panels.css'

/** One card with its own heading. Pages lay these out side by side with the `split` class instead of one card down the middle. */
export default function Panel({ title, note, action, className = '', children }: {
  title: string
  /** a few words beside the title, such as a count */
  note?: ReactNode
  action?: ReactNode
  className?: string
  children: ReactNode
}) {
  return <section className={`panel ${className}`}>
    <header className="panel-head"><h2>{title}{note != null && <span>{note}</span>}</h2>{action}</header>
    {children}
  </section>
}
