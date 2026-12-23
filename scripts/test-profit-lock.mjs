// Applies every migration to an in-memory PostgreSQL (PGlite) and checks that
// only admins can read costs and profit, and that what an estimator saves costs
// exactly the same as what an admin saves. Never reads or writes live data.
// Usage: node scripts/test-profit-lock.mjs <path to @electric-sql/pglite/dist/index.js>
import { readdir, readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
import { createServer } from 'vite'

const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const vite = await createServer({ server: { middlewareMode: true }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true } })
const { buildContext, priceBid, priceChangeOrderDetails } = await vite.ssrLoadModule('/src/lib/pricing.ts')
const { approvalToSave, revisionCostBasis, withChangeOrderCosts } = await vite.ssrLoadModule('/src/lib/protectedCosts.ts')

const db = new PGlite()
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`
const one = async (sql, args) => (await db.query(sql, args)).rows[0]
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
const LOCK = '20261223040000_lock_profit_data.sql'
const files = (await readdir(folder)).filter(f => f.endsWith('.sql')).sort()
const apply = async f => db.exec(`begin;${await readFile(new URL(f, folder), 'utf8')};commit;`)
for (const f of files.filter(f => f < LOCK)) await apply(f)

const roles = { admin: 1, estimator: 2, pm: 3, office: 4, viewer: 5, shop: 6 }
for (const [role, n] of Object.entries(roles)) {
  await db.query('insert into auth.users(id,email) values($1,$2) on conflict do nothing', [id(n), `${role}@example.com`])
  await db.query('insert into public.profiles(id,email,role) values($1,$2,$3) on conflict(id) do update set role=excluded.role', [id(n), `${role}@example.com`, role])
}
const as = async role => db.exec(`reset role; select set_config('test.uid','${role ? id(roles[role]) : ''}',false); ${role ? 'set role authenticated;' : ''}`)

// ---- one estimate with every added cost on, an approved CO and a draft CO ----
const rates = { price_shop_rate: 80, cost_shop_rate: 45.37, cost_labor_share: 0.6, install_rate: 70, material_markup: 1.3, sub_markup: 1.15,
  fuel_price_per_mile: 2, fuel_cost_per_mile: 1.1, delivery_rate_in_town: 5, delivery_rate_out_of_town: 9, delivery_distance_threshold: 50,
  design_hours_per_lf: 0.1, punch_pct: 0.02, per_diem_rate: 60, per_diem_distance_threshold: 60, per_diem_workday_hours: 10, hotel_rate: 150,
  gc_pct_price: 0.05, gc_pct_cost: 0.03, insurance_pct: 0.01, tax_rate: 0.08, overhead_pct: 0.1 }
for (const [key, value] of Object.entries(rates)) await db.query(
  `insert into settings(key,label,group_name,value,format) values($1,$1,'Test',$2,'money') on conflict(key) do update set value=excluded.value`, [key, value])
const all = { install: true, delivery: true, design: true, punch: true, per_diem: true, lodging: true, general_conditions: true, insurance: true }
const [BID, CO1, CO2] = [id(100), id(110), id(111)]
await db.query(`insert into bids(id,job_number,name,status,adders,distance_miles,labor_heads,install_heads) values($1,'T-1','Test','won',$2,120,2,4)`, [BID, JSON.stringify(all)])
await db.query(`insert into change_orders(id,bid_id,co_number,title) values($1,$3,1,'One'),($2,$3,2,'Two')`, [CO1, CO2, BID])
await db.exec('alter table assemblies disable trigger user') // library numbering is not under test
await db.query(`insert into assemblies(id,name,category,pricing_unit,build_minutes,install_minutes,typical_width_in) values($1,'Cabinet','Base','EA',95,35,30)`, [id(120)])
for (const [n, co] of [[130, null], [131, CO1], [132, CO2]]) {
  await db.query('insert into areas(id,bid_id,name,is_alternate,change_order_id) values($1,$2,$3,$4,$5)', [id(n), BID, `Room ${n}`, co != null, co])
  await db.query(`insert into line_items(id,area_id,kind,assembly_id,quantity) values($1,$2,'assembly',$3,$4)`, [id(n + 10), id(n), id(120), n - 120])
  await db.query(`insert into line_items(id,area_id,kind,name,quantity,unit_price) values($1,$2,'sub','Stone',1,500)`, [id(n + 20), id(n)])
}

/** Loads and prices the way the app does, with whatever this role can read. */
async function load() {
  const rows = async sql => (await db.query(sql)).rows.map(r => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, typeof v === 'string' && /^-?\d+(\.\d+)?$/.test(v) ? Number(v) : v])))
  const settings = await rows('select key,value from settings')
  let bid = (await rows(`select * from bids where id='${BID}'`))[0]
  const costs = (await db.query(`select to_regclass('public.change_order_costs') t`)).rows[0].t ? await rows('select * from change_order_costs') : []
  bid = withChangeOrderCosts(bid, costs)
  const areas = await rows('select * from areas order by id')
  const lines = await rows('select * from line_items order by id')
  const ctx = buildContext(settings, await rows('select * from assemblies'), [], [], [])
  const byArea = new Map(areas.map(a => [a.id, lines.filter(l => l.area_id === a.id)]))
  return { bid, areas, byArea, ctx, settings, pricing: priceBid(bid, areas, byArea, ctx) }
}
async function approve(co) {
  const e = await load()
  const details = approvalToSave(priceChangeOrderDetails(e.bid, e.areas, e.byArea, e.ctx, co), e.ctx.settings)
  const adders = { ...e.bid.adders, change_orders: { ...e.bid.adders.change_orders, [co]: { enabled: all, approved: details } } }
  await db.query('update bids set adders=$1 where id=$2', [JSON.stringify(adders), BID])
  await db.query('update areas set is_alternate=false where change_order_id=$1', [co])
}
async function reopen(co) {
  const { bid } = await load()
  await db.query('update bids set adders=$1 where id=$2', [JSON.stringify({ ...bid.adders, change_orders: { ...bid.adders.change_orders, [co]: { enabled: all } } }), BID])
  await db.query('update areas set is_alternate=true where change_order_id=$1', [co])
}
async function save(rev, change = {}) {
  const { bid, areas, byArea, ctx, settings, pricing: p } = await load()
  const basis = revisionCostBasis(ctx.settings, p, bid, areas)
  const snapshot = { display: { areas: [] }, bid, areas, lines: [...byArea.values()].flat(), adders: p.adders, costBreakdown: p.costBreakdown, installLaborCost: p.installLaborCost, installHours: p.installHours,
    settings: Object.fromEntries(settings.map(s => [s.key, s.value])), ...(basis && { cost_basis: basis }), ...change }
  return (await one(`insert into revisions(bid_id,rev_number,contract_amount,tax,true_cost,profit,margin_pct,snapshot) values($1,$2,$3,0,$4,$5,$6,$7) returning id`,
    [BID, rev, p.contractAmount, p.trueCost, p.profit, p.marginPct, JSON.stringify(snapshot)])).id
}
const round = v => typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : Array.isArray(v) ? v.map(round)
  : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => a < b ? -1 : 1).map(([k, x]) => [k, round(x)])) : v
async function saved(rev) {
  await as(null)
  const r = await one('select true_cost::float8 c, profit::float8 p, margin_pct::float8 m, snapshot s from revisions where bid_id=$1 and rev_number=$2', [BID, rev])
  return round({ cost: r.c, profit: r.p, margin: r.m, parts: r.s.costBreakdown, labor: r.s.installLaborCost, adders: r.s.adders, settings: r.s.settings, basis: r.s.cost_basis ?? null })
}

// ---- before the lock: an approved CO and a revision already exist ----
await as('admin'); await approve(CO1); await save(1)
await as(null)
const frozen = await one('select md5(string_agg(r::text, chr(10) order by id)) h from revisions r')
const revision1 = (await one('select id from revisions where rev_number=1')).id
await db.query(`insert into bid_reviews(bid_id,revision_id,stage,submitted_by,fingerprint) values($1,$2,'ready',$3,private.bid_review_fingerprint($1))`, [BID, revision1, id(2)])
await db.query(`insert into estimate_restore_backups(bid_id,source_label,created_by,snapshot) select id,'old',$1,jsonb_build_object('bid',to_jsonb(b)) from bids b`, [id(2)])
await apply(LOCK)
assert.deepEqual(await one('select md5(string_agg(r::text, chr(10) order by id)) h from revisions r'), frozen, 'saved revisions are untouched')
assert.deepEqual(await one('select stage, fingerprint=private.bid_review_fingerprint(bid_id) ok from bid_reviews'), { stage: 'ready', ok: true }, 'the open review is still valid')

// ---- the estimator's work costs the same as the admin's ----
await as('admin'); await save(2)
await as('estimator'); await save(3)
assert.deepEqual(await saved(2), await saved(1), 'admin costs survive moving the change order costs')
assert.deepEqual(await saved(3), await saved(2), 'estimator revision equals admin revision')
await as('admin'); await approve(CO2); await save(4)
const adminCosts = round(await (as(null), one('select install_labor_cost::float8 l, adder_costs c from change_order_costs where change_order_id=$1', [CO2])))
await as('admin'); await reopen(CO2)
await as(null); assert.equal(await one('select 1 from change_order_costs where change_order_id=$1', [CO2]), undefined, 'reopening clears the frozen costs')
await as('estimator'); await approve(CO2); await save(5)
await as(null); assert.deepEqual(round(await one('select install_labor_cost::float8 l, adder_costs c from change_order_costs where change_order_id=$1', [CO2])), adminCosts, 'estimator approval equals admin approval')
assert.deepEqual(await saved(5), await saved(4), 'revision with an estimator-approved CO equals the admin one')
// base install switched off, CO install still on
for (const [role, rev] of [['admin', 6], ['estimator', 7]]) {
  await as(role); const { bid } = await load()
  await db.query('update bids set adders=$1 where id=$2', [JSON.stringify({ ...bid.adders, install: false }), BID]); await save(rev)
}
assert.deepEqual(await saved(7), await saved(6), 'install switched off')
await as(null); assert.deepEqual(round(await one('select install_labor_cost::float8 l, adder_costs c from change_order_costs where change_order_id=$1', [CO2])), adminCosts, 'ordinary edits keep frozen costs')

// ---- who can read what ----
const secret = /cost_shop_rate|cost_labor_share|overhead_|costBreakdown|installLaborCost|45\.37|"cost"/
for (const role of Object.keys(roles)) {
  await as(role)
  const sees = role === 'admin' || role === 'office'
  assert.equal((await db.query(`select 1 from settings where key='cost_shop_rate' or key like 'overhead%'`)).rows.length > 0, sees, `${role} hourly cost`)
  assert.equal((await db.query('select 1 from change_order_costs')).rows.length > 0, sees, `${role} CO costs`)
  assert.ok((await db.query(`select 1 from settings where key='price_shop_rate'`)).rows.length, `${role} still prices`)
  for (const column of ['true_cost', 'profit', 'margin_pct', 'snapshot', '*']) await assert.rejects(db.query(`select ${column} from revisions`), /permission denied/, `${role} ${column}`)
  await assert.rejects(db.query('select snapshot from estimate_restore_backups'), /permission denied/)
  await assert.rejects(db.query('update change_order_costs set install_labor_cost=0'), /permission denied/)
  const rows = (await db.query('select * from revision_records order by rev_number')).rows
  assert.equal(rows.length, 7)
  for (const r of rows) {
    assert.equal(r.true_cost != null && r.profit != null && r.margin_pct != null, role === 'admin', `${role} revision profit`)
    assert.equal(secret.test(JSON.stringify(r.snapshot)), role === 'admin', `${role} snapshot`)
  }
  assert.doesNotMatch(JSON.stringify((await db.query('select adders from bids')).rows), secret, `${role} bid`)
}
await db.exec(`reset role; select set_config('test.uid','',false); set role anon`)
await assert.rejects(db.query('select * from revision_records'), /permission denied/)
await assert.rejects(db.query('select id from revisions'), /permission denied/)

// ---- a tab left open from before the update fails loudly, not with a wrong cost ----
await as('estimator')
await assert.rejects(save(8, { cost_basis: undefined }), /Refresh the page/)
const stale = (await load()).bid.adders
stale.change_orders[id(112)] = { enabled: all, approved: { itemSubtotal: 1, installLaborCost: 0, adders: [] } }
await assert.rejects(db.query('update bids set adders=$1 where id=$2', [JSON.stringify(stale), BID]), /Refresh the page/)

// ---- signing copies the complete costs, and restoring still works ----
await as('estimator')
const internal = await save(null)
const review = async (action, revision) => {
  const { c } = await one('select public.get_bid_review_context($1) c', [BID])
  return db.query('select public.transition_bid_review($1,$2,$3,null,$4,$5)', [BID, action, revision, c.review?.version ?? 0, c.fingerprint])
}
await as(null); await db.query("update bid_reviews set stage='changes_requested' where bid_id=$1", [BID])
await db.query("update profiles set signature_data='x',signer_name='A' where id=$1", [id(1)])
await as('estimator'); await review('submit', internal)
await as('admin'); await review('approve', internal); await review('sign', internal)
assert.deepEqual(await saved(8), await saved(7), 'the signed copy keeps the complete costs')
await as('estimator')
const restored = (await one(`select public.restore_estimate_version($1,$2,'revision') r`, [BID, revision1])).r
assert.equal(restored.restored_lines, 2)
await db.query(`select public.restore_estimate_version($1,$2,'backup')`, [BID, restored.backup_id])
await as('viewer')
await assert.rejects(db.query(`select public.restore_estimate_version($1,$2,'revision')`, [BID, revision1]), /Only admins and estimators/)
await as('admin'); assert.ok((await db.query('delete from revisions where rev_number=7 returning id')).rows.length)

await db.close(); await vite.close()
console.log('Profit lock: saved revisions untouched, estimator costs equal admin costs, and costs are readable by admins only (hourly and change order costs also by office).')
