# CLAUDE.md

Guidance for Claude Code when working in this repo. See `README.md` for setup/deploy and
`Millwork_Estimating_App_Build_Plan.md` for the original product spec.

## What this is

A millwork shop's estimating + bid-tracking app: React 19 + Vite + Tailwind on the front, Supabase
(Postgres + Auth + RLS + Storage + Edge Functions) on the back. It replaces a pricing spreadsheet
(ESTIMATING_FORM_V9). Milestones M0–M6 are all shipped.

**Core principle: nothing about pricing is hardcoded.** Every rate, markup, threshold, and factor
lives in the `settings` table (edited on the Settings page) or a library. The pricing engine reads
them by key. When adding a pricing behavior, add a setting — don't inline a constant.

## Commands

- `npm run dev` — dev server (needs `.env` with Supabase URL + anon key).
- `npm test` — Vitest suite (`src/lib/*.test.ts`). Pure-logic modules only; no DB, no DOM.
- `npm run build` — `tsc -b` (**strict mode on**) then Vite build. Keep both green.
- `npm run lint` — oxlint.

## Where things live

- `src/App.tsx` — all routes. Auth gate + role gating via `src/lib/auth.tsx`.
- `src/lib/pricing.ts` — **the heart of the app.** Pure functions: `buildContext`, `priceLine`,
  `priceBid`, `resolveMaterialId`. Implements build-plan §5 (materials × BOM ratios × markups,
  labor at shop rate, 8 job-level adders, cost/margin side, staleness/blank-cost warnings).
- `src/lib/types.ts` — all domain types (mirror the DB schema).
- `src/lib/schedule.ts` — business-day date math for the production schedule.
- `src/lib/format.ts` — money/cost/phone formatting, setting display transforms, `nextJobNumber`.
- `src/lib/branding.ts` — company logo URL (from the `branding` storage bucket).
- `src/pages/PlanRoom.tsx` — the plan viewer. `src/components/PlanViewer.tsx` draws and moves one sheet, `src/lib/planView.ts`
  is its tested maths, `src/lib/planMarks.ts` saves scales and measurements (in the sheet's own units, before turning or
  zooming), and `src/lib/pdf.ts` is the only place that sets up pdf.js.
