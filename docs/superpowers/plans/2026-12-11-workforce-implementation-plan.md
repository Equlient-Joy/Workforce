# Workforce Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build and deploy Workforce, a full-stack office-management demo (assignments, staffing, attendance, leave, payroll, reviews/bonuses, office services, lifecycle, integrations, reports/scenarios) on Cloudflare Pages + Python FastAPI Worker + D1 + R2.

**Architecture:** A React 19 SPA (`apps/web`) served from Cloudflare Pages routes `/api/*` via a thin TypeScript Pages Function (`API` service binding) to a private Python FastAPI Worker (`apps/api`, `workers_dev: false`). Business state, sessions, audit events, and outbox/delivery records live in D1 using atomic `batch()` conditional writes; receipts and policy files live in private R2; a Cron Trigger processes recurring tasks, notifications, and Slack/Teams digests in `Asia/Kolkata`.

**Tech Stack:**
- **Frontend:** React 19, TypeScript, Vite, Tailwind CSS, shadcn/ui (Radix), React Router, TanStack Query, Recharts (shadcn chart + matching accessible tables)
- **Edge Proxy:** Cloudflare Pages Functions (`functions/api/[[path]].ts`), `_routes.json`, `wrangler.jsonc`
- **Backend:** Python 3.13+, FastAPI, Cloudflare `workers` ASGI adapter (`python_workers`), `uv` + `pywrangler`
- **Storage & Jobs:** Cloudflare D1 (SQLite migrations + atomic `batch()`), Cloudflare R2, Workers Cron Triggers

**Delivery Milestones (from TRD §5):**
- **Phase 0 (Tasks 1–3):** Workspace, Cloudflare Pages/Worker scaffolding, D1 schema & deterministic synthetic seed
- **Phase 1 (Tasks 4–6):** Auth, RBAC, CSRF, audit/notification core, People & Organization APIs
- **Phase 2 / Milestone 1 — Daily Office Workflow (Tasks 7–10):** Work tasks/comments, Shifts/Attendance/Leave, Shared Requests & Approvals, Frontend shell + Today/Work/People/Requests views
- **Phase 3 / Milestone 2 — Month-End & Decisions (Tasks 11–14):** Salary/Pay Runs/Adjustments/CSV, Reviews & Bonus Proposals, Reports & Read-only Scenarios, Payroll/Performance/Reports UI
- **Phase 4 / Milestone 3 — Full Office Demo (Tasks 15–18):** Onboarding/Offboarding & Policies, Help Desk/Expenses/Equipment Loans/Attachments, Recurring Tasks/Shift Swaps/ICS/Webhooks/Cron, Remaining UI
- **Phase 5 (Tasks 19–21):** Full backend verification, Playwright E2E + a11y + mobile tests, Cloudflare remote provisioning, deployment & hosted smoke test

---

## File Structure

```text
Workforce/
├── docs/
│   ├── PRD.md
│   ├── TRD.md
│   └── superpowers/plans/2026-12-11-workforce-implementation-plan.md
├── apps/
│   ├── api/
│   │   ├── pyproject.toml
│   │   ├── wrangler.jsonc
│   │   ├── migrations/
│   │   │   ├── 0001_initial.sql
│   │   │   └── 0002_seed.sql
│   │   ├── scripts/
│   │   │   └── seed_r2.py
│   │   ├── src/workforce_api/
│   │   │   ├── __init__.py
│   │   │   ├── main.py              # FastAPI app + WorkerEntrypoint (fetch + scheduled)
│   │   │   ├── db.py                # D1 FFI boundary, batch(), Decimal/paise & IST date helpers
│   │   │   ├── security.py          # Password hash, session cookies, CSRF, Origin, RBAC, rate limit
│   │   │   ├── audit.py             # Shared batch helpers for audit_events + notifications
│   │   │   ├── jobs.py              # Cron: recurring tasks, notification dispatch, Slack/Teams digests
│   │   │   └── routers/
│   │   │       ├── auth.py
│   │   │       ├── people.py        # Orgs, teams, employees, reporting tree, calendars/holidays
│   │   │       ├── work.py          # Projects, tasks, comments/@mentions, recurring templates, shifts
│   │   │       ├── attendance_leave.py # Clock-in/out, exceptions, leave balances & requests
│   │   │       ├── requests.py      # Shared inbox, approvals, attendance corrections, shift swaps
│   │   │       ├── payroll_performance.py # Salaries, pay runs, statements, reviews, bonus proposals
│   │       │       ├── office_services.py # Onboarding/offboarding, policies, tickets, expenses, assets/loans
│   │       │       ├── attachments.py   # R2 authorized upload/download
│   │       │       ├── integrations.py  # .ics calendar feed/tokens, Slack/Teams settings & previews
│   │       │       └── reports_scenarios.py # Permission-scoped reports + read-only scenarios
│   │   └── tests/
│   │       ├── conftest.py          # Local D1/Miniflare or SQLite-compatible D1 shim + ASGI client
│   │       ├── test_auth_rbac.py
│   │       ├── test_work_attendance_leave.py
│   │       ├── test_concurrency_swaps.py
│   │       ├── test_payroll_bonuses.py
│   │       ├── test_office_services_attachments.py
│   │       └── test_integrations_reports.py
│   └── web/
│       ├── package.json
│       ├── tsconfig.json
│       ├── vite.config.ts           # Dev proxy /api -> local pywrangler dev
│       ├── wrangler.jsonc           # Pages config + API service binding
│       ├── public/_routes.json      # Include /api/* only
│       ├── functions/api/[[path]].ts # Forward /api/* to env.API
│       ├── src/
│       │   ├── main.tsx
│       │   ├── App.tsx              # Router: /today, /work, /people, /requests, /reports, /settings
│       │   ├── lib/api.ts           # Typed fetch wrapper with CSRF header + error normalization
│       │   ├── lib/auth.tsx         # Session context + role helpers + demo account switcher
│       │   ├── components/
│       │   │   ├── AppShell.tsx     # Primary nav, mobile bar, notification bell, env/mode badge
│       │   │   ├── ChartWithTable.tsx # Recharts wrapper + synchronized accessible <table>
│       │   │   └── ui/              # shadcn/ui primitives
│       │   └── pages/
│       │       ├── LoginPage.tsx
│       │       ├── TodayPage.tsx    # My Day / Team Today / Operations
│       │       ├── WorkPage.tsx     # Tasks (List + Board), Recurring Templates, Team Schedule & Swaps
│       │       ├── PeoplePage.tsx   # Directory, Org Tree, Employee Detail, Onboarding/Offboarding, Policies
│       │       ├── RequestsPage.tsx # Shared Approvals Inbox + Help Desk + Expenses + Loans
│       │       ├── ReportsPage.tsx  # Reports + Manager & Finance Scenario simulators
│       │       ├── PayrollPage.tsx  # Pay Runs, Exceptions, Bonus Review, Statement Print View
│       │       └── SettingsPage.tsx # Calendars/.ics, Slack/Teams Digests & Preview, Org Admin
│       └── tests/e2e/
│           ├── leave_flow.spec.ts
│           ├── payroll_flow.spec.ts
│           └── office_services.spec.ts
```

---

## Phase 0: Foundation, Cloudflare Bindings & D1 Schema

### Task 1: Initialize Monorepo, Python Worker (`apps/api`), and Pages Proxy (`apps/web`)

**Files:**
- Create: `apps/api/pyproject.toml`
- Create: `apps/api/wrangler.jsonc`
- Create: `apps/api/src/workforce_api/__init__.py`
- Create: `apps/api/src/workforce_api/main.py`
- Create: `apps/web/package.json`
- Create: `apps/web/vite.config.ts`
- Create: `apps/web/wrangler.jsonc`
- Create: `apps/web/public/_routes.json`
- Create: `apps/web/functions/api/[[path]].ts`

- [ ] **Step 1: Create `apps/api/pyproject.toml` and `apps/api/wrangler.jsonc`**

```toml
# apps/api/pyproject.toml
[project]
name = "workforce-api"
version = "0.1.0"
requires-python = ">=3.13"
dependencies = [
    "fastapi>=0.115.0",
]

[dependency-groups]
dev = [
    "workers-py",
    "workers-runtime-sdk",
    "pytest>=8.3.0",
    "httpx>=0.27.0",
]
```

```jsonc
// apps/api/wrangler.jsonc
{
  "$schema": "https://raw.githubusercontent.com/cloudflare/workers-sdk/main/packages/wrangler/config-schema.json",
  "name": "workforce-api",
  "main": "src/workforce_api/main.py",
  "compatibility_date": "2026-12-01",
  "compatibility_flags": ["python_workers"],
  "workers_dev": false,
  "preview_urls": false,
  "vars": {
    "APP_ENV": "local",
    "BUSINESS_TIMEZONE": "Asia/Kolkata",
    "INTEGRATION_MODE": "preview",
    "MAX_ATTACHMENT_BYTES": "5242880"
  },
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "workforce-db",
      "database_id": "00000000-0000-0000-0000-000000000000",
      "migrations_dir": "migrations"
    }
  ],
  "r2_buckets": [
    {
      "binding": "FILES",
      "bucket_name": "workforce-files"
    }
  ],
  "triggers": {
    "crons": ["*/15 * * * *"]
  }
}
```

- [ ] **Step 2: Create minimal FastAPI Worker entrypoint**

