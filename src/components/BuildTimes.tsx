import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { combined, comparable, groupOf, overBy, productTimes, type BuildTimeRow, type LaborCheck } from '../lib/buildTimes'
import { loadBuildTimes } from '../lib/loadBuildTimes'
import { errorMessage } from '../lib/loadResults'
import { ListEmpty } from './ListBits'
import LoadError from './LoadError'
import Loading from './Loading'

const hours = (value: number) => `${value.toLocaleString(undefined, { maximumFractionDigits: 1 })} h`
const jobs = (count: number) => `${count} finished ${count === 1 ? 'job' : 'jobs'}`

/** In words, so it never depends on color. Within 2 percent is on time. */
function verdict(over: number) {
  const percent = Math.round(Math.abs(over) * 100)
  return percent <= 2 ? 'On time' : `${percent}% ${over > 0 ? 'longer' : 'faster'}`
}
const tone = (over: number) => Math.round(Math.abs(over) * 100) <= 2 ? undefined : over > 0 ? 'text-red-600' : 'text-gain'

function Figure({ rows, kind }: { rows: BuildTimeRow[]; kind: 'shop' | 'install' }) {
  const total = combined(rows, kind)
  return <div><dt>{kind === 'shop' ? 'Shop work' : 'Install work'}</dt><dd>{total.over == null ? '—' : verdict(total.over)}</dd>
    <small>{total.over == null ? 'No finished job has hours to use yet' : `${hours(total.real)} worked, ${hours(total.planned)} in the build times, from ${jobs(total.jobs)}`}</small></div>
}

function Labor({ labor, label, open }: { labor: LaborCheck; label: string; open: boolean }) {
  const over = overBy(labor)
  if (labor.real == null && !labor.planned) return <td data-label={label} className="is-number"><span className="is-muted">None</span></td>
  return <td data-label={label} className="is-number">
    {labor.real == null ? <span className="is-muted">No hours</span> : <>{hours(labor.real)}{labor.planned > 0 && <span className="is-muted"> of {hours(labor.planned)}</span>}</>}
    {labor.problem ? <small>Needs a fix</small>
      : labor.real == null ? <small>{hours(labor.planned)} planned</small>
      : over != null && (open
        ? over > 0.02 ? <small><span className="text-red-600">{Math.round(over * 100)}% over</span></small> : <small>So far</small>
        : <small><span className={tone(over)}>{verdict(over)}</span></small>)}
  </td>
}

function Rows({ title, hint, rows, open = false }: { title: string; hint: string; rows: BuildTimeRow[]; open?: boolean }) {
  if (!rows.length) return null
  return <tbody>
    <tr className="records-group"><th scope="rowgroup" colSpan={3}>{title}<span>{hint}</span></th></tr>
    {rows.map(row => {
      const notes = [row.shop.problem, row.install.problem, ...row.notes].filter((note): note is string => !!note)
      return <tr key={row.id}>
        <td className="is-name"><Link to={`/bids/${row.id}/actuals`}>{row.name}</Link><small className="code-text">{row.jobNumber}</small>
          {notes.map(note => <small key={note} className="build-note">{note}</small>)}</td>
        <Labor labor={row.shop} label="Shop" open={open} />
        <Labor labor={row.install} label="Install" open={open} />
      </tr>
    })}
  </tbody>
}

