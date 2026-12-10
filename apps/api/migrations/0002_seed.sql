-- Deterministic synthetic office seed for Workforce demo (1 office, 3 teams, 18 employees, 2 pay periods)

INSERT INTO organizations (id, name, timezone, currency, created_at) VALUES
('org_demo', 'Acme India Office', 'Asia/Kolkata', 'INR', '2026-01-01T00:00:00Z');

INSERT INTO work_calendars (id, org_id, name, working_days_json, shift_start_local, shift_end_local) VALUES
('cal_default', 'org_demo', 'India Standard Mon-Fri', '[1,2,3,4,5]', '09:30', '18:30');

INSERT INTO holidays (id, org_id, local_date, name) VALUES
('hol_christmas', 'org_demo', '2026-12-25', 'Christmas Day'),
('hol_newyear', 'org_demo', '2027-01-01', 'New Year Day');

INSERT INTO teams (id, org_id, name, min_staff_per_day, lead_employee_id) VALUES
('team_eng', 'org_demo', 'Engineering', 3, 'emp_priya'),
('team_des', 'org_demo', 'Design', 2, 'emp_ananya'),
('team_ops', 'org_demo', 'People & Finance Ops', 2, 'emp_sneha');

-- 18 synthetic employees
INSERT INTO employees (id, org_id, team_id, employee_code, full_name, email, title, manager_id, start_date, end_date, status, phone, work_location) VALUES
('emp_admin',    'org_demo', 'team_ops', 'WF-001', 'Raghav Menon',    'admin@workforce.demo',        'Head of Workplace',     NULL,        '2024-01-10', NULL,         'active',   '+91-98000-00001', 'Bengaluru HQ'),
('emp_priya',    'org_demo', 'team_eng', 'WF-002', 'Priya Nair',      'manager@workforce.demo',      'Engineering Manager',   'emp_admin', '2024-02-01', NULL,         'active',   '+91-98000-00002', 'Bengaluru HQ'),
('emp_ananya',   'org_demo', 'team_des', 'WF-003', 'Ananya Rao',      'ananya@workforce.demo',       'Design Lead',           'emp_admin', '2024-03-01', NULL,         'active',   '+91-98000-00003', 'Bengaluru HQ'),
('emp_sneha',    'org_demo', 'team_ops', 'WF-004', 'Sneha Kulkarni',  'hr@workforce.demo',           'HR Partner',            'emp_admin', '2024-03-15', NULL,         'active',   '+91-98000-00004', 'Bengaluru HQ'),
('emp_fin_prep', 'org_demo', 'team_ops', 'WF-005', 'Devendra Joshi',  'finance.prep@workforce.demo', 'Payroll Specialist',    'emp_admin', '2024-04-01', NULL,         'active',   '+91-98000-00005', 'Bengaluru HQ'),
('emp_fin_rev',  'org_demo', 'team_ops', 'WF-006', 'Neha Kapoor',     'finance.rev@workforce.demo',  'Finance Controller',    'emp_admin', '2024-04-01', NULL,         'active',   '+91-98000-00006', 'Bengaluru HQ'),
('emp_office',   'org_demo', 'team_ops', 'WF-007', 'Suresh Iyer',     'office@workforce.demo',       'IT & Facilities Lead',  'emp_admin', '2024-05-01', NULL,         'active',   '+91-98000-00007', 'Bengaluru HQ'),
('emp_aarav',    'org_demo', 'team_eng', 'WF-008', 'Aarav Sharma',    'employee@workforce.demo',     'Senior Engineer',       'emp_priya', '2024-06-01', NULL,         'active',   '+91-98000-00008', 'Bengaluru HQ'),
('emp_diya',     'org_demo', 'team_eng', 'WF-009', 'Diya Verma',      'teammate@workforce.demo',     'Backend Engineer',      'emp_priya', '2024-07-01', NULL,         'active',   '+91-98000-00009', 'Bengaluru HQ'),
('emp_kabir',    'org_demo', 'team_eng', 'WF-010', 'Kabir Das',       'kabir@workforce.demo',        'Frontend Engineer',     'emp_priya', '2024-08-01', NULL,         'active',   '+91-98000-00010', 'Remote'),
('emp_meera',    'org_demo', 'team_eng', 'WF-011', 'Meera Krishnan',  'meera@workforce.demo',        'QA Engineer',           'emp_priya', '2024-09-01', NULL,         'active',   '+91-98000-00011', 'Bengaluru HQ'),
('emp_rohan',    'org_demo', 'team_eng', 'WF-012', 'Rohan Gupta',     'rohan@workforce.demo',        'Junior Engineer',       'emp_priya', '2026-12-07', NULL,         'active',   '+91-98000-00012', 'Bengaluru HQ'),
('emp_vikram',   'org_demo', 'team_des', 'WF-013', 'Vikram Sethi',    'vikram@workforce.demo',       'Product Designer',      'emp_ananya','2024-10-01', '2026-12-24', 'active',   '+91-98000-00013', 'Bengaluru HQ'),
('emp_tara',     'org_demo', 'team_des', 'WF-014', 'Tara Bansal',     'tara@workforce.demo',         'UX Researcher',         'emp_ananya','2025-01-15', NULL,         'active',   '+91-98000-00014', 'Remote'),
('emp_ishaan',   'org_demo', 'team_des', 'WF-015', 'Ishaan Roy',      'ishaan@workforce.demo',       'UI Designer',           'emp_ananya','2025-02-01', NULL,         'active',   '+91-98000-00015', 'Bengaluru HQ'),
('emp_kiran',    'org_demo', 'team_ops', 'WF-016', 'Kiran Hegde',     'kiran@workforce.demo',        'Facilities Coordinator','emp_office','2025-03-01', NULL,         'active',   '+91-98000-00016', 'Bengaluru HQ'),
('emp_pooja',    'org_demo', 'team_ops', 'WF-017', 'Pooja Bhat',      'pooja@workforce.demo',        'HR Specialist',         'emp_sneha', '2025-04-01', NULL,         'active',   '+91-98000-00017', 'Bengaluru HQ'),
('emp_arjun_old','org_demo', 'team_eng', 'WF-018', 'Arjun Malhotra',  'arjun.old@workforce.demo',    'Former Engineer',       'emp_priya', '2024-01-15', '2026-10-31', 'archived', '+91-98000-00018', 'Bengaluru HQ');

