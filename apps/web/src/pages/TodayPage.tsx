import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, CalendarDays, ClipboardList, Clock3, Inbox } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useRecordSelection } from "@/lib/useRecordSelection";
import { isActionableRequest, RequestPanel, TaskPanel, type RequestRow, type WorkTask } from "@/components/RecordPanels";
import { Badge, Button, Card, EmptyState, ErrorState, humanize, Input, LoadingState, PageHeader, Select, statusTone, ViewTabs } from "@/components/ui";

interface AttendanceDay {
  local_date: string;
  clock_in_utc: string | null;
  clock_out_utc: string | null;
  status: string;
  work_mode: string;
}

interface LeaveBalance {
  id: string;
  leave_type: string;
  remaining_days: number;
  used_days: number;
  allocated_days: number;
}

const queueFilters = [
  { value: "all", label: "All" },
  { value: "tasks", label: "My work" },
  { value: "approvals", label: "Approvals" },
] as const;

const istTime = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });
const longDate = new Intl.DateTimeFormat("en-IN", { dateStyle: "full", timeZone: "UTC" });

function istToUtcIso(date: string, time: string) {
  return new Date(date + "T" + time + ":00+05:30").toISOString().replace(".000Z", "Z");
}

function Attendance({ accountId }: { accountId: string }) {
  const qc = useQueryClient();
  const [workMode, setWorkMode] = useState("office");
  const [showFix, setShowFix] = useState(false);
  const [fixDate, setFixDate] = useState("");
  const [fixIn, setFixIn] = useState("09:30");
  const [fixOut, setFixOut] = useState("18:30");
  const [fixMode, setFixMode] = useState("office");
  const [reason, setReason] = useState("Missed check-in/out");
  const [notice, setNotice] = useState("");
  const fixButton = useRef<HTMLButtonElement>(null);

  const attendance = useQuery({
    queryKey: ["attendance-today", accountId],
    queryFn: () => apiFetch<{ items: AttendanceDay[]; missing_dates: string[]; today_ist: string }>("/api/v1/attendance/days"),
  });

  const clock = useMutation({
    mutationFn: (action: "clock-in" | "clock-out") => apiFetch("/api/v1/attendance/" + action, {
      method: "POST",
      body: action === "clock-in" ? JSON.stringify({ work_mode: workMode }) : undefined,
    }),
    onSuccess: async (_, action) => {
      setNotice(action === "clock-in" ? "Checked in for today." : "Checked out for today.");
      await qc.invalidateQueries({ queryKey: ["attendance-today"] });
    },
  });

  const correction = useMutation({
    mutationFn: (date: string) => apiFetch("/api/v1/attendance/corrections", {
      method: "POST",
      body: JSON.stringify({
        local_date: date,
        requested_clock_in_utc: istToUtcIso(date, fixIn),
        requested_clock_out_utc: istToUtcIso(date, fixOut),
        requested_mode: fixMode,
        reason: reason.trim(),
      }),
    }),
    onSuccess: async () => {
      setShowFix(false);
      setNotice("Attendance correction submitted for manager review.");
      fixButton.current?.focus();
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["requests-inbox"] }),
        qc.invalidateQueries({ queryKey: ["attendance-today"] }),
      ]);
    },
  });

  const dates = attendance.data?.missing_dates ?? [];
  const record = attendance.data?.items.find((day) => day.local_date === attendance.data?.today_ist);

  return (
    <Card className="quick-card">
      <div className="quick-head">
        <span className="tile-icon"><Clock3 size={21} aria-hidden /></span>
        <div><h2>Attendance</h2><p>Today · India Standard Time</p></div>
        {attendance.data && <Badge tone={record ? statusTone(record.status) : "slate"}>{record ? humanize(record.status) : "Not checked in"}</Badge>}
      </div>
      {attendance.isPending && <LoadingState label="Loading attendance…" />}
      {attendance.isError && <ErrorState title={attendance.error.message} onRetry={() => void attendance.refetch()} />}
      {attendance.data && (
        <div className="quick-actions">
          {!record ? (
            <>
              <Select className="quick-mode" aria-label="Work mode" value={workMode} onChange={(event) => setWorkMode(event.target.value)}>
                <option value="office">Office</option><option value="remote">Remote</option>
              </Select>
              <Button onClick={() => { setNotice(""); clock.mutate("clock-in"); }} disabled={clock.isPending}>Check in</Button>
            </>
          ) : (
            <>
              <p className="shift-time"><strong>{humanize(record.work_mode)}</strong>{record.clock_in_utc && " · " + istTime.format(new Date(record.clock_in_utc))}{record.clock_out_utc && " – " + istTime.format(new Date(record.clock_out_utc))}</p>
              {!record.clock_out_utc && <Button onClick={() => { setNotice(""); clock.mutate("clock-out"); }} disabled={clock.isPending}>Check out</Button>}
            </>
          )}
        </div>
      )}
      {clock.isError && <ErrorState title={clock.error.message} />}
      {dates.length > 0 && (
        <>
          <div className="attendance-alert">
            <span>Missing attendance for <strong>{dates.length === 1 ? dates[0] : dates.length + " workdays"}</strong></span>
            <button ref={fixButton} type="button" className="text-link" aria-expanded={showFix} onClick={() => {
              correction.reset();
              if (!showFix) setFixDate(dates[0]);
              setShowFix(!showFix);
            }}>{showFix ? "Hide form" : "Fix"}</button>
          </div>
          {showFix && (
            <form className="inline-form" onSubmit={(event) => {
              event.preventDefault();
              setNotice("");
              correction.mutate(fixDate || dates[0]);
            }}>
              <div className="field-grid">
                <label>Date<Select aria-label="Missing attendance date" value={fixDate || dates[0]} onChange={(event) => setFixDate(event.target.value)}>
                  {dates.map((date) => <option key={date}>{date}</option>)}
                </Select></label>
                <label>Mode<Select aria-label="Correction work mode" value={fixMode} onChange={(event) => setFixMode(event.target.value)}>
                  <option value="office">Office</option><option value="remote">Remote</option>
                </Select></label>
                <label>Clock in (IST)<Input required aria-label="Clock in IST" type="time" value={fixIn} onChange={(event) => setFixIn(event.target.value)} /></label>
                <label>Clock out (IST)<Input required aria-label="Clock out IST" type="time" value={fixOut} onChange={(event) => setFixOut(event.target.value)} /></label>
              </div>
              <label className="grid gap-1.5">Reason<Input required aria-label="Correction reason" value={reason} onChange={(event) => setReason(event.target.value)} /></label>
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="ghost" onClick={() => { setShowFix(false); fixButton.current?.focus(); }} disabled={correction.isPending}>Cancel</Button>
                <Button type="submit" disabled={!reason.trim() || correction.isPending}>Submit correction</Button>
              </div>
              {correction.isError && <ErrorState title={correction.error.message} />}
            </form>
          )}
        </>
      )}
      {notice && <p className="form-note" role="status">{notice}</p>}
    </Card>
  );
}