```python
# apps/api/src/workforce_api/main.py
from fastapi import FastAPI, Request
from workers import WorkerEntrypoint, asgi

app = FastAPI(title="Workforce API", version="1.0.0", openapi_url="/api/v1/openapi.json")

@app.get("/api/v1/health")
async def health(request: Request):
    env = request.scope["env"]
    return {
        "status": "ok",
        "environment": getattr(env, "APP_ENV", "local"),
        "integration_mode": getattr(env, "INTEGRATION_MODE", "preview"),
        "timezone": getattr(env, "BUSINESS_TIMEZONE", "Asia/Kolkata"),
    }

class Default(WorkerEntrypoint):
    async def fetch(self, request):
        return await asgi.fetch(app, request, self.env)

    async def scheduled(self, controller, env, ctx):
        # Wired in Task 17
        return None
```

- [ ] **Step 3: Create `apps/web` Vite + Pages Function service binding proxy**

```jsonc
// apps/web/wrangler.jsonc
{
  "$schema": "./node_modules/wrangler/config-schema.json",
  "name": "workforce-web",
  "pages_build_output_dir": "./dist",
  "compatibility_date": "2026-12-01",
  "services": [
    {
      "binding": "API",
      "service": "workforce-api"
    }
  ]
}
```

```json
// apps/web/public/_routes.json
{
  "version": 1,
  "include": ["/api/*"],
  "exclude": []
}
```

```ts
// apps/web/functions/api/[[path]].ts
interface Env {
  API: Fetcher;
}

export const onRequest: PagesFunction<Env> = async (context) => {
  return context.env.API.fetch(context.request);
};
```

```ts
// apps/web/vite.config.ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": path.resolve(__dirname, "./src") } },
  server: {
    proxy: {
      "/api": { target: "http://127.0.0.1:8787", changeOrigin: true },
    },
  },
});
```

- [ ] **Step 4: Install dependencies & verify Worker + Web dev boot**

Run:
```bash
cd apps/api && uv sync && uv run pywrangler --version
cd ../web && npm create vite@latest . -- --template react-ts || npm install && npm install react-router-dom @tanstack/react-query recharts lucide-react
```
Expected: `uv sync` resolves `fastapi` and `workers-py`; `npm run build` outputs `apps/web/dist/` without `404.html`.

- [ ] **Step 5: Commit**
```bash
git init && git add . && git commit -m "chore: scaffold python worker api and pages frontend"
```

---

### Task 2: Author D1 Core & Domain Schema Migration (`0001_initial.sql`)

**Files:**
- Create: `apps/api/migrations/0001_initial.sql`

- [ ] **Step 1: Write `0001_initial.sql` with all tables, FKs, checks, and indexes**

Key invariants enforced in SQL:
- `PRAGMA foreign_keys = ON;`
- Unique `(org_id, local_date)` on `holidays`; `(org_id, employee_id, local_date)` on `shifts` and `attendance_days`.
- Unique `(recurring_template_id, scheduled_date)` where `recurring_template_id IS NOT NULL` on `tasks`.
- Unique `(org_id, period_month)` on `pay_runs`; unique `(pay_run_id, employee_id)` on `pay_statements`.
- Partial unique index `idx_loans_active_asset ON equipment_loans(asset_id) WHERE status IN ('approved', 'issued')` preventing concurrent loans.
- Unique `(job_kind, idempotency_key)` on `delivery_attempts`; unique `(org_id, idempotency_key)` on `requests`.
- Money stored strictly as `INTEGER` paise (`monthly_base_paise`, `amount_paise`, `budget_paise`, etc.).
- Composite indexes for `(org_id, status, created_at)` on `requests`, `(org_id, employee_id, local_date)` on `attendance_days`, `(recipient_account_id, read_at)` on `notifications`.