-- Accounts (password: DemoPass!2026)
INSERT INTO accounts (id, org_id, employee_id, email, password_hash, is_active) VALUES
('acc_admin',    'org_demo', 'emp_admin',    'admin@workforce.demo',        'pbkdf2_sha256$100000$d29ya2ZvcmNlX2RlbW9fc2FsdF8yMDI2$x/0bDjQrtnPmUwWMO0iIPmuQeCJEg4cgrMwL/cCsyfM=', 1),
('acc_manager',  'org_demo', 'emp_priya',    'manager@workforce.demo',      'pbkdf2_sha256$100000$d29ya2ZvcmNlX2RlbW9fc2FsdF8yMDI2$x/0bDjQrtnPmUwWMO0iIPmuQeCJEg4cgrMwL/cCsyfM=', 1),
('acc_hr',       'org_demo', 'emp_sneha',    'hr@workforce.demo',           'pbkdf2_sha256$100000$d29ya2ZvcmNlX2RlbW9fc2FsdF8yMDI2$x/0bDjQrtnPmUwWMO0iIPmuQeCJEg4cgrMwL/cCsyfM=', 1),
('acc_fin_prep', 'org_demo', 'emp_fin_prep', 'finance.prep@workforce.demo', 'pbkdf2_sha256$100000$d29ya2ZvcmNlX2RlbW9fc2FsdF8yMDI2$x/0bDjQrtnPmUwWMO0iIPmuQeCJEg4cgrMwL/cCsyfM=', 1),
('acc_fin_rev',  'org_demo', 'emp_fin_rev',  'finance.rev@workforce.demo',  'pbkdf2_sha256$100000$d29ya2ZvcmNlX2RlbW9fc2FsdF8yMDI2$x/0bDjQrtnPmUwWMO0iIPmuQeCJEg4cgrMwL/cCsyfM=', 1),
('acc_office',   'org_demo', 'emp_office',   'office@workforce.demo',       'pbkdf2_sha256$100000$d29ya2ZvcmNlX2RlbW9fc2FsdF8yMDI2$x/0bDjQrtnPmUwWMO0iIPmuQeCJEg4cgrMwL/cCsyfM=', 1),
('acc_employee', 'org_demo', 'emp_aarav',    'employee@workforce.demo',     'pbkdf2_sha256$100000$d29ya2ZvcmNlX2RlbW9fc2FsdF8yMDI2$x/0bDjQrtnPmUwWMO0iIPmuQeCJEg4cgrMwL/cCsyfM=', 1),
('acc_teammate', 'org_demo', 'emp_diya',     'teammate@workforce.demo',     'pbkdf2_sha256$100000$d29ya2ZvcmNlX2RlbW9fc2FsdF8yMDI2$x/0bDjQrtnPmUwWMO0iIPmuQeCJEg4cgrMwL/cCsyfM=', 1),
('acc_kabir',    'org_demo', 'emp_kabir',    'kabir@workforce.demo',        'pbkdf2_sha256$100000$d29ya2ZvcmNlX2RlbW9fc2FsdF8yMDI2$x/0bDjQrtnPmUwWMO0iIPmuQeCJEg4cgrMwL/cCsyfM=', 1),
('acc_archived', 'org_demo', 'emp_arjun_old','arjun.old@workforce.demo',    'pbkdf2_sha256$100000$d29ya2ZvcmNlX2RlbW9fc2FsdF8yMDI2$x/0bDjQrtnPmUwWMO0iIPmuQeCJEg4cgrMwL/cCsyfM=', 0);

