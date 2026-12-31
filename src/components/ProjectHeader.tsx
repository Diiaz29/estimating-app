import { Link, useLocation } from 'react-router-dom'
import { fmtDueDate, isOverdue } from '../lib/format'
import { lastList } from '../lib/projectList'
import { PROJECT_STAGES } from '../lib/projectProgress'
import type { ProjectSummary } from '../lib/useProjectSummary'
import { projectClock } from '../lib/todayView'
import { heroPhotos } from '../lib/heroPhoto'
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
  // Working pages keep the heading short so the work starts near the top.
  const compact = brief || pathname.replace(/\/$/, '') !== `/bids/${bid.id}`
  const clock = brief ? null : projectClock(bid, summary.dates ?? [], new Date())
  const photo = heroPhotos(bid.id)
  const stageName = lost ? 'Lost' : PROJECT_STAGES[stage]

  return <header className={`project-header print:hidden ${compact ? 'is-compact' : ''}`}>
    <div className="project-photo" aria-hidden="true"><img className="is-day" src={photo.day} alt="" /><img className="is-night" src={photo.night} alt="" /></div>
    <div className="project-header-top">
      <div className="project-header-name">
        <p><Link className="glass-pill" to={lastList(won ? '/jobs' : '/bids')}><UiIcon name="left" /> {won ? 'Jobs' : 'Bids'}</Link>{!brief && <span className={`glass-pill project-status is-${bid.status}`}>{stageName}</span>}</p>
        <h1>{bid.name}</h1>
        <p className="project-header-who"><span className="code-text">{bid.job_number}</span>{contractor && <span>{contractor}</span>}</p>
      </div>
      {clock && <p className={`project-clock ${clock.late ? 'is-late-clock' : ''}`}>
        <span>{clock.label}</span>
        <strong>{clock.parts.map(([n, unit]) => <span key={unit}>{n}{unit && <small>{unit}</small>}</span>)}</strong>
        {!won && !lost && bid.status !== 'sent' && bid.due_at && <span>{isOverdue(bid) ? 'Was due' : 'Due'} {fmtDueDate(bid.due_at)}</span>}
      </p>}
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
