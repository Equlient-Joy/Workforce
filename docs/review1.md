# Workforce application review

Reviewed on 11 December 2026 at commit `6392724` against the [PRD](PRD.md), [TRD](TRD.md), and [deployment guide](DEPLOYMENT.md). Browser checks ran against a disposable local copy with synthetic data, the Pages Function, a Python Worker, and Wrangler's local D1 and R2.

The local Pages preview supports a scripted leave and month-end demo. D1 handled the tested workflows, including approval and payroll state that persisted across browser sessions. Hosting approval depends on a fresh Cloudflare deployment and a hosted smoke test. Several management screens still operate on seeded records.

## Findings

### P1 · Account changes can reuse private data from the previous session

The app keeps one React Query client with a 10-second freshness window. Sign-in and sign-out update the user and CSRF token, and the cache survives both. The salary statement list, request inbox, and notifications use keys shared across accounts. On a shared browser, an account change can leave the previous account's records available to the new screen until a refetch. This is a source finding. Scope protected queries to the authenticated account and cancel and clear them when the session changes. [Query client](../apps/web/src/main.tsx#L8) · [Auth](../apps/web/src/lib/auth.tsx#L65) · [Salary queries](../apps/web/src/pages/PayrollPage.tsx#L35) · [Request inbox](../apps/web/src/pages/RequestsPage.tsx#L31)

### P1 · Pay-run finalization and adjustments can race

