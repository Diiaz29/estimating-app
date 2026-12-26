import { Link, useLocation } from 'react-router-dom'
import { fmtDueDate, isOverdue } from '../lib/format'
import { lastList } from '../lib/projectList'
import { PROJECT_STAGES } from '../lib/projectProgress'
import type { ProjectSummary } from '../lib/useProjectSummary'
import UiIcon from './UiIcon'

/** The same heading on every page of a bid or job: what it is, how far along
 * it is, and the one thing to do next. `brief` is just the name, for the shop. */
export default function ProjectHeader({ summary, phone, brief = false }: { summary: ProjectSummary; phone: boolean; brief?: boolean }) {
  const { bid, contractor, stage, next } = summary
  const { pathname } = useLocation()
  const lost = bid.status === 'lost'
  const won = bid.status === 'won'
  const [target, hash] = next?.to?.split('#') ?? []
  const here = target === pathname.replace(/\/$/, '')
  // Pricing is done on the computer, so the phone says what is next without a button to nowhere.
  const canDo = !phone || !target?.endsWith('/estimate')
  const stageName = lost ? 'Lost' : PROJECT_STAGES[stage]

  return <header className="project-header print:hidden">
    <div className="project-header-top">
      <div className="project-header-name">
        <p><Link to={lastList(won ? '/jobs' : '/bids')}><UiIcon name="left" /> {won ? 'Jobs' : 'Bids'}</Link><span className="code-text">{bid.job_number}</span>{contractor && <span>{contractor}</span>}</p>
        <h1>{bid.name}</h1>
      </div>
      {!brief && !won && !lost && bid.due_at && <p className={`project-header-due ${isOverdue(bid) ? 'text-highlight' : ''}`}><span>{isOverdue(bid) ? 'Overdue, was due' : 'Due'}</span> {fmtDueDate(bid.due_at)}</p>}
    </div>
    {!brief && <div className="project-header-progress">
      <ol className="project-stages" aria-label="Progress">
        {PROJECT_STAGES.map((name, i) => {
          const current = i === stage
          return <li key={name} className={current ? lost ? 'is-lost' : 'is-current' : i < stage ? 'is-done' : undefined} aria-current={current ? 'step' : undefined}>
            <span>{i < stage && <><UiIcon name="check" /><span className="sr-only">Done: </span></>}{current ? stageName : name}</span>
          </li>
        })}
      </ol>
      <p className="project-stage-count" aria-hidden="true">{lost ? 'Lost' : `Step ${stage + 1} of ${PROJECT_STAGES.length}: ${stageName}`}</p>
      {next && <div className="project-next" role="status">
        <p><strong>{next.text}</strong>{next.when && <span className={next.due ? 'is-due' : undefined}>{next.when}</span>}</p>
        {/* The page already on screen has its own button for the step. */}
        {next.to && next.action && canDo && (!here || hash) && <Link className="index-primary" to={next.to}
          onClick={() => { if (here && hash) document.getElementById(hash)?.scrollIntoView({ block: 'center' }) }}>{next.action}</Link>}
      </div>}
    </div>}
  </header>
}