INSERT INTO role_assignments (id, org_id, account_id, role, scope_type, scope_id) VALUES
('ra_1',  'org_demo', 'acc_admin',    'org_admin',       'org',   NULL),
('ra_2',  'org_demo', 'acc_admin',    'employee',        'org',   NULL),
('ra_3',  'org_demo', 'acc_manager',  'manager',         'team',  'team_eng'),
('ra_4',  'org_demo', 'acc_manager',  'employee',        'org',   NULL),
('ra_5',  'org_demo', 'acc_hr',       'hr',              'org',   NULL),
('ra_6',  'org_demo', 'acc_hr',       'employee',        'org',   NULL),
('ra_7',  'org_demo', 'acc_fin_prep', 'finance',         'org',   NULL),
('ra_8',  'org_demo', 'acc_fin_prep', 'employee',        'org',   NULL),
('ra_9',  'org_demo', 'acc_fin_rev',  'finance',         'org',   NULL),
('ra_10', 'org_demo', 'acc_fin_rev',  'employee',        'org',   NULL),
('ra_11', 'org_demo', 'acc_office',   'office_services', 'org',   NULL),
('ra_12', 'org_demo', 'acc_office',   'employee',        'org',   NULL),
('ra_13', 'org_demo', 'acc_employee', 'employee',        'org',   NULL),
('ra_14', 'org_demo', 'acc_teammate', 'employee',        'org',   NULL),
('ra_15', 'org_demo', 'acc_kabir',    'employee',        'org',   NULL);

-- Projects, recurring templates, tasks
INSERT INTO projects (id, org_id, team_id, name, status) VALUES
('proj_platform', 'org_demo', 'team_eng', 'Q4 Platform Reliability', 'active'),
('proj_design',   'org_demo', 'team_des', 'Design System v2',        'active'),
('proj_ops',      'org_demo', 'team_ops', 'Office Q4 Readiness',     'active');

INSERT INTO recurring_templates (id, org_id, project_id, team_id, title, description, priority, assignee_id, cadence, weekdays_json, day_of_month, active, updated_at) VALUES
('rec_weekly_standup', 'org_demo', 'proj_platform', 'team_eng', 'Weekly On-Call Handoff Notes', 'Publish weekly incident summary before Friday EOD.', 'medium', 'emp_aarav', 'weekly', '[5]', NULL, 1, '2026-12-01T09:00:00Z'),
('rec_monthly_audit',  'org_demo', 'proj_ops',      'team_ops', 'Monthly Access & Asset Audit', 'Reconcile laptop inventory and active role assignments.', 'high', 'emp_office', 'monthly', NULL, 28, 1, '2026-12-01T09:00:00Z');

