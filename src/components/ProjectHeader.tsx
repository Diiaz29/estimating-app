import { useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { fmtDueDate, isOverdue } from '../lib/format'
import { lastList } from '../lib/projectList'
import { PROJECT_STAGES } from '../lib/projectProgress'
import type { ProjectSummary } from '../lib/useProjectSummary'
import { projectClock } from '../lib/todayView'
import { shopAct } from '../lib/shopScene'
import { useAuth } from '../lib/auth'
import ProjectName from './ProjectName'
import ShopScene from './ShopScene'
import ProjectStages from './ProjectStages'
import UiIcon from './UiIcon'
import { useOpenUp } from '../lib/useOpenUp'

/** The same heading, at the same size, on every page of a bid or job, so the tabs never move: what it is,
 * how far along it is, the shop at work, and the one thing to do next. `brief` is just the name, for the shop. */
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
  const clock = brief ? null : projectClock(bid, summary.dates ?? [], new Date())
  const count = useRef<HTMLElement>(null)
  useOpenUp(count, !!clock)
  const stageName = lost ? 'Lost' : PROJECT_STAGES[stage]

  return <header className={`project-header print:hidden ${brief ? 'is-compact' : ''}`}>
    <div className="project-header-top">
      <div className="project-header-name">
        <p><Link className="glass-pill" to={lastList(won ? '/jobs' : '/bids')}><UiIcon name="left" /> {won ? 'Jobs' : 'Bids'}</Link>{!brief && <span className={`glass-pill project-status is-${bid.status}`}>{stageName}</span>}<span ref={setLostSlot} className="stage-lost-slot" /></p>
        <ProjectName key={bid.id} bidId={bid.id} name={bid.name} canEdit={canManageBids && !brief} />
        <p className="project-header-who"><span className="code-text">{bid.job_number}</span>{contractor && <span>{contractor}</span>}</p>
      </div>
      {clock && <p className={`project-clock ${clock.late ? 'is-late-clock' : ''}`}>
        <span>{clock.label}</span>
        <strong ref={count}>{clock.parts.map(([n, unit]) => <span key={unit}>{n}{unit && <small>{unit}</small>}</span>)}</strong>
        {!won && !lost && bid.status !== 'sent' && bid.due_at && <span>{isOverdue(bid) ? 'Was due' : 'Due'} {fmtDueDate(bid.due_at)}</span>}
      </p>}
    </div>
    {!brief && <ShopScene act={shopAct(stage, lost)} />}
    {!brief && <div className="project-header-progress">
      <ProjectStages summary={summary} onMoved={onMoved} lostSlot={lostSlot} />
      {next && <div className="project-next" role="status">
        <p><strong>{next.text}{next.detail && `: ${next.detail}`}</strong>{next.when && <span className={next.due ? 'is-due' : undefined}>{next.when}</span>}</p>
        {/* The page already on screen has its own button for the step. */}
        {next.to && next.action && canDo && (!here || hash) && <Link className="index-primary" to={next.to}
          onClick={() => { if (here && hash) document.getElementById(hash)?.scrollIntoView({ block: 'center' }) }}>{next.action}</Link>}
      </div>}
    </div>}
  </header>
}
