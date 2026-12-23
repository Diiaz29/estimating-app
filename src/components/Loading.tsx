/** Placeholder rows in the shape of a page. They fade in after a moment, so a
 * page that loads quickly never flashes them. */
export default function Loading({ label = 'Loading' }: { label?: string }) {
  return <div className="page-loading" role="status" aria-busy="true">
    <span className="sr-only">{label}…</span>
    <div aria-hidden="true"><i /><i /><i /><i /><i /></div>
  </div>
}