```sql
-- apps/api/migrations/0001_initial.sql (abbreviated structural contract; write full DDL with all columns/checks)
PRAGMA foreign_keys = ON;

CREATE TABLE organizations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  currency TEXT NOT NULL DEFAULT 'INR',
  created_at TEXT NOT NULL
);

CREATE TABLE work_calendars (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  working_days_json TEXT NOT NULL, -- e.g. '[1,2,3,4,5]' (ISO weekday)
  shift_start_local TEXT NOT NULL DEFAULT '09:30',
  shift_end_local TEXT NOT NULL DEFAULT '18:30'
);

CREATE TABLE holidays (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  local_date TEXT NOT NULL,
  name TEXT NOT NULL,
  UNIQUE (org_id, local_date)
);

CREATE TABLE teams (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  min_staff_per_day INTEGER NOT NULL DEFAULT 2 CHECK (min_staff_per_day >= 0),
  lead_employee_id TEXT
);

CREATE TABLE employees (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  team_id TEXT NOT NULL REFERENCES teams(id),
  employee_code TEXT NOT NULL,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL,
  title TEXT NOT NULL,
  manager_id TEXT REFERENCES employees(id),
  start_date TEXT NOT NULL,
  end_date TEXT,
  status TEXT NOT NULL CHECK (status IN ('active', 'archived')),
  phone TEXT,
  work_location TEXT NOT NULL DEFAULT 'Office',
  UNIQUE (org_id, employee_code),
  UNIQUE (org_id, email)
);

CREATE TABLE accounts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  employee_id TEXT NOT NULL UNIQUE REFERENCES employees(id),
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  failed_attempts INTEGER NOT NULL DEFAULT 0,
  locked_until TEXT
);

CREATE TABLE role_assignments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  role TEXT NOT NULL CHECK (role IN ('employee','manager','hr','finance','office_services','org_admin')),
  scope_type TEXT NOT NULL CHECK (scope_type IN ('org','team','queue')),
  scope_id TEXT
);

CREATE TABLE sessions (
  id TEXT PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES accounts(id),
  token_digest TEXT NOT NULL UNIQUE,
  csrf_token TEXT NOT NULL,
  expires_at TEXT NOT NULL,
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE calendar_tokens (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  account_id TEXT NOT NULL REFERENCES accounts(id),
  token_digest TEXT NOT NULL UNIQUE,
  scope TEXT NOT NULL CHECK (scope IN ('personal','team','org')),
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  team_id TEXT NOT NULL REFERENCES teams(id),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active'
);

CREATE TABLE recurring_templates (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  team_id TEXT NOT NULL REFERENCES teams(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL CHECK (priority IN ('low','medium','high','urgent')),
  assignee_id TEXT REFERENCES employees(id),
  cadence TEXT NOT NULL CHECK (cadence IN ('weekly','monthly')),
  weekdays_json TEXT,
  day_of_month INTEGER CHECK (day_of_month BETWEEN 1 AND 31),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0,1)),
  updated_at TEXT NOT NULL
);

CREATE TABLE tasks (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  team_id TEXT NOT NULL REFERENCES teams(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  owner_id TEXT REFERENCES employees(id),
  priority TEXT NOT NULL CHECK (priority IN ('low','medium','high','urgent')),
  status TEXT NOT NULL CHECK (status IN ('todo','in_progress','blocked','done')),
  due_date TEXT NOT NULL,
  recurring_template_id TEXT REFERENCES recurring_templates(id),
  scheduled_date TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX idx_tasks_recurring_unique ON tasks(recurring_template_id, scheduled_date) WHERE recurring_template_id IS NOT NULL;
CREATE INDEX idx_tasks_org_owner_due ON tasks(org_id, owner_id, due_date, status);

CREATE TABLE task_comments (
  id TEXT PRIMARY KEY,
  task_id TEXT NOT NULL REFERENCES tasks(id),
  author_employee_id TEXT NOT NULL REFERENCES employees(id),
  body TEXT NOT NULL,
  mentioned_employee_ids_json TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL
);

CREATE TABLE shifts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  team_id TEXT NOT NULL REFERENCES teams(id),
  local_date TEXT NOT NULL,
  start_time TEXT NOT NULL,
  end_time TEXT NOT NULL,
  work_mode TEXT NOT NULL CHECK (work_mode IN ('office','remote')),
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, employee_id, local_date)
);

CREATE TABLE attendance_days (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  local_date TEXT NOT NULL,
  clock_in_utc TEXT,
  clock_out_utc TEXT,
  work_mode TEXT NOT NULL CHECK (work_mode IN ('office','remote')),
  status TEXT NOT NULL CHECK (status IN ('open','complete','missing','corrected')),
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, employee_id, local_date)
);

CREATE TABLE leave_entitlements (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  year INTEGER NOT NULL,
  leave_type TEXT NOT NULL CHECK (leave_type IN ('annual','sick','casual','unpaid')),
  allocated_days INTEGER NOT NULL CHECK (allocated_days >= 0),
  used_days INTEGER NOT NULL DEFAULT 0 CHECK (used_days >= 0),
  UNIQUE (org_id, employee_id, year, leave_type)
);

CREATE TABLE requests (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  kind TEXT NOT NULL CHECK (kind IN ('leave','attendance_correction','shift_swap','expense','equipment_loan','bonus_proposal','ticket')),
  subject TEXT NOT NULL,
  requester_employee_id TEXT NOT NULL REFERENCES employees(id),
  current_approver_role TEXT,
  current_approver_employee_id TEXT REFERENCES employees(id),
  status TEXT NOT NULL CHECK (status IN ('pending','awaiting_manager','approved','rejected','withdrawn','cancelled','in_progress','resolved','issued','returned')),
  version INTEGER NOT NULL DEFAULT 1,
  idempotency_key TEXT,
  created_at TEXT NOT NULL,
  decided_at TEXT,
  UNIQUE (org_id, idempotency_key)
);
CREATE INDEX idx_requests_inbox ON requests(org_id, status, kind, created_at);

CREATE TABLE request_decisions (
  id TEXT PRIMARY KEY,
  request_id TEXT NOT NULL REFERENCES requests(id),
  actor_account_id TEXT NOT NULL REFERENCES accounts(id),
  action TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);

CREATE TABLE leave_requests (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  leave_type TEXT NOT NULL CHECK (leave_type IN ('annual','sick','casual','unpaid')),
  start_date TEXT NOT NULL,
  end_date TEXT NOT NULL,
  days_charged INTEGER NOT NULL CHECK (days_charged > 0),
  private_note TEXT NOT NULL DEFAULT ''
);

CREATE TABLE attendance_corrections (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  attendance_day_id TEXT NOT NULL REFERENCES attendance_days(id),
  requested_clock_in_utc TEXT NOT NULL,
  requested_clock_out_utc TEXT NOT NULL,
  requested_mode TEXT NOT NULL CHECK (requested_mode IN ('office','remote')),
  reason TEXT NOT NULL
);

CREATE TABLE shift_swaps (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  proposer_shift_id TEXT NOT NULL REFERENCES shifts(id),
  target_shift_id TEXT NOT NULL REFERENCES shifts(id),
  proposer_shift_version INTEGER NOT NULL,
  target_shift_version INTEGER NOT NULL,
  teammate_accepted_at TEXT
);

CREATE TABLE salary_records (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  effective_from TEXT NOT NULL,
  monthly_base_paise INTEGER NOT NULL CHECK (monthly_base_paise >= 0),
  UNIQUE (org_id, employee_id, effective_from)
);

CREATE TABLE pay_runs (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  period_month TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','in_review','finalized')),
  prepared_by_account_id TEXT REFERENCES accounts(id),
  finalized_by_account_id TEXT REFERENCES accounts(id),
  finalized_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, period_month)
);

CREATE TABLE pay_statements (
  id TEXT PRIMARY KEY,
  pay_run_id TEXT NOT NULL REFERENCES pay_runs(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  base_paise INTEGER NOT NULL,
  additions_paise INTEGER NOT NULL DEFAULT 0,
  deductions_paise INTEGER NOT NULL DEFAULT 0,
  bonus_paise INTEGER NOT NULL DEFAULT 0,
  net_paise INTEGER NOT NULL,
  prev_net_paise INTEGER,
  change_reason TEXT NOT NULL DEFAULT '',
  approver_name TEXT,
  approved_at TEXT,
  UNIQUE (pay_run_id, employee_id)
);

CREATE TABLE pay_adjustment_lines (
  id TEXT PRIMARY KEY,
  statement_id TEXT NOT NULL REFERENCES pay_statements(id),
  kind TEXT NOT NULL CHECK (kind IN ('proration','unpaid_leave','bonus','addition','deduction','prior_correction')),
  description TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  source_ref_type TEXT,
  source_ref_id TEXT,
  resolved INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0,1))
);

CREATE TABLE bonus_cycles (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  period_month TEXT NOT NULL,
  budget_paise INTEGER NOT NULL CHECK (budget_paise >= 0),
  target_rate_bps INTEGER NOT NULL DEFAULT 500, -- 500 bps = 5%
  multipliers_json TEXT NOT NULL DEFAULT '{"below":0,"meets":1,"exceeds":1.25}'
);

CREATE TABLE performance_reviews (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  cycle_id TEXT NOT NULL REFERENCES bonus_cycles(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  reviewer_employee_id TEXT NOT NULL REFERENCES employees(id),
  goals_json TEXT NOT NULL,
  outcomes_text TEXT NOT NULL DEFAULT '',
  manager_feedback TEXT NOT NULL DEFAULT '',
  evidence_task_ids_json TEXT NOT NULL DEFAULT '[]',
  rating TEXT CHECK (rating IN ('below','meets','exceeds')),
  status TEXT NOT NULL CHECK (status IN ('draft','submitted','published')),
  published_by_account_id TEXT REFERENCES accounts(id),
  published_at TEXT,
  UNIQUE (cycle_id, employee_id)
);

CREATE TABLE bonus_proposals (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  cycle_id TEXT NOT NULL REFERENCES bonus_cycles(id),
  review_id TEXT NOT NULL UNIQUE REFERENCES performance_reviews(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  base_snapshot_paise INTEGER NOT NULL,
  computed_paise INTEGER,
  proposed_paise INTEGER,
  override_reason TEXT NOT NULL DEFAULT ''
);

CREATE TABLE lifecycle_templates (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  kind TEXT NOT NULL CHECK (kind IN ('onboarding','offboarding')),
  name TEXT NOT NULL,
  steps_json TEXT NOT NULL
);

CREATE TABLE lifecycle_instances (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  template_id TEXT NOT NULL REFERENCES lifecycle_templates(id),
  kind TEXT NOT NULL CHECK (kind IN ('onboarding','offboarding')),
  anchor_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active','completed'))
);

CREATE TABLE lifecycle_tasks (
  id TEXT PRIMARY KEY,
  instance_id TEXT NOT NULL REFERENCES lifecycle_instances(id),
  category TEXT NOT NULL CHECK (category IN ('training','access','equipment','handover')),
  title TEXT NOT NULL,
  assignee_employee_id TEXT REFERENCES employees(id),
  due_date TEXT NOT NULL,
  completed_at TEXT
);

CREATE TABLE policies (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  title TEXT NOT NULL
);

CREATE TABLE policy_versions (
  id TEXT PRIMARY KEY,
  policy_id TEXT NOT NULL REFERENCES policies(id),
  version_label TEXT NOT NULL,
  summary TEXT NOT NULL,
  attachment_id TEXT,
  published_at TEXT NOT NULL
);

CREATE TABLE policy_acknowledgements (
  id TEXT PRIMARY KEY,
  policy_version_id TEXT NOT NULL REFERENCES policy_versions(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  acknowledged_at TEXT NOT NULL,
  UNIQUE (policy_version_id, employee_id)
);

CREATE TABLE attachments (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  r2_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL,
  content_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  owner_type TEXT NOT NULL,
  owner_id TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','ready')),
  uploaded_by_account_id TEXT NOT NULL REFERENCES accounts(id),
  created_at TEXT NOT NULL
);

CREATE TABLE tickets (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  category TEXT NOT NULL CHECK (category IN ('hr','it','facilities')),
  assignee_employee_id TEXT REFERENCES employees(id),
  description TEXT NOT NULL,
  resolution TEXT NOT NULL DEFAULT ''
);

CREATE TABLE ticket_comments (
  id TEXT PRIMARY KEY,
  ticket_request_id TEXT NOT NULL REFERENCES requests(id),
  author_employee_id TEXT NOT NULL REFERENCES employees(id),
  body TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE expenses (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  category TEXT NOT NULL,
  expense_date TEXT NOT NULL,
  receipt_attachment_id TEXT REFERENCES attachments(id),
  reimbursed_at TEXT,
  reimbursement_ref TEXT
);

CREATE TABLE assets (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  asset_tag TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('available','loaned','retired')),
  UNIQUE (org_id, asset_tag)
);

CREATE TABLE equipment_loans (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  due_date TEXT NOT NULL,
  issued_at TEXT,
  returned_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending','approved','issued','returned','rejected'))
);
CREATE UNIQUE INDEX idx_loans_active_asset ON equipment_loans(asset_id) WHERE status IN ('approved','issued');

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  recipient_account_id TEXT NOT NULL REFERENCES accounts(id),
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  link_path TEXT NOT NULL,
  read_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_notifications_unread ON notifications(recipient_account_id, read_at, created_at);

CREATE TABLE integration_destinations (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  kind TEXT NOT NULL CHECK (kind IN ('slack','teams')),
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('preview','live')),
  secret_env_key TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0,1))
);

CREATE TABLE delivery_attempts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  job_kind TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  destination_id TEXT REFERENCES integration_destinations(id),
  status TEXT NOT NULL CHECK (status IN ('pending','sent','previewed','failed')),
  payload_json TEXT NOT NULL,
  error_text TEXT,
  created_at TEXT NOT NULL,
  UNIQUE (job_kind, idempotency_key)
);

CREATE TABLE audit_events (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  actor_account_id TEXT REFERENCES accounts(id),
  object_type TEXT NOT NULL,
  object_id TEXT NOT NULL,
  action TEXT NOT NULL,
  changed_fields_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX idx_audit_object ON audit_events(org_id, object_type, object_id, created_at);
```

- [ ] **Step 2: Apply migration locally and verify table creation**

Run:
```bash
cd apps/api
uv run pywrangler d1 migrations apply workforce-db --local
uv run pywrangler d1 execute workforce-db --local --command "SELECT count(*) AS tbl_count FROM sqlite_master WHERE type='table';"
```
Expected: Migration `0001_initial.sql` succeeds; `tbl_count` >= 30.

- [ ] **Step 3: Commit**
```bash
git add apps/api/migrations/0001_initial.sql && git commit -m "feat(db): add initial D1 schema with constraints and indexes"
```

---

### Task 3: Seed Synthetic Office Data (`0002_seed.sql` + `seed_r2.py`)

**Files:**
- Create: `apps/api/migrations/0002_seed.sql`
- Create: `apps/api/scripts/seed_r2.py`

- [ ] **Step 1: Author `0002_seed.sql` with reproducible synthetic office data**