Finalization reads pending corrections and unresolved adjustment counts before running its D1 batch. Adding an adjustment also checks the run status before a separate batch that writes the line and updates statement totals. That write does not advance the run version, so the finalization version check cannot detect it. Overlapping writes can finalize a run with a new unresolved item or change totals after finalization. This is a source finding. Enforce the run status and exception conditions in the D1 writes, and make dependent updates and audit events conditional on the successful state change. [Adjustment writes](../apps/api/src/workforce_api/routers/payroll_performance.py#L185) · [Finalization](../apps/api/src/workforce_api/routers/payroll_performance.py#L268)

### P1 · The documented Vite setup rejects browser writes

The browser signed in over Vite, but leave submission returned HTTP 403 with `Origin mismatch`. The Vite proxy rewrites the upstream host to the Worker address while the write guard compares the browser's origin with the request host. Preserve the browser-facing host through the local proxy and retain the origin and CSRF checks. The same leave flow passed through the local Pages Function. [Vite proxy](../apps/web/vite.config.ts#L13) · [Origin check](../apps/api/src/workforce_api/security.py#L93) · [Local setup](DEPLOYMENT.md#local-development)

### P1 · The documented remote reset leaves demo data in place

The reset example drops the migration history table and then reapplies migrations. The domain tables and seeded rows survive that command. The initial migration uses plain `CREATE TABLE` and seeding uses plain `INSERT`, so replay can fail against the existing database. Document and verify a repeatable reset using an isolated demo database. This finding comes from the guide and SQL. [Reset instructions](DEPLOYMENT.md#reset--reseed-remote-demo-database) · [Schema](../apps/api/migrations/0001_initial.sql#L3) · [Seed](../apps/api/migrations/0002_seed.sql#L3)

### P2 · Management screens cover seeded records and leave out setup actions

| Area | Gap in the browser workflow |
|---|---|
| People and admin | The directory supports search and archiving. Employee creation, editing, the org chart, and role assignments have API routes without corresponding screens. [Directory](../apps/web/src/pages/PeoplePage.tsx#L139) · [People API](../apps/api/src/workforce_api/routers/people.py#L114) · [Settings](../apps/web/src/pages/SettingsPage.tsx#L68) |
| Work and staffing | New tasks use a fixed project and medium priority and assign the creator. A manager can change the owner afterward. The schedule and recurring tabs show records, and schedule edits and template creation are API-only. [Task form](../apps/web/src/pages/WorkPage.tsx#L53) · [Work tabs](../apps/web/src/pages/WorkPage.tsx#L299) · [Work API](../apps/api/src/workforce_api/routers/work.py#L302) |
| Payroll and performance | Finance can resolve, finalize, and export a seeded run. The UI lacks a prepare-run action and selects a fixed run ID initially. Managers submit a seeded review with fixed feedback and preloaded evidence, with fields for outcomes and rating. [Payroll UI](../apps/web/src/pages/PayrollPage.tsx#L11) · [Prepare API](../apps/api/src/workforce_api/routers/payroll_performance.py#L80) · [Review submission](../apps/web/src/pages/PeoplePage.tsx#L92) |
| Office operations | Existing checklists and policy acknowledgements are available in People. Starting a checklist or publishing a policy version requires the API. Tickets have create and resolve controls, while the API also provides comments and assignment. [People UI](../apps/web/src/pages/PeoplePage.tsx#L233) · [Office API](../apps/api/src/workforce_api/routers/office_services.py#L108) · [Lifecycle and policies API](../apps/api/src/workforce_api/routers/office_services.py#L400) |

### P2 · Insights show the issue but leave the next action to the user

Leave impact renders task titles as text. Payroll exceptions say “open in Requests” without opening the correction. The staffing scenario uses a seeded team and a fixed task and alternate owner. Add links that select the underlying record, and populate scenario choices from the current team and tasks. This would connect coverage and payroll findings to the actions in the PRD. [Leave impact](../apps/web/src/pages/RequestsPage.tsx#L230) · [Payroll exception](../apps/web/src/pages/PayrollPage.tsx#L144) · [Scenario inputs](../apps/web/src/pages/ReportsPage.tsx#L24)

### P2 · The browser suite needs a repeatable setup and a stronger payroll check

`npm run test:e2e` calls Playwright, but `@playwright/test` is absent from the manifest and lockfile. The payroll spec stopped because `Payroll` matched both the navigation link and `Open Payroll`. Its script also skips the actual reviewer finalization and checks the already finalized November statement. Use a declared Playwright dependency, an exact selector, and a fresh seed to test that a different reviewer finalizes the draft and the employee can open the resulting statement. [Package scripts](../apps/web/package.json#L6) · [Payroll spec](../apps/web/tests/e2e/payroll_flow.spec.ts#L3)

## Verification

| Check | Result |
|---|---|
| React build | `npm run build` passed. Vite reported one 782 kB minified JavaScript bundle (223 kB gzip). |
| Backend suite | 15 passed. The suite uses in-memory SQLite through a fake D1 adapter and a fake R2 bucket. [Test fixtures](../apps/api/tests/conftest.py#L100) |
| Pages routing and browser suite | The initial local Pages preview returned 503 when forwarding to the Worker. A later health probe returned 200 and subsequent browser flows reached the Worker. With Playwright supplied in the disposable copy, two specs passed and the payroll spec stopped at the link selector. The office-services spec checked a seeded ticket and report-table presence. |
| Leave and mobile | Submitted leave from a 390 px viewport, saw the coverage warning as manager, and approved by keyboard. The request remained visible after reload. Seven employee routes fit the 390 px viewport in a separate render check. |
| Payroll | The preparer could resolve the adjustment and was blocked from finalizing. A manager approved the pending attendance correction. A different finance reviewer finalized December. A fresh session showed the finalized run, the CSV returned 200, and the employee opened the new December statement. |
| Expenses and insights | Uploaded a synthetic receipt to local R2, submitted the claim, and read back the same bytes. Staffing and bonus-pool previews returned 200 and rendered results. |

Hosted Pages writes and deep links, concurrent decisions on remote D1, deployed Cron, and CPU measurements remain open. The review sampled the main flows against the PRD. Full end-to-end coverage for the other workflows, including review-to-bonus, shift swaps, lifecycle, and calendar revocation, remains open. [TRD verification criteria](TRD.md#5-delivery-and-verification)
