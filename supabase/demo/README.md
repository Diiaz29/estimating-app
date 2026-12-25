# Demo login

A sign-in with made-up jobs, for app store reviewers and for trying screens. It uses **its own Supabase project**: the
real database lets any signed-in person read bids, so a demo login must never exist there.

- Addresses ending in `@demo.spotonbid.com` sign in to the demo project (`src/lib/demo.ts`). Everything else goes to the
  real one. The two never share a session, and signing out of the demo brings back the normal sign-in.
- `seed.sql` holds the made-up jobs. `demo.reset()` puts them all back, dated around today. It **empties every table
  first**, so it refuses to run where it finds any login that isn't a demo one.
- `revisions.sql` holds the prices of the sent and won bids, frozen by the app itself.
- Plan and receipt reading, phone alerts and team logins are off in the demo (`demoFetch`).
- The password stays out of this repository, which is public.

## Turning it on

Costs about $10 a month while the project exists. Ask the owner first.

1. Create a new Supabase project. Do **not** reuse the real one or "Millwork Estimator".
2. In its Auth settings, turn off new sign-ups.
3. Run every file in `supabase/migrations` in order, each in one transaction, then `seed.sql`, then `revisions.sql`.
4. In the project's Users page, add `demo@`, `estimator@`, `pm@` and `office@demo.spotonbid.com`, confirmed, with a strong
   password kept outside the repository. Only `demo@` is needed for app review. The ids have to be the made-up people's,
   so create them with the admin API: `auth.admin.createUser({ id, email, password, email_confirm: true })` with ids
   `00000000-0000-4000-8000-00000000000N`, N = 1 to 4 in the order above.
5. Run `select demo.reset();`. Then turn on `pg_cron` and schedule it nightly, so dates stay current and changes are undone:
   `select cron.schedule('demo-reset', '0 9 * * *', 'select demo.reset()');`
6. Put any receipt picture in the `receipts` bucket at `demo/receipt.jpg`; the made-up receipts all point there.
7. Fill in `DEMO_URL` and `DEMO_KEY` (the publishable key) in `src/lib/demo.ts`, publish the site, and sign in once.

Until step 7 the demo is off, and a demo address is treated like any other. When a migration is added, run it on the demo
project too. To stop the cost, delete the demo project and empty those two values.