Include:
- 1 organization (`org_demo`, `Acme India Office`, `Asia/Kolkata`, `INR`), work calendar (`Mon–Fri`), 2 holidays.
- 3 teams: `team_eng` (Engineering, `min_staff_per_day = 3`), `team_des` (Design, `min_staff_per_day = 2`), `team_ops` (Operations, `min_staff_per_day = 2`).
- 18 synthetic employees + 7 demo login accounts covering every role (`employee@workforce.demo`, `teammate@workforce.demo`, `manager@workforce.demo`, `hr@workforce.demo`, `finance.prep@workforce.demo`, `finance.rev@workforce.demo`, `office@workforce.demo`, `admin@workforce.demo` — all using deterministic salted PBKDF2 password hashes for `DemoPass!2026`).
- 2 monthly pay periods: prior month (`2026-11`, `finalized`) + current month (`2026-12`, `draft` containing one pending attendance correction flag and one unresolved unpaid-leave item).
- Bonus cycle (`2026-12`, `budget_paise = 25000000`, `target_rate_bps = 500`), seeded goals/reviews (one `draft` ready for manager submit + HR publish, one already `published`).
- Seeded scenarios for PRD §4 step 6:
  - Coverage conflict on upcoming Friday (one teammate already on approved leave, task due Friday assigned to requester).
  - Active onboarding instance + offboarding instance (employee holding an active `issued` laptop loan).
  - Policy v1 & v2 (with seeded PDF attachment record) requiring acknowledgement.
  - Open IT/facilities tickets, pending expense claim with seeded receipt attachment, available & loaned assets.
  - Active weekly/monthly recurring template, future team shifts enabling a shift swap, Slack & Teams destinations in `preview` mode, revocable calendar token.

- [ ] **Step 2: Create `apps/api/scripts/seed_r2.py` to upload sample PDF/PNG receipt and handbook fixtures to local/remote R2**

```python
# apps/api/scripts/seed_r2.py
import subprocess, sys, tempfile, pathlib

FIXTURES = [
    ("seed/policy-handbook-v2.pdf", b"%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n", "application/pdf"),
    ("seed/receipt-taxi.png", b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc\xf8\xcf\xc0\x00\x00\x03\x01\x01\x00\xc9\xfe\x92\xef\x00\x00\x00\x00IEND\xaeB`\x82", "image/png"),
]

def main():
    mode = "--remote" if "--remote" in sys.argv else "--local"
    with tempfile.TemporaryDirectory() as tmp:
        for key, payload, content_type in FIXTURES:
            p = pathlib.Path(tmp) / pathlib.Path(key).name
            p.write_bytes(payload)
            subprocess.run(
                ["uv", "run", "pywrangler", "r2", "object", "put", f"workforce-files/{key}", "--file", str(p), "--content-type", content_type, mode],
                check=True,
            )

if __name__ == "__main__":
    main()
```

- [ ] **Step 3: Apply seed migration & verify row counts**

Run:
```bash
cd apps/api
uv run pywrangler d1 migrations apply workforce-db --local
uv run python scripts/seed_r2.py --local
uv run pywrangler d1 execute workforce-db --local --command "SELECT (SELECT count(*) FROM employees) AS emps, (SELECT count(*) FROM pay_runs) AS runs, (SELECT count(*) FROM requests) AS reqs;"
```
Expected: `emps >= 18`, `runs = 2`, `reqs >= 6`.

- [ ] **Step 4: Commit**
```bash
git add apps/api/migrations/0002_seed.sql apps/api/scripts/seed_r2.py && git commit -m "feat(seed): add synthetic office seed data and r2 fixtures"
```

---

## Phase 1: DB Boundary, Auth/RBAC/CSRF & People APIs

### Task 4: Build D1 Repository Boundary, Money/Timezone Helpers & Audit Outbox

**Files:**
- Create: `apps/api/src/workforce_api/db.py`
- Create: `apps/api/src/workforce_api/audit.py`
- Create: `apps/api/tests/conftest.py`

- [ ] **Step 1: Write failing unit tests for money rounding, IST dates, and `batch()` conditional writes**

```python
# apps/api/tests/test_db_helpers.py
from decimal import Decimal
from workforce_api.db import calc_bonus_paise, to_ist_date, iter_workdays

def test_bonus_half_up_rounding():
    # 5000001 paise * 500 bps (5%) * 1.25 = 312500.0625 -> 312500
    assert calc_bonus_paise(5_000_001, 500, Decimal("1.25")) == 312_500
    # 10010 paise * 500 bps * 1.0 = 500.5 -> half-up = 501
    assert calc_bonus_paise(10_010, 500, Decimal("1.0")) == 501

def test_utc_to_ist_date_and_workdays():
    assert to_ist_date("2026-12-10T19:00:00Z") == "2026-12-11"
    days = iter_workdays("2026-12-11", "2026-12-14", working_weekdays={1,2,3,4,5}, holidays={"2026-12-11"})
    assert days == ["2026-12-14"]
```

- [ ] **Step 2: Run test to verify it fails**
Run: `cd apps/api && uv run pytest tests/test_db_helpers.py -v`
Expected: FAIL (`ModuleNotFoundError: No module named 'workforce_api.db'`).

- [ ] **Step 3: Implement `db.py`, `audit.py`, and `tests/conftest.py`**

`db.py` responsibilities:
- `D1Client(env.DB)`: `fetch_one(sql, params)`, `fetch_all(sql, params)` (converting JS proxy objects cleanly via `.to_py()` when running in Pyodide, or directly when running under pytest SQLite shim), `execute(sql, params)`, `batch(statements)` returning list of `{meta: {changes}, results}`.
- `calc_bonus_paise(base_paise: int, target_rate_bps: int, multiplier: Decimal) -> int` using `ROUND_HALF_UP`.
- `paise_to_str(paise: int) -> str` (e.g. `"50000.00"`), `str_to_paise(s: str) -> int`.
- `to_ist_date(utc_iso: str) -> str`, `now_utc_iso() -> str`, `now_ist_date() -> str`, `iter_workdays(...)`.

`audit.py` responsibilities:
- `build_audit_stmt(db, org_id, actor_account_id, object_type, object_id, action, changed_fields)` -> prepared statement.
- `build_notification_stmt(db, org_id, recipient_account_id, kind, title, link_path)` -> prepared statement.

`tests/conftest.py`:
- Wraps Python `sqlite3` in-memory/temp file executing `0001_initial.sql` + `0002_seed.sql` behind the exact async `prepare().bind().all()/first()/run()` and `batch()` interface so backend tests exercise real SQL constraints, partial unique indexes, and rollback semantics fast, plus a FastAPI `TestClient` / `httpx.AsyncClient` fixture with fake `env` (`DB`, `FILES` in-memory R2, `APP_ENV="test"`).

- [ ] **Step 4: Run tests to verify pass**
Run: `cd apps/api && uv run pytest tests/test_db_helpers.py -v`
Expected: PASS (2 passed).

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/db.py apps/api/src/workforce_api/audit.py apps/api/tests/ && git commit -m "feat(api): add D1 repository boundary, decimal money helpers, and test harness"
```

---

### Task 5: Auth, Sessions, CSRF, Rate Limits, and RBAC

**Files:**
- Create: `apps/api/src/workforce_api/security.py`
- Create: `apps/api/src/workforce_api/routers/auth.py`
- Modify: `apps/api/src/workforce_api/main.py`
- Create: `apps/api/tests/test_auth_rbac.py`

- [ ] **Step 1: Write failing tests for auth, CSRF, rate limit, session revocation, and `Cache-Control: private, no-store`**

```python
# apps/api/tests/test_auth_rbac.py
async def test_login_csrf_and_logout(client):
    r = await client.post("/api/v1/auth/login", json={"email": "employee@workforce.demo", "password": "wrong"})
    assert r.status_code == 401
    ok = await client.post("/api/v1/auth/login", json={"email": "employee@workforce.demo", "password": "DemoPass!2026"})
    assert ok.status_code == 200
    assert "private, no-store" in ok.headers["cache-control"]
    csrf = ok.json()["csrf_token"]
    # Write without CSRF must fail
    no_csrf = await client.post("/api/v1/auth/logout")
    assert no_csrf.status_code == 403
    # Write with CSRF + Origin succeeds and revokes session
    out = await client.post("/api/v1/auth/logout", headers={"X-CSRF-Token": csrf, "Origin": "http://testserver"})
    assert out.status_code == 200
    me = await client.get("/api/v1/auth/me")
    assert me.status_code == 401
```

- [ ] **Step 2: Run test to verify it fails**
Run: `cd apps/api && uv run pytest tests/test_auth_rbac.py -v`
Expected: FAIL (404 `/api/v1/auth/login`).

- [ ] **Step 3: Implement `security.py` and `routers/auth.py`**
- PBKDF2-HMAC-SHA256 (`hashlib.pbkdf2_hmac`) password verification & hashing (works natively in Python 3.13 / Pyodide).
- Sign-in rate limit: increment `accounts.failed_attempts`; after 5 failures set `locked_until = now + 5m`, reset on success.
- Session cookie: `wf_session` (`HttpOnly`, `Secure` when `https`, `SameSite=Lax`, host-only no `Domain`), storing SHA-256 digest of opaque token in `sessions.token_digest`.
- Middleware/dependency: attach `Cache-Control: private, no-store` to all `/api/v1/*` responses (except public `.ics` if cacheable, or keep `no-store` everywhere private); on mutating methods (`POST/PUT/PATCH/DELETE` except `/api/v1/auth/login`) validate `Origin` (or `Referer` fallback) matches request host and `X-CSRF-Token == session.csrf_token`.
- `require_roles(*roles)` dependency + `Actor` dataclass (`account_id`, `employee_id`, `org_id`, `roles`, `team_scopes`, `queue_scopes`).
- Endpoints: `POST /api/v1/auth/login`, `POST /api/v1/auth/logout`, `GET /api/v1/auth/me`, `GET /api/v1/auth/demo-accounts` (only returns demo role labels/emails when `APP_ENV != 'prod_locked'`).

