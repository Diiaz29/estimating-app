// Isolated database fixtures only. Pass the installed PGlite module path.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const db = new PGlite()
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
await db.exec(`create role authenticated; create role anon; create schema auth;
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
create table profiles(id uuid primary key, role text, email text);
create function role_of() returns text language sql stable security definer set search_path='' as $$select role from public.profiles where id=auth.uid()$$;
create table shop_workers(id uuid primary key,login_id uuid,first_name text,last_name text,active boolean);
create table bids(id uuid primary key,status text,completed_at timestamptz);
create table time_entries(id uuid primary key default gen_random_uuid(),bid_id uuid,worker text,shop_worker_id uuid,work_date date,hours numeric,note text,kind text,night boolean,created_by text);
alter table time_entries enable row level security;
grant usage on schema auth to authenticated; grant select,insert,update,delete on time_entries to authenticated;
create policy read_time on time_entries for select to authenticated using(true);
create policy insert_time on time_entries for insert to authenticated with check(role_of()<>'shop' and shop_worker_id is null);
create policy edit_time on time_entries for update to authenticated using(role_of()='admin') with check(role_of()='admin');
create policy delete_time on time_entries for delete to authenticated using(role_of()='admin');`)
for (const [n,role] of [[1,'shop'],[2,'shop'],[3,'admin'],[4,'estimator'],[5,'viewer'],[6,'office'],[7,'pm']]) await db.query('insert into profiles values($1,$2,$3)',[id(n),role,`${role}${n}@test.invalid`])
await db.query('insert into shop_workers values($1,$2,$3,$4,true),($5,$6,$7,$8,true),($9,$2,$3,$4,false)',[id(11),id(1),'Jorge','Worker',id(12),id(2),'Other','Worker',id(13)])
await db.query("insert into bids values($1,'won',null),($2,'draft',null),($3,'won',now())",[id(21),id(22),id(23)])
await db.exec(await readFile(new URL('../supabase/migrations/20261113205908_shop_manual_time.sql',import.meta.url),'utf8'))
const login = async n => db.exec(`reset role; select set_config('request.jwt.claim.sub','${n ? id(n) : ''}',false); set role authenticated;`)
const save = (overrides={}) => {
  const v={worker:id(11),job:id(21),date:'2026-11-12',hours:8,note:'  Built cabinets  ',kind:'shop',night:false,...overrides}
  return db.query('select public.log_shop_time($1,$2,$3,$4,$5,$6,$7) as id',Object.values(v))
}
let checks=0
await login(1)
for (const kind of ['shop','field','site_visit','punch_list']) {
  const result=await save({kind,night:true})
  const row=(await db.query('select * from time_entries where id=$1',[result.rows[0].id])).rows[0]
  assert.equal(row.worker,'Jorge Worker'); assert.equal(row.created_by,'shop1@test.invalid'); assert.equal(row.shop_worker_id,id(11)); assert.equal(row.kind,kind); assert.equal(row.night,true); assert.equal(row.note,'Built cabinets'); checks+=6
}
for (const invalid of [{worker:id(12)},{worker:id(13)},{worker:id(99)},{job:id(22)},{job:id(23)},{job:id(99)},{date:null},{date:'infinity'},{hours:0},{hours:-1},{hours:25},{hours:null},{hours:'NaN'},{kind:'invalid'},{kind:null},{night:null}]) {
  await assert.rejects(()=>save(invalid)); checks++
}
await assert.rejects(()=>db.query("insert into time_entries(worker) values('Spoofed')"),/row-level security/);checks++
assert.equal((await db.query("update time_entries set hours=1 returning id")).rows.length,0);checks++
assert.equal((await db.query('delete from time_entries returning id')).rows.length,0);checks++
for (const n of [0,2,3,4,5,6,7]) { await login(n); await assert.rejects(()=>save()); checks++ }
await db.exec('reset role; set role anon;')
await assert.rejects(()=>save(),/permission denied/);checks++
await db.exec('reset role; alter table profiles add column first_name text; alter table profiles add column last_name text; alter table shop_workers enable row level security; grant select on shop_workers to authenticated;')
await db.exec(await readFile(new URL('../supabase/migrations/20261128055414_office_log_team_time.sql', import.meta.url), 'utf8'))
const logFor = (person, shop, hours=7.5, job=21) => db.query("select public.log_team_time($1,$2,$3,'2026-11-26',$4,' note ','shop',false) as id",[id(person),shop,id(job),hours])
await login(6)
assert.equal((await db.query('select count(*)::int as count from shop_workers')).rows[0].count,2)
const forPm = (await logFor(7,false)).rows[0].id
const forShop = (await logFor(11,true)).rows[0].id
const added = (await db.query('select worker,created_by,logged_for_profile_id,shop_worker_id from time_entries where id in ($1,$2) order by worker', [forPm, forShop])).rows
assert.deepEqual(added, [
  {worker:'Jorge Worker',created_by:'office6@test.invalid',logged_for_profile_id:null,shop_worker_id:id(11)},
  {worker:'pm7@test.invalid',created_by:'office6@test.invalid',logged_for_profile_id:id(7),shop_worker_id:null},
])
const personalRows = (email, profileId) => db.query(
  'select id from time_entries where (created_by=$1 and shop_worker_id is null and logged_for_profile_id is null) or logged_for_profile_id=$2',
  [email, profileId],
)
assert.deepEqual((await personalRows('office6@test.invalid', id(6))).rows, [])
await login(7)
assert.deepEqual((await personalRows('pm7@test.invalid', id(7))).rows, [{id:forPm}])
await login(6)
await assert.rejects(logFor(13,true),/valid team member/)
await assert.rejects(logFor(1,false),/valid team member/)
await assert.rejects(logFor(7,false,7.5,23),/active job/)
await assert.rejects(logFor(7,false,25),/valid date/)
await assert.rejects(db.query('insert into time_entries(logged_for_profile_id) values($1)',[id(7)]),/row-level security/)
await login(3); await logFor(7,false)
for (const n of [0,1,4,5,7]) { await login(n); await assert.rejects(logFor(11,true),/Only office staff and admins/) }
await db.exec('reset role; set role anon;')
await assert.rejects(logFor(11,true),/permission denied/)
console.log('Office and admin delegation, both recipient types, attribution and role restrictions passed.')
console.log(`Shop manual time checks passed: ${checks}. Isolated fixtures only.`)
await db.close()
