import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import assert from 'node:assert/strict'
const { PGlite } = await import(pathToFileURL(process.argv[2]).href)
const db = new PGlite()
const id = n => `00000000-0000-4000-8000-${String(n).padStart(12,'0')}`
await db.exec(`create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
create table profiles(id uuid primary key, role text);
create function public.is_admin() returns boolean language sql stable security definer as $$ select role='admin' from profiles where id=auth.uid() $$;
create table bid_reviews(bid_id uuid primary key, version integer, stage text);
grant usage on schema auth to authenticated; grant select on bid_reviews to authenticated;
insert into profiles values('${id(1)}','admin'),('${id(2)}','admin'),('${id(3)}','estimator');
insert into bid_reviews values('${id(10)}',25,'approved');`)
await db.exec(await readFile('supabase/migrations/20261128045637_review_notification_dismissals.sql','utf8'))
const actor = async n => db.exec(`reset role; set role authenticated; set request.jwt.claim.sub='${id(n)}'`)
await actor(1)
await db.query('insert into review_notification_dismissals(bid_id,review_version) values($1,25)',[id(10)])
assert.equal((await db.query('select * from review_notification_dismissals')).rows.length,1)
await assert.rejects(db.query('insert into review_notification_dismissals(user_id,bid_id,review_version) values($1,$2,25)',[id(2),id(10)]),/row-level security/)
await assert.rejects(db.query('insert into review_notification_dismissals(bid_id,review_version) values($1,26)',[id(10)]),/row-level security/)
await actor(2)
assert.equal((await db.query('select * from review_notification_dismissals')).rows.length,0)
assert.equal((await db.query('delete from review_notification_dismissals returning *')).rows.length,0)
await actor(3)
await assert.rejects(db.query('insert into review_notification_dismissals(bid_id,review_version) values($1,25)',[id(10)]),/row-level security/)
await actor(1)
assert.equal((await db.query('select stage from bid_reviews')).rows[0].stage,'approved')
await db.exec('reset role; update bid_reviews set version=26; set role authenticated')
assert.equal((await db.query('select * from bid_reviews r join review_notification_dismissals d on d.bid_id=r.bid_id and d.review_version=r.version')).rows.length,0)
assert.equal((await db.query('delete from review_notification_dismissals returning *')).rows.length,1)
await db.exec('reset role; set role anon')
await assert.rejects(db.query('select * from review_notification_dismissals'),/permission denied/)
console.log('Passed: account isolation, admin-only dismissal, version reappearance, undo, review preserved, anonymous denial.')
await db.close()