- [ ] **Step 4: Run auth tests**
Run: `cd apps/api && uv run pytest tests/test_auth_rbac.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/security.py apps/api/src/workforce_api/routers/auth.py apps/api/src/workforce_api/main.py apps/api/tests/test_auth_rbac.py && git commit -m "feat(auth): implement salted login, opaque sessions, CSRF, and RBAC guards"
```

---

### Task 6: People, Teams, Reporting Lines, Calendars & Archiving

**Files:**
- Create: `apps/api/src/workforce_api/routers/people.py`
- Modify: `apps/api/src/workforce_api/main.py`
- Modify: `apps/api/tests/test_auth_rbac.py`

- [ ] **Step 1: Write failing test for directory, HR employee update, and offboarding/archiving session revocation**
Test that:
- `GET /api/v1/people/employees` returns paginated directory with team & manager metadata (no salary fields!).
- `POST /api/v1/people/employees/{id}/archive` requires `hr` or `org_admin`, sets `employees.status = 'archived'`, `accounts.is_active = 0`, revokes active `sessions`, and preserves historical tasks/decisions.
- `PATCH /api/v1/people/roles` requires `org_admin` and rejects non-admin.

- [ ] **Step 2: Run test to verify failure**
Run: `cd apps/api && uv run pytest tests/test_auth_rbac.py -k "archive or directory" -v`
Expected: FAIL (404).

- [ ] **Step 3: Implement `routers/people.py`**
Endpoints:
- `GET /api/v1/people/teams`, `GET /api/v1/people/employees` (filters: `team_id`, `status`, `q`, `page`, `page_size`), `GET /api/v1/people/employees/{id}`, `GET /api/v1/people/org-chart`
- `POST /api/v1/people/employees`, `PATCH /api/v1/people/employees/{id}` (HR / Org Admin)
- `POST /api/v1/people/employees/{id}/archive` (D1 `batch`: archive employee, disable account, revoke all open sessions, record `audit_events`)
- `GET/PUT /api/v1/people/roles` (Org Admin role assignment)
- `GET/PUT /api/v1/people/calendar`, `POST/DELETE /api/v1/people/holidays` (Org Admin / HR)

- [ ] **Step 4: Run tests to verify pass**
Run: `cd apps/api && uv run pytest tests/test_auth_rbac.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/routers/people.py apps/api/src/workforce_api/main.py apps/api/tests/test_auth_rbac.py && git commit -m "feat(people): add directory, org chart, calendar config, and employee archiving"
```

---

## Phase 2 (Milestone 1): Daily Office Workflow (Work, Attendance, Leave, Requests, Core UI)

### Task 7: Work Assignment, Comments/@Mentions, Shifts & Recurring Templates

**Files:**
- Create: `apps/api/src/workforce_api/routers/work.py`
- Modify: `apps/api/src/workforce_api/main.py`
- Create: `apps/api/tests/test_work_attendance_leave.py`

- [ ] **Step 1: Write failing tests for task lifecycle, `@mention` notification, and overdue/owner filtering**
Test creating a task, moving `todo -> in_progress -> done`, adding comment with `@employee_id` or `@email` generating a `notifications` row, and filtering `overdue=true&owner_id=...`.

- [ ] **Step 2: Run test to verify failure**
Run: `cd apps/api && uv run pytest tests/test_work_attendance_leave.py -k "task" -v`
Expected: FAIL (404).

- [ ] **Step 3: Implement `routers/work.py`**
Endpoints:
- `GET /api/v1/work/projects`
- `GET /api/v1/work/tasks` (filters: `team_id`, `owner_id`, `status`, `overdue`, `due_from`, `due_to`, `page`, `page_size`)
- `POST /api/v1/work/tasks`, `PATCH /api/v1/work/tasks/{id}` (optimistic `version` check -> 409 on conflict; manager/owner/HR can reassign/update)
- `POST /api/v1/work/tasks/{id}/comments` (parses `@mentions`, inserts comment + notifications + audit in `batch()`)
- `GET/POST/PATCH /api/v1/work/recurring-templates` (manager/HR)
- `GET /api/v1/work/shifts` (filters: `team_id`, `employee_id`, `from`, `to`), `PUT /api/v1/work/shifts/{id}` (bumps `version`, marks any pending `shift_swaps` referencing that shift stale on decision)

