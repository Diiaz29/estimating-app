import { useEffect, useRef } from 'react'
import { Link, Outlet, useLocation, useParams } from 'react-router-dom'
import { useAuth } from '../lib/auth'
import { projectTabs } from '../lib/navigation'
import { useProjectSummary } from '../lib/useProjectSummary'
import ProjectHeader from './ProjectHeader'
import '../project.css'

/** Heading and tabs shared by every screen of one bid/job. */
export default function BidLayout() {
  const { id } = useParams<{ id: string }>()
  const { pathname } = useLocation()
  const { isAdmin, isOffice } = useAuth()
  const { loading, summary } = useProjectSummary(id)
  // If the project can't be read, offer every tab rather than hide some.
  const isJob = summary ? summary.bid.status === 'won' : !loading
  const { tabs, tab, page } = projectTabs({ base: `/bids/${id}`, pathname, isJob, isAdmin, isOffice })
  // the plan room wants every pixel
  const planRoom = pathname.endsWith('/plans/room')

  // Customer documents set the whole title themselves, because it becomes the PDF's file name.
  const name = /\/(proposal|co\/[^/]+)$/.test(pathname) ? undefined : summary?.bid.name
  useEffect(() => {
    if (!name) return
    const before = document.title
    document.title = `${name} - ${before}`
    return () => { document.title = before }
  }, [name])

  // phones scroll the tabs sideways: keep the open one in view
  const strip = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const row = strip.current, open = row?.querySelector<HTMLElement>('a[aria-current="page"]')
    if (row && open) row.scrollLeft = open.offsetLeft - row.offsetLeft - (row.clientWidth - open.offsetWidth) / 2
  }, [tab?.label, loading])

  return (
    <div className="zaid-bid-layout workspace-project-layout print:block">
      {!planRoom && (loading ? <div className="project-header is-loading print:hidden" aria-hidden="true" /> : summary && <ProjectHeader summary={summary} />)}
      <nav aria-label="Project pages" className="workspace-project-nav print:hidden">
        <div ref={strip} className="workspace-project-primary">
          {!loading && tabs.map(t => <Link key={t.label} to={t.pages[0].to} aria-current={t === tab ? 'page' : undefined}>{t.label}</Link>)}
        </div>
      </nav>
      {!loading && tab && tab.pages.length > 1 && <nav className="project-subpages print:hidden" aria-label={`${tab.label} pages`}>
        {tab.pages.map(p => <Link key={p.to} to={p.to} aria-current={p === page ? 'page' : undefined}>{p.label}</Link>)}
      </nav>}
      <div className="min-w-0 flex-1"><Outlet key={id} /></div>
    </div>
  )
}
