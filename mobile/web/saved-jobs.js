// Runs on the page the app shows with no signal. It ships inside the app, so it can only use what is
// here: the copy that src/lib/savedJobs.ts keeps on the phone, and the phone's own unlock.
const day = date => `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
const shortDay = (value, today) => new Date(`${value}T12:00`).toLocaleDateString(undefined, {
  weekday: 'short', month: 'short', day: 'numeric', ...(value.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }),
})

/** "Today", "Tue, Dec 29" or "Now, until Sat, Jan 2". Null once it is over. */
export function dateLine({ from, to }, today) {
  if (to < today) return null
  if (from <= today) return to > today ? `Now, until ${shortDay(to, today)}` : 'Today'
  return to > from ? `${shortDay(from, today)} to ${shortDay(to, today)}` : shortDay(from, today)
}

export function savedLine(savedAt, now = new Date()) {
  const saved = new Date(savedAt), today = day(now)
  const time = saved.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
  return `Saved ${day(saved) === today ? 'today' : shortDay(day(saved), today)} at ${time}`
}

export function telLink(phone) {
  const [main, extension] = phone.split(/\s*(?:ext\.?|x)\s*(?=\d+\s*$)/i)
  const digits = main.replace(/(?!^\+)\D/g, '')
  return digits.replace('+', '').length < 7 ? null : `tel:${digits}${extension ? `,${extension.trim()}` : ''}`
}

function add(parent, tag, text, className) {
  const made = document.createElement(tag)
  if (text) made.textContent = text
  if (className) made.className = className
  parent.append(made)
  return made
}

function showJob(list, job, today) {
  const card = add(add(list, 'li'), 'article')
  add(card, 'h2', job.name)
  add(card, 'small', job.number)
  const dates = job.dates.map(date => [date.what, dateLine(date, today)]).filter(([, when]) => when)
  if (dates.length) {
    const rows = add(card, 'dl')
    for (const [what, when] of dates) { const row = add(rows, 'div'); add(row, 'dt', what); add(row, 'dd', when) }
  } else add(card, 'p', 'No dates coming up', 'quiet')
  if (job.address) add(card, 'p', job.address)
  const people = job.people.map(person => ({ ...person, link: telLink(person.phone) })).filter(person => person.link)
  for (const person of people) {
    const call = add(card, 'a', '', 'call')
    call.href = person.link
    const words = add(call, 'span', person.name)
    if (person.role) add(words, 'small', person.role)
    add(call, 'span', person.phone)
  }
}

async function start() {
  const { Preferences, BiometricAuthNative } = window.Capacitor?.Plugins ?? {}
  if (!Preferences) return
  const [{ value }, { value: lock }] = await Promise.all([Preferences.get({ key: 'saved-jobs' }), Preferences.get({ key: 'saved-jobs-lock' })])
  if (!value) return
  const copy = JSON.parse(value)
  const button = document.getElementById('show'), problem = document.getElementById('problem')
  function show() {
    const list = document.getElementById('jobs'), today = day(new Date())
    for (const job of copy.jobs) showJob(list, job, today)
    document.getElementById('when').textContent = copy.jobs.length ? `${savedLine(copy.savedAt)}. Anything changed since then isn’t here.` : 'There were no active jobs when your phone last had signal.'
    document.body.classList.add('has-jobs')
  }
  // Anything but a clear "off" counts as locked.
  if (lock === 'off') return show()
  button.hidden = false
  button.addEventListener('click', async () => {
    problem.textContent = ''
    try {
      await BiometricAuthNative.internalAuthenticate({ reason: 'Unlock SpotOn Bid', androidTitle: 'Unlock SpotOn Bid', cancelTitle: 'Cancel', allowDeviceCredential: true })
      button.hidden = true
      show()
    } catch { problem.textContent = 'Your phone didn’t unlock it. Try again.' }
  })
  // Leaving the app locks the list again, like the rest of the app.
  let left = 0
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') left = Date.now()
    else if (document.body.classList.contains('has-jobs') && Date.now() - left > 60_000) location.reload()
  })
}

if (typeof document !== 'undefined' && document.getElementById('jobs')) start().catch(console.error)
