// Applies every migration to an in-memory PostgreSQL (PGlite) and checks that a
// signed proposal keeps its signature once it was sent or won, and only then.
// Never reads or writes live data.
// Usage: node scripts/test-sent-signatures.mjs <path to @electric-sql/pglite/dist/index.js>
import { readdir, readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'

const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const db = new PGlite()
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
await db.exec(`
create role anon; create role authenticated; create role service_role;
create schema auth; create schema storage; create schema private; create schema extensions;
create table auth.users(id uuid primary key, email text, raw_user_meta_data jsonb, raw_app_meta_data jsonb, encrypted_password text, created_at timestamptz default now());
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
create function auth.email() returns text language sql stable as $$ select email from auth.users where id=auth.uid() $$;
create function auth.jwt() returns jsonb language sql stable as $$ select '{}'::jsonb $$;
create function auth.role() returns text language sql stable as $$ select 'authenticated' $$;
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text,owner uuid,metadata jsonb);
alter table storage.objects enable row level security;
create function storage.foldername(text) returns text[] language sql as $$ select string_to_array($1,'/') $$;
grant usage on schema public,auth,storage,private to anon,authenticated;
alter default privileges in schema public grant all on tables to anon,authenticated;
alter default privileges in schema public grant all on functions to anon,authenticated;`)
const folder = new URL('../supabase/migrations/', import.meta.url)
for (const f of (await readdir(folder)).filter(f => f.endsWith('.sql')).sort()) await db.exec(`begin;${await readFile(new URL(f, folder), 'utf8')};commit;`)

const roles = { admin: 1, estimator: 2, pm: 3, office: 4, viewer: 5, shop: 6 }
for (const [role, n] of Object.entries(roles)) {
  await db.query('insert into auth.users(id,email) values($1,$2)', [id(n), `${role}@example.test`])
  await db.query('insert into profiles(id,email,role) values($1,$2,$3) on conflict (id) do update set role=excluded.role', [id(n), `${role}@example.test`, role])
}
const rows = async (sql, args) => (await db.query(sql, args)).rows
const kept = bid => rows('select revision_id, signature_data, signer_name from proposal_signatures where bid_id=$1', [bid])
const stage = async bid => (await rows('select stage from bid_reviews where bid_id=$1', [bid]))[0].stage

/** A bid whose R1 was signed ten minutes ago. */
let next = 100
async function signedBid({ status = 'working', sentMinutesAgo = null } = {}) {
  const bid = id(next++), revision = id(next++)
  await db.query(`insert into bids(id,job_number,name,status,sent_at) values($1,$2,'Example',$3,now()-make_interval(mins=>$4::int))`, [bid, `T-${next}`, status, sentMinutesAgo])
  await db.query(`insert into revisions(id,bid_id,rev_number,snapshot,contract_amount,tax,true_cost,profit,margin_pct) values($1,$2,1,'{}',100,8,50,50,.5)`, [revision, bid])
  await db.query(`insert into bid_reviews(bid_id,revision_id,stage,submitted_by,fingerprint,signed_by,signed_at,signature_data,signer_name) values($1,$2,'signed',$3,private.bid_review_fingerprint($1),$4,now()-interval '10 minutes','data:signature','Sam')`, [bid, revision, id(roles.estimator), id(roles.admin)])
  return { bid, revision }
}
const changePrice = bid => db.query('update bids set price_adjustment=coalesce(price_adjustment,0)+100 where id=$1', [bid])

for (const [name, options] of Object.entries({ sent: { status: 'sent', sentMinutesAgo: 5 }, won: { status: 'won' } })) {
  const { bid, revision } = await signedBid(options)
  await changePrice(bid)
  assert.equal(await stage(bid), 'changes_requested', `${name}: new prices still need a new review`)
  assert.deepEqual(await kept(bid), [{ revision_id: revision, signature_data: 'data:signature', signer_name: 'Sam' }], name)
}
for (const [name, options] of Object.entries({ 'not sent': {}, 'sent before this version was signed': { status: 'sent', sentMinutesAgo: 60 } })) {
  const { bid } = await signedBid(options)
  await changePrice(bid)
  assert.equal(await stage(bid), 'changes_requested')
  assert.deepEqual(await kept(bid), [], name)
}
{ // A change that does not touch the estimate leaves the review alone.
  const { bid } = await signedBid({ status: 'sent', sentMinutesAgo: 5 })
  await db.query(`update bids set status='won' where id=$1`, [bid])
  assert.equal(await stage(bid), 'signed')
  assert.deepEqual(await kept(bid), [])
}
{ // Deleting a version or a bid still works, before and after its signature was kept.
  const early = await signedBid({ status: 'won' })
  await db.query('delete from revisions where id=$1', [early.revision])
  const late = await signedBid({ status: 'won' })
  await changePrice(late.bid)
  await db.query('delete from revisions where id=$1', [late.revision])
  assert.deepEqual(await kept(late.bid), [])
  const whole = await signedBid({ status: 'won' })
  await changePrice(whole.bid)
  await db.query('delete from bids where id=$1', [whole.bid])
  assert.deepEqual(await kept(whole.bid), [])
}
for (const [role, n] of Object.entries(roles)) {
  await db.exec(`select set_config('test.uid','${id(n)}',false); set role authenticated;`)
  const seen = (await rows('select revision_id from proposal_signatures')).length
  assert.equal(seen > 0, ['admin', 'estimator'].includes(role), `${role} reads ${seen}`)
  await assert.rejects(db.query(`update proposal_signatures set signature_data='forged'`), /permission denied/)
  await assert.rejects(db.query('delete from proposal_signatures'), /permission denied/)
  await db.exec('reset role')
}
console.log('Sent signatures: kept once sent or won, still cleared before that, readable by admins and estimators, and writable by nobody.')
await db.close()
