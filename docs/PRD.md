# Workforce Product Requirements Document

## 1. Goal and release target

Workforce is an office-management app that connects assignments, staffing, attendance, leave, salary, performance, and office services. A manager who sees that Friday is understaffed can open the affected shifts and tasks and arrange coverage from the same app.

The first release is a working project demo for one office, with synthetic employees, three teams, and two monthly pay periods. Every workflow below has a working path and seeded examples.

Publish the React app at one HTTPS URL on Cloudflare Pages. A Cloudflare Worker serves the API and D1 stores the seeded records and workflow changes. Reviewers can sign in with the supplied role accounts and see their saved changes after a reload. Slack and Teams start in preview mode. The release is complete when the core walkthrough and the added office workflows can be demonstrated from a freshly seeded hosted instance. The stack, database decision, and test criteria are in the [TRD](TRD.md).

## 2. Users and interface

| Role | What they can do |
|---|---|
| Employee | See assigned work, check in and out, request leave or attendance corrections, propose a shift swap, submit expenses or office requests, and view their own published reviews and final salary statements. |
| Manager | Assign work to their team, manage schedules and coverage, decide attendance and leave requests, and submit performance reviews and bonus recommendations for direct reports. |
| HR | Manage employee records, entitlements, lifecycle checklists, handbook versions, and review cycles. Publish reviews and handle requests routed to HR. |
| Finance | Manage salary records, prepare pay runs, assess bonus proposals, approve expenses, record reimbursements, and export finalized pay summaries. A different finance reviewer finalizes a prepared pay run. |
| Office services | Handle requests for assigned IT or facilities queues and manage equipment loans. |
| Organization admin | Manage accounts, role assignments, calendars, organization settings, and integrations. Salary access requires the finance role. |

The primary navigation is **Today, Work, People, Requests, and Reports**, with settings in the account menu. Today opens as **My Day** for employees, **Team Today** for managers, and **Operations** for HR and finance. Work contains tasks and schedules. People contains the directory and authorized employee, review, and salary views. Requests is the shared inbox for approvals and office services.

Employees can check in, update work, and request leave on a phone. Managers and finance staff use wider tables for schedules and pay runs. Dashboard cards show the period they cover, open the underlying records, and offer the next action when the viewer has permission.

## 3. Functional requirements

| Area | Required behavior |
|---|---|
| Organization and directory | Manage employees, teams, titles, reporting lines, start and end dates, and work contacts. Show the directory and reporting structure. Archive departed employees while retaining their work and decision history. |
| Work assignment | Create a task in a project or team, assign an owner, set a priority and due date, and move it through To do, In progress, Blocked, and Done. Provide list and board views, comments, and @mentions. Managers can filter by owner and see upcoming or overdue work before reassigning it. |
| Attendance and scheduling | Show a team schedule and let employees clock in and out for office or remote work. Flag missing or incomplete records for elapsed workdays. Employees can submit a correction from the affected record. Approval updates the record and preserves its history. |
| Leave | Show balances and accept full-day requests across a date range. The reviewer sees days charged, overlapping absences, and at-risk work before deciding. Approval updates availability, balance, and applicable payroll review items. Employees can withdraw pending requests and see decisions. |
| Salary and month-end | Finance prepares a monthly run with base salary, approved additions and deductions, bonuses, and explanations for changes from the previous month. Highlight unresolved items and support review, finalization, and CSV export. Employees can open and print their own finalized statements. |
| Performance and bonuses | Capture agreed goals, outcomes, work references, and manager feedback in a shared review template. HR publishes the reviewed outcome. Finance sees the policy calculation, linked review, proposed amount, and budget impact. Overrides require a reason. |
| Approvals and notifications | The inbox shows the subject, requester, current approver, submission time, and history. It covers leave, attendance corrections, shift swaps, expenses, equipment loans, and compensation decisions. Mentions and decisions generate notifications that open the relevant record. |
| Onboarding, offboarding, and policies | Start onboarding and offboarding from templates with assignees and due dates relative to start or end dates. Track training, access, equipment, and handover steps. Show active equipment loans during offboarding. HR publishes policy or handbook versions and tracks who acknowledged each version. |
| Office help desk and expenses | Employees submit HR, IT, or facilities tickets and follow the status and discussion. Staff route tickets by category, assign owners, and record resolutions. Expenses capture amount, category, date, and receipt. Finance decides the claim and records reimbursement with a reference. |
| Equipment loans | Maintain an inventory by asset tag. Employees request loans and authorized staff approve, issue, and record returns. Show current holder and due date. Prevent concurrent loans of the same asset. |
| Recurring work and shift swaps | Managers create weekly or monthly task templates. Each occurrence creates one task. An employee can propose a swap with a teammate. The teammate accepts, then the manager reviews coverage and decides the exchange. |
| Calendar, Slack, and Teams | Provide a calendar download and revocable subscription link for shifts and approved time away. Provide Slack and Teams digest previews with counts and links to Workforce. Configured webhooks can send digests to approved destinations. The demo starts in preview mode. |
| Insights and scenarios | Report coverage gaps, open and overdue work by owner, ageing approvals, attendance exceptions, payroll changes, and bonus spend against budget. Managers can preview proposed leave, shift, and deadline changes. Finance can vary the bonus pool and see the surplus or shortfall. Scenarios are read-only. |

## 4. Primary demo walkthrough

1. An employee checks in, updates a task, and requests Friday off.
2. The manager sees an overlapping absence and an affected Friday deadline, reassigns the task, and approves the leave. The team schedule updates.
3. Finance opens the monthly run and follows an attendance exception to its correction request. The approved correction updates the draft.
4. The manager submits a review with supporting work. HR publishes it. Finance verifies the bonus calculation, tries a different pool in the scenario view, and approves the proposal to include in the run.
5. A finance reviewer finalizes the pay run and the employee opens their statement.
6. Seeded records support separate walkthroughs for onboarding and offboarding, acknowledgement, a help-desk ticket, a reimbursement, an equipment return, a recurring task, a shift swap, calendar subscription, and a digest preview.
