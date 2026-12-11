# Workforce Deployment, Seed, and Verification Guide

## Demo Role Accounts (Password: `DemoPass!2026`)
| Role | Email | Key Capabilities |
|---|---|---|
| Employee | `employee@workforce.demo` | Check in/out, tasks, leave, expenses, print finalized statements |
| Teammate | `teammate@workforce.demo` | Accept shift swaps, view team schedule |
| Manager | `manager@workforce.demo` | Team coverage, leave/attendance approvals, task reassignment, reviews, staffing scenario |
| HR | `hr@workforce.demo` | Directory/archiving, publish reviews, cancel pre-start leave, lifecycle, policies |
| Finance (Preparer) | `finance.prep@workforce.demo` | Prepare pay runs, resolve exceptions, assess/override bonuses, bonus pool scenario |
| Finance (Reviewer) | `finance.rev@workforce.demo` | Finalize prepared pay runs, CSV export |
| Office Services | `office@workforce.demo` | IT/facilities tickets, equipment loans (issue/return) |
| Org Admin | `admin@workforce.demo` | Role assignments, work calendar/holidays, integration settings |

## Local Development
1. Apply D1 migrations and seed local R2 fixtures:
   ```bash
   cd apps/api
   uv sync
   uv run pywrangler d1 migrations apply workforce-db --local
   uv run python scripts/seed_r2.py --local
   ```
2. Run Python FastAPI Worker locally:
   ```bash
   cd apps/api
   uv run pywrangler dev --port 8787
   ```
3. Run React Vite dev server (proxies `/api/*` to `127.0.0.1:8787`):
   ```bash
   cd apps/web
   npm install
   npm run dev
   ```
   Or test the exact Cloudflare Pages routing shape:
   ```bash
   cd apps/web
   npm run build
   npx wrangler pages dev dist --port 8788 --service API=workforce-api
   ```

## Backend Verification
```bash
cd apps/api
uv run pytest -v
```

## Remote Cloudflare Provisioning & Deployment
1. Create D1 & KV (free-tier friendly; no R2 required) and update `database_id` / `id` in `apps/api/wrangler.jsonc`:
   ```bash
   cd apps/api
   uv run pywrangler d1 create workforce-db
   uv run pywrangler kv namespace create FILES_KV --binding FILES_KV
   ```
2. Apply remote migrations & seed remote KV fixtures:
   ```bash
   cd apps/api
   uv run pywrangler d1 migrations apply workforce-db --remote
   uv run python scripts/seed_r2.py --remote
   ```
3. Deploy Worker (`workers_dev: false`) & Pages (`API` service binding):
   ```bash
   cd apps/api && uv run pywrangler deploy
   cd ../web && npm run build
   npx wrangler pages project create workforce-web --production-branch=main
   npx wrangler pages deploy dist --project-name=workforce-web
   ```

## Reset & Reseed Demo Database
Use a dedicated, isolated demo D1 database (`workforce-db`) so resets never affect another environment.
`apps/api/scripts/reset_schema.sql` drops all domain tables and `d1_migrations` so migrations `0001_initial.sql` and `0002_seed.sql` replay cleanly from scratch:

```bash
cd apps/api
# Local reset:
uv run pywrangler d1 execute workforce-db --local --file=scripts/reset_schema.sql
uv run pywrangler d1 migrations apply workforce-db --local
uv run python scripts/seed_r2.py --local

# Remote reset (isolated demo DB):
uv run pywrangler d1 execute workforce-db --remote --file=scripts/reset_schema.sql
uv run pywrangler d1 migrations apply workforce-db --remote
uv run python scripts/seed_r2.py --remote
```