- [ ] **Step 4: Run tests to verify pass**
Run: `cd apps/api && uv run pytest tests/test_work_attendance_leave.py -k "task" -v`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/routers/work.py apps/api/src/workforce_api/main.py apps/api/tests/test_work_attendance_leave.py && git commit -m "feat(work): add tasks, comments with mentions, shifts, and recurring templates"
```

---

### Task 8: Attendance Clock-In/Out, Missing Flags & Leave Balances/Requests

**Files:**
- Create: `apps/api/src/workforce_api/routers/attendance_leave.py`
- Modify: `apps/api/src/workforce_api/main.py`
- Modify: `apps/api/tests/test_work_attendance_leave.py`

- [ ] **Step 1: Write failing tests for clock-in/out idempotency, leave overlap/balance checks, approved leave suppressing missing flags, and HR pre-start leave cancellation**
Cover:
1. Clock-in creates single row per `(org_id, employee_id, local_date)` in `Asia/Kolkata`; duplicate clock-in returns 409 or idempotent record.
2. Submitting leave overlapping an existing pending/approved leave fails with 409.
3. Submitting leave exceeding `allocated_days - used_days` fails with 422.
4. `private_note` visible only to requester & `hr`, hidden from `manager` in response.
5. `POST /api/v1/leave/requests/{id}/withdraw` by requester when `pending`.
6. `POST /api/v1/leave/requests/{id}/cancel` by `hr` before `start_date` restores `used_days`.

- [ ] **Step 2: Run test to verify failure**
Run: `cd apps/api && uv run pytest tests/test_work_attendance_leave.py -v`
Expected: FAIL.

- [ ] **Step 3: Implement `routers/attendance_leave.py`**
- `GET /api/v1/attendance/days` (computes elapsed workday missing flags where no `attendance_days` row or `clock_out_utc IS NULL` and not covered by holiday or approved leave).
- `POST /api/v1/attendance/clock-in`, `POST /api/v1/attendance/clock-out` (uses `Asia/Kolkata` local date, UTC timestamp).
- `GET /api/v1/leave/balances`, `GET /api/v1/leave/requests` (masks `private_note` unless `actor.employee_id == row.employee_id` or `'hr' in actor.roles`).
- `POST /api/v1/leave/requests` (calculates `days_charged` from scheduled shifts or default work calendar minus holidays; checks overlaps + balance; returns conflict/error if invalid; inserts `requests` + `leave_requests` + notification to manager in `batch()`).
- `GET /api/v1/leave/requests/{id}/impact` (returns overlapping team absences, team min-staff check, and open tasks due during date range).
- `POST /api/v1/leave/requests/{id}/withdraw` (requester only while `pending`), `POST /api/v1/leave/requests/{id}/cancel` (HR only while `approved` and `start_date > today_ist`, restores `leave_entitlements.used_days` in `batch()`).

- [ ] **Step 4: Run tests**
Run: `cd apps/api && uv run pytest tests/test_work_attendance_leave.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/routers/attendance_leave.py apps/api/src/workforce_api/main.py apps/api/tests/test_work_attendance_leave.py && git commit -m "feat(attendance-leave): add IST clock-in/out, leave impact, balance checks, and HR cancel"
```

---

### Task 9: Shared Request Inbox, Concurrent Decisions, Attendance Corrections & Shift Swaps

**Files:**
- Create: `apps/api/src/workforce_api/routers/requests.py`
- Modify: `apps/api/src/workforce_api/main.py`
- Create: `apps/api/tests/test_concurrency_swaps.py`

- [ ] **Step 1: Write failing tests for concurrent approval 409, self-approval rejection, attendance correction batch update, and stale shift swap detection**
Cover:
1. Two sequential/concurrent `POST /api/v1/requests/{id}/decide` calls with same `expected_version`: first succeeds (200), second returns `409 Conflict` with zero extra `request_decisions` or `used_days` mutation.
2. Self-approval attempt returns `403`.
3. Attendance correction approval updates `attendance_days` (`status='corrected'`), inserts `request_decisions` + `audit_events` + `notifications` in one `batch()`.
4. Shift swap: proposer creates swap with teammate -> teammate accepts (`POST /api/v1/swaps/{id}/accept`) -> if either shift's `version` changes before manager approves, manager approval returns `409` (stale swap) and does NOT swap shifts; if unchanged, both shifts swap `employee_id` atomically in one `batch()`.

- [ ] **Step 2: Run test to verify failure**
Run: `cd apps/api && uv run pytest tests/test_concurrency_swaps.py -v`
Expected: FAIL.

- [ ] **Step 3: Implement `routers/requests.py`**
- `GET /api/v1/requests` (permission-scoped inbox: requester sees own; manager sees team requests; HR/Finance/Office Services see routed items; filters `kind`, `status`, `team_id`, `page`), `GET /api/v1/requests/{id}` (with `request_decisions` history + typed payload).
- `POST /api/v1/attendance/corrections` (creates `requests` + `attendance_corrections`).
- `POST /api/v1/swaps` (validates both shifts are future, same team, same org; snapshots `proposer_shift_version`, `target_shift_version`), `POST /api/v1/swaps/{id}/accept` (target teammate only).
- `POST /api/v1/requests/{id}/decide` (dispatches by `kind` using conditional D1 `batch()`: `UPDATE requests SET status=?, version=version+1, decided_at=? WHERE id=? AND version=? AND status IN ('pending','awaiting_manager')`; verifies `actor.employee_id != requester_employee_id`; for `leave` rechecks balance & overlap & updates `leave_entitlements` conditionally; for `shift_swap` rechecks both `shifts.version` and swaps `employee_id` via temp/ordered batch keeping `(org_id, employee_id, local_date)` unique; for `bonus_proposal` checks cycle budget unless budget override authorized; writes `request_decisions`, `audit_events`, and `notifications`; rolls back/returns 409 if any conditional write affected 0 rows).
- `GET /api/v1/notifications`, `POST /api/v1/notifications/{id}/read`.

- [ ] **Step 4: Run concurrency & swap tests**
Run: `cd apps/api && uv run pytest tests/test_concurrency_swaps.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/routers/requests.py apps/api/src/workforce_api/main.py apps/api/tests/test_concurrency_swaps.py && git commit -m "feat(requests): add atomic decision batching, attendance corrections, and shift swaps"
```

---

### Task 10: Frontend Core Shell, Auth, and Milestone 1 Pages (Today, Work, People, Requests)

**Files:**
- Create: `apps/web/src/lib/api.ts`
- Create: `apps/web/src/lib/auth.tsx`
- Create: `apps/web/src/components/AppShell.tsx`
- Create: `apps/web/src/pages/LoginPage.tsx`
- Create: `apps/web/src/pages/TodayPage.tsx`
- Create: `apps/web/src/pages/WorkPage.tsx`
- Create: `apps/web/src/pages/PeoplePage.tsx`
- Create: `apps/web/src/pages/RequestsPage.tsx`
- Modify: `apps/web/src/App.tsx`, `apps/web/src/main.tsx`

- [ ] **Step 1: Initialize Tailwind CSS + shadcn/ui components (`button`, `card`, `badge`, `table`, `dialog`, `sheet`, `tabs`, `input`, `select`, `toast`) in `apps/web`**

- [ ] **Step 2: Implement `lib/api.ts` and `lib/auth.tsx`**
- All requests use relative `/api/v1/...` URLs with `credentials: "include"`.
- Mutating requests attach `X-CSRF-Token` from `/api/v1/auth/me` or login response (kept in memory, never `localStorage`).
- Global 401 handler redirects to `/login`; 409 surfaces reload/conflict banner.

- [ ] **Step 3: Implement `AppShell.tsx` & `LoginPage.tsx`**
- Top/side nav: **Today, Work, People, Requests, Reports** + Account menu (**Settings**, **Sign out**), notification bell popover linking directly to target records, environment + `Preview mode` badge.
- `LoginPage.tsx`: email/password form + one-click seeded role selector cards (Employee, Manager, HR, Finance Preparer, Finance Reviewer, Office Services, Org Admin) for demo reviewers.

- [ ] **Step 4: Implement `TodayPage.tsx`, `WorkPage.tsx`, `PeoplePage.tsx`, `RequestsPage.tsx`**
- `TodayPage`: adapts by active role (**My Day** mobile-ready check-in/out + my tasks + quick leave; **Team Today** coverage & at-risk Friday tasks; **Operations** HR/Finance/Office Services queues). Every card shows period covered and next action.
- `WorkPage`: List + Kanban Board toggle, filters (owner, overdue, status), task drawer with comments & `@mentions`, Team Schedule grid + Shift Swap propose/accept/approve dialog.
- `PeoplePage`: Directory, Org Tree, Employee Detail drawer (tasks, attendance exceptions + correction form, leave balances + withdraw/cancel).
- `RequestsPage`: Unified inbox table with keyboard-accessible Approve/Reject buttons, leave impact panel (overlapping absences + at-risk deadlines), decision history timeline.

- [ ] **Step 5: Build frontend & verify TypeScript + Vite output**
Run: `cd apps/web && npx tsc --noEmit && npm run build`
Expected: 0 TS errors; `dist/` generated with `_routes.json` and no `404.html`.

- [ ] **Step 6: Commit**
```bash
git add apps/web && git commit -m "feat(web): build core shell, auth, and Milestone 1 daily office views"
```

---

## Phase 3 (Milestone 2): Payroll, Reviews, Bonuses, Reports & Scenarios

### Task 11: Salary Records, Monthly Pay Runs, Adjustments, Finalization & CSV Export

**Files:**
- Create: `apps/api/src/workforce_api/routers/payroll_performance.py`
- Modify: `apps/api/src/workforce_api/main.py`
- Create: `apps/api/tests/test_payroll_bonuses.py`

- [ ] **Step 1: Write failing tests for pay run rules, unresolved exception gate, two-person finalization, and employee statement access**
Cover:
1. Pay run uses `salary_records.effective_from <= period_start` (`YYYY-MM-01`), compares against prior month `net_paise` with `change_reason`.
2. Finalization fails (`409`) if any `pay_adjustment_lines.resolved == 0` or pending `attendance_correction` exists in that period.
3. Preparer (`finance.prep`) cannot finalize their own prepared run (`403`); separate reviewer (`finance.rev`) finalizes (`status='finalized'`), freezing statements with `approver_name` and `approved_at`.
4. Subsequent adjustment attempts on a finalized run fail (`409`); employee can `GET /api/v1/payroll/my-statements` (finalized only, others `403`), non-finance cannot `GET /api/v1/payroll/runs`.

- [ ] **Step 2: Run test to verify failure**
Run: `cd apps/api && uv run pytest tests/test_payroll_bonuses.py -k "payroll" -v`
Expected: FAIL.

- [ ] **Step 3: Implement payroll endpoints in `routers/payroll_performance.py`**
- `GET /api/v1/payroll/runs`, `POST /api/v1/payroll/runs` (prepare/refresh draft run for `YYYY-MM`, surfaces pending attendance corrections & unresolved unpaid leave as adjustment lines), `GET /api/v1/payroll/runs/{id}`
- `POST /api/v1/payroll/statements/{id}/adjustments` (add proration/unpaid leave/addition/deduction/prior_correction referencing original statement), `POST /api/v1/payroll/adjustments/{id}/resolve`
- `POST /api/v1/payroll/runs/{id}/finalize` (requires `finance` role AND `actor.account_id != run.prepared_by_account_id`, validates zero unresolved items, freezes `pay_statements` with `approver_name` + `approved_at` in `batch()`)
- `GET /api/v1/payroll/runs/{id}/export.csv` (Finance only; formatted decimal INR strings)
- `GET /api/v1/payroll/my-statements`, `GET /api/v1/payroll/statements/{id}` (owner if finalized, or Finance)

- [ ] **Step 4: Run payroll tests**
Run: `cd apps/api && uv run pytest tests/test_payroll_bonuses.py -k "payroll" -v`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/routers/payroll_performance.py apps/api/src/workforce_api/main.py apps/api/tests/test_payroll_bonuses.py && git commit -m "feat(payroll): implement monthly pay runs, two-person finalization, and CSV export"
```

---

### Task 12: Performance Reviews & Policy-Driven Bonus Proposals

**Files:**
- Modify: `apps/api/src/workforce_api/routers/payroll_performance.py`
- Modify: `apps/api/src/workforce_api/routers/requests.py`
- Modify: `apps/api/tests/test_payroll_bonuses.py`

- [ ] **Step 1: Write failing tests for review submission -> HR publish -> bonus calculation -> override reason -> cycle budget limit**
Cover:
1. Unpublished review leaves linked `bonus_proposals.computed_paise` and `proposed_paise` as `None`.
2. HR publishes review -> computes `computed_paise = calc_bonus_paise(base, target_rate_bps, multiplier)` using half-up Decimal rounding.
3. Finance override without `override_reason` returns `422`.
4. Approving proposal that pushes `SUM(approved_bonus) > cycle.budget_paise` returns `409` unless cycle budget is updated by authorized Finance/Admin.
5. Approved bonus inserts/updates `pay_adjustment_lines` (`kind='bonus'`) in the draft pay run.

- [ ] **Step 2: Run test to verify failure**
Run: `cd apps/api && uv run pytest tests/test_payroll_bonuses.py -k "bonus" -v`
Expected: FAIL.

- [ ] **Step 3: Implement review & bonus endpoints**
- `GET /api/v1/reviews`, `POST /api/v1/reviews` (manager submits review with goals, outcomes, `evidence_task_ids_json`, rating)
- `POST /api/v1/reviews/{id}/publish` (HR only; sets `status='published'`, calculates `computed_paise` & creates/updates `bonus_proposals` + `requests` row in `batch()`)
- `GET /api/v1/bonuses/cycles`, `PATCH /api/v1/bonuses/cycles/{id}` (budget update), `GET /api/v1/bonuses/proposals`, `PATCH /api/v1/bonuses/proposals/{request_id}` (override with required `override_reason`)
- Hook `bonus_proposal` approval in `requests.py` to enforce budget check (`SUM(approved) + proposed <= budget_paise`) and write bonus line to current draft pay run in `batch()`.