INSERT INTO tasks (id, org_id, project_id, team_id, title, description, owner_id, priority, status, due_date, recurring_template_id, scheduled_date, version, created_at, updated_at) VALUES
('task_1', 'org_demo', 'proj_platform', 'team_eng', 'Finalize D1 migration rollback check', 'Verify batch rollback under load.', 'emp_aarav', 'high', 'in_progress', '2026-12-11', NULL, NULL, 1, '2026-12-08T05:00:00Z', '2026-12-10T09:00:00Z'),
('task_2', 'org_demo', 'proj_platform', 'team_eng', 'Friday release cutover & smoke check', 'Critical Friday deadline impacted if Aarav takes Dec 18 off.', 'emp_aarav', 'urgent', 'todo', '2026-12-18', NULL, NULL, 1, '2026-12-09T06:00:00Z', '2026-12-09T06:00:00Z'),
('task_3', 'org_demo', 'proj_platform', 'team_eng', 'Add CSV streaming export headers', 'Completed evidence task for Q4 review.', 'emp_aarav', 'medium', 'done', '2026-12-09', NULL, NULL, 1, '2026-12-02T05:00:00Z', '2026-12-09T11:00:00Z'),
('task_4', 'org_demo', 'proj_platform', 'team_eng', 'Update API error boundary schema', 'Completed evidence task for Diya.', 'emp_diya', 'high', 'done', '2026-12-08', NULL, NULL, 1, '2026-12-01T05:00:00Z', '2026-12-08T12:00:00Z'),
('task_5', 'org_demo', 'proj_platform', 'team_eng', 'Fix mobile attendance drawer layout', 'Overdue task for reporting.', 'emp_kabir', 'medium', 'blocked', '2026-12-10', NULL, NULL, 1, '2026-12-04T05:00:00Z', '2026-12-10T10:00:00Z'),
('task_6', 'org_demo', 'proj_design',   'team_des', 'Audit contrast tokens on payroll table', 'Unassigned design task.', NULL, 'medium', 'todo', '2026-12-15', NULL, NULL, 1, '2026-12-07T05:00:00Z', '2026-12-07T05:00:00Z');

INSERT INTO task_comments (id, task_id, author_employee_id, body, mentioned_employee_ids_json, created_at) VALUES
('tcom_1', 'task_2', 'emp_priya', 'Please confirm coverage with @emp_diya before next Friday.', '["emp_diya"]', '2026-12-10T10:30:00Z');

-- Shifts (current week + next week Dec 14-18 + swap week Dec 21-22)
INSERT INTO shifts (id, org_id, employee_id, team_id, local_date, start_time, end_time, work_mode, version) VALUES
('sh_1',  'org_demo', 'emp_aarav', 'team_eng', '2026-12-11', '09:30', '18:30', 'office', 1),
('sh_2',  'org_demo', 'emp_diya',  'team_eng', '2026-12-11', '09:30', '18:30', 'office', 1),
('sh_3',  'org_demo', 'emp_kabir', 'team_eng', '2026-12-11', '09:30', '18:30', 'remote', 1),
('sh_4',  'org_demo', 'emp_meera', 'team_eng', '2026-12-11', '09:30', '18:30', 'office', 1),
('sh_5',  'org_demo', 'emp_aarav', 'team_eng', '2026-12-18', '09:30', '18:30', 'office', 1),
('sh_6',  'org_demo', 'emp_diya',  'team_eng', '2026-12-18', '09:30', '18:30', 'office', 1),
('sh_7',  'org_demo', 'emp_kabir', 'team_eng', '2026-12-18', '09:30', '18:30', 'remote', 1),
('sh_8',  'org_demo', 'emp_meera', 'team_eng', '2026-12-18', '09:30', '18:30', 'office', 1),
('sh_9',  'org_demo', 'emp_aarav', 'team_eng', '2026-12-21', '09:30', '18:30', 'office', 1),
('sh_10', 'org_demo', 'emp_diya',  'team_eng', '2026-12-22', '09:30', '18:30', 'remote', 1),
('sh_11', 'org_demo', 'emp_vikram','team_des', '2026-12-18', '09:30', '18:30', 'office', 1),
('sh_12', 'org_demo', 'emp_tara',  'team_des', '2026-12-18', '09:30', '18:30', 'remote', 1);