- `src/pages/Finances.tsx` — the page named "Accounting" on screen, admin-only, read from QuickBooks. `src/lib/finances.ts` is its tested maths. Three
  admin-only server functions feed it: `quickbooks-connect` (signing in, disconnecting; back at `/quickbooks`) and `read-books` (GET only, never writes). `send-jobs` is the only one that
  writes: it puts the job, and a corrected category or note (`ChargeDetails.tsx`), on a purchase, bill or vendor credit line when an admin presses Send, and nothing else (`_shared/tagging.ts`).
  They share `supabase/functions/_shared`: `quickbooks.ts` (tokens, encrypted in the one-row `quickbooks_connection` table) and `books.ts` (QuickBooks'
  answers into the page's figures, tested in `src/lib/quickbooks.test.ts`). Keys are the secrets `QUICKBOOKS_CLIENT_ID` and `QUICKBOOKS_CLIENT_SECRET`.
  `src/lib/bookLinks.ts` matches QuickBooks jobs to SpotOn jobs by id (`quickbooks_job_links`, admins only); a job's Costs page
  (`Actuals.tsx`) is `JobMoney.tsx` (contract, paid, spent, profit; admins only) above `JobCosts.tsx` (one list of costs that opens to receipts and hours).
- `src/lib/chargeJobs.ts` — "Which job was this for?" on Accounting's No job yet tab and the Dashboard: QuickBooks charges with no job, the job each
  one probably was (from receipts and notes), and the bookkeeper's spreadsheet. Answers are in `charge_jobs` (admins only); Send to QuickBooks is
  `SendJobs.tsx` and `src/lib/sendJobs.ts`; each send is logged in `quickbooks_job_sends`.
  A receipt added while editing one (`PurchaseReceipt.tsx`) is an ordinary receipt with `quickbooks_charge_id` set; it may have no job yet, and a
  database trigger on `charge_jobs` moves it when the job is picked, changed or undone.
  Receipts already in the app are linked the same way: one at a time in the edit window, or every sure match at once (`LinkReceipts.tsx`).
- `src/pages/Receipts.tsx` — adding receipts (dropped in `ReceiptDrop.tsx`, then read by `read-receipt`) and the expense report. The rows are `src/components/ReceiptList.tsx`, editing one is
  `ReceiptDetails.tsx` (each field saves by itself), and `src/lib/receiptList.ts` is the tested filtering and grouping.
- `src/lib/bookCategories.ts` and `CategorySelect.tsx` — receipts and card charges are filed under QuickBooks' own category names, from the
  `quickbooks_categories` table. Names are QuickBooks' with every word capitalized; never reword one; its `job_cost` says which line of a job's estimate it counts against.
- `src/components/SpendingRing.tsx` — the open ring that splits an amount by category: spending on Finances, the price on a bid's
  Estimate, money spent on a job's Costs. `src/lib/ring.ts` is its tested geometry, `src/lib/moneyParts.ts` splits a price or a job.
- `src/components/EstimateTotal.tsx` — the one price card beside a bid's rooms: total, profit, breakdown and the review step. Say each number once there;
  a room's less used settings stay behind its Room details button in `Estimate.tsx`.
- `src/components/FrontDoor.tsx` — the page behind signing in and choosing a first password (`src/front-door.css`). Its colors, and the phone's unlock
  screen's, come from the same block in `src/look.css` as the rest of the app.
- `src/components/RollingMoney.tsx` — wraps every large dollar amount (20px and up) so its digits roll into place. Use it for new ones, never on
  customer documents or the total under the Jobs title. `src/lib/rollDigits.ts` is its tested logic.
- `src/text-effects.css` — the few text effects: `Found.tsx` highlights what was searched for (use it in every searchable list), `CopyButton.tsx` says
  "Copied" on itself, and `src/lib/useOpenUp.ts` opens text at `--size-huge` once. Don't add one that only decorates.
- `src/lib/useLiquidTabs.ts` — the blob that carries the highlight between filled-in tabs, on every such row without per-page code. `src/lib/liquid.ts` is its tested shape.
- `src/components/PhoneApp.tsx` — what only the phone app does on every page: keeps a price-free copy of active jobs for when there is no signal
  (`src/lib/savedJobs.ts`, shown by `mobile/web/offline.html`, which ships inside the app), asks about files shared into the app
  (`src/lib/sharedFiles.ts`) and follows the icon shortcuts (`src/lib/appShortcuts.ts`). In a browser it does nothing.
- `src/lib/aiReading.ts` — in the phone app, anything that sends a person's files to an AI service asks `mayReadFiles` first (an Apple rule); the question and
  its switch are `AiReading.tsx`. Keep `public/privacy.html` true when a feature sends information somewhere new.
- `src/pages/*` — one file per screen; `src/pages/libraries/*` for the library screens.
- `src/components/*` — shared UI (Layout, LibraryBits with staleness badges, ConfirmDialog, etc.).
- `supabase/migrations/*` — ordered SQL (0001–0017). Each adds tables + RLS. Add new migrations,
  never edit applied ones.
- `supabase/functions/read-plans` — reads a plan set for the New bid form and works out the drive from the shop. The
  browser (`src/lib/readPlans.ts`) opens the PDF and sends text plus a few sheet pictures; nothing is saved until the
  person creates the bid. Deploy it separately from the site.
- `supabase/functions/{create-user,delete-user}` — admin-only Edge Functions (service-role) behind
  the Team page.

## Key domain concepts (get these right)

- **Pricing units.** Assemblies price per **EA** (cabinets — labor/BOM per box) or per **LF**
  (tops, trim, panels). Takeoff can be entered in feet and converted via `typical_width_in`.
- **Finish slots.** BOM rows reference either a concrete `material_id` or a **slot**
  (`CABINET_LAM`, `PLAM 1–4`, `SS 1–4`). Each bid assigns a finish to each used slot
  (`bid_finishes`); pricing resolves the slot → finish cost. Unassigned used slots raise warnings.
- **Material override precedence** (`resolveMaterialId`): **per-room (`area_material_overrides`)
  beats job-wide (`bid_material_overrides`) beats the standard material.** Preserve this order in
  any code that resolves materials (pricing, order sheet, proposal, snapshots).
- **Areas are first-class.** A bid has areas (rooms), each with line items, a `multiplier`
  ("typ of ×N"), and an `is_alternate` flag. **Alternates are excluded from the base bid** and
  totaled separately — check `is_alternate` whenever you aggregate.
- **Adders** are 8 per-bid toggles (`bid.adders`): install, delivery, design, punch, per_diem,
  lodging, general_conditions, insurance. Distance/LF thresholds gate several of them.
- **Snapshots are immutable.** `revisions.snapshot` is a frozen JSON of resolved prices + rates +
  settings, written by "Snapshot Rn" in `Estimate.tsx`. `RevisionView` and `Proposal` render the
  snapshot **verbatim and never recompute.** A sent number must never silently drift when library
  prices change. Don't add code that recalculates a locked revision.
- **Two-sided math.** Every bid computes a price side (customer) and a cost side (materials at cost,
  labor at cost rate, subs at quote, direct expenses) so margin % shows live. Note in `priceBid`:
  overhead is computed for display but **not** subtracted from profit (salaried labor already
  carries it — matches V9's BUDGET).
- **Validation.** Any line touching a blank-cost or stale (> `price_staleness_days`) material/finish
  raises a `Warning`. Surface these; don't let silent zeros through.

## Roles & security

Roles: `admin`, `estimator`, `pm`, `viewer` (`src/lib/auth.tsx` exposes `isAdmin`, `canEdit`,
`canSchedule`). RLS enforces the same tiers server-side — UI gating is not the security boundary.
Admins have a "view as" role preview (UI only). Cost/margin figures are admin-visible.

**Costs and profit are locked in the database**, not just hidden (`20261223040000_lock_profit_data.sql`):
read revisions through the `revision_records` view (via `readRevisions`), never `select('*')` on
`revisions`. `cost_shop_rate`, `cost_labor_share` and `overhead_*` settings and `change_order_costs` return no
rows for anyone but admin/office, so an estimator's browser prices without them and database triggers complete the
cost side on save. If you change how `priceBid` computes cost, change those triggers too and run
`scripts/test-profit-lock.mjs`, which checks that both sides agree.

**The shop login can't read any price** (`20261226201000_lock_prices_from_shop.sql`). Tables with a dollar amount return
no rows for it; it reads the price-free views from `20261226200000_shop_price_free_copies.sql` instead. On a page the shop
can open, read those tables through `priceFree()` (`src/lib/priceFree.ts`) and name the columns. Its pages are listed in
`shopMenu` and `shopDetour`. A new table with prices needs `private.can_read_prices()` in its read policy.

## Conventions

- TypeScript strict is on; keep it clean (no new `any`, handle nulls). `tsc -b` must pass.
- Text on screen uses six sizes only, set as `--size-*` in `src/base.css` (12, 14, 16, 20, 28 and one extra-large). Don't add a new
  pixel size. Customer documents (`.light-doc`) keep their own.
- Hover effects go only on things that do something when clicked, never on plain cards or table rows.
- A page is never one big card. Long lists use `open-list` with `ListGroup` (`src/components/ListBits.tsx`): tabs, search and column names sit on
  the page and each group of rows is a card. Other pages use `Panel` cards laid out with `split` (`src/panels.css`).
- Every checkbox is a plain `<input type="checkbox">`, drawn once in `src/look.css`. Don't size or color one on its page.
- New buttons use `index-primary` or `index-secondary`, so they share the same colors, hover lift and press as the rest. Don't style one from scratch.
- Pricing/schedule/format logic goes in `src/lib` as pure functions **with tests** — that's the
  tested core. Components stay thin.
- Money is handled in dollars (numbers); format only at display via `fmtMoney`/`fmtCost`.
- Cross-check any pricing-touching change against `src/lib/pricing.test.ts` and a known job's
  totals before/after.
