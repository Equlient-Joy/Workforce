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
  working_days_json TEXT NOT NULL,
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
CREATE INDEX idx_employees_org_team ON employees(org_id, team_id, status);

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
  role TEXT NOT NULL CHECK (role IN ('employee', 'manager', 'hr', 'finance', 'office_services', 'org_admin')),
  scope_type TEXT NOT NULL CHECK (scope_type IN ('org', 'team', 'queue')),
  scope_id TEXT
);
CREATE INDEX idx_roles_account ON role_assignments(account_id, role);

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
  scope TEXT NOT NULL CHECK (scope IN ('personal', 'team', 'org')),
  revoked_at TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE projects (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  team_id TEXT NOT NULL REFERENCES teams(id),
  name TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived'))
);

CREATE TABLE recurring_templates (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  project_id TEXT NOT NULL REFERENCES projects(id),
  team_id TEXT NOT NULL REFERENCES teams(id),
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  priority TEXT NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  assignee_id TEXT REFERENCES employees(id),
  cadence TEXT NOT NULL CHECK (cadence IN ('weekly', 'monthly')),
  weekdays_json TEXT,
  day_of_month INTEGER CHECK (day_of_month BETWEEN 1 AND 31),
  active INTEGER NOT NULL DEFAULT 1 CHECK (active IN (0, 1)),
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
  priority TEXT NOT NULL CHECK (priority IN ('low', 'medium', 'high', 'urgent')),
  status TEXT NOT NULL CHECK (status IN ('todo', 'in_progress', 'blocked', 'done')),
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
  work_mode TEXT NOT NULL CHECK (work_mode IN ('office', 'remote')),
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, employee_id, local_date)
);
CREATE INDEX idx_shifts_team_date ON shifts(org_id, team_id, local_date);

CREATE TABLE attendance_days (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  local_date TEXT NOT NULL,
  clock_in_utc TEXT,
  clock_out_utc TEXT,
  work_mode TEXT NOT NULL CHECK (work_mode IN ('office', 'remote')),
  status TEXT NOT NULL CHECK (status IN ('open', 'complete', 'missing', 'corrected')),
  version INTEGER NOT NULL DEFAULT 1,
  UNIQUE (org_id, employee_id, local_date)
);

CREATE TABLE leave_entitlements (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  year INTEGER NOT NULL,
  leave_type TEXT NOT NULL CHECK (leave_type IN ('annual', 'sick', 'casual', 'unpaid')),
  allocated_days INTEGER NOT NULL CHECK (allocated_days >= 0),
  used_days INTEGER NOT NULL DEFAULT 0 CHECK (used_days >= 0),
  UNIQUE (org_id, employee_id, year, leave_type)
);

CREATE TABLE requests (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  kind TEXT NOT NULL CHECK (kind IN ('leave', 'attendance_correction', 'shift_swap', 'expense', 'equipment_loan', 'bonus_proposal', 'ticket')),
  subject TEXT NOT NULL,
  requester_employee_id TEXT NOT NULL REFERENCES employees(id),
  current_approver_role TEXT,
  current_approver_employee_id TEXT REFERENCES employees(id),
  status TEXT NOT NULL CHECK (status IN ('pending', 'awaiting_manager', 'approved', 'rejected', 'withdrawn', 'cancelled', 'in_progress', 'resolved', 'issued', 'returned')),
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
  leave_type TEXT NOT NULL CHECK (leave_type IN ('annual', 'sick', 'casual', 'unpaid')),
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
  requested_mode TEXT NOT NULL CHECK (requested_mode IN ('office', 'remote')),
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
  status TEXT NOT NULL CHECK (status IN ('draft', 'in_review', 'finalized')),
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
  kind TEXT NOT NULL CHECK (kind IN ('proration', 'unpaid_leave', 'bonus', 'addition', 'deduction', 'prior_correction')),
  description TEXT NOT NULL,
  amount_paise INTEGER NOT NULL,
  source_ref_type TEXT,
  source_ref_id TEXT,
  resolved INTEGER NOT NULL DEFAULT 0 CHECK (resolved IN (0, 1))
);

CREATE TABLE bonus_cycles (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  name TEXT NOT NULL,
  period_month TEXT NOT NULL,
  budget_paise INTEGER NOT NULL CHECK (budget_paise >= 0),
  target_rate_bps INTEGER NOT NULL DEFAULT 500,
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
  rating TEXT CHECK (rating IN ('below', 'meets', 'exceeds')),
  status TEXT NOT NULL CHECK (status IN ('draft', 'submitted', 'published')),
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
  kind TEXT NOT NULL CHECK (kind IN ('onboarding', 'offboarding')),
  name TEXT NOT NULL,
  steps_json TEXT NOT NULL
);

CREATE TABLE lifecycle_instances (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  template_id TEXT NOT NULL REFERENCES lifecycle_templates(id),
  kind TEXT NOT NULL CHECK (kind IN ('onboarding', 'offboarding')),
  anchor_date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('active', 'completed'))
);

CREATE TABLE lifecycle_tasks (
  id TEXT PRIMARY KEY,
  instance_id TEXT NOT NULL REFERENCES lifecycle_instances(id),
  category TEXT NOT NULL CHECK (category IN ('training', 'access', 'equipment', 'handover')),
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
  status TEXT NOT NULL CHECK (status IN ('pending', 'ready')),
  uploaded_by_account_id TEXT NOT NULL REFERENCES accounts(id),
  created_at TEXT NOT NULL
);

CREATE TABLE tickets (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  category TEXT NOT NULL CHECK (category IN ('hr', 'it', 'facilities')),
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
  status TEXT NOT NULL CHECK (status IN ('available', 'loaned', 'retired')),
  UNIQUE (org_id, asset_tag)
);

CREATE TABLE equipment_loans (
  request_id TEXT PRIMARY KEY REFERENCES requests(id),
  asset_id TEXT NOT NULL REFERENCES assets(id),
  employee_id TEXT NOT NULL REFERENCES employees(id),
  due_date TEXT NOT NULL,
  issued_at TEXT,
  returned_at TEXT,
  status TEXT NOT NULL CHECK (status IN ('pending', 'approved', 'issued', 'returned', 'rejected'))
);
CREATE UNIQUE INDEX idx_loans_active_asset ON equipment_loans(asset_id) WHERE status IN ('approved', 'issued');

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
  kind TEXT NOT NULL CHECK (kind IN ('slack', 'teams')),
  name TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('preview', 'live')),
  secret_env_key TEXT,
  enabled INTEGER NOT NULL DEFAULT 1 CHECK (enabled IN (0, 1))
);

CREATE TABLE delivery_attempts (
  id TEXT PRIMARY KEY,
  org_id TEXT NOT NULL REFERENCES organizations(id),
  job_kind TEXT NOT NULL,
  idempotency_key TEXT NOT NULL,
  destination_id TEXT REFERENCES integration_destinations(id),
  status TEXT NOT NULL CHECK (status IN ('pending', 'sent', 'previewed', 'failed')),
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