- [ ] **Step 4: Run all payroll & bonus tests**
Run: `cd apps/api && uv run pytest tests/test_payroll_bonuses.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/routers/payroll_performance.py apps/api/src/workforce_api/routers/requests.py apps/api/tests/test_payroll_bonuses.py && git commit -m "feat(performance): add reviews, half-up bonus calculation, overrides, and budget gates"
```

---

### Task 13: Server-Computed Reports & Read-Only Scenarios

**Files:**
- Create: `apps/api/src/workforce_api/routers/reports_scenarios.py`
- Modify: `apps/api/src/workforce_api/main.py`
- Create: `apps/api/tests/test_integrations_reports.py`

- [ ] **Step 1: Write failing tests for report permission scoping, matching drill-downs, and read-only scenario math**
Cover:
- `GET /api/v1/reports/coverage-gaps` flags dates where available team staff < `min_staff_per_day`.
- `GET /api/v1/reports/work-at-risk` flags tasks with no owner or owner unavailable on `due_date`.
- `GET /api/v1/reports/payroll-changes` & `bonus-spend` reject non-Finance with `403`.
- `POST /api/v1/scenarios/staffing` simulates proposed leave/shift/deadline changes without mutating D1.
- `POST /api/v1/scenarios/bonus-pool` varies `budget_paise` / `target_rate_bps` using the exact same `calc_bonus_paise` helper and returns surplus/shortfall without mutating D1.

- [ ] **Step 2: Run test to verify failure**
Run: `cd apps/api && uv run pytest tests/test_integrations_reports.py -k "report or scenario" -v`
Expected: FAIL.

- [ ] **Step 3: Implement `routers/reports_scenarios.py`**
- `GET /api/v1/reports/{kind}` supporting `coverage-gaps`, `work-at-risk`, `ageing-approvals`, `attendance-exceptions`, `payroll-changes`, `bonus-spend` — each returning `{period, summary, rows, drill_down_links}` computed on the server from permission-scoped queries.
- `POST /api/v1/scenarios/{kind}` supporting `staffing` (Manager/HR) and `bonus-pool` (Finance).

- [ ] **Step 4: Run report & scenario tests**
Run: `cd apps/api && uv run pytest tests/test_integrations_reports.py -k "report or scenario" -v`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/routers/reports_scenarios.py apps/api/src/workforce_api/main.py apps/api/tests/test_integrations_reports.py && git commit -m "feat(reports): add permission-scoped reports and read-only staffing/bonus scenarios"
```

---

### Task 14: Frontend Payroll, Reviews/Bonuses, Charts + Accessible Tables & Scenarios

**Files:**
- Create: `apps/web/src/components/ChartWithTable.tsx`
- Create: `apps/web/src/pages/PayrollPage.tsx`
- Create: `apps/web/src/pages/ReportsPage.tsx`
- Modify: `apps/web/src/pages/PeoplePage.tsx`
- Modify: `apps/web/src/App.tsx`

- [ ] **Step 1: Build `ChartWithTable.tsx`**
Uses Recharts inside shadcn `ChartContainer` alongside an accessible `<table>` (`<caption>`, `<th scope="col">`) rendering the exact same server-returned `rows` and `summary` totals, with clickable drill-down links to source records.

- [ ] **Step 2: Build `PayrollPage.tsx` and Reviews tab in `PeoplePage.tsx`**
- `PayrollPage`: Monthly run selector (`2026-11` finalized, `2026-12` draft), unresolved exceptions banner linking to attendance correction / unpaid leave items, statement comparison table (`prev_net` -> `net`, `change_reason`), bonus proposal assessment + override reason modal, two-person Finalize button (disabled with explanation for preparer), CSV export, and printable Employee Statement view (`window.print()` CSS `@media print`).
- `PeoplePage` Reviews tab: Manager review submission with linked task evidence picker; HR Publish button.

- [ ] **Step 3: Build `ReportsPage.tsx`**
- 6 report tabs (`Coverage Gaps`, `Work at Risk`, `Ageing Approvals`, `Attendance Exceptions`, `Payroll Changes` [Finance], `Bonus Spend` [Finance]) using `ChartWithTable`.
- Interactive **Manager Staffing Scenario** (select employee, proposed leave dates / shift move / task due date -> shows new gaps & at-risk count) and **Finance Bonus Pool Scenario** (adjust pool INR / target % -> shows per-employee allocation & surplus/shortfall).

- [ ] **Step 4: Verify TypeScript & production build**
Run: `cd apps/web && npx tsc --noEmit && npm run build`
Expected: PASS with 0 errors.

- [ ] **Step 5: Commit**
```bash
git add apps/web/src && git commit -m "feat(web): add payroll runs, reviews/bonuses, printable statements, and report scenarios"
```

---

## Phase 4 (Milestone 3): Office Services, Lifecycle, Attachments, Cron & Integrations

### Task 15: R2 Private Attachments, Expenses, Help Desk & Equipment Loans

**Files:**
- Create: `apps/api/src/workforce_api/routers/attachments.py`
- Create: `apps/api/src/workforce_api/routers/office_services.py`
- Modify: `apps/api/src/workforce_api/main.py`
- Create: `apps/api/tests/test_office_services_attachments.py`

- [ ] **Step 1: Write failing tests for private attachments, help desk routing, expense reimbursement, and concurrent equipment loan prevention**
Cover:
1. Upload validates MIME (`application/pdf`, `image/jpeg`, `image/png`) and `MAX_ATTACHMENT_BYTES`; writes R2 object + marks `attachments.status='ready'`.
2. Downloading an attachment checks ownership/role (unauthorized user gets `403`, unready gets `404`).
3. Concurrent loan approval on the same `asset_id` fails (`409`) via partial unique index `idx_loans_active_asset`.
4. Issue -> Return flow transitions asset `available -> loaned -> available`.
5. Expense approval by Finance + `POST /api/v1/expenses/{id}/reimburse` records `reimbursement_ref`.

- [ ] **Step 2: Run test to verify failure**
Run: `cd apps/api && uv run pytest tests/test_office_services_attachments.py -v`
Expected: FAIL.

- [ ] **Step 3: Implement `attachments.py` and `office_services.py` (tickets, expenses, assets/loans)**
- `POST /api/v1/attachments` (multipart upload -> R2 `env.FILES.put(key, data)` -> D1 `status='ready'`), `GET /api/v1/attachments/{id}` (authorizes requester, assignee, HR/Finance/Office Services depending on `owner_type`; streams bytes with `Content-Disposition` + `Cache-Control: private, no-store`).
- Tickets: `GET/POST /api/v1/tickets`, `PATCH /api/v1/tickets/{id}` (route/assign/resolve), `POST /api/v1/tickets/{id}/comments`.
- Expenses: `GET/POST /api/v1/expenses`, `POST /api/v1/expenses/{id}/reimburse` (Finance only).
- Assets & Loans: `GET /api/v1/assets`, `POST /api/v1/loans`, `POST /api/v1/loans/{id}/issue`, `POST /api/v1/loans/{id}/return` (atomic batch updating `equipment_loans` + `assets.status`).

- [ ] **Step 4: Run tests**
Run: `cd apps/api && uv run pytest tests/test_office_services_attachments.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/routers/attachments.py apps/api/src/workforce_api/routers/office_services.py apps/api/src/workforce_api/main.py apps/api/tests/test_office_services_attachments.py && git commit -m "feat(office): add R2 private attachments, tickets, expenses, and equipment loans"
```

---

### Task 16: Onboarding/Offboarding Checklists (with Active Loans) & Policy Acknowledgements

**Files:**
- Modify: `apps/api/src/workforce_api/routers/office_services.py`
- Modify: `apps/api/tests/test_office_services_attachments.py`

- [ ] **Step 1: Write failing tests for template-driven onboarding/offboarding due dates, active loan surfacing during offboarding, and policy version acknowledgement tracking**

- [ ] **Step 2: Run test to verify failure**
Run: `cd apps/api && uv run pytest tests/test_office_services_attachments.py -k "lifecycle or policy" -v`
Expected: FAIL.

- [ ] **Step 3: Implement lifecycle & policy endpoints in `office_services.py`**
- `GET /api/v1/lifecycle/templates`, `GET/POST /api/v1/lifecycle/instances` (creates tasks with `due_date = anchor_date + offset_days`; returns `active_equipment_loans` on offboarding instance detail), `POST /api/v1/lifecycle/tasks/{id}/complete`.
- `GET /api/v1/policies`, `POST /api/v1/policies/{id}/versions` (HR publishes new version), `POST /api/v1/policies/versions/{id}/acknowledge` (idempotent insert), `GET /api/v1/policies/versions/{id}/acknowledgements` (HR compliance matrix).

- [ ] **Step 4: Run tests**
Run: `cd apps/api && uv run pytest tests/test_office_services_attachments.py -v`
Expected: PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/routers/office_services.py apps/api/tests/test_office_services_attachments.py && git commit -m "feat(lifecycle): add onboarding/offboarding checklists and versioned policy acknowledgements"
```

---

### Task 17: Calendar `.ics` Feed, Slack/Teams Digest Previews/Webhooks & Cron Scheduled Jobs

