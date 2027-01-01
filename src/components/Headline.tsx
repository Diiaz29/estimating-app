import { useRef, type ReactNode } from 'react'
import { useOpenUp } from '../lib/useOpenUp'

/** The sentence at the top of the Dashboard and Accounting. It opens up once, when the page does. */
export default function Headline({ lead, children, loading = false }: { lead: ReactNode; children: ReactNode; loading?: boolean }) {
  const text = useRef<HTMLHeadingElement>(null)
  useOpenUp(text, !loading)
  return <h2 className="dash-headline" role="status" ref={text}>{lead} <span>{children}</span></h2>
}
