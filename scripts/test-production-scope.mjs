// Isolated PostgreSQL-compatible PGlite test; never reads/writes live data.
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const {PGlite}=await import(pathToFileURL(process.argv[2]).href)
const db=new PGlite()
const id=n=>`00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
await db.exec(`
create role anon; create role authenticated; create schema auth; create schema private;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid',true),'')::uuid $$;
create function public.role_of() returns text language sql stable as $$ select current_setting('test.role',true) $$;
create function public.can_edit() returns boolean language sql stable as $$ select public.role_of() in ('admin','estimator') $$;
create table bids(id uuid primary key,status text);
create table revisions(bid_id uuid references bids(id), rev_number int, snapshot jsonb);
create table change_orders(id uuid primary key,bid_id uuid references bids(id),status text,amount numeric,prior_contract numeric);
grant usage on schema auth,private to authenticated;
grant select on bids,revisions to authenticated;
insert into bids values('${id(1)}','won'),('${id(2)}','won');
`)
const apply=name=>readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8').then(s=>db.exec(s))
await apply('20261210193000_bid_awards.sql')
const areas=[{id:id(10),bid_id:id(1),name:'Base',is_alternate:false},{id:id(11),bid_id:id(1),name:'Storage',is_alternate:true},{id:id(12),bid_id:id(1),name:'Unaccepted storage',is_alternate:true},{id:id(13),bid_id:id(1),name:'CO room',is_alternate:true,change_order_id:id(40)}]
const display=areas.map(a=>({name:a.name,is_alternate:a.is_alternate,change_order:!!a.change_order_id}))
const options=[{key:'1',label:'Storage',amount:100}]
await db.query('insert into revisions values($1,2,$2)',[id(1),{areas,display:{areas:display}}])
await db.query('insert into bid_awards(bid_id,revision_number,proposal_amount,selected_options,contract_amount) values($1,2,1000,$2,1100)',[id(1),JSON.stringify(options)])
await apply('20261210201739_accepted_production_scope.sql')
const scope=async()=> (await db.query('select * from bid_production_scope where bid_id=$1',[id(1)])).rows[0]
assert.deepEqual(await scope(),{bid_id:id(1),accepted_option_ids:[id(11)],excluded_option_ids:[id(12)],unresolved_options:[]})
async function actor(role){await db.exec(`reset role; select set_config('test.uid','${id(90)}',false),set_config('test.role','${role}',false); set role authenticated;`)}
await actor('office')
assert.equal((await scope()).accepted_option_ids[0],id(11))
assert.equal((await db.query('select * from bid_awards')).rows.length,0)
await assert.rejects(()=>db.query("update bid_production_scope set accepted_option_ids='{}'"),/permission denied/)
await assert.rejects(()=>db.query('select private.refresh_awarded_production_scope(null::public.bid_awards)'),/permission denied/)
await actor('estimator')
await db.query('update bid_awards set selected_options=$1 where bid_id=$2',[JSON.stringify([{key:'2',label:'Unaccepted storage',amount:200}]),id(1)])
assert.deepEqual((await scope()).accepted_option_ids,[id(12)])
assert.deepEqual((await scope()).excluded_option_ids,[id(11)])
await db.query('update bid_awards set selected_options=$1 where bid_id=$2',[JSON.stringify([{key:'3',label:'CO room',amount:200}]),id(1)])
assert.deepEqual((await scope()).accepted_option_ids,[])
assert.deepEqual((await scope()).unresolved_options,['CO room'])
await db.query('update bid_awards set selected_options=$1 where bid_id=$2',[JSON.stringify(options),id(1)])
await db.exec('reset role; delete from revisions')
await actor('estimator')
await db.query('update bid_awards set contract_amount=1150 where bid_id=$1',[id(1)])
assert.deepEqual((await scope()).accepted_option_ids,[id(11)])
await db.exec('reset role; set role anon')
await assert.rejects(()=>db.query('select * from bid_production_scope'),/permission denied/)
await db.close()
console.log('Production scope backfill, option selection, excluded COs, stable mappings, office read, private contract and write permissions passed.')