-- Attendance days (including incomplete/missing record on 2026-12-08 for emp_aarav)
INSERT INTO attendance_days (id, org_id, employee_id, local_date, clock_in_utc, clock_out_utc, work_mode, status, version) VALUES
('att_1', 'org_demo', 'emp_aarav', '2026-12-07', '2026-12-07T04:05:00Z', '2026-12-07T13:05:00Z', 'office', 'complete', 1),
('att_2', 'org_demo', 'emp_aarav', '2026-12-08', '2026-12-08T04:10:00Z', NULL,                   'office', 'missing',  1),
('att_3', 'org_demo', 'emp_aarav', '2026-12-09', '2026-12-09T04:00:00Z', '2026-12-09T13:00:00Z', 'office', 'complete', 1),
('att_4', 'org_demo', 'emp_aarav', '2026-12-10', '2026-12-10T04:02:00Z', '2026-12-10T13:10:00Z', 'office', 'complete', 1),
('att_5', 'org_demo', 'emp_diya',  '2026-12-09', '2026-12-09T04:00:00Z', '2026-12-09T13:00:00Z', 'office', 'complete', 1),
('att_6', 'org_demo', 'emp_kabir', '2026-12-09', '2026-12-09T04:15:00Z', '2026-12-09T13:00:00Z', 'remote', 'complete', 1);

-- Leave entitlements (2026)
INSERT INTO leave_entitlements (id, org_id, employee_id, year, leave_type, allocated_days, used_days) VALUES
('le_aarav_ann', 'org_demo', 'emp_aarav', 2026, 'annual', 18, 4),
('le_aarav_sic', 'org_demo', 'emp_aarav', 2026, 'sick',   10, 1),
('le_diya_ann',  'org_demo', 'emp_diya',  2026, 'annual', 18, 2),
('le_kabir_ann', 'org_demo', 'emp_kabir', 2026, 'annual', 18, 6),
('le_kabir_unp', 'org_demo', 'emp_kabir', 2026, 'unpaid', 10, 1),
('le_meera_ann', 'org_demo', 'emp_meera', 2026, 'annual', 18, 3);

-- Attachments (ready seeded files)
INSERT INTO attachments (id, org_id, r2_key, filename, content_type, size_bytes, owner_type, owner_id, status, uploaded_by_account_id, created_at) VALUES
('att_policy_v2', 'org_demo', 'seed/policy-handbook-v2.pdf', 'policy-handbook-v2.pdf', 'application/pdf', 49, 'policy_version', 'pv_2', 'ready', 'acc_hr', '2026-12-01T08:00:00Z'),
('att_receipt_1', 'org_demo', 'seed/receipt-taxi.png',       'receipt-taxi.png',       'image/png',       69, 'expense',        'req_exp_1', 'ready', 'acc_employee', '2026-12-09T10:00:00Z');

-- Seeded requests across all workflows
INSERT INTO requests (id, org_id, kind, subject, requester_employee_id, current_approver_role, current_approver_employee_id, status, version, idempotency_key, created_at, decided_at) VALUES
('req_leave_kabir', 'org_demo', 'leave',                 'Annual leave on 2026-12-18 (Friday)', 'emp_kabir', 'manager', 'emp_priya',  'approved', 2, 'seed-leave-kabir', '2026-12-02T07:00:00Z', '2026-12-03T08:00:00Z'),
('req_att_1',       'org_demo', 'attendance_correction', 'Missing clock-out on 2026-12-08',     'emp_aarav', 'manager', 'emp_priya',  'pending',  1, 'seed-att-1',       '2026-12-09T09:00:00Z', NULL),
('req_ticket_it',   'org_demo', 'ticket',                'VPN certificate renewal on laptop',   'emp_aarav', 'office_services', 'emp_office', 'in_progress', 1, 'seed-tkt-it', '2026-12-09T11:00:00Z', NULL),
('req_ticket_fac',  'org_demo', 'ticket',                'Conference room B projector flicker', 'emp_diya',  'office_services', 'emp_office', 'pending',     1, 'seed-tkt-fac','2026-12-10T06:00:00Z', NULL),
('req_exp_1',       'org_demo', 'expense',               'Client visit airport cab (INR 1,450)', 'emp_aarav', 'finance', 'emp_fin_prep', 'pending',   1, 'seed-exp-1',       '2026-12-09T10:05:00Z', NULL),
('req_loan_vikram', 'org_demo', 'equipment_loan',        'MacBook Pro 14 (ASSET-LAP-03)',       'emp_vikram','office_services', 'emp_office', 'issued',    2, 'seed-loan-v',      '2026-06-01T08:00:00Z', '2026-06-01T10:00:00Z'),
('req_bonus_diya',  'org_demo', 'bonus_proposal',        'Q4 Performance Bonus — Diya Verma',   'emp_priya', 'finance', 'emp_fin_prep', 'pending',   1, 'seed-bonus-diya',  '2026-12-10T08:00:00Z', NULL);

