import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import RollingMoney from '../components/RollingMoney'
import { ListEmpty, ListSearch } from '../components/ListBits'
import Loading from '../components/Loading'
import MatchJob from '../components/MatchJob'
import Modal from '../components/Modal'
import MonthChart from '../components/MonthChart'
import SpendingRing from '../components/SpendingRing'
import UiIcon from '../components/UiIcon'
import { jobLabel, suggestLinks } from '../lib/bookLinks'
import { count, dueDays, invoiceHeadline, jobProfits, nextSteps, openInvoices, openingYear, reminder, sortCharges, spendingParts, standing, total, wholeDollars, type Account, type Books, type ChargeGroup, type FinanceView, type JobProfit, type OpenInvoice, type Payment } from '../lib/finances'
import { fmtMoney } from '../lib/format'
import { usePhone } from '../lib/phone'
import { parseDay, toDay } from '../lib/schedule'
import { initials } from '../lib/todayView'
import { supabase } from '../lib/supabase'
import { useBooks } from '../lib/useBooks'
import { useJobLinks } from '../lib/useJobLinks'
import { useWonJobContracts } from '../lib/useWonJobContracts'
import Found from '../components/Found'
import CopyButton from '../components/CopyButton'
import Headline from '../components/Headline'
import ConnectBooks from '../components/ConnectBooks'
import ConfirmDialog from '../components/ConfirmDialog'
import '../finances.css'
import '../records.css'
import '../today.css'

const VIEWS: { key: FinanceView; label: string; short: string }[] = [
  { key: 'overview', label: 'Overview', short: 'Overview' },
  { key: 'coming-in', label: 'Coming in', short: 'Coming in' },
  { key: 'cash', label: 'Cash and profit', short: 'Cash' },
  { key: 'jobs', label: 'Profit per job', short: 'Jobs' },
  { key: 'charges', label: 'No job yet', short: 'No job' },
]
const GROUPS: { key: ChargeGroup; label: string; about: string }[] = [
  { key: 'named', label: 'Note names a job', about: 'The note on each of these already mentions a job. The match is a guess from the note, so check it before you tag it in QuickBooks.' },
  { key: 'unclear', label: 'Job not clear', about: 'These look like job costs, but the note is blank or names something that isn’t one of your jobs.' },
  { key: 'overhead', label: 'Shop and overhead', about: 'Shop supplies, insurance, payroll and repairs. Most of these don’t need a job.' },
]
const STEP_ICON = { late: 'clock', card: 'receipt', named: 'briefcase', unclear: 'search', quotes: 'phone' } as Record<string, 'clock' | 'receipt' | 'briefcase' | 'search' | 'phone'>
const FIRST = 8
const shortDay = (day: string) => parseDay(day).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
const monthOf = (month: string) => parseDay(`${month}-01`).toLocaleDateString('en-US', { month: 'long' })
/** A job's money is on its Costs tab, which phones don't have. */
const jobPage = (bid: string, phone: boolean) => `/bids/${bid}${phone ? '' : '/actuals'}`
const at = (view: FinanceView, group?: ChargeGroup) => view === 'overview' ? '/finances' : `/finances?view=${view}${group ? `&group=${group}` : ''}`