export default function BuildTimes() {
  const [rows, setRows] = useState<BuildTimeRow[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [reload, setReload] = useState(0)
  useEffect(() => {
    let cancelled = false
    setRows(null)
    setError(null)
    loadBuildTimes().then(loaded => { if (!cancelled) setRows(loaded) }).catch(e => { if (!cancelled) setError(errorMessage(e)) })
    return () => { cancelled = true }
  }, [reload])

  if (error) return <LoadError subject="build times" error={error} retry={() => setReload(n => n + 1)} />
  if (!rows) return <Loading label="Loading build times" />

  const finished = rows.filter(row => groupOf(row) === 'finished')
  const open = rows.filter(row => groupOf(row) === 'open')
  const missing = rows.filter(row => groupOf(row) === 'missing' && row.finished)
  const products = productTimes(rows)
  const alreadyOver = open.filter(row => (overBy(row.shop) ?? 0) > 0.02 || (overBy(row.install) ?? 0) > 0.02).length
  const usable = finished.filter(row => comparable(row.shop) || comparable(row.install)).length

  return <div className="reports">
    <section className="records" aria-label="Real hours against build times">
      <dl className="report-figures"><Figure rows={rows} kind="shop" /><Figure rows={rows} kind="install" /></dl>
      {usable > 0 && usable < 5 && <p className="report-note" role="status">This is only {jobs(usable)}, so treat it as a first look, not a reason to change a build time.</p>}
      {alreadyOver > 0 && <p className="report-note" role="status">{alreadyOver} open {alreadyOver === 1 ? 'job is' : 'jobs are'} already over the build time and not counted above. If the work is done, mark {alreadyOver === 1 ? 'it' : 'them'} complete.</p>}
      <details className="records-more"><summary>How this is counted</summary>
        <p>The build time is what the library allows today for everything in the job, including accepted options and approved change orders. If you change a build time, older jobs are compared with the new one.</p>
        <p>Real hours come from the Time page, or from the total typed on the job’s Costs page. Site visits and punch list time are left out.</p>
        <p>Only jobs marked complete count in the figures above. Time is logged to a whole job, so a job with several products can’t show which one ran long.</p>
      </details>
    </section>

    <section className="records" aria-labelledby="build-jobs">
      <div className="report-title"><h2 id="build-jobs">Job by job</h2></div>
      {!finished.length && !open.length ? <ListEmpty title="No hours to compare yet">Log time to a won job and it shows up here next to its build time.</ListEmpty> : <table>
        <thead><tr><th scope="col">Job</th><th scope="col" className="is-number">Shop hours</th><th scope="col" className="is-number">Install hours</th></tr></thead>
        <Rows title="Finished" hint="Counted above unless it needs a fix" rows={finished} />
        <Rows title="Still open" hint="Hours so far. Mark a job complete to count it" rows={open} open />
      </table>}
      {missing.length > 0 && <details className="records-more"><summary>{jobs(missing.length)} with no hours</summary>
        <p>{missing.map((row, i) => <span key={row.id}>{i > 0 && ', '}<Link to={`/bids/${row.id}/actuals`}>{row.name}</Link></span>)}. If you know the totals, type them on the job’s Costs page and the job counts here.</p>
      </details>}
    </section>

    <section className="records" aria-labelledby="build-products">
      <div className="report-title"><h2 id="build-products">Product by product</h2></div>
      {!products.length ? <ListEmpty title="No product can be checked on its own yet">A product shows up here once you finish a job that was only that product.</ListEmpty> : <>
        <p className="report-note">These products had a finished job to themselves, so the shop hours show how long each one really takes.</p>
        <table>
          <thead><tr><th scope="col">Product</th><th scope="col" className="is-number">Made</th><th scope="col" className="is-number">Build time each</th><th scope="col" className="is-number">Real time each</th></tr></thead>
          <tbody>{products.map(product => {
            const over = product.minutes > 0 ? product.realMinutes / product.minutes - 1 : null
            return <tr key={product.id}>
              <td className="is-name"><Link to={`/libraries/assemblies/${product.id}`}>{product.name}</Link><small>{jobs(product.jobs)}</small></td>
              <td data-label="Made" className="is-number">{product.quantity.toLocaleString(undefined, { maximumFractionDigits: 1 })} {product.unit}</td>
              <td data-label="Build time" className="is-number">{Math.round(product.minutes)} min</td>
              <td data-label="Real time" className="is-number">{Math.round(product.realMinutes)} min{over != null && <small><span className={tone(over)}>{verdict(over)}</span></small>}</td>
            </tr>
          })}</tbody>
        </table>
      </>}
    </section>
  </div>
}
