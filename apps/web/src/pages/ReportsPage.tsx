import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ChartWithTable } from "@/components/ChartWithTable";
import { Badge, Button, Card, Input, Select } from "@/components/ui";

export default function ReportsPage() {
  const { user, hasRole } = useAuth();
  const isFinance = hasRole("finance");
  const canBonusScenario = hasRole("finance", "org_admin");
  const isManagerOrHr = hasRole("manager", "hr", "org_admin");
  const [kind, setKind] = useState("coverage-gaps");
  const [periodMonth, setPeriodMonth] = useState("2026-12");
  const [teamId, setTeamId] = useState("");
  const [staffEmp, setStaffEmp] = useState("");
  const [staffDate, setStaffDate] = useState("2026-12-18");
  const [reassignTask, setReassignTask] = useState("");
  const [newOwnerId, setNewOwnerId] = useState("");
  const [cycleId, setCycleId] = useState("");
  const [poolBudget, setPoolBudget] = useState("25000.00");
  const [poolRate, setPoolRate] = useState("500");
  const [scenarioError, setScenarioError] = useState("");

  const { data: report } = useQuery({
    queryKey: ["report", user?.account_id, kind, periodMonth],
    queryFn: () =>
      apiFetch<{ kind: string; period: string; rows: any[]; summary: Record<string, unknown> }>(
        `/api/v1/reports/${kind}?period_month=${encodeURIComponent(periodMonth)}`
      ),
    enabled: Boolean(user),
  });

  const { data: teamsData } = useQuery({
    queryKey: ["teams-list", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/people/teams"),
    enabled: Boolean(user) && isManagerOrHr,
  });

  const { data: empsData } = useQuery({
    queryKey: ["employees-list", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/people/employees?page_size=100"),
    enabled: Boolean(user) && isManagerOrHr,
  });

  const { data: tasksData } = useQuery({
    queryKey: ["scenario-tasks", user?.account_id, teamId],
    queryFn: () => apiFetch<{ items: any[] }>(`/api/v1/work/tasks?team_id=${encodeURIComponent(teamId)}&page_size=100`),
    enabled: Boolean(user) && isManagerOrHr && Boolean(teamId),
  });

  const { data: cyclesData } = useQuery({
    queryKey: ["bonus-cycles", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/bonuses/cycles"),
    enabled: Boolean(user) && canBonusScenario,
  });

  const teams = teamsData?.items || [];
  const teamMembers = useMemo(
    () => (empsData?.items || []).filter((e) => !teamId || e.team_id === teamId),
    [empsData, teamId]
  );
  const openTeamTasks = useMemo(
    () => (tasksData?.items || []).filter((t) => t.status !== "done"),
    [tasksData]
  );
  const altOwners = useMemo(
    () => teamMembers.filter((e) => e.id !== staffEmp),
    [teamMembers, staffEmp]
  );

  useEffect(() => {
    if (!teamId && teams.length > 0) {
      setTeamId(user?.team_id || teams[0].id);
    }
  }, [teams, teamId, user?.team_id]);

  useEffect(() => {
    if (teamMembers.length > 0 && !teamMembers.some((e) => e.id === staffEmp)) {
      setStaffEmp(teamMembers[0].id);
    }
  }, [teamMembers, staffEmp]);

  useEffect(() => {
    if (altOwners.length > 0 && !altOwners.some((e) => e.id === newOwnerId)) {
      setNewOwnerId(altOwners[0].id);
    } else if (altOwners.length === 0) {
      setNewOwnerId("");
    }
  }, [altOwners, newOwnerId]);

  useEffect(() => {
    const firstCycle = cyclesData?.items?.[0];
    if (firstCycle && !cycleId) {
      setCycleId(firstCycle.id);
      if (firstCycle.budget_inr) setPoolBudget(String(firstCycle.budget_inr));
      if (firstCycle.target_rate_bps != null) setPoolRate(String(firstCycle.target_rate_bps));
    }
  }, [cyclesData, cycleId]);

  const staffingScenario = useMutation({
    mutationFn: () =>
      apiFetch<any>("/api/v1/scenarios/staffing", {
        method: "POST",
        body: JSON.stringify({
          team_id: teamId,
          employee_id: staffEmp,
          proposed_leave_start: staffDate,
          proposed_leave_end: staffDate,
          reassigned_task_id: reassignTask || null,
          new_task_owner_id: reassignTask && newOwnerId ? newOwnerId : null,
        }),
      }),
    onSuccess: () => setScenarioError(""),
    onError: (e: ApiError) => setScenarioError(e.detail || e.message),
  });

  const bonusScenario = useMutation({
    mutationFn: () =>
      apiFetch<any>("/api/v1/scenarios/bonus-pool", {
        method: "POST",
        body: JSON.stringify({
          cycle_id: cycleId || "cycle_2026_12",
          proposed_budget_inr: poolBudget,
          target_rate_bps: Number(poolRate),
        }),
      }),
    onSuccess: () => setScenarioError(""),
    onError: (e: ApiError) => setScenarioError(e.detail || e.message),
  });

  const reportTabs = [
    { id: "coverage-gaps", label: "Coverage Gaps" },
    { id: "work-at-risk", label: "Work at Risk" },
    { id: "ageing-approvals", label: "Ageing Approvals" },
    { id: "attendance-exceptions", label: "Attendance Exceptions" },
    ...(isFinance ? [{ id: "payroll-changes", label: "Payroll Changes" }, { id: "bonus-spend", label: "Bonus Spend" }] : []),
  ];

  const rows = report?.rows || [];
  const priorityScore: Record<string, number> = { low: 1, medium: 2, high: 3, urgent: 4 };
  const chartRows = useMemo(
    () =>
      rows.map((r) => ({
        ...r,
        _priority_score: priorityScore[String(r.priority)] ?? 1,
        _item_count: 1,
      })),
    [rows]
  );
  const chartConfig = (() => {
    if (kind === "coverage-gaps") {
      return {
        title: "Team Coverage vs Minimum Required",
        xKey: "local_date",
        yKey: "available",
        yLabel: "Available Staff",
        columns: [
          { key: "team_name", label: "Team" },
          { key: "local_date", label: "Date" },
          { key: "available", label: "Available" },
          { key: "min_required", label: "Min Required" },
          { key: "gap", label: "Gap" },
        ],
      };
    }
    if (kind === "work-at-risk") {
      return {
        title: "Open & Overdue Work at Risk",
        xKey: "due_date",
        yKey: "_priority_score",
        yLabel: "Priority Severity (1-4)",
        columns: [
          { key: "title", label: "Task" },
          { key: "owner_name", label: "Owner" },
          { key: "due_date", label: "Due" },
          { key: "risk_reason", label: "Risk" },
        ],
      };
    }
    if (kind === "payroll-changes") {
      return {
        title: "Monthly Net Salary & Deltas",
        xKey: "employee_name",
        yKey: "net_inr",
        yLabel: "Net INR",
        columns: [
          { key: "employee_name", label: "Employee" },
          { key: "prev_net_inr", label: "Prev Net" },
          { key: "net_inr", label: "Current Net" },
          { key: "delta_inr", label: "Delta" },
          { key: "change_reason", label: "Reason" },
        ],
      };
    }
    if (kind === "bonus-spend") {
      return {
        title: "Bonus Spend vs Cycle Budget",
        xKey: "employee_name",
        yKey: "proposed_inr",
        yLabel: "Proposed INR",
        columns: [
          { key: "employee_name", label: "Employee" },
          { key: "status", label: "Status" },
          { key: "proposed_inr", label: "Proposed INR" },
        ],
      };
    }
    return {
      title: kind.replace("-", " ").toUpperCase(),
      xKey: kind === "ageing-approvals" ? "kind" : "local_date",
      yKey: "_item_count",
      yLabel: "Records",
      columns: Object.keys(rows[0] || {})
        .filter((k) => k !== "link_path")
        .slice(0, 4)
        .map((k) => ({ key: k, label: k })),
    };
  })();

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold text-slate-900">Reports & Scenarios</h1>
        <div className="flex flex-wrap items-center gap-2">
          {["attendance-exceptions", "payroll-changes", "bonus-spend"].includes(kind) && (
            <Input
              aria-label="Report period month"
              type="month"
              value={periodMonth}
              onChange={(e) => setPeriodMonth(e.target.value)}
              className="w-36 text-xs"
            />
          )}
          <div className="flex flex-wrap gap-1 rounded-lg bg-slate-200/70 p-1 text-xs font-medium">
            {reportTabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setKind(t.id)}
                className={`rounded-md px-3 py-1.5 cursor-pointer ${
                  kind === t.id ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {scenarioError && <div className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">{scenarioError}</div>}

      {report && (
        <ChartWithTable
          title={chartConfig.title}
          period={report.period}
          data={chartRows}
          xKey={chartConfig.xKey}
          yKey={chartConfig.yKey}
          yLabel={chartConfig.yLabel}
          columns={chartConfig.columns}
          summaryLabel={JSON.stringify(report.summary)}
        />
      )}

      <div className="grid gap-4 md:grid-cols-2">
        {isManagerOrHr && (
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Staffing & Deadline Scenario</h2>
              <Badge tone="slate">Read-only preview</Badge>
            </div>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              <Select
                aria-label="Scenario team"
                value={teamId}
                onChange={(e) => {
                  setTeamId(e.target.value);
                  setReassignTask("");
                }}
              >
                {teams.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </Select>
              <Select aria-label="Employee" value={staffEmp} onChange={(e) => setStaffEmp(e.target.value)}>
                {teamMembers.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name}
                  </option>
                ))}
              </Select>
              <Input aria-label="Leave date" type="date" value={staffDate} onChange={(e) => setStaffDate(e.target.value)} />
              <Select
                aria-label="Reassign task"
                value={reassignTask}
                onChange={(e) => setReassignTask(e.target.value)}
                className="sm:col-span-2"
              >
                <option value="">Keep current task assignments</option>
                {openTeamTasks.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.title} ({t.due_date})
                  </option>
                ))}
              </Select>
              <Select
                aria-label="Alternate task owner"
                value={newOwnerId}
                onChange={(e) => setNewOwnerId(e.target.value)}
                disabled={!reassignTask || altOwners.length === 0}
              >
                {altOwners.map((e) => (
                  <option key={e.id} value={e.id}>
                    To: {e.full_name}
                  </option>
                ))}
              </Select>
            </div>
            <Button size="sm" onClick={() => staffingScenario.mutate()} disabled={!teamId || !staffEmp || staffingScenario.isPending}>
              Run staffing preview
            </Button>
            {staffingScenario.data && (
              <div className="rounded bg-slate-50 p-2 text-xs space-y-1">
                <div>
                  Coverage on {staffingScenario.data.daily_coverage[0]?.local_date}:{" "}
                  {staffingScenario.data.daily_coverage[0]?.projected_available} available (gap{" "}
                  {staffingScenario.data.daily_coverage[0]?.gap})
                </div>
                <div>At-risk tasks remaining: {staffingScenario.data.remaining_at_risk_tasks.length}</div>
              </div>
            )}
          </Card>
        )}

        {canBonusScenario && (
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Bonus Pool Scenario</h2>
              <Badge tone="slate">Read-only preview</Badge>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input aria-label="Budget INR" value={poolBudget} onChange={(e) => setPoolBudget(e.target.value)} placeholder="Budget INR" />
              <Input aria-label="Target bps" value={poolRate} onChange={(e) => setPoolRate(e.target.value)} placeholder="Target bps (500=5%)" />
            </div>
            <Button size="sm" onClick={() => bonusScenario.mutate()} disabled={bonusScenario.isPending}>
              Simulate bonus pool
            </Button>
            {bonusScenario.data && (
              <div className="rounded bg-slate-50 p-2 text-xs space-y-1">
                <div>
                  Projected total: ₹{bonusScenario.data.total_projected_inr} · Surplus/Shortfall: ₹
                  {bonusScenario.data.surplus_or_shortfall_inr}
                </div>
                <div>Within budget: {bonusScenario.data.within_budget ? "Yes" : "No"}</div>
              </div>
            )}
          </Card>
        )}
      </div>
    </div>
  );
}
