import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, Button, Card, Input, Select, statusTone } from "@/components/ui";

function istToUtcIso(dateStr: string, hhmm: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const utcMs = Date.UTC(y, m - 1, d, hh - 5, mm - 30);
  return new Date(utcMs).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export default function TodayPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [workMode, setWorkMode] = useState("office");
  const [leaveStart, setLeaveStart] = useState("2026-12-18");
  const [leaveEnd, setLeaveEnd] = useState("2026-12-18");
  const [leaveType, setLeaveType] = useState("annual");
  const [showFixForm, setShowFixForm] = useState(false);
  const [fixDate, setFixDate] = useState("");
  const [fixInTime, setFixInTime] = useState("09:30");
  const [fixOutTime, setFixOutTime] = useState("18:30");
  const [fixMode, setFixMode] = useState("office");
  const [fixReason, setFixReason] = useState("Missed check-in/out");
  const [showBalances, setShowBalances] = useState(false);
  const [msg, setMsg] = useState("");

  const { data: att } = useQuery({
    queryKey: ["attendance-today", user?.account_id],
    queryFn: () => apiFetch<{ items: any[]; missing_dates: string[]; today_ist: string }>("/api/v1/attendance/days"),
    enabled: Boolean(user),
  });

  const { data: tasks } = useQuery({
    queryKey: ["my-tasks", user?.account_id, user?.employee_id],
    queryFn: () => apiFetch<{ items: any[] }>(`/api/v1/work/tasks?owner_id=${user?.employee_id}`),
    enabled: Boolean(user),
  });

  const { data: inbox } = useQuery({
    queryKey: ["requests-inbox", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/requests"),
    enabled: Boolean(user),
  });

  const { data: gaps } = useQuery({
    queryKey: ["report-coverage-gaps", user?.account_id],
    queryFn: () => apiFetch<{ rows: any[]; summary: { gap_days: number }; period: string }>("/api/v1/reports/coverage-gaps"),
    enabled: Boolean(user) && hasRole("manager", "hr", "org_admin"),
  });

  const { data: balances } = useQuery({
    queryKey: ["leave-balances", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/leave/balances"),
    enabled: Boolean(user),
  });

  const clockIn = useMutation({
    mutationFn: () => apiFetch("/api/v1/attendance/clock-in", { method: "POST", body: JSON.stringify({ work_mode: workMode }) }),
    onSuccess: () => {
      setMsg("Checked in for today.");
      void qc.invalidateQueries({ queryKey: ["attendance-today"] });
    },
    onError: (e: ApiError) => setMsg(e.detail || e.message),
  });

  const clockOut = useMutation({
    mutationFn: () => apiFetch("/api/v1/attendance/clock-out", { method: "POST" }),
    onSuccess: () => {
      setMsg("Checked out for today.");
      void qc.invalidateQueries({ queryKey: ["attendance-today"] });
    },
    onError: (e: ApiError) => setMsg(e.detail || e.message),
  });

  const submitCorrection = useMutation({
    mutationFn: (targetDate: string) =>
      apiFetch("/api/v1/attendance/corrections", {
        method: "POST",
        body: JSON.stringify({
          local_date: targetDate,
          requested_clock_in_utc: istToUtcIso(targetDate, fixInTime),
          requested_clock_out_utc: istToUtcIso(targetDate, fixOutTime),
          requested_mode: fixMode,
          reason: fixReason,
        }),
      }),
    onSuccess: () => {
      setShowFixForm(false);
      setMsg("Attendance correction submitted for manager review.");
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
      void qc.invalidateQueries({ queryKey: ["attendance-today"] });
    },
    onError: (e: ApiError) => setMsg(e.detail || e.message),
  });

  const submitLeave = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/leave/requests", {
        method: "POST",
        body: JSON.stringify({ leave_type: leaveType, start_date: leaveStart, end_date: leaveEnd }),
      }),
    onSuccess: () => {
      setMsg("Leave request submitted for manager review.");
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
      void qc.invalidateQueries({ queryKey: ["leave-balances"] });
      void qc.invalidateQueries({ queryKey: ["my-leaves"] });
    },
    onError: (e: Error) => setMsg(e.message),
  });

  const todayRecord = (att?.items || []).find((a) => a.local_date === att?.today_ist);
  const pendingInbox = (inbox?.items || []).filter((r) => ["pending", "awaiting_manager"].includes(r.status));

  const title = hasRole("hr", "finance", "office_services")
    ? "Operations"
    : hasRole("manager")
      ? "Team Today"
      : "My Day";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-xl font-semibold text-slate-900">{title}</h1>
          <p className="text-xs text-slate-500">Business Date (IST): {att?.today_ist || "2026-12-11"}</p>
        </div>
        {msg && <Badge tone="indigo">{msg}</Badge>}
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {/* Attendance Check-in / Check-out (mobile-friendly) */}
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Attendance Today</h2>
            <Badge tone={todayRecord ? statusTone(todayRecord.status) : "slate"}>
              {todayRecord ? todayRecord.status : "Not checked in"}
            </Badge>
          </div>
          <p className="text-xs text-slate-500">Period: {att?.today_ist || "Today"} · IST</p>
          {!todayRecord ? (
            <div className="flex items-center gap-2">
              <Select aria-label="Work mode" value={workMode} onChange={(e) => setWorkMode(e.target.value)} className="w-32">
                <option value="office">Office</option>
                <option value="remote">Remote</option>
              </Select>
              <Button onClick={() => clockIn.mutate()} disabled={clockIn.isPending}>
                Check in
              </Button>
            </div>
          ) : !todayRecord.clock_out_utc ? (
            <div className="flex items-center justify-between">
              <span className="text-xs text-slate-600">Mode: {todayRecord.work_mode}</span>
              <Button variant="secondary" onClick={() => clockOut.mutate()} disabled={clockOut.isPending}>
                Check out
              </Button>
            </div>
          ) : (
            <div className="text-xs text-emerald-700">Shift completed ({todayRecord.work_mode}).</div>
          )}
          {(att?.missing_dates || []).length > 0 && (
            <div className="space-y-2">
              <div className="rounded-md bg-amber-50 p-2 text-xs text-amber-800 flex items-center justify-between">
                <span>Missing attendance: {att?.missing_dates.join(", ")}</span>
                <button
                  type="button"
                  onClick={() => {
                    const nextOpen = !showFixForm;
                    setShowFixForm(nextOpen);
                    if (nextOpen && att?.missing_dates?.length) {
                      setFixDate(att.missing_dates[0]);
                    }
                  }}
                  className="font-semibold underline cursor-pointer"
                >
                  {showFixForm ? "Cancel" : "Fix"}
                </button>
              </div>
              {showFixForm && (
                <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 space-y-2 text-xs">
                  <div className="grid grid-cols-2 gap-2">
                    <Select
                      aria-label="Missing attendance date"
                      value={fixDate || att?.missing_dates[0] || ""}
                      onChange={(e) => setFixDate(e.target.value)}
                    >
                      {(att?.missing_dates || []).map((d) => (
                        <option key={d} value={d}>
                          {d}
                        </option>
                      ))}
                    </Select>
                    <Select aria-label="Correction work mode" value={fixMode} onChange={(e) => setFixMode(e.target.value)}>
                      <option value="office">Office</option>
                      <option value="remote">Remote</option>
                    </Select>
                    <Input aria-label="Clock in IST" type="time" value={fixInTime} onChange={(e) => setFixInTime(e.target.value)} />
                    <Input aria-label="Clock out IST" type="time" value={fixOutTime} onChange={(e) => setFixOutTime(e.target.value)} />
                  </div>
                  <Input
                    aria-label="Correction reason"
                    placeholder="Reason for correction..."
                    value={fixReason}
                    onChange={(e) => setFixReason(e.target.value)}
                  />
                  <div className="flex justify-end gap-2">
                    <Button size="sm" variant="ghost" onClick={() => setShowFixForm(false)}>
                      Cancel
                    </Button>
                    <Button
                      size="sm"
                      onClick={() => submitCorrection.mutate(fixDate || att?.missing_dates[0] || "")}
                      disabled={!fixReason.trim() || submitCorrection.isPending}
                    >
                      Submit correction
                    </Button>
                  </div>
                </div>
              )}
            </div>
          )}
        </Card>

        {/* Quick Leave Request */}
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Request Time Away</h2>
            <span className="text-xs text-slate-500">
              Annual left:{" "}
              {(() => {
                const b = (balances?.items || []).find((x) => x.leave_type === "annual");
                return b ? `${b.remaining_days}d` : "—";
              })()}
            </span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            <Select aria-label="Leave type" value={leaveType} onChange={(e) => setLeaveType(e.target.value)}>
              <option value="annual">Annual</option>
              <option value="sick">Sick</option>
              <option value="casual">Casual</option>
              <option value="unpaid">Unpaid</option>
            </Select>
            <Input aria-label="Start date" type="date" value={leaveStart} onChange={(e) => setLeaveStart(e.target.value)} />
            <Input aria-label="End date" type="date" value={leaveEnd} onChange={(e) => setLeaveEnd(e.target.value)} />
          </div>
          <div className="flex justify-between items-center">
            <button
              type="button"
              onClick={() => setShowBalances((v) => !v)}
              className="text-xs text-indigo-600 hover:underline cursor-pointer"
            >
              {showBalances ? "Hide balances" : "View balances"}
            </button>
            <Button size="sm" onClick={() => submitLeave.mutate()} disabled={submitLeave.isPending}>
              Submit leave
            </Button>
          </div>
          {showBalances && (
            <div className="rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs space-y-1">
              <div className="font-semibold text-slate-800">2026 Leave Balances</div>
              {(balances?.items || []).map((b) => (
                <div key={b.id} className="flex items-center justify-between text-slate-700">
                  <span className="capitalize">{b.leave_type}</span>
                  <span>
                    {b.remaining_days}d left ({b.used_days} used / {b.allocated_days} allocated)
                  </span>
                </div>
              ))}
              {(balances?.items || []).length === 0 && <div className="text-slate-500">No leave balances recorded.</div>}
            </div>
          )}
        </Card>

        {/* Assigned Tasks */}
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">My Assigned Work</h2>
            <Link to="/work" className="text-xs text-indigo-600 hover:underline">
              Open Work
            </Link>
          </div>
          <p className="text-xs text-slate-500">Period: Current sprint</p>
          <ul className="space-y-1.5 text-xs">
            {(tasks?.items || []).slice(0, 4).map((t) => (
              <li key={t.id} className="flex items-center justify-between gap-2">
                <Link to={`/work?task=${t.id}`} className="truncate text-slate-800 hover:underline">
                  {t.title}
                </Link>
                <Badge tone={statusTone(t.status)}>{t.status}</Badge>
              </li>
            ))}
            {(tasks?.items || []).length === 0 && <li className="text-slate-500">No active assigned tasks.</li>}
          </ul>
        </Card>

        {/* Manager Team Coverage Card */}
        {hasRole("manager", "hr", "org_admin") && (
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Team Coverage & Shifts</h2>
              <Link to="/reports" className="text-xs text-indigo-600 hover:underline">
                Coverage report
              </Link>
            </div>
            <p className="text-xs text-slate-500">Period: {gaps?.period || "Upcoming"}</p>
            <div className="text-sm text-slate-700">
              Projected coverage gaps: <strong>{gaps?.summary.gap_days ?? 0}</strong> day(s)
            </div>
            <Link to="/work?tab=schedule" className="inline-block text-xs font-medium text-indigo-600 hover:underline">
              Manage team schedule & coverage →
            </Link>
          </Card>
        )}

        {/* Approvals & Operations Inbox Card */}
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">Pending Approvals & Inbox</h2>
            <Link to="/requests" className="text-xs text-indigo-600 hover:underline">
              Open Requests ({pendingInbox.length})
            </Link>
          </div>
          <p className="text-xs text-slate-500">Period: Active queue</p>
          <ul className="space-y-1.5 text-xs">
            {pendingInbox.slice(0, 4).map((r) => (
              <li key={r.id} className="flex items-center justify-between gap-2">
                <Link to={`/requests?id=${r.id}`} className="truncate text-slate-800 hover:underline">
                  {r.subject}
                </Link>
                <Badge tone={statusTone(r.status)}>{r.kind}</Badge>
              </li>
            ))}
            {pendingInbox.length === 0 && <li className="text-slate-500">Inbox clear.</li>}
          </ul>
        </Card>

        {/* Finance / Operations Shortcut Card */}
        {hasRole("finance", "hr") && (
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Month-End & Reviews</h2>
              <Link to="/payroll" className="text-xs text-indigo-600 hover:underline">
                Open Payroll
              </Link>
            </div>
            <p className="text-xs text-slate-500">Period: 2026-12</p>
            <p className="text-xs text-slate-700">
              Review pending attendance exceptions, bonus proposals, and finalize monthly pay runs.
            </p>
            <div className="flex gap-3 text-xs">
              {hasRole("finance") && (
                <Link to="/payroll" className="font-medium text-indigo-600 hover:underline">
                  Pay Run 2026-12 →
                </Link>
              )}
              <Link to="/people?tab=reviews" className="font-medium text-indigo-600 hover:underline">
                Reviews →
              </Link>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
