# Workforce UI redesign handoff

The completed redesign is on `ui-changes` in the `ui-changes/Workforce` worktree. Application commit `4343fbe` includes the final fixes on top of the navigation, management, and role checks in `4a820c8`. The branch is ready for review on local Cloudflare Pages.

## Try the demo

Open the [local sign-in page](http://127.0.0.1:8788/login). If the preview has stopped, start the Python Worker and Pages from this worktree using the [local development guide](DEPLOYMENT.md#local-development).

| Where | What to try |
| --- | --- |
| Today and Work | Choose employee Aarav Sharma. Open a task, post a comment, change its status, and reload. Today also handles clock actions, attendance corrections, and leave. Managers can review eligible approvals in place. |
| People and Requests | Search the directory, open a profile, and press Escape to return to the same row. Use Requests for approvals, help desk, expenses with receipts, and equipment. Available actions follow the signed-in role. |
| Payroll | On a fresh seed, preparer Devendra Joshi can resolve the December adjustment and follow the attendance blocker into Requests. After manager Priya Nair approves the correction, reviewer Neha Kapoor can finalize the run. Aarav can then open his own statement from the account menu and print it. |
| Reports and Settings | Compare report charts with their data tables, follow a record link, or run a staffing or bonus scenario. Settings groups calendar, access, and integration controls, including Slack and Teams digest previews. |

## Implementation and verification

The shell uses bottom navigation below 768px, an icon rail from 768px, and a labeled sidebar from 1200px. Record details use a dialog on smaller screens and a split view on desktop. Start with [AppShell](../apps/web/src/components/AppShell.tsx) and [DetailPanel](../apps/web/src/components/DetailPanel.tsx) for changes to these behaviors.

- The React production build passed with `npm run build` in `apps/web`. All 17 backend tests passed with `uv run --no-sync pytest -q` in `apps/api`.
- All 12 Playwright tests passed against local Pages, the Python Worker, D1, and R2. The suite changes seeded records, including finalizing the December payroll. For a fresh run, point `BASE_URL` at a separate, freshly seeded local Pages/Worker pair and run `npm run test:e2e` in `apps/web`. The verification run used port 8798 for this pair.
- A Chromium sweep checked 56 route and viewport combinations for page overflow and browser errors. Regression tests cover keyboard focus restoration, reduced motion, account switching, receipt round trips, and report totals. [Browser tests](../apps/web/tests/e2e)
- The December salary statement printed as a single A4 page from 360px and 1440px windows. Both PDFs contained the same employee, amounts, and approver. The payroll test also checks the paper layout during Chromium's PDF generation. [Payroll test](../apps/web/tests/e2e/payroll_flow.spec.ts)

Verification covered the local Cloudflare stack. Hosted deployment remains unverified.

## Continuation prompt

> Continue in the Workforce `ui-changes` worktree. Read `docs/ui-handoff.md`, open the local Pages preview, and use the demo workflows there to reproduce my next UI feedback. Make the change on this branch and rerun the relevant checks. If you delegate to the `agy` CLI, explicitly tell it to work alone without subagents.