/** The shop's money, read from QuickBooks. Admins only (App.tsx); it never changes the books. */
export default function Finances() {
  const phone = usePhone()
  const [search] = useSearchParams()
  const today = toDay(new Date())
  const [year, setYear] = useState(() => openingYear(today))
  const { books, status, loading, failed, refresh } = useBooks(true, year)
  const matches = useJobLinks()
  const [writing, setWriting] = useState<OpenInvoice | null>(null)
  const [company, setCompany] = useState('')
  const [leaving, setLeaving] = useState(false)
  const [problem, setProblem] = useState('')
  useEffect(() => {
    void supabase!.from('text_settings').select('value').eq('key', 'company_name').single().then(({ data }) => { if (data) setCompany(data.value) })
  }, [])
  async function disconnect() {
    setLeaving(false); setProblem('')
    const { error } = await supabase!.functions.invoke('quickbooks-connect', { body: { action: 'disconnect' } })
    if (error) setProblem('QuickBooks couldn’t be disconnected. Try again in a minute.')
    else refresh()
  }
  const view = VIEWS.find(v => v.key === search.get('view'))?.key ?? 'overview'

  if (!books) return loading ? <Loading /> : <div className="records"><ConnectBooks status={status} retry={refresh} /></div>

  return <>
    <div className="fin-top">
      <nav className="workspace-section-tabs" aria-label="Accounting pages">
        {VIEWS.map(v => <Link key={v.key} to={at(v.key)} aria-current={v.key === view ? 'page' : undefined}>{phone ? v.short : v.label}</Link>)}
      </nav>
      <p role="status">{loading ? 'Checking QuickBooks…' : failed ? `QuickBooks didn’t answer. Showing ${shortDay(books.asOf)}` : `From QuickBooks, ${shortDay(books.asOf)}`} <button className="records-quiet" disabled={loading} onClick={refresh}>Refresh</button>
        <select aria-label="Year" value={year} disabled={loading} onChange={e => setYear(Number(e.target.value))}>{[Number(today.slice(0, 4)), Number(today.slice(0, 4)) - 1].map(y => <option key={y}>{y}</option>)}</select></p>
    </div>
    <div className="today dash finances" key={view}>
      {view === 'overview' && <Overview books={books} today={today} remind={setWriting} />}
      {view === 'coming-in' && <ComingIn books={books} today={today} remind={setWriting} matches={matches} />}
      {view === 'cash' && <Cash books={books} today={today} />}
      {view === 'jobs' && <Jobs books={books} matches={matches} />}
      {view === 'charges' && <Charges books={books} />}
      {view === 'overview' && <p className="fin-foot"><button className="records-quiet" onClick={() => setLeaving(true)}>Disconnect QuickBooks</button>{problem && <span role="alert"> {problem}</span>}</p>}
    </div>
    {leaving && <ConfirmDialog title="Disconnect QuickBooks?" message="SpotOn stops reading your books and deletes its copy of the figures. Nothing changes in QuickBooks, and you can connect again any time." confirmLabel="Disconnect" onConfirm={() => void disconnect()} onCancel={() => setLeaving(false)} />}
    {writing && <Reminder invoice={writing} company={company} onClose={() => setWriting(null)} />}
  </>
}

type Matches = ReturnType<typeof useJobLinks>

function Head({ title, sub, figure, label }: { title: string; sub: ReactNode; figure?: number; label?: string }) {
  return <header className="fin-head"><div><h2>{title}</h2><p>{sub}</p></div>
    {figure != null && <p className="fin-figure"><strong><RollingMoney>{wholeDollars(figure)}</RollingMoney></strong><span>{label}</span></p>}</header>
}

function Row({ icon, badge, title, children, end }: { icon?: Parameters<typeof UiIcon>[0]['name']; badge?: string; title: ReactNode; children: ReactNode; end?: ReactNode }) {
  return <li>
    {icon ? <span className="dash-icon" aria-hidden="true"><UiIcon name={icon} /></span> : <span className="dash-avatar" aria-hidden="true">{initials(badge ?? '')}</span>}
    <div className="dash-what">{title}{children}</div>
    <div className="dash-do">{end}</div>
  </li>
}

function Payments({ payments }: { payments: Payment[] }) {
  if (!payments.length) return <p className="today-empty">No payments recorded yet.</p>
  return <ul className="dash-list">{payments.map(p => <Row key={`${p.date}${p.customer}${p.amount}`} badge={p.customer} title={<b>{p.customer}</b>} end={<b>{fmtMoney(p.amount)}</b>}><p>{shortDay(p.date)}</p></Row>)}</ul>
}
const newest = (payments: Payment[]) => [...payments].sort((a, b) => b.date.localeCompare(a.date))