INSERT INTO request_decisions (id, request_id, actor_account_id, action, comment, created_at) VALUES
('rdec_1', 'req_leave_kabir', 'acc_manager', 'approved', 'Coverage OK with 3 remaining engineers.', '2026-12-03T08:00:00Z'),
('rdec_2', 'req_loan_vikram', 'acc_office',  'issued',   'Handed over with charger.', '2026-06-01T10:00:00Z');

INSERT INTO leave_requests (request_id, employee_id, leave_type, start_date, end_date, days_charged, private_note) VALUES
('req_leave_kabir', 'emp_kabir', 'annual', '2026-12-18', '2026-12-18', 1, 'Family travel — HR only private note.');

INSERT INTO attendance_corrections (request_id, attendance_day_id, requested_clock_in_utc, requested_clock_out_utc, requested_mode, reason) VALUES
('req_att_1', 'att_2', '2026-12-08T04:10:00Z', '2026-12-08T13:15:00Z', 'office', 'Badge reader offline at exit.');

INSERT INTO tickets (request_id, category, assignee_employee_id, description, resolution) VALUES
('req_ticket_it',  'it',         'emp_office', 'macOS WireGuard profile expires Dec 15.', ''),
('req_ticket_fac', 'facilities', NULL,         'HDMI port on Room B wall plate drops signal.', '');

INSERT INTO ticket_comments (id, ticket_request_id, author_employee_id, body, created_at) VALUES
('tc_1', 'req_ticket_it', 'emp_office', 'Generating updated cert profile today.', '2026-12-10T07:00:00Z');

INSERT INTO expenses (request_id, employee_id, amount_paise, category, expense_date, receipt_attachment_id) VALUES
('req_exp_1', 'emp_aarav', 145000, 'Travel', '2026-12-08', 'att_receipt_1');

INSERT INTO assets (id, org_id, asset_tag, name, category, status) VALUES
('asset_monitor_02', 'org_demo', 'ASSET-MON-02', 'Dell 27" 4K Monitor',    'Monitor', 'available'),
('asset_dock_05',    'org_demo', 'ASSET-DOC-05', 'CalDigit TS4 Dock',      'Accessory','available'),
('asset_laptop_03',  'org_demo', 'ASSET-LAP-03', 'MacBook Pro 14" M3 Pro', 'Laptop',  'loaned');

INSERT INTO equipment_loans (request_id, asset_id, employee_id, due_date, issued_at, returned_at, status) VALUES
('req_loan_vikram', 'asset_laptop_03', 'emp_vikram', '2026-12-24', '2026-06-01T10:00:00Z', NULL, 'issued');

-- Salaries (monthly base in paise)
INSERT INTO salary_records (id, org_id, employee_id, effective_from, monthly_base_paise) VALUES
('sal_aarav', 'org_demo', 'emp_aarav', '2026-04-01', 15000000),
('sal_diya',  'org_demo', 'emp_diya',  '2026-04-01', 12000000),
('sal_kabir', 'org_demo', 'emp_kabir', '2026-04-01', 11000000),
('sal_meera', 'org_demo', 'emp_meera', '2026-04-01', 10000000),
('sal_rohan', 'org_demo', 'emp_rohan', '2026-12-07',  7500000),
('sal_priya', 'org_demo', 'emp_priya', '2026-04-01', 22000000),
('sal_sneha', 'org_demo', 'emp_sneha', '2026-04-01', 14000000),
('sal_vikram','org_demo', 'emp_vikram','2026-04-01', 13000000);

-- Pay runs: 2026-11 (finalized) & 2026-12 (draft with unresolved items)
INSERT INTO pay_runs (id, org_id, period_month, status, prepared_by_account_id, finalized_by_account_id, finalized_at, version) VALUES
('run_2026_11', 'org_demo', '2026-11', 'finalized', 'acc_fin_prep', 'acc_fin_rev', '2026-11-30T12:00:00Z', 2),
('run_2026_12', 'org_demo', '2026-12', 'draft',     'acc_fin_prep', NULL,          NULL,                   1);