**Files:**
- Create: `apps/api/src/workforce_api/routers/integrations.py`
- Create: `apps/api/src/workforce_api/jobs.py`
- Modify: `apps/api/src/workforce_api/main.py`
- Modify: `apps/api/tests/test_integrations_reports.py`

- [ ] **Step 1: Write failing tests for `.ics` feed + token revocation, Slack/Teams digest payload preview & live delivery attempt logging, and idempotent Cron recurring task generation (including month-end clamping e.g. day 31 -> Feb 28)**

- [ ] **Step 2: Run test to verify failure**
Run: `cd apps/api && uv run pytest tests/test_integrations_reports.py -k "ics or digest or cron" -v`
Expected: FAIL.

- [ ] **Step 3: Implement `integrations.py` & `jobs.py` and wire `Default.scheduled`**
- `POST /api/v1/integrations/calendar-token`, `DELETE /api/v1/integrations/calendar-token/{id}`, `GET /api/v1/calendar/feed.ics?token=...` (returns `text/calendar`, stable `UID`, revocable -> `401/404` once `revoked_at` set, excludes private leave notes).
- `GET/PATCH /api/v1/integrations/destinations`, `GET /api/v1/integrations/digests/preview`, `POST /api/v1/integrations/digests/send` (builds Slack Block Kit / Teams Adaptive Card JSON with counts + Workforce URLs; in `preview` mode records `delivery_attempts` with `status='previewed'`; in `live` mode posts via `fetch`/`httpx` to server-side webhook URL).
- `jobs.run_scheduled_jobs(env, now_utc)`: converts `now_utc` to `Asia/Kolkata` local date; generates due `weekly` and `monthly` (clamped to `calendar.monthrange`) tasks using `INSERT OR IGNORE` on `(recurring_template_id, scheduled_date)`; processes bounded batch of daily digests with unique `idempotency_key`.

- [ ] **Step 4: Run full backend test suite**
Run: `cd apps/api && uv run pytest -v`
Expected: ALL backend tests PASS.

- [ ] **Step 5: Commit**
```bash
git add apps/api/src/workforce_api/routers/integrations.py apps/api/src/workforce_api/jobs.py apps/api/src/workforce_api/main.py apps/api/tests/test_integrations_reports.py && git commit -m "feat(integrations): add revocable .ics feeds, Slack/Teams digests, and cron recurring tasks"
```

---

### Task 18: Frontend Office Services, Lifecycle, Policies & Integration Settings UI

**Files:**
- Modify: `apps/web/src/pages/RequestsPage.tsx` (Help desk tickets + comments, Expense claims with receipt upload/download + reimbursement ref, Equipment loan request/issue/return)
- Modify: `apps/web/src/pages/PeoplePage.tsx` (Onboarding/Offboarding checklists showing active loans, Policy versions & acknowledgement button/tracker)
- Create: `apps/web/src/pages/SettingsPage.tsx` (`.ics` download + revocable link, Slack/Teams preview mode cards + delivery history, Org work calendar & holidays)
- Modify: `apps/web/src/App.tsx`

- [ ] **Step 1: Wire Help Desk, Expenses (file upload + private preview link), and Equipment Loans tabs in `RequestsPage.tsx`**
- [ ] **Step 2: Wire Onboarding/Offboarding and Policies tabs in `PeoplePage.tsx`**
- [ ] **Step 3: Build `SettingsPage.tsx` with `.ics` URL generator/revoker and Slack/Teams digest preview renderer**
- [ ] **Step 4: Type-check & build frontend**
Run: `cd apps/web && npx tsc --noEmit && npm run build`
Expected: 0 TS errors, clean `dist/`.
- [ ] **Step 5: Commit**
```bash
git add apps/web/src && git commit -m "feat(web): complete office services, lifecycle, policies, and integration settings UI"
```

---

## Phase 5: Verification, Cloudflare Provisioning, Deployment & Smoke Tests

### Task 19: Local End-to-End Integration (`wrangler pages dev` + Browser E2E Tests)

**Files:**
- Create: `apps/web/playwright.config.ts`
- Create: `apps/web/tests/e2e/leave_flow.spec.ts`
- Create: `apps/web/tests/e2e/payroll_flow.spec.ts`
- Create: `apps/web/tests/e2e/office_services.spec.ts`

- [ ] **Step 1: Install Playwright and write the 3 required browser test flows (TRD §5)**
1. `leave_flow.spec.ts`: Employee logs in on mobile viewport (`390x844`), checks in, updates task, submits Friday leave; Manager logs in on desktop (`1280x800`), uses keyboard navigation (`Tab`/`Enter`) to open request, views overlap + Friday task impact, reassigns task, approves leave, reloads and verifies updated schedule.
2. `payroll_flow.spec.ts`: Finance preparer resolves attendance exception & unpaid leave in `2026-12` run, verifies preparer cannot finalize own run; Finance reviewer logs in, finalizes run; Employee opens finalized statement.
3. `office_services.spec.ts`: Employee submits expense with PNG receipt upload; Office Services / Finance approves & reimburses; Chart totals match accessible table totals on Reports page.

- [ ] **Step 2: Run local Worker + built Pages dev server and execute Playwright**
Run:
```bash
# Terminal 1: cd apps/api && uv run pywrangler dev --port 8787
# Terminal 2: cd apps/web && npm run build && npx wrangler pages dev dist --port 8788 --service API=workforce-api
cd apps/web && BASE_URL=http://127.0.0.1:8788 npx playwright test
```
Expected: All 3 Playwright specs PASS.

- [ ] **Step 3: Commit**
```bash
git add apps/web/playwright.config.ts apps/web/tests/e2e && git commit -m "test(e2e): add playwright browser suites for leave, payroll, office services, and a11y"
```

---

### Task 20: Provision Remote Cloudflare D1/R2, Deploy Worker & Pages, and Verify Hosted Smoke Test

**Files:**
- Modify: `apps/api/wrangler.jsonc` (real remote `database_id`)
- Create: `docs/DEPLOYMENT.md` (repeatable seed/reset instructions + demo role accounts)

- [ ] **Step 1: Provision remote D1 & R2 and update `database_id`**
Run:
```bash
cd apps/api
uv run pywrangler d1 create workforce-db
uv run pywrangler r2 bucket create workforce-files
```
Copy returned `database_id` into `apps/api/wrangler.jsonc`, then apply remote migrations & R2 seed:
```bash
uv run pywrangler d1 migrations apply workforce-db --remote
uv run python scripts/seed_r2.py --remote
```

- [ ] **Step 2: Deploy Python API Worker (with secrets) and Cloudflare Pages**
Run:
```bash
cd apps/api
uv run pywrangler deploy
cd ../web
npm run build
npx wrangler pages project create workforce-web --production-branch=main
npx wrangler pages deploy dist --project-name=workforce-web
```
Expected: Worker deployed (`workers_dev: false`), Pages deployed to `https://workforce-web.pages.dev`.

- [ ] **Step 3: Run hosted smoke test & CPU measurements (TRD §5)**
Verify against `https://workforce-web.pages.dev`:
1. SPA deep link refresh (`/people`, `/reports`) returns `200` (no 404).
2. Same-origin login (`POST /api/v1/auth/login`), authenticated write, reload persistence.
3. Concurrent approval returns `409` on second request.
4. Private receipt upload + authorized download + unauthorized `403`.
5. Trigger scheduled handler (`npx wrangler triggers` / dashboard Cron test) and inspect `delivery_attempts` + `tasks`.
6. Check Workers CPU time (`wrangler tail` / Cloudflare Dashboard Workers Metrics) for sign-in, busiest report, and scheduled run; confirm under 10 ms Free limit or upgrade Worker plan if exceeded.
7. Rehearse full 6-step PRD walkthrough (`PRD.md §4`) on hosted URL.

- [ ] **Step 4: Write `docs/DEPLOYMENT.md` and commit**
Document Pages HTTPS URL, demo role credentials, and one-command remote DB reset/reseed procedure (`d1 execute --file` / `migrations apply`).
```bash
git add apps/api/wrangler.jsonc docs/DEPLOYMENT.md && git commit -m "docs: add deployment, seed/reset guide, and remote D1 config"
```

---

## Self-Review Summary
- **PRD Coverage:** All 13 functional areas (Org/Directory, Work Assignment, Attendance/Scheduling, Leave, Salary/Month-end, Performance/Bonuses, Approvals/Notifications, Onboarding/Offboarding/Policies, Help Desk/Expenses, Equipment Loans, Recurring Work/Shift Swaps, Calendar/Slack/Teams, Insights/Scenarios) mapped to explicit tasks and verified by walkthrough Step 6.
- **TRD Coverage:** Stack (`React 19 + shadcn/Recharts`, Pages Function + `_routes.json`, Python FastAPI + `pywrangler` + `workers_dev: false`), `Asia/Kolkata` timezone + UTC timestamps, integer paise + `Decimal` half-up rounding, D1 `batch()` conditional writes, R2 private attachments, Cron Trigger idempotency, 13 backend test cases, 3 Playwright flows + mobile/a11y/chart-table parity, hosted smoke test + CPU measurement.
- **Consistency Check:** Table names (`requests`, `request_decisions`, `pay_runs`, `pay_statements`, `pay_adjustment_lines`, `bonus_proposals`, `equipment_loans`), bindings (`DB`, `FILES`, `API`), and API prefix (`/api/v1`) match across all tasks.