function TimeAway({ accountId }: { accountId: string }) {
  const qc = useQueryClient();
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [type, setType] = useState("annual");
  const [showBalances, setShowBalances] = useState(false);

  const balances = useQuery({
    queryKey: ["leave-balances", accountId],
    queryFn: () => apiFetch<{ items: LeaveBalance[]; year: number }>("/api/v1/leave/balances"),
  });

  const submit = useMutation({
    mutationFn: () => apiFetch("/api/v1/leave/requests", {
      method: "POST",
      body: JSON.stringify({ leave_type: type, start_date: start, end_date: end || start }),
    }),
    onSuccess: async () => {
      setStart("");
      setEnd("");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["requests-inbox"] }),
        qc.invalidateQueries({ queryKey: ["my-leaves"] }),
        qc.invalidateQueries({ queryKey: ["leave-balances"] }),
      ]);
    },
  });

  const annual = balances.data?.items.find((balance) => balance.leave_type === "annual");

  return (
    <Card className="quick-card">
      <div className="quick-head">
        <span className="tile-icon tile-icon--warm"><CalendarDays size={21} aria-hidden /></span>
        <div><h2>Request time away</h2><p>{annual ? annual.remaining_days + " annual leave days available" : "Leave and balances"}</p></div>
      </div>
      <form className="grid gap-3" onChange={() => { if (submit.isSuccess) submit.reset(); }} onSubmit={(event) => {
        event.preventDefault();
        submit.mutate();
      }}>
        <div className="field-grid leave-fields">
          <label>Type<Select aria-label="Leave type" value={type} onChange={(event) => setType(event.target.value)}>
            <option value="annual">Annual</option><option value="sick">Sick</option><option value="casual">Casual</option><option value="unpaid">Unpaid</option>
          </Select></label>
          <label>Start date<Input required aria-label="Start date" type="date" value={start} onChange={(event) => setStart(event.target.value)} /></label>
          <label>End date<Input aria-label="End date" type="date" min={start || undefined} value={end || start} onChange={(event) => setEnd(event.target.value)} /></label>
        </div>
        <div className="quick-actions">
          <Button type="submit" disabled={!start || submit.isPending}>Submit leave</Button>
          <button type="button" className="text-link" aria-expanded={showBalances} onClick={() => setShowBalances(!showBalances)}>{showBalances ? "Hide balances" : "View balances"}</button>
        </div>
      </form>
      {submit.isError && <ErrorState title={submit.error.message} />}
      {submit.isSuccess && <p className="form-note" role="status">Leave request submitted for manager review.</p>}
      {showBalances && (
        <div className="inline-form">
          <h3>{balances.data?.year ? balances.data.year + " Leave Balances" : "Leave balances"}</h3>
          {balances.isPending && <LoadingState label="Loading balances…" />}
          {balances.isError && <ErrorState title={balances.error.message} onRetry={() => void balances.refetch()} />}
          {balances.data?.items.length === 0 && <p className="text-muted">No leave balances recorded.</p>}
          {balances.data?.items.map((balance) => (
            <div className="balance-line" key={balance.id}>
              <span>{humanize(balance.leave_type)}</span>
              <span>{balance.remaining_days}d left <small>({balance.used_days} used / {balance.allocated_days} allocated)</small></span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

export default function TodayPage() {
  const { user, hasRole } = useAuth();
  const [filter, setFilter] = useState<(typeof queueFilters)[number]["value"]>("all");
  const { selected, select } = useRecordSelection("record");
  const tasks = useQuery({
    queryKey: ["my-tasks", user?.account_id, user?.employee_id],
    queryFn: () => apiFetch<{ items: WorkTask[] }>("/api/v1/work/tasks?owner_id=" + encodeURIComponent(user!.employee_id)),
    enabled: Boolean(user),
  });
  const inbox = useQuery({
    queryKey: ["requests-inbox", user?.account_id],
    queryFn: () => apiFetch<{ items: RequestRow[] }>("/api/v1/requests"),
    enabled: Boolean(user),
  });
  const gaps = useQuery({
    queryKey: ["report-coverage-gaps", user?.account_id],
    queryFn: () => apiFetch<{ summary: { gap_days: number }; period: string }>("/api/v1/reports/coverage-gaps"),
    enabled: hasRole("manager", "hr", "org_admin"),
  });

  if (!user) return null;
  const businessDate = new Date(new Intl.DateTimeFormat("sv-SE", { dateStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date()));
  const approvals = inbox.data?.items.filter((row) => isActionableRequest(row, user)) ?? [];
  const activeTasks = tasks.data?.items.filter((task) => task.status !== "done").sort((a, b) => (a.due_date ?? "9999").localeCompare(b.due_date ?? "9999")) ?? [];
  const rows = [
    ...(filter === "tasks" ? [] : approvals.map((row) => ({
      key: "request:" + row.id, title: row.subject, meta: humanize(row.kind) + " · " + row.requester_name, status: row.status, icon: Inbox,
    }))),
    ...(filter === "approvals" ? [] : activeTasks.map((task) => ({
      key: "task:" + task.id, title: task.title, meta: task.due_date ? "Due " + task.due_date : "No due date", status: task.status, icon: ClipboardList,
    }))),
  ];
  const showTasks = filter !== "approvals";
  const showApprovals = filter !== "tasks";
  const panels = selected.startsWith("task:") || selected.startsWith("request:");
  const recordId = selected.slice(selected.indexOf(":") + 1);
  const panelProps = { id: recordId, onClose: () => select(""), returnFocusId: "today-" + selected, fallbackFocusId: "today-queue", linkToModule: true };

  return (
    <div className="page-flow">
      <PageHeader title="Today" description={longDate.format(businessDate) + " · IST"} />
      <div className="today-tools">
        <Attendance accountId={user.account_id} />
        <TimeAway accountId={user.account_id} />
      </div>
      <div className={panels ? "list-detail has-detail" : "list-detail"}>
        <Card className="queue-card">
          <div className="queue-head">
            <div>
              <h2 id="today-queue" tabIndex={-1}>Action queue</h2>
              {tasks.data && inbox.data && <p>{activeTasks.length} active {activeTasks.length === 1 ? "task" : "tasks"} · {approvals.length} {approvals.length === 1 ? "approval" : "approvals"} waiting</p>}
            </div>
            <ViewTabs label="Queue filters" options={queueFilters} value={filter} onChange={setFilter} />
          </div>
          {showTasks && tasks.isError && <ErrorState title="Assigned work couldn’t load." onRetry={() => void tasks.refetch()} />}
          {showApprovals && inbox.isError && <ErrorState title="Approvals couldn’t load." onRetry={() => void inbox.refetch()} />}
          {((showTasks && tasks.isPending) || (showApprovals && inbox.isPending)) && <LoadingState label="Loading your queue…" />}
          {rows.length > 0 && <ul className="record-list">
            {rows.map(({ key, title, meta, status, icon: Icon }) => (
              <li key={key}>
                <button id={"today-" + key} type="button" className="record-row" aria-expanded={key === selected} onClick={() => select(key)}>
                  <span className="tile-icon"><Icon size={17} aria-hidden /></span>
                  <span className="record-copy"><strong>{title}</strong><small>{meta}</small></span>
                  <Badge tone={statusTone(status)}>{humanize(status)}</Badge>
                  <ArrowUpRight size={16} aria-hidden className="row-arrow" />
                </button>
              </li>
            ))}
          </ul>}
          {!rows.length && (!showTasks || tasks.isSuccess) && (!showApprovals || inbox.isSuccess) && (
            <EmptyState title={filter === "tasks" ? "No active tasks" : filter === "approvals" ? "No approvals waiting" : "You’re caught up"} />
          )}
          <div className="queue-footer">
            <Link className="text-link" to="/work">Open Work <ArrowUpRight size={14} aria-hidden /></Link>
            <Link className="text-link" to="/requests">Open Requests <ArrowUpRight size={14} aria-hidden /></Link>
          </div>
        </Card>
        {recordId && selected.startsWith("task:") && <TaskPanel key={selected} {...panelProps} />}
        {recordId && selected.startsWith("request:") && <RequestPanel key={selected} {...panelProps} />}
      </div>
      {(hasRole("manager", "hr", "org_admin", "finance")) && (
        <div className="today-tools">
          {hasRole("manager", "hr", "org_admin") && <Card className="quick-card">
            <h2>Team coverage</h2>
            {gaps.isPending && <LoadingState label="Loading coverage…" />}
            {gaps.isError && <ErrorState title="Coverage couldn’t load." onRetry={() => void gaps.refetch()} />}
            {gaps.data && <p><strong>{gaps.data.summary.gap_days}</strong> projected gap days · {gaps.data.period}</p>}
            <div className="flex flex-wrap gap-4"><Link to="/work?tab=schedule" className="text-link">Team schedule</Link><Link to="/reports" className="text-link">Coverage report</Link></div>
          </Card>}
          {hasRole("finance", "hr") && <Card className="quick-card">
            <h2>Payroll and reviews</h2>
            <div className="flex flex-wrap gap-4">
              {hasRole("finance") && <Link to="/payroll" className="text-link">Open Payroll</Link>}
              <Link to="/people?tab=reviews" className="text-link">Performance reviews</Link>
            </div>
          </Card>}
        </div>
      )}
    </div>
  );
}
