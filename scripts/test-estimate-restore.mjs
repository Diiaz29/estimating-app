// Isolated PGlite database; never uses production data.
// Usage: node scripts/test-estimate-restore.mjs <path to @electric-sql/pglite/dist/index.js>
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const db = new PGlite()
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
const migration = name => readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8').then(sql=>db.exec(sql))
await db.exec(`
create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create function public.can_edit() returns boolean language sql stable as $$ select auth.uid()='${id(1)}'::uuid $$;
create function public.is_admin() returns boolean language sql stable as $$ select public.can_edit() $$;
create table bids(id uuid primary key, name text, status text, distance_miles numeric, labor_heads numeric, install_heads numeric, tax_exempt boolean, shop_rate_override numeric, inclusions text, exclusions text);
create table assemblies(id uuid primary key);
create table materials(id uuid primary key);
create table finishes(id uuid primary key);
grant usage on schema auth to authenticated;
`.replace('${id(1)}',id(1)))
for (const name of ['0004_m3_estimates.sql','0006_m4_revisions_overrides.sql','0017_area_overrides.sql','0025_area_inclusions.sql','0031_price_adjustment.sql','0032_adjustment_visible.sql','0033_change_orders.sql','0043_area_finish_overrides.sql','0047_detail_breakdown.sql','0048_hidden_adjustment.sql','0049_sub_markup_override.sql']) await migration(name)
await db.exec(`
grant select,insert,update,delete on all tables in schema public to authenticated;
insert into bids(id,name,status,distance_miles) values('${id(10)}','Example','working',50),('${id(20)}','Other','working',0);
insert into areas(id,bid_id,name) values('${id(11)}','${id(10)}','Original kitchen');
insert into line_items(id,area_id,kind,name,quantity) values('${id(12)}','${id(11)}','manual','Counter',2);
insert into revisions(id,bid_id,rev_number,contract_amount,snapshot)
select '${id(13)}',b.id,1,500,jsonb_build_object('bid',to_jsonb(b),'areas',(select jsonb_agg(to_jsonb(a)) from areas a where a.bid_id=b.id),'lines',(select jsonb_agg(to_jsonb(l)) from line_items l where l.area_id='${id(11)}'),'bid_finishes','[]'::jsonb,'overrides','[]'::jsonb) from bids b where b.id='${id(10)}';
update bids set distance_miles=99 where id='${id(10)}';
update areas set name='Edited kitchen' where id='${id(11)}';
update line_items set quantity=9 where id='${id(12)}';
insert into areas(id,bid_id,name) values('${id(14)}','${id(10)}','Later room');
`)
await migration('20261210185809_restore_estimate_revision.sql')
async function actor(n) { await db.exec(`reset role; select set_config('request.jwt.claim.sub','${id(n)}',false); set role authenticated;`) }
async function restore(source,kind='revision',bid=id(10)) { return (await db.query('select public.restore_estimate_version($1,$2,$3) result',[bid,source,kind])).rows[0].result }
async function rows(sql) { return (await db.query(sql)).rows }
await actor(2)
await assert.rejects(()=>restore(id(13)),/Only admins/)
assert.equal((await rows('select * from estimate_restore_backups')).length,0)
await actor(1)
await assert.rejects(()=>restore(id(13),'revision',id(20)),/does not contain/)
const locked = await rows('select * from revisions')
let result = await restore(id(13))
assert.equal(result.restored_rooms,1)
assert.equal(result.restored_lines,1)
assert.equal(result.legacy_room_picks,true)
assert.equal(result.scope_only,false)
assert.deepEqual(await rows('select name from areas order by name'),[{name:'Original kitchen'}])
assert.equal(Number((await rows('select quantity from line_items'))[0].quantity),2)
assert.equal(Number((await rows(`select distance_miles from bids where id='${id(10)}'`))[0].distance_miles),50)
assert.deepEqual(await rows('select * from revisions'),locked)
await restore(result.backup_id,'backup')
assert.deepEqual(await rows('select name from areas order by name'),[{name:'Edited kitchen'},{name:'Later room'}])
assert.equal(Number((await rows('select quantity from line_items'))[0].quantity),9)
assert.equal(Number((await rows(`select distance_miles from bids where id='${id(10)}'`))[0].distance_miles),99)
await db.exec(`reset role; insert into change_orders(id,bid_id,co_number,title,status,amount) values('${id(30)}','${id(10)}',1,'CO','approved',120); insert into areas(id,bid_id,name,change_order_id) values('${id(31)}','${id(10)}','CO room','${id(30)}'); insert into line_items(id,area_id,kind,name,quantity) values('${id(32)}','${id(31)}','manual','CO item',5);`)
await actor(1)
const co = await rows('select * from change_orders')
const coLines = await rows(`select * from line_items where area_id='${id(31)}'`)
result=await restore(id(13))
assert.equal(result.scope_only,true)
assert.deepEqual(await rows('select * from change_orders'),co)
assert.deepEqual(await rows(`select * from line_items where area_id='${id(31)}'`),coLines)
assert.equal(Number((await rows(`select distance_miles from bids where id='${id(10)}'`))[0].distance_miles),99)
assert.deepEqual(await rows('select * from revisions'),locked)
await db.exec(`reset role; insert into revisions(id,bid_id,rev_number,contract_amount,snapshot) select '${id(15)}',bid_id,2,500,jsonb_set(snapshot,'{lines,0,kind}','"assembly"') from revisions where id='${id(13)}';`)
await actor(1)
const before = await rows('select * from estimate_restore_backups')
await assert.rejects(()=>restore(id(15)),/check constraint/)
assert.deepEqual(await rows('select * from estimate_restore_backups'),before)
assert.deepEqual(await rows(`select * from line_items where area_id='${id(31)}'`),coLines)
await db.close()
console.log('Estimate revision restoration: permissions, bid isolation, restore, undo, immutable revisions, change orders, rollback passed.')