INSERT INTO pay_statements (id, pay_run_id, employee_id, base_paise, additions_paise, deductions_paise, bonus_paise, net_paise, prev_net_paise, change_reason, approver_name, approved_at) VALUES
('st_11_aarav', 'run_2026_11', 'emp_aarav', 15000000, 0, 0, 0, 15000000, 15000000, 'Standard monthly salary', 'Neha Kapoor', '2026-11-30T12:00:00Z'),
('st_11_diya',  'run_2026_11', 'emp_diya',  12000000, 0, 0, 0, 12000000, 12000000, 'Standard monthly salary', 'Neha Kapoor', '2026-11-30T12:00:00Z'),
('st_11_kabir', 'run_2026_11', 'emp_kabir', 11000000, 0, 0, 0, 11000000, 11000000, 'Standard monthly salary', 'Neha Kapoor', '2026-11-30T12:00:00Z'),
('st_12_aarav', 'run_2026_12', 'emp_aarav', 15000000, 0, 0, 0, 15000000, 15000000, 'Pending attendance correction (2026-12-08)', NULL, NULL),
('st_12_diya',  'run_2026_12', 'emp_diya',  12000000, 0, 0, 0, 12000000, 12000000, 'Pending Q4 bonus approval', NULL, NULL),
('st_12_kabir', 'run_2026_12', 'emp_kabir', 11000000, 0, 354839, 0, 10645161, 11000000, '1 unpaid leave day deduction', NULL, NULL),
('st_12_rohan', 'run_2026_12', 'emp_rohan',  7500000, 0, 1451613, 0, 6048387, NULL, 'Mid-month Dec 7 start proration', NULL, NULL);

INSERT INTO pay_adjustment_lines (id, statement_id, kind, description, amount_paise, source_ref_type, source_ref_id, resolved) VALUES
('adj_12_kabir_unp', 'st_12_kabir', 'unpaid_leave', 'Unpaid leave deduction (1 day)', -354839, 'leave_entitlement', 'le_kabir_unp', 0),
('adj_12_rohan_pro', 'st_12_rohan', 'proration',    'Dec 7 join proration (-6 days)', -1451613, 'employee', 'emp_rohan', 1);

-- Bonus cycle & performance reviews
INSERT INTO bonus_cycles (id, org_id, name, period_month, budget_paise, target_rate_bps, multipliers_json) VALUES
('cycle_2026_12', 'org_demo', '2026 Q4 Annual Bonus', '2026-12', 2500000, 500, '{"below":0,"meets":1,"exceeds":1.25}');

INSERT INTO performance_reviews (id, org_id, cycle_id, employee_id, reviewer_employee_id, goals_json, outcomes_text, manager_feedback, evidence_task_ids_json, rating, status, published_by_account_id, published_at) VALUES
('rev_aarav', 'org_demo', 'cycle_2026_12', 'emp_aarav', 'emp_priya', '["Ship D1 atomic batching","Zero P1 outages in Q4"]', 'Delivered CSV export and D1 migration checks ahead of schedule.', 'Consistently unblocks peers and owns production reliability.', '["task_3"]', 'exceeds', 'draft', NULL, NULL),
('rev_diya',  'org_demo', 'cycle_2026_12', 'emp_diya',  'emp_priya', '["Harden API error schema"]', 'Completed API boundary schema ahead of freeze.', 'Strong execution across backend endpoints.', '["task_4"]', 'meets', 'published', 'acc_hr', '2026-12-10T07:30:00Z');

-- Diya: 12000000 paise * 5% * 1.0 = 600000 paise (INR 6,000.00)
INSERT INTO bonus_proposals (request_id, cycle_id, review_id, employee_id, base_snapshot_paise, computed_paise, proposed_paise, override_reason) VALUES
('req_bonus_diya', 'cycle_2026_12', 'rev_diya', 'emp_diya', 12000000, 600000, 600000, '');

-- Onboarding & offboarding templates and instances
INSERT INTO lifecycle_templates (id, org_id, kind, name, steps_json) VALUES
('tpl_onboard',  'org_demo', 'onboarding',  'Standard Engineer Onboarding', '[{"category":"access","title":"Provision Google Workspace & GitHub","offset_days":0,"role":"office_services"},{"category":"equipment","title":"Issue workstation & badge","offset_days":1,"role":"office_services"},{"category":"training","title":"Complete security & handbook review","offset_days":5,"role":"hr"}]'),
('tpl_offboard', 'org_demo', 'offboarding', 'Standard Employee Offboarding', '[{"category":"handover","title":"Transfer active project documentation","offset_days":-3,"role":"manager"},{"category":"equipment","title":"Collect active equipment loans","offset_days":0,"role":"office_services"},{"category":"access","title":"Revoke SSO & VPN credentials","offset_days":0,"role":"office_services"}]');

