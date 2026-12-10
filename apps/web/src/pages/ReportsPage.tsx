import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ChartWithTable } from "@/components/ChartWithTable";
import { Badge, Button, Card, Input, Select } from "@/components/ui";

export default function ReportsPage() {
  const { hasRole } = useAuth();
  const isFinance = hasRole("finance");
  const isManagerOrHr = hasRole("manager", "hr", "org_admin");
  const [kind, setKind] = useState("coverage-gaps");
  const [staffEmp, setStaffEmp] = useState("emp_aarav");
  const [staffDate, setStaffDate] = useState("2026-12-18");
  const [reassignTask, setReassignTask] = useState("");
  const [poolBudget, setPoolBudget] = useState("25000.00");
  const [poolRate, setPoolRate] = useState("500");

  const { data: report } = useQuery({
    queryKey: ["report", kind],
    queryFn: () => apiFetch<{ kind: string; period: string; rows: any[]; summary: Record<string, unknown> }>(`/api/v1/reports/${kind}`),
  });

  const staffingScenario = useMutation({
    mutationFn: () =>
      apiFetch<any>("/api/v1/scenarios/staffing", {
        method: "POST",
        body: JSON.stringify({
          team_id: "team_eng",
          employee_id: staffEmp,
          proposed_leave_start: staffDate,
          proposed_leave_end: staffDate,
          reassigned_task_id: reassignTask || null,
          new_task_owner_id: reassignTask ? "emp_diya" : null,
        }),
      }),
  });

  const bonusScenario = useMutation({
    mutationFn: () =>
      apiFetch<any>("/api/v1/scenarios/bonus-pool", {
        method: "POST",
        body: JSON.stringify({
          cycle_id: "cycle_2026_12",
          proposed_budget_inr: poolBudget,
          target_rate_bps: Number(poolRate),
        }),
      }),
  });

  const reportTabs = [
    { id: "coverage-gaps", label: "Coverage Gaps" },
    { id: "work-at-risk", label: "Work at Risk" },
    { id: "ageing-approvals", label: "Ageing Approvals" },
    { id: "attendance-exceptions", label: "Attendance Exceptions" },
    ...(isFinance ? [{ id: "payroll-changes", label: "Payroll Changes" }, { id: "bonus-spend", label: "Bonus Spend" }] : []),
  ];

  const rows = report?.rows || [];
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
        yKey: "priority",
        yLabel: "Priority",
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
      xKey: Object.keys(rows[0] || { id: "" })[0] || "id",
      yKey: Object.keys(rows[0] || { status: "" })[1] || "status",
      yLabel: "Value",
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

      {report && (
        <ChartWithTable
          title={chartConfig.title}
          period={report.period}
          data={rows}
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
            <div className="grid grid-cols-3 gap-2">
              <Select aria-label="Employee" value={staffEmp} onChange={(e) => setStaffEmp(e.target.value)}>
                <option value="emp_aarav">Aarav Sharma</option>
                <option value="emp_diya">Diya Verma</option>
              </Select>
              <Input type="date" value={staffDate} onChange={(e) => setStaffDate(e.target.value)} />
              <Select aria-label="Reassign Friday task" value={reassignTask} onChange={(e) => setReassignTask(e.target.value)}>
                <option value="">Keep task_2 on Aarav</option>
                <option value="task_2">Reassign task_2 to Diya</option>
              </Select>
            </div>
            <Button size="sm" onClick={() => staffingScenario.mutate()}>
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

        {isFinance && (
          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Bonus Pool Scenario</h2>
              <Badge tone="slate">Read-only preview</Badge>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input aria-label="Budget INR" value={poolBudget} onChange={(e) => setPoolBudget(e.target.value)} placeholder="Budget INR" />
              <Input aria-label="Target bps" value={poolRate} onChange={(e) => setPoolRate(e.target.value)} placeholder="Target bps (500=5%)" />
            </div>
            <Button size="sm" onClick={() => bonusScenario.mutate()}>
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
