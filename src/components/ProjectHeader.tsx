import { useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { fmtDueDate, isOverdue } from '../lib/format'
import { lastList } from '../lib/projectList'
import { PROJECT_STAGES } from '../lib/projectProgress'
import type { ProjectSummary } from '../lib/useProjectSummary'
import { projectClock } from '../lib/todayView'
import { heroPhotos } from '../lib/heroPhoto'
import { useAuth } from '../lib/auth'
import ProjectName from './ProjectName'
import ProjectStages from './ProjectStages'
import UiIcon from './UiIcon'

/** The same heading on every page of a bid or job: what it is, how far along
 * it is, and the one thing to do next. `brief` is just the name, for the shop. */
export default function ProjectHeader({ summary, phone, brief = false, onMoved }: { summary: ProjectSummary; phone: boolean; brief?: boolean; onMoved: () => void }) {
  const { bid, contractor, stage, next } = summary
  const { pathname } = useLocation()
  const { canManageBids } = useAuth()
  const [lostSlot, setLostSlot] = useState<HTMLElement | null>(null)
  const lost = bid.status === 'lost'
  const won = bid.status === 'won'
  const [target, hash] = next?.to?.split('#') ?? []
  const here = target === pathname.replace(/\/$/, '')
  // Pricing is done on the computer, so the phone says what is next without a button to nowhere.
  const canDo = !phone || !target?.endsWith('/estimate')
  // Working pages keep the heading short so the work starts near the top.
  const compact = brief || pathname.replace(/\/$/, '') !== `/bids/${bid.id}`
  const clock = brief ? null : projectClock(bid, summary.dates ?? [], new Date())
  const photo = heroPhotos(bid.id)
  const stageName = lost ? 'Lost' : PROJECT_STAGES[stage]

  return <header className={`project-header print:hidden ${compact ? 'is-compact' : ''}`}>
    <div className="project-photo" aria-hidden="true"><img className="is-day" src={photo.day} alt="" /><img className="is-night" src={photo.night} alt="" /></div>
    <div className="project-header-top">
      <div className="project-header-name">
        <p><Link className="glass-pill" to={lastList(won ? '/jobs' : '/bids')}><UiIcon name="left" /> {won ? 'Jobs' : 'Bids'}</Link>{!brief && <span className={`glass-pill project-status is-${bid.status}`}>{stageName}</span>}<span ref={setLostSlot} className="stage-lost-slot" /></p>
        <ProjectName key={bid.id} bidId={bid.id} name={bid.name} canEdit={canManageBids && !compact} />
        <p className="project-header-who"><span className="code-text">{bid.job_number}</span>{contractor && <span>{contractor}</span>}</p>
      </div>
      {clock && <p className={`project-clock ${clock.late ? 'is-late-clock' : ''}`}>
        <span>{clock.label}</span>
        <strong>{clock.parts.map(([n, unit]) => <span key={unit}>{n}{unit && <small>{unit}</small>}</span>)}</strong>
        {!won && !lost && bid.status !== 'sent' && bid.due_at && <span>{isOverdue(bid) ? 'Was due' : 'Due'} {fmtDueDate(bid.due_at)}</span>}
      </p>}
    </div>
    {!brief && <div className="project-header-progress">
      <ProjectStages summary={summary} onMoved={onMoved} lostSlot={lostSlot} />
      {next && <div className="project-next" role="status">
        <p><strong>{next.text}</strong>{next.when && <span className={next.due ? 'is-due' : undefined}>{next.when}</span>}</p>
        {/* The page already on screen has its own button for the step. */}
        {next.to && next.action && canDo && (!here || hash) && <Link className="index-primary" to={next.to}
          onClick={() => { if (here && hash) document.getElementById(hash)?.scrollIntoView({ block: 'center' }) }}>{next.action}</Link>}
      </div>}
    </div>}
  </header>
}
