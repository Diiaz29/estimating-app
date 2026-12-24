import { Link, useSearchParams } from 'react-router-dom'
import { EVENT_KINDS } from '../lib/calendar'
import { parseDay } from '../lib/schedule'
import type { UndatedJob } from '../lib/todo'

/** One line on Today for every active job with nothing ahead on the calendar.
 * The jobs stay folded away, because it can be all of them at once. Being open
 * lives in the address, so coming Back from the calendar returns to the list. */
export default function JobDateReminder({ jobs, detail }: { jobs: UndatedJob[]; detail: (bidId: string) => string }) {
  const [search, setSearch] = useSearchParams()
  const open = search.get('dates') === 'open'
  if (!jobs.length) return null
  const toggle = () => setSearch(previous => {
    const next = new URLSearchParams(previous)
    if (open) next.delete('dates')
    else next.set('dates', 'open')
    return next
  }, { replace: true })

  return (
    <section className="today-dates" aria-labelledby="today-dates">
      <div className="today-dates-line">
        <h2 id="today-dates">{jobs.length === 1 ? '1 active job needs' : `${jobs.length} active jobs need`} a ship or install date</h2>
        <button type="button" className="index-secondary" aria-expanded={open} aria-controls="today-dates-jobs" onClick={toggle}>{open ? 'Hide' : 'Show'} {jobs.length === 1 ? 'job' : 'jobs'}</button>
      </div>
      <ul id="today-dates-jobs" className="today-list" hidden={!open}>
        {jobs.map(({ job, last }) => <li key={job.id}>
          <div className="today-what">
            <Link to={`/bids/${job.id}`}>{job.name}</Link>
            <p>{[detail(job.id), last ? `${EVENT_KINDS[last.kind].toLowerCase()} was ${parseDay(last.end_date ?? last.event_date).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}` : 'no dates yet'].filter(Boolean).join(', ')}</p>
          </div>
          <div className="today-action">
            {last
              ? <Link className="index-secondary" aria-label={`Change date for ${job.name}`} to={`/schedule?event=${last.id}`}>Change date</Link>
              : <Link className="index-secondary" aria-label={`Add dates for ${job.name}`} to={`/schedule?add=${job.id}`}>Add dates</Link>}
          </div>
        </li>)}
      </ul>
    </section>
  )
}
