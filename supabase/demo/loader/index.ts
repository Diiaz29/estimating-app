// Sets up the demo project. Deploy it to the demo project only, never the real one, and take it out of use when done.
// Anyone may call it, because it can only do two things: fill a database that has no bids table, and give the
// four made-up people the password kept in the project's own DEMO_PASSWORD secret.
import { createClient } from 'jsr:@supabase/supabase-js@2'
import postgres from 'npm:postgres@3.4.5'
// Written at deploy time: the commit to read and the migration file names in order.
import { commit, files } from './files.ts'

const PEOPLE = ['demo', 'estimator', 'pm', 'office']
const REAL = 'edpkozdugwberwfgenry'
const at = (path: string) => fetch(`https://raw.githubusercontent.com/Diiaz29/estimating-app/${commit}/supabase/${path}`).then(r => {
  if (!r.ok) throw new Error(`${path}: ${r.status}`)
  return r.text()
})

async function load() {
  const sql = postgres(Deno.env.get('SUPABASE_DB_URL')!, { max: 1, prepare: false, onnotice: () => {} })
  try {
    const [{ found }] = await sql`select to_regclass('public.bids') is not null as found`
    if (found) return 'already loaded'
    const names = [...files.map(f => `migrations/${f}`), 'demo/seed.sql', 'demo/revisions.sql']
    const texts = await Promise.all(names.map(at))
    for (const [n, text] of texts.entries()) {
      // One message, so a file goes in whole or not at all.
      try { await sql.unsafe(text).simple() } catch (e) { throw new Error(`${names[n]}: ${(e as Error).message}`) }
    }
    return `loaded ${names.length} files`
  } finally { await sql.end() }
}

async function people() {
  const password = Deno.env.get('DEMO_PASSWORD')
  if (!password || password.length < 10) return 'DEMO_PASSWORD is missing or shorter than 10 characters'
  const auth = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!).auth.admin
  for (const [n, name] of PEOPLE.entries()) {
    const id = `00000000-0000-4000-8000-00000000000${n + 1}`
    const { data } = await auth.getUserById(id)
    const { error } = data.user ? await auth.updateUserById(id, { password })
      : await auth.createUser({ id, email: `${name}@demo.spotonbid.com`, password, email_confirm: true })
    if (error) throw new Error(`${name}: ${error.message}`)
  }
  return 'people ready'
}

Deno.serve(async req => {
  if (Deno.env.get('SUPABASE_URL')!.includes(REAL)) return new Response('Not here.', { status: 403 })
  try { return new Response(new URL(req.url).searchParams.get('do') === 'people' ? await people() : await load()) }
  catch (e) { return new Response((e as Error).message, { status: 500 }) }
})