INSERT INTO lifecycle_instances (id, org_id, employee_id, template_id, kind, anchor_date, status) VALUES
('life_on_rohan',  'org_demo', 'emp_rohan',  'tpl_onboard',  'onboarding',  '2026-12-07', 'active'),
('life_off_vikram','org_demo', 'emp_vikram', 'tpl_offboard', 'offboarding', '2026-12-24', 'active');

INSERT INTO lifecycle_tasks (id, instance_id, category, title, assignee_employee_id, due_date, completed_at) VALUES
('lt_1', 'life_on_rohan',   'access',    'Provision Google Workspace & GitHub', 'emp_office', '2026-12-07', '2026-12-07T06:00:00Z'),
('lt_2', 'life_on_rohan',   'equipment', 'Issue workstation & badge',           'emp_office', '2026-12-08', '2026-12-08T09:00:00Z'),
('lt_3', 'life_on_rohan',   'training',  'Complete security & handbook review', 'emp_sneha',  '2026-12-12', NULL),
('lt_4', 'life_off_vikram', 'handover',  'Transfer active project documentation','emp_ananya','2026-12-21', NULL),
('lt_5', 'life_off_vikram', 'equipment', 'Collect active equipment loans',      'emp_office', '2026-12-24', NULL),
('lt_6', 'life_off_vikram', 'access',    'Revoke SSO & VPN credentials',        'emp_office', '2026-12-24', NULL);

-- Policies & acknowledgements
INSERT INTO policies (id, org_id, title) VALUES
('pol_handbook', 'org_demo', 'Employee Handbook & Leave Policy');

INSERT INTO policy_versions (id, policy_id, version_label, summary, attachment_id, published_at) VALUES
('pv_1', 'pol_handbook', 'v1.0', 'Initial 2026 office handbook.', NULL, '2026-01-15T06:00:00Z'),
('pv_2', 'pol_handbook', 'v2.0', 'Updated hybrid attendance & travel reimbursement rules.', 'att_policy_v2', '2026-12-01T08:00:00Z');

INSERT INTO policy_acknowledgements (id, policy_version_id, employee_id, acknowledged_at) VALUES
('pack_1', 'pv_1', 'emp_aarav', '2026-01-16T05:00:00Z'),
('pack_2', 'pv_2', 'emp_diya',  '2026-12-02T05:00:00Z');

-- Integrations (preview mode) + calendar token (plain token for demo seed: 'demo-cal-token-aarav', sha256 stored)
INSERT INTO integration_destinations (id, org_id, kind, name, mode, secret_env_key, enabled) VALUES
('int_slack', 'org_demo', 'slack', '#workforce-ops (Slack)', 'preview', 'SLACK_WEBHOOK_URL', 1),
('int_teams', 'org_demo', 'teams', 'Operations Channel (Teams)', 'preview', 'TEAMS_WEBHOOK_URL', 1);

INSERT INTO delivery_attempts (id, org_id, job_kind, idempotency_key, destination_id, status, payload_json, error_text, created_at) VALUES
('del_1', 'org_demo', 'digest', '2026-12-10:int_slack', 'int_slack', 'previewed', '{"channel":"#workforce-ops","pending_approvals":4,"open_tasks":4,"link":"/requests"}', NULL, '2026-12-10T12:00:00Z');

INSERT INTO calendar_tokens (id, org_id, account_id, token_digest, scope, revoked_at, created_at) VALUES
('ct_aarav', 'org_demo', 'acc_employee', 'd6026571ffc5de3ffc7186772979d4e19825f48316cdd2002177dabf1c2b623a', 'team', NULL, '2026-12-01T05:00:00Z');

INSERT INTO notifications (id, org_id, recipient_account_id, kind, title, link_path, read_at, created_at) VALUES
('notif_1', 'org_demo', 'acc_teammate', 'mention', 'Priya Nair mentioned you on Friday release cutover & smoke check', '/work?task=task_2', NULL, '2026-12-10T10:30:00Z'),
('notif_2', 'org_demo', 'acc_manager',  'request', 'Aarav Sharma submitted an attendance correction for 2026-12-08', '/requests?id=req_att_1', NULL, '2026-12-09T09:00:00Z');
