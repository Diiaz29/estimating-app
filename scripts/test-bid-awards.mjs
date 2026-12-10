// Run on an isolated PGlite database, not production.
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const db = new PGlite()
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
await db.exec(`
create role anon; create role authenticated;
create function public.role_of() returns text language sql stable as $$ select current_setting('test.role', true) $$;
create function public.can_edit() returns boolean language sql stable as $$ select public.role_of() in ('admin','estimator') $$;
create table public.bids(id uuid primary key,status text);
insert into bids values('${id(1)}','won'),('${id(2)}','working');
grant select on bids to authenticated;
create table public.change_orders(id uuid primary key,bid_id uuid references bids(id),status text,amount numeric,prior_contract numeric);
grant select,insert,update on change_orders to authenticated;
insert into change_orders values('${id(3)}','${id(1)}','draft',null,null),('${id(4)}','${id(1)}','draft',null,null),('${id(5)}','${id(2)}','draft',null,null);
`)
await db.exec(await readFile(new URL('../supabase/migrations/20261210193000_bid_awards.sql',import.meta.url),'utf8'))
const actor = async role => db.exec(`reset role; select set_config('test.role','${role}',false); set role authenticated;`)
const record = bidId => db.query('insert into bid_awards(bid_id,revision_number,proposal_amount,selected_options,contract_amount) values($1,2,19000,$2,20000)',[bidId,JSON.stringify([{key:'1',label:'Cabinets',amount:1000}])])
await actor('estimator')
await record(id(1))
await assert.rejects(()=>record(id(2)),/row-level security/)
assert.equal((await db.query('select contract_amount from bid_awards')).rows[0].contract_amount,'20000.00')
await assert.rejects(()=>db.query("update change_orders set status='approved',amount=200,prior_contract=1000 where id=$1",[id(5)]),/Record the accepted contract/)
await assert.rejects(()=>db.query("update change_orders set status='approved',amount=200,prior_contract=999 where id=$1",[id(3)]),/changed/)
await db.query("update change_orders set status='approved',amount=250.126,prior_contract=20000 where id=$1",[id(3)])
await assert.rejects(()=>db.query("update change_orders set status='approved',amount=100,prior_contract=20000 where id=$1",[id(4)]),/changed/)
await db.query("update change_orders set status='approved',amount=-100,prior_contract=20250.13 where id=$1",[id(4)])
assert.deepEqual((await db.query("select amount,prior_contract from change_orders where status='approved' order by id")).rows,[{amount:'250.13',prior_contract:'20000.00'},{amount:'-100.00',prior_contract:'20250.13'}])
await actor('pm')
assert.equal((await db.query('select * from bid_awards')).rows.length,1)
await assert.rejects(()=>record(id(2)),/row-level security/)
assert.equal((await db.query('update bid_awards set contract_amount=1')).affectedRows,0)
await actor('office')
assert.equal((await db.query('select * from bid_awards')).rows.length,0)
await actor('admin')
await assert.rejects(()=>db.query('update bid_awards set contract_amount=-1'),/check constraint/)
await db.exec('reset role; set role anon')
await assert.rejects(()=>db.query('select * from bid_awards'),/permission denied/)
await db.close()
console.log('Award schema: persistence, role policies, won-only writes, nonnegative amount passed.')
