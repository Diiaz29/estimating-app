// Runs only in an isolated in-memory database; never writes to the live app.
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const db = new PGlite()
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
await db.exec(`create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table public.profiles(id uuid primary key, role text);
create table public.bids(id uuid primary key);
create function public.role_of() returns text language sql stable security definer set search_path=public as $$ select role from profiles where id=auth.uid() $$;
grant usage on schema auth to authenticated;
insert into bids values('${id(100)}');`)
for (const [i, role] of ['admin','estimator','pm','office','viewer','shop'].entries()) await db.query('insert into profiles values($1,$2)', [id(i+1),role])
await db.exec(await readFile(new URL('../supabase/migrations/20261108020000_material_requests.sql',import.meta.url),'utf8'))
await db.exec(await readFile(new URL('../supabase/migrations/20261225200000_shop_receives_orders.sql',import.meta.url),'utf8'))
async function actor(n) { await db.exec(`reset role; set role authenticated; set request.jwt.claim.sub='${id(n)}'`) }
const requests=[]
for (const n of [1,2,3,4,5,6]) {
  await actor(n)
  const r=await db.query('insert into material_requests(title,bid_id,quantity,unit) values ($1,$2,3,$3) returning *',[`Item ${n}`, n%2 ? id(100) : null,'sheets'])
  requests.push(r.rows[0].id)
  assert.equal(r.rows[0].requested_by,id(n))
  await assert.rejects(db.query("insert into material_requests(title,status) values ('Spoof','ordered')"),/row-level security/)
  await assert.rejects(db.query('insert into material_requests(title,requested_by) values ($1,$2)',['Spoof',id(n===1?2:1)]),/row-level security/)
}
for(const n of [4,5,6]) {
  await actor(n)
  assert.equal((await db.query('select * from material_requests')).rows.length,1)
  assert.equal((await db.query("update material_requests set status='ordered' returning id")).rows.length,0)
  await assert.rejects(db.query('delete from material_requests'),/permission denied/)
}
for(const n of [1,2,3]) {
  await actor(n)
  assert.equal((await db.query('select * from material_requests')).rows.length,6)
  let r=(await db.query("update material_requests set status='ordered',expected_on='2026-12-01' where id=$1 returning *",[requests[3]])).rows[0]
  assert.ok(r.ordered_at); assert.equal(r.updated_by,id(n))
  r=(await db.query("update material_requests set status='delivered' where id=$1 returning *",[requests[3]])).rows[0]
  assert.ok(r.delivered_at)
  r=(await db.query("update material_requests set status='requested' where id=$1 returning *",[requests[3]])).rows[0]
  assert.equal(r.ordered_at,null); assert.equal(r.delivered_at,null); assert.equal(r.expected_on,null)
  await assert.rejects(db.query('update material_requests set requested_by=$1 where id=$2',[id(n),requests[3]]),/permission denied/)
}
// The shop sees what is on the way and says when it arrives, and nothing more.
const receive = async (request, received, at) => (await db.query('select * from receive_material_request($1,$2,coalesce($3,(select updated_at from material_requests where id=$1)))', [request, received, at])).rows[0]
await actor(1)
await db.query("update material_requests set status='ordered' where id=$1", [requests[0]])
await db.query("update material_requests set status='cancelled' where id=$1", [requests[1]])
await actor(6)
assert.deepEqual((await db.query('select id from material_requests')).rows.map(r => r.id).sort(), [requests[0], requests[5]].sort())
assert.equal((await db.query("update material_requests set quantity=9 returning id")).rows.length, 0)
await assert.rejects(receive(requests[5], true), /changed/) // its own request, not ordered yet
await assert.rejects(receive(requests[2], true, new Date()), /changed/) // one it can't see
await assert.rejects(receive(requests[0], true, new Date(0)), /changed/)
let arrived = await receive(requests[0], true)
assert.equal(arrived.status, 'delivered'); assert.ok(arrived.delivered_at); assert.equal(arrived.updated_by, id(6)); assert.equal(Number(arrived.quantity), 3)
await assert.rejects(receive(requests[0], true), /changed/)
arrived = await receive(requests[0], false)
assert.equal(arrived.status, 'ordered'); assert.equal(arrived.delivered_at, null)
await actor(1)
await db.query("update material_requests set status='delivered' where id=$1", [requests[0]])
await actor(6)
await assert.rejects(receive(requests[0], false), /changed/) // someone else marked it
for (const n of [4, 5]) { await actor(n); await assert.rejects(receive(requests[0], false, new Date()), /can’t mark/) }
await db.exec('reset role; set role anon')
await assert.rejects(receive(requests[0], true, new Date()), /permission denied/)
await actor(6)
await assert.rejects(db.query("insert into material_requests(title,quantity) values ('Bad quantity',0)"),/check constraint/)
await assert.rejects(db.query("insert into material_requests(title) values ('   ')"),/check constraint/)
await db.exec('reset role; set role anon')
await assert.rejects(db.query('select * from material_requests'),/permission denied/)
await db.close()
console.log('PASS: all six roles can request; managers can track orders and delivery; the shop also sees orders on the way and can only mark them received; others see only their own requests; spoofing, invalid inputs and anonymous access rejected.')