function Overview({ books, today, remind }: { books: Books; today: string; remind: (i: OpenInvoice) => void }) {
  const invoices = openInvoices(books, today)
  const [lead, more] = invoiceHeadline(invoices)
  const late = invoices.filter(i => i.days < 0)
  const days = dueDays(invoices, today)
  const soon = total(days, d => d.amount)
  const steps = nextSteps(books, today)
  const s = standing(books, today)
  const spent = spendingParts(books.spending)
  return <>
    <header className="dash-head">
      <div><p className="dash-date">{parseDay(today).toLocaleDateString('en-US', { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        <Headline lead={lead}>{more}</Headline></div>
      <div className="dash-actions">
        <Link className={late.length ? 'index-secondary' : 'index-primary'} to={at('coming-in')}>See invoices</Link>
        {late.length > 0 && <button className="index-primary" onClick={() => remind(late[0])}>Write reminder</button>}
      </div>
    </header>

    <section className="dash-week-card fin-due" aria-labelledby="fin-due">
      <div className="dash-title"><h2 id="fin-due">Due in the next two weeks</h2><p>{soon ? wholeDollars(soon) : 'Nothing due'}</p></div>
      <ol>{days.map(({ day, amount }) => <li key={day} className={day === today ? 'is-today' : amount ? 'has-money' : undefined} aria-current={day === today ? 'date' : undefined}>
        <span>{day === today ? 'Today' : parseDay(day).toLocaleDateString('en-US', { weekday: 'short' })}</span><b>{parseDay(day).getDate()}</b>
        <em>{amount > 0 && <><span className="sr-only">{wholeDollars(amount)} due</span><span aria-hidden="true">{amount >= 1000 ? `$${(amount / 1000).toFixed(amount < 10_000 ? 1 : 0)}k` : wholeDollars(amount)}</span></>}</em>
      </li>)}</ol>
    </section>

    <div className="fin-overview"><div className="dash-columns">
      <section aria-labelledby="fin-next"><div className="dash-title"><h2 id="fin-next">Do these next</h2></div>
        {steps.length ? <ul className="dash-list">{steps.map(step => <Row key={step.key} icon={STEP_ICON[step.key]} title={<Link to={at(step.view, step.group)}>{step.title}</Link>}
          end={<Link className="index-secondary" aria-label={`${step.action}: ${step.title}`} to={at(step.view, step.group)}>{step.action}</Link>}><p>{step.detail}</p></Row>)}</ul>
          : <p className="today-empty">Nothing is waiting on you.</p>}
      </section>
      <section aria-labelledby="fin-stand"><div className="dash-title"><h2 id="fin-stand">Where you stand</h2><Link to={at('cash')}>See cash</Link></div>
        <dl className="fin-stand">
          <div><dt>Cash in the bank</dt><dd><strong><RollingMoney>{wholeDollars(s.cash)}</RollingMoney></strong>{wholeDollars(s.operating)} in operating</dd></div>
          <div><dt>Paid in {monthOf(s.month)}</dt><dd><strong><RollingMoney>{wholeDollars(s.paid)}</RollingMoney></strong>{wholeDollars(s.paidLast)} in {monthOf(s.last)}</dd></div>
          <div><dt>Profit in {books.year}</dt><dd><strong><RollingMoney>{wholeDollars(s.profit)}</RollingMoney></strong>{s.income ? `${Math.round(s.profit / s.income * 100)}% of ${wholeDollars(s.income)} income` : 'No income yet'}</dd></div>
        </dl>
      </section>
      <section aria-labelledby="fin-paid"><div className="dash-title"><h2 id="fin-paid">Latest payments</h2><Link to={at('coming-in')}>See more</Link></div>
        <Payments payments={newest(books.payments).slice(0, 4)} />
      </section>
      {spent.parts.length > 0 && <section className="fin-spent" aria-labelledby="fin-spent"><div className="dash-title"><h2 id="fin-spent">Where the money goes</h2><p>{books.year}</p></div>
        <SpendingRing parts={spent.parts} total={spent.total} label={`spent in ${books.year}`} />
      </section>}
    </div></div>
  </>
}

function ComingIn({ books, today, remind, matches }: { books: Books; today: string; remind: (i: OpenInvoice) => void; matches: Matches }) {
  const phone = usePhone()
  const bidOf = (name: string) => matches.links?.find(l => l.quickbooks_job_id === books.jobs.find(j => j.name === name)?.id)?.bid_id
  const invoices = openInvoices(books, today)
  const quotes = [...books.quotes].sort((a, b) => b.amount - a.amount)
  return <>
    <Head title="Money coming in" sub={count(invoices.length, 'open invoice')} figure={total(invoices, i => i.amount)} label="owed to you" />
    <div className="dash-columns">
      <section aria-labelledby="fin-open"><div className="dash-title"><h2 id="fin-open">Open invoices</h2></div>
        {invoices.length ? <ul className="dash-list">{invoices.map(i => <Row key={i.number} badge={i.customer} title={bidOf(i.job) ? <Link to={jobPage(bidOf(i.job)!, phone)}>{i.job}</Link> : <b>{i.job}</b>}
          end={<><b>{fmtMoney(i.amount)}</b>{i.days < 0 && <button className="index-secondary" aria-label={`Write a reminder about ${i.job}`} onClick={() => remind(i)}>Remind</button>}</>}>
          <p>{i.customer}, invoice <span className="code-text">{i.number}</span></p>
          <p><span className={i.days < 0 ? 'dash-when is-due' : 'dash-when'}>{i.days < 0 ? `${count(-i.days, 'day')} late` : i.days === 0 ? 'Due today' : `Due ${shortDay(i.due)}, in ${count(i.days, 'day')}`}</span></p>
        </Row>)}</ul> : <p className="today-empty">No open invoices. New ones show up here when you send them from QuickBooks.</p>}
      </section>
      <section aria-labelledby="fin-payments"><div className="dash-title"><h2 id="fin-payments">Latest payments</h2></div>
        <Payments payments={newest(books.payments).slice(0, 6)} /></section>
      <section aria-labelledby="fin-quotes"><div className="dash-title"><h2 id="fin-quotes">Quotes to follow up</h2><p>{wholeDollars(total(quotes, q => q.amount))}</p></div>
        {quotes.length ? <ul className="dash-list">{quotes.map(q => <Row key={q.number} badge={q.name} title={<b>{q.name}</b>} end={<b>{fmtMoney(q.amount)}</b>}>
          <p>Quote <span className="code-text">{q.number}</span>, sent {shortDay(q.sent)}</p><p>{q.expired ? 'Expired without an answer' : 'Still open'}</p></Row>)}</ul> : <p className="today-empty">No quotes are waiting.</p>}
      </section>
    </div>
  </>
}

function Cash({ books, today }: { books: Books; today: string }) {
  const s = standing(books, today)
  const banks = [...books.banks].sort((a, b) => b.amount - a.amount)
  const most = Math.max(1, ...banks.map(b => b.amount))
  const best = books.months.reduce<Books['months'][number] | null>((top, m) => !top || m.profit > top.profit ? m : top, null)
  const losses = books.months.filter(m => m.profit < 0).length
  const name = (a: Account) => <>{a.name} <span className="code-text">{a.last4}</span></>
  return <>
    <Head title="Cash and profit" sub="Balances in your books, not confirmed by the bank" figure={s.cash} label="cash in the bank" />
    <div className="fin-split">
      <section className="fin-card" aria-labelledby="fin-accounts"><h2 id="fin-accounts">By account</h2>
        <ul className="fin-accounts">{banks.map(b => <li key={b.id ?? b.last4}><span>{name(b)}</span><b>{fmtMoney(b.amount)}</b><i><i style={{ width: `${Math.max(0, b.amount / most * 100)}%` }} /></i></li>)}
          {books.cards.map(c => <li key={c.id ?? c.last4} className="is-card"><span>{name(c)}</span><b>{fmtMoney(c.amount)} owed</b></li>)}</ul>
        {s.cards > 0 && <p className="fin-note">{s.short > 0 ? `Operating is ${wholeDollars(s.short)} short of covering the card on its own.` : `Operating covers the card with ${wholeDollars(-s.short)} left.`}</p>}
      </section>
      <section className="fin-card" aria-labelledby="fin-months"><h2 id="fin-months">{books.year} by month</h2>
        {best && <p className="fin-quiet">{monthOf(best.month)} was the best month at {wholeDollars(best.profit)} profit. {losses ? `${count(losses, 'month')} lost money.` : 'No month lost money.'}</p>}
        <MonthChart months={books.months} />
        <details><summary>Show the numbers as a table</summary><table><thead><tr><th scope="col">Month</th><th scope="col">Income</th><th scope="col">Profit</th></tr></thead>
          <tbody>{books.months.map(m => <tr key={m.month}><th scope="row">{monthOf(m.month)}</th><td>{fmtMoney(m.income)}</td><td>{fmtMoney(m.profit)}</td></tr>)}</tbody></table></details>
        <p className="fin-quiet">Income counts when you invoice it, not when it is paid.</p>
      </section>
    </div>
  </>
}

type SortKey = 'name' | 'bid' | 'income' | 'cost' | 'profit' | 'estimate'
const COLUMNS: { key: SortKey; label: string }[] = [{ key: 'name', label: 'Job' }, { key: 'bid', label: 'Bid price' }, { key: 'income', label: 'Income' }, { key: 'cost', label: 'Costs tagged' }, { key: 'profit', label: 'Profit as booked' }, { key: 'estimate', label: 'Estimated profit' }]

function Jobs({ books, matches }: { books: Books; matches: Matches }) {
  const phone = usePhone()
  const { links, bids, error, saving, match, unmatch } = matches
  const [choosing, setChoosing] = useState<string | null>(null)
  const [done, setDone] = useState<{ id: string; text: string } | null>(null)
  const bidOf = (id: string) => bids.find(b => b.id === links?.find(l => l.quickbooks_job_id === id)?.bid_id)
  const linkedBids = useMemo(() => bids.filter(b => links?.some(l => l.bid_id === b.id)), [bids, links])
  const { valueFor } = useWonJobContracts(linkedBids, true)
  const price = (id: string) => { const bid = bidOf(id); return bid ? valueFor(bid) : null }
  const guesses = links ? suggestLinks(books.jobs, bids, links) : new Map()
  const picking = books.jobs.find(j => j.id === choosing)
  async function save(id: string, bidId: string | null) {
    if (!await match(id, bidId)) return
    const name = books.jobs.find(j => j.id === id)?.name, bid = bids.find(b => b.id === bidId)
    setDone({ id, text: bid ? `${name} is now matched to ${jobLabel(bid)}.` : `${name} is marked as not in SpotOn.` })
    setChoosing(null)
  }
  const [text, setText] = useState('')
  const [customer, setCustomer] = useState('')
  const [all, setAll] = useState(false)
  const [sort, setSort] = useState<{ key: SortKey; down: boolean }>({ key: 'estimate', down: true })
  const { jobs, untagged, taggedShare } = jobProfits(books)
  const find = text.trim().toLowerCase()
  const order = (a: JobProfit, b: JobProfit) => (sort.key === 'name' ? a.name.localeCompare(b.name) : sort.key === 'bid' ? (price(a.id) ?? -1) - (price(b.id) ?? -1) : a[sort.key] - b[sort.key]) * (sort.down ? -1 : 1)
  const found = jobs.filter(j => (!customer || j.customer === customer) && `${j.name} ${j.customer} ${bidOf(j.id)?.job_number ?? ''}`.toLowerCase().includes(find)).sort(order)
  const shown = all || find || customer ? found : found.slice(0, FIRST)
  return <>
    <Head title="Profit per job" sub={`${count(jobs.length, 'job')} in ${books.year}`} figure={total(jobs, j => j.estimate)} label="estimated profit" />
    {untagged > 0 && <section className="fin-card fin-tagged"><div><p><b>Only {Math.round(taggedShare * 100)}% of your costs are put to a job,</b> so profit as booked looks far too high. The estimate shares the other {wholeDollars(untagged)} between jobs by their part of the income. It shows the size of each profit, not the exact figure.</p>
      <Link className="index-secondary" to={at('charges')}>See those charges</Link></div></section>}
    {(guesses.size > 0 || done || error) && <section className="fin-card fin-matches" aria-labelledby="fin-matches">
      <h2 id="fin-matches">{guesses.size ? 'Match your jobs' : 'Job matches'}</h2>
      {guesses.size > 0 && <p className="fin-quiet">{count(guesses.size, 'QuickBooks job')} {guesses.size === 1 ? 'looks' : 'look'} like {guesses.size === 1 ? 'one' : 'ones'} in SpotOn. Check each match once. It stays, even if a name changes later.</p>}
      {done && <p className="fin-quiet" role="status">{done.text} <button type="button" className="records-quiet" disabled={saving} onClick={() => void unmatch(done.id).then(ok => ok && setDone(null))}>Undo</button></p>}
      {error && !choosing && <p className="fin-quiet" role="alert">{error}</p>}
      {guesses.size > 0 && <ul>{books.jobs.filter(j => guesses.has(j.id)).map(j => <li key={j.id}><p><b>{j.name}</b> looks like <b>{jobLabel(guesses.get(j.id))}</b></p>
        <div className="fin-match-do"><button type="button" className="index-secondary" disabled={saving} aria-label={`Choose another job for ${j.name}`} onClick={() => setChoosing(j.id)}>Choose another</button>
          <button type="button" className="index-primary" disabled={saving} aria-label={`Yes, match ${j.name} to ${jobLabel(guesses.get(j.id))}`} onClick={() => void save(j.id, guesses.get(j.id).id)}>Yes, match</button></div></li>)}</ul>}
    </section>}
    <section className="records" aria-label="Profit per job">
      <div className="records-tools"><ListSearch label="Find a job" placeholder="Find a job" value={text} onChange={setText} />
        <select aria-label="Customer" value={customer} onChange={e => setCustomer(e.target.value)}><option value="">All customers</option>{[...new Set(jobs.map(j => j.customer))].sort().map(c => <option key={c}>{c}</option>)}</select></div>
      {shown.length ? <table><thead><tr>{COLUMNS.map(c => { const on = sort.key === c.key; return <th key={c.key} scope="col" className={c.key === 'name' ? undefined : c.key === 'profit' ? 'is-number is-extra' : 'is-number'} aria-sort={on ? sort.down ? 'descending' : 'ascending' : 'none'}>
        <button type="button" onClick={() => setSort({ key: c.key, down: on ? !sort.down : c.key !== 'name' })}>{c.label} <UiIcon name={on ? sort.down ? 'down' : 'up' : 'sort'} /></button></th> })}</tr></thead>
        <tbody>{shown.map(j => { const bid = bidOf(j.id), asked = price(j.id), left = asked == null ? 0 : asked - j.invoiced; return <tr key={j.id}><td className="is-name">{bid ? <Link to={jobPage(bid.id, phone)}><Found query={text}>{j.name}</Found></Link> : <strong><Found query={text}>{j.name}</Found></strong>}<small><Found query={text}>{`${bid?.job_number ? `${bid.job_number}, ` : ''}${j.customer}`}</Found></small></td>
          <td className="is-number" data-label="Bid price">{bid ? asked == null ? '\u2014' : wholeDollars(asked) : links && <button type="button" className="records-quiet" aria-label={`Match ${j.name} to a SpotOn job`} onClick={() => setChoosing(j.id)}>{links.some(l => l.quickbooks_job_id === j.id) ? 'Not in SpotOn' : 'Match job'}</button>}</td>
          <td className="is-number" data-label="Income">{wholeDollars(j.income)}{left > .5 && <small>{wholeDollars(left)} left to invoice</small>}</td><td className="is-number" data-label="Costs tagged">{j.cost > .5 ? wholeDollars(j.cost) : 'None yet'}</td>
          <td className="is-number is-extra" data-label="As booked">{wholeDollars(j.profit)}</td><td className="is-number is-end"><strong>{wholeDollars(j.estimate)}</strong>{j.estimate < 0 && <small>Losing money</small>}</td></tr> })}</tbody></table>
        : <ListEmpty title="No job matches">Try another name or customer.</ListEmpty>}
      {!find && !customer && found.length > FIRST && <div className="records-more"><button className="index-secondary" onClick={() => setAll(!all)}>{all ? `Show the first ${FIRST}` : `Show all ${found.length} jobs`}</button></div>}
    </section>
    {picking && links && <MatchJob title={`Match ${picking.name}`} description={`Choose the SpotOn job that is ${picking.name} for ${picking.customer} in QuickBooks.`} current={bidOf(picking.id)?.id} saving={saving} error={error}
      choices={bids.filter(b => b.status !== 'lost').sort((a, b) => Number(b.status === 'won') - Number(a.status === 'won')).map(b => { const other = links.find(l => l.bid_id === b.id && l.quickbooks_job_id !== picking.id); return { id: b.id, name: b.name, about: [b.job_number, b.completed_at ? 'complete' : b.status === 'won' ? 'won' : 'still a bid'].filter(Boolean).join(', '), taken: other && (books.jobs.find(j => j.id === other.quickbooks_job_id)?.name ?? 'another job') } })
        .sort((a, b) => Number(!!a.taken) - Number(!!b.taken))}
      onPick={id => void save(picking.id, id)} noneLabel="It isn’t in SpotOn" onNone={() => void save(picking.id, null)} onClose={() => setChoosing(null)} />}
  </>
}

function Charges({ books }: { books: Books }) {
  const [search, setSearch] = useSearchParams()
  const group = GROUPS.find(g => g.key === search.get('group')) ?? GROUPS[0]
  const [text, setText] = useState('')
  const [byDate, setByDate] = useState(false)
  const [all, setAll] = useState(false)
  const charges = sortCharges(books)
  const find = text.trim().toLowerCase()
  const found = charges.filter(c => find ? `${c.vendor} ${c.note} ${c.account} ${c.job ?? ''} ${c.amount.toFixed(2)}`.toLowerCase().includes(find) : c.group === group.key)
    .sort((a, b) => (byDate ? b.date.localeCompare(a.date) : 0) || b.amount - a.amount)
  const shown = all ? found : found.slice(0, FIRST)
  return <>
    <Head title="Charges with no job yet" sub={`${count(charges.length, 'cost')} in ${books.year} with no job on them in QuickBooks`} figure={total(charges, c => c.amount)} label="not put to a job" />
    <div className="fin-groups" role="group" aria-label="Which charges to show">{GROUPS.map(g => { const rows = charges.filter(c => c.group === g.key); return <button key={g.key} type="button" aria-pressed={!find && g === group}
      onClick={() => { setText(''); setAll(false); setSearch({ view: 'charges', group: g.key }, { replace: true }) }}><span>{g.label}</span><strong><RollingMoney>{wholeDollars(total(rows, c => c.amount))}</RollingMoney></strong><span>{count(rows.length, 'charge')}</span></button> })}</div>
    <section className="records" aria-label={find ? 'Matching charges' : group.label}>
      <div className="records-tools"><ListSearch label="Find a charge" placeholder="Find a charge" value={text} onChange={value => { setText(value); setAll(false) }} />
        <select aria-label="Sort by" value={byDate ? 'date' : 'amount'} onChange={e => setByDate(e.target.value === 'date')}><option value="amount">Largest first</option><option value="date">Newest first</option></select></div>
      <p className="fin-about">{find ? `${count(found.length, 'charge')} in all three groups, ${wholeDollars(total(found, c => c.amount))}` : group.about}</p>
      {shown.length ? <table><thead><tr><th scope="col">Paid to</th><th scope="col">Note</th><th scope="col">Account</th><th scope="col" className="is-number">Amount</th></tr></thead>
        <tbody>{shown.map(c => <tr key={c.id}><td className="is-name"><strong><Found query={text}>{c.vendor || 'No vendor name'}</Found></strong><small>{shortDay(c.date)}</small></td>
          <td><Found query={text}>{c.note || 'No note'}</Found>{c.job && <small>Looks like <b><Found query={text}>{c.job}</Found></b></small>}</td><td data-label="Account"><Found query={text}>{c.account}</Found></td><td className="is-number is-end"><strong>{fmtMoney(c.amount)}</strong></td></tr>)}</tbody></table>
        : <ListEmpty title={find ? 'No charge matches' : 'Nothing here'}>{find ? 'Try a vendor, a word from the note or an amount.' : 'Every charge in this group is on a job.'}</ListEmpty>}
      {found.length > FIRST && <div className="records-more"><button className="index-secondary" onClick={() => setAll(!all)}>{all ? `Show the first ${FIRST}` : `Show all ${found.length} charges`}</button></div>}
    </section>
  </>
}

function Reminder({ invoice, company, onClose }: { invoice: OpenInvoice; company: string; onClose: () => void }) {
  const [text, setText] = useState(() => reminder(invoice, company))
  return <Modal title="Payment reminder" description="Change what you like, copy it, and send it yourself. Nothing is sent from here." onClose={onClose}>
    <textarea id="fin-message" className="input fin-message" aria-label="Reminder message" value={text} onChange={e => setText(e.target.value)} />
    <div className="app-modal-actions"><button type="button" className="index-secondary" onClick={onClose}>Close</button><CopyButton text={text} label="Copy message" className="index-primary" done="Copied. Paste it into your email." failed="The message is selected. Press Ctrl and C to copy it." onFail={() => document.querySelector<HTMLTextAreaElement>('#fin-message')?.select()} /></div>
  </Modal>
}
