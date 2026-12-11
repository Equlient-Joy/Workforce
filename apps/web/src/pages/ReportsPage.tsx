import { useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { BarChart3, Coins, Users } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { ChartWithTable, type ColumnDef, type SummaryMetric } from "@/components/ChartWithTable";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  humanize,
  Input,
  LoadingState,
  PageHeader,
  Select,
  statusTone,
  ViewTabs,
} from "@/components/ui";

type ReportKind =
  | "coverage-gaps"
  | "work-at-risk"
  | "ageing-approvals"
  | "attendance-exceptions"
  | "payroll-changes"
  | "bonus-spend";

interface ReportResponse {
  kind: string;
  period: string;
  rows: Record<string, unknown>[];
  summary: Record<string, unknown>;
}

interface TeamOption {
  id: string;
  name: string;
  min_staff_per_day?: number;
}

interface EmployeeOption {
  id: string;
  team_id: string;
  full_name: string;
}

interface TaskOption {
  id: string;
  title: string;
  due_date: string;
  status: string;
}

interface BonusCycleOption {
  id: string;
  name: string;
  period_month: string;
  budget_inr: string;
  target_rate_bps: number;
}

interface StaffingSubmittedInputs {
  teamId: string;
  teamName: string;
  employeeId: string;
  employeeName: string;
  leaveDate: string;
  reassignedTaskId: string;
  reassignedTaskLabel: string;
  newOwnerId: string;
  newOwnerName: string;
}

interface StaffingScenarioResult {
  read_only: boolean;
  team_name: string;
  min_staff_per_day: number;
  daily_coverage: {
    local_date: string;
    scheduled: number;
    projected_available: number;
    gap: number;
  }[];
  remaining_at_risk_tasks: {
    id: string;
    title: string;
    due_date: string;
  }[];
}

interface BonusSubmittedInputs {
  cycleId: string;
  cycleName: string;
  proposedBudgetInr: string;
  targetRateBps: number;
}

interface BonusScenarioResult {
  read_only: boolean;
  proposed_budget_inr: string;
  target_rate_bps: number;
  total_projected_inr: string;
  surplus_or_shortfall_inr: string;
  within_budget: boolean;
  rows: {
    employee_name: string;
    rating: string;
    simulated_inr: string;
  }[];
}

const CORE_REPORT_TABS: ReadonlyArray<{ value: ReportKind; label: string }> = [
  { value: "coverage-gaps", label: "Coverage Gaps" },
  { value: "work-at-risk", label: "Work at Risk" },
  { value: "ageing-approvals", label: "Ageing Approvals" },
  { value: "attendance-exceptions", label: "Attendance Exceptions" },
];

const FINANCE_REPORT_TABS: ReadonlyArray<{ value: ReportKind; label: string }> = [
  { value: "payroll-changes", label: "Payroll Changes" },
  { value: "bonus-spend", label: "Bonus Spend" },
];

const PRIORITY_TONE: Record<string, "slate" | "indigo" | "amber" | "rose"> = {
  low: "slate",
  medium: "indigo",
  high: "amber",
  urgent: "rose",
};

const istTime = new Intl.DateTimeFormat("en-IN", { timeStyle: "short", timeZone: "Asia/Kolkata" });

function formatErr(err: unknown): string {
  if (err instanceof ApiError) return err.detail || err.message;
  if (err instanceof Error) return err.message;
  return "Request failed.";
}

function toPaise(val: unknown): number {
  const num = Number(val ?? 0);
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

function formatInrFromPaise(paise: number): string {
  const sign = paise < 0 ? "-" : "";
  const abs = Math.abs(paise) / 100;
  return (
    sign +
    "₹" +
    abs.toLocaleString("en-IN", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })
  );
}

function formatInrValue(val: unknown): string {
  return formatInrFromPaise(toPaise(val));
}

function formatUtcTime(iso: unknown): string {
  if (typeof iso !== "string" || !iso) return "Missing";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : istTime.format(d);
}

export default function ReportsPage() {
  const { user, hasRole } = useAuth();
  const [searchParams, setSearchParams] = useSearchParams();
  const isFinance = hasRole("finance");
  const canBonusScenario = hasRole("finance", "org_admin");
  const isManagerOrHr = hasRole("manager", "hr", "org_admin");

  const reportTabs = useMemo(
    () => (isFinance ? [...CORE_REPORT_TABS, ...FINANCE_REPORT_TABS] : [...CORE_REPORT_TABS]),
    [isFinance]
  );

  const requestedTab = searchParams.get("tab") || searchParams.get("kind");
  const isRestrictedTab =
    !isFinance && (requestedTab === "payroll-changes" || requestedTab === "bonus-spend");
  const kind: ReportKind =
    reportTabs.find((t) => t.value === requestedTab)?.value ?? "coverage-gaps";
  const periodMonth = searchParams.get("month") || "2026-12";

  const [teamId, setTeamId] = useState("");
  const [staffEmp, setStaffEmp] = useState("");
  const [staffDate, setStaffDate] = useState("2026-12-18");
  const [reassignTask, setReassignTask] = useState("");
  const [newOwnerId, setNewOwnerId] = useState("");
  const [cycleId, setCycleId] = useState("");
  const [poolBudget, setPoolBudget] = useState("25000.00");
  const [poolRate, setPoolRate] = useState("500");

  const [staffingPreview, setStaffingPreview] = useState<{
    inputs: StaffingSubmittedInputs;
    result: StaffingScenarioResult;
  } | null>(null);
  const [bonusPreview, setBonusPreview] = useState<{
    inputs: BonusSubmittedInputs;
    result: BonusScenarioResult;
  } | null>(null);

  const updateReportParams = (nextKind: ReportKind, nextMonth: string) => {
    const next = new URLSearchParams(searchParams);
    next.set("tab", nextKind);
    next.delete("kind");
    if (nextMonth) next.set("month", nextMonth);
    setSearchParams(next, { replace: true, preventScrollReset: true });
  };

  const reportQuery = useQuery({
    queryKey: ["report", user?.account_id, kind, periodMonth],
    queryFn: () =>
      apiFetch<ReportResponse>(
        `/api/v1/reports/${kind}?period_month=${encodeURIComponent(periodMonth)}`
      ),
    enabled: Boolean(user),
  });

  const teamsQuery = useQuery({
    queryKey: ["teams-list", user?.account_id],
    queryFn: () => apiFetch<{ items: TeamOption[] }>("/api/v1/people/teams"),
    enabled: Boolean(user) && isManagerOrHr,
  });

  const empsQuery = useQuery({
    queryKey: ["employees-list", user?.account_id],
    queryFn: () => apiFetch<{ items: EmployeeOption[] }>("/api/v1/people/employees?page_size=100"),
    enabled: Boolean(user) && isManagerOrHr,
  });

  const tasksQuery = useQuery({
    queryKey: ["scenario-tasks", user?.account_id, teamId],
    queryFn: () =>
      apiFetch<{ items: TaskOption[] }>(
        `/api/v1/work/tasks?team_id=${encodeURIComponent(teamId)}&page_size=100`
      ),
    enabled: Boolean(user) && isManagerOrHr && Boolean(teamId),
  });

  const cyclesQuery = useQuery({
    queryKey: ["bonus-cycles", user?.account_id],
    queryFn: () => apiFetch<{ items: BonusCycleOption[] }>("/api/v1/bonuses/cycles"),
    enabled: Boolean(user) && canBonusScenario,
  });

  const teams = teamsQuery.data?.items || [];
  const teamMembers = useMemo(
    () => (empsQuery.data?.items || []).filter((e) => !teamId || e.team_id === teamId),
    [empsQuery.data, teamId]
  );
  const openTeamTasks = useMemo(
    () => (tasksQuery.data?.items || []).filter((t) => t.status !== "done"),
    [tasksQuery.data]
  );
  const altOwners = useMemo(
    () => teamMembers.filter((e) => e.id !== staffEmp),
    [teamMembers, staffEmp]
  );
  const cycles = cyclesQuery.data?.items || [];

  useEffect(() => {
    if (!teamId && teams.length > 0) {
      const preferred = teams.find((t) => t.id === user?.team_id)?.id ?? teams[0].id;
      setTeamId(preferred);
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
    const firstCycle = cycles[0];
    if (firstCycle && !cycleId) {
      setCycleId(firstCycle.id);
      if (firstCycle.budget_inr) setPoolBudget(String(firstCycle.budget_inr));
      if (firstCycle.target_rate_bps != null) setPoolRate(String(firstCycle.target_rate_bps));
    }
  }, [cycles, cycleId]);

  const staffingScenario = useMutation({
    mutationFn: (snapshot: StaffingSubmittedInputs) =>
      apiFetch<StaffingScenarioResult>("/api/v1/scenarios/staffing", {
        method: "POST",
        body: JSON.stringify({
          team_id: snapshot.teamId,
          employee_id: snapshot.employeeId,
          proposed_leave_start: snapshot.leaveDate,
          proposed_leave_end: snapshot.leaveDate,
          reassigned_task_id: snapshot.reassignedTaskId || null,
          new_task_owner_id:
            snapshot.reassignedTaskId && snapshot.newOwnerId ? snapshot.newOwnerId : null,
        }),
      }),
    onSuccess: (result, snapshot) => {
      setStaffingPreview({ inputs: snapshot, result });
    },
  });

  const bonusScenario = useMutation({
    mutationFn: (snapshot: BonusSubmittedInputs) =>
      apiFetch<BonusScenarioResult>("/api/v1/scenarios/bonus-pool", {
        method: "POST",
        body: JSON.stringify({
          cycle_id: snapshot.cycleId,
          proposed_budget_inr: snapshot.proposedBudgetInr,
          target_rate_bps: snapshot.targetRateBps,
        }),
      }),
    onSuccess: (result, snapshot) => {
      setBonusPreview({ inputs: snapshot, result });
    },
  });

  const submitStaffingScenario = () => {
    const selectedTeam = teams.find((t) => t.id === teamId);
    const selectedEmp = teamMembers.find((e) => e.id === staffEmp);
    const selectedTask = openTeamTasks.find((t) => t.id === reassignTask);
    const selectedNewOwner = altOwners.find((e) => e.id === newOwnerId);

    const snapshot: StaffingSubmittedInputs = {
      teamId,
      teamName: selectedTeam?.name || teamId,
      employeeId: staffEmp,
      employeeName: selectedEmp?.full_name || staffEmp,
      leaveDate: staffDate,
      reassignedTaskId: reassignTask,
      reassignedTaskLabel: selectedTask ? `${selectedTask.title} (${selectedTask.due_date})` : "None (keep current assignments)",
      newOwnerId: reassignTask ? newOwnerId : "",
      newOwnerName: reassignTask && selectedNewOwner ? selectedNewOwner.full_name : "—",
    };
    staffingScenario.mutate(snapshot);
  };

  const submitBonusScenario = () => {
    const effectiveCycleId = cycleId || cycles[0]?.id || "cycle_2026_12";
    const selectedCycle = cycles.find((c) => c.id === effectiveCycleId);
    const parsedRate = Number(poolRate);
    const snapshot: BonusSubmittedInputs = {
      cycleId: effectiveCycleId,
      cycleName: selectedCycle ? `${selectedCycle.name} (${selectedCycle.period_month})` : effectiveCycleId,
      proposedBudgetInr: poolBudget.trim(),
      targetRateBps: Number.isFinite(parsedRate) ? parsedRate : 0,
    };
    bonusScenario.mutate(snapshot);
  };

  const staffingDraftDirty = useMemo(() => {
    if (!staffingPreview) return false;
    const s = staffingPreview.inputs;
    return (
      s.teamId !== teamId ||
      s.employeeId !== staffEmp ||
      s.leaveDate !== staffDate ||
      s.reassignedTaskId !== reassignTask ||
      s.newOwnerId !== (reassignTask ? newOwnerId : "")
    );
  }, [staffingPreview, teamId, staffEmp, staffDate, reassignTask, newOwnerId]);

  const bonusDraftDirty = useMemo(() => {
    if (!bonusPreview) return false;
    const b = bonusPreview.inputs;
    const effectiveCycleId = cycleId || cycles[0]?.id || "cycle_2026_12";
    return (
      b.cycleId !== effectiveCycleId ||
      b.proposedBudgetInr !== poolBudget.trim() ||
      b.targetRateBps !== Number(poolRate)
    );
  }, [bonusPreview, cycleId, cycles, poolBudget, poolRate]);

  const report = reportQuery.data;
  const rows = report?.rows || [];

  const presentation = useMemo(() => {
    const summary = (report?.summary ?? {}) as Record<string, unknown>;

    if (kind === "coverage-gaps") {
      const totalScheduled = rows.reduce((sum, r) => sum + Number(r.scheduled ?? 0), 0);
      const totalAvailable = rows.reduce((sum, r) => sum + Number(r.available ?? 0), 0);
      const totalMin = rows.reduce((sum, r) => sum + Number(r.min_required ?? 0), 0);
      const totalGap = rows.reduce((sum, r) => sum + Number(r.gap ?? 0), 0);
      const gapDays = Number(summary.gap_days ?? 0);

      const chartData = rows.map((r) => ({
        _x: `${String(r.team_name ?? "")} (${String(r.local_date ?? "").slice(5)})`,
        available: Number(r.available ?? 0),
        gap: Number(r.gap ?? 0),
      }));

      const columns: ColumnDef<Record<string, unknown>>[] = [
        { key: "team_name", label: "Team", total: `Total (${rows.length} days)` },
        { key: "local_date", label: "Date" },
        { key: "scheduled", label: "Scheduled", align: "right", total: totalScheduled },
        { key: "available", label: "Available", align: "right", total: totalAvailable },
        { key: "min_required", label: "Min Required", align: "right", total: totalMin },
        {
          key: "gap",
          label: "Gap",
          align: "right",
          format: (v) => {
            const n = Number(v ?? 0);
            return <Badge tone={n > 0 ? "rose" : "green"}>{n}</Badge>;
          },
          total: totalGap,
        },
      ];

      const summaryMetrics: SummaryMetric[] = [
        { label: "Gap days", value: gapDays, tone: gapDays > 0 ? "amber" : "green" },
        { label: "Available total", value: totalAvailable, tone: "indigo" },
        { label: "Total gap", value: totalGap, tone: totalGap > 0 ? "rose" : "green" },
      ];

      return {
        title: "Team Coverage vs Minimum Required",
        xKey: "_x",
        yKey: "available",
        yLabel: "Staff Headcount",
        series: [
          { key: "available", label: "Available", color: "#145c4c" },
          { key: "gap", label: "Coverage Gap", color: "#a5323b" },
        ],
        chartData,
        columns,
        summaryMetrics,
        summaryLabel: `${gapDays} gap days, ${totalAvailable} available, ${totalGap} total gap`,
        chartTotalLabel: `Available: ${totalAvailable} · Gap: ${totalGap}`,
      };
    }

    if (kind === "work-at-risk") {
      const grouped = new Map<string, number>();
      for (const r of rows) {
        const reason = String(r.risk_reason ?? "Other");
        grouped.set(reason, (grouped.get(reason) ?? 0) + 1);
      }
      const chartData = Array.from(grouped.entries()).map(([reason, count]) => ({
        reason,
        count,
      }));
      const count = rows.length;

      const columns: ColumnDef<Record<string, unknown>>[] = [
        { key: "title", label: "Task", total: `Total (${count} at risk)` },
        {
          key: "owner_name",
          label: "Owner",
          format: (v) => (v ? String(v) : <span className="text-muted">Unassigned</span>),
        },
        { key: "due_date", label: "Due" },
        {
          key: "priority",
          label: "Priority",
          format: (v) => {
            const p = String(v ?? "medium");
            return <Badge tone={PRIORITY_TONE[p] ?? "slate"}>{humanize(p)}</Badge>;
          },
        },
        { key: "risk_reason", label: "Risk Reason" },
      ];

      return {
        title: "Open & Overdue Work at Risk",
        xKey: "reason",
        yKey: "count",
        yLabel: "At-Risk Tasks",
        chartData,
        columns,
        summaryMetrics: [
          { label: "At-risk tasks", value: count, tone: count > 0 ? "amber" : "green" },
        ] as SummaryMetric[],
        summaryLabel: `${count} tasks at risk`,
        chartTotalLabel: `Total tasks at risk: ${count}`,
      };
    }

    if (kind === "ageing-approvals") {
      const grouped = new Map<string, number>();
      for (const r of rows) {
        const k = humanize(String(r.kind ?? "other"));
        grouped.set(k, (grouped.get(k) ?? 0) + 1);
      }
      const chartData = Array.from(grouped.entries()).map(([category, count]) => ({
        category,
        count,
      }));
      const count = rows.length;

      const columns: ColumnDef<Record<string, unknown>>[] = [
        { key: "subject", label: "Subject", total: `Total (${count} open)` },
        { key: "kind", label: "Type", format: (v) => humanize(String(v ?? "")) },
        { key: "requester_name", label: "Requester" },
        {
          key: "status",
          label: "Status",
          format: (v) => <Badge tone={statusTone(String(v ?? ""))}>{humanize(String(v ?? ""))}</Badge>,
        },
        {
          key: "created_at",
          label: "Submitted",
          format: (v) => (typeof v === "string" ? v.slice(0, 10) : "—"),
        },
        {
          key: "current_approver_role",
          label: "Approver Role",
          format: (v) => humanize(String(v ?? "")),
        },
      ];

      return {
        title: "Ageing Open Approvals",
        xKey: "category",
        yKey: "count",
        yLabel: "Open Requests",
        chartData,
        columns,
        summaryMetrics: [
          { label: "Open approvals", value: count, tone: count > 0 ? "amber" : "green" },
        ] as SummaryMetric[],
        summaryLabel: `${count} open approvals`,
        chartTotalLabel: `Total open approvals: ${count}`,
      };
    }

    if (kind === "attendance-exceptions") {
      const grouped = new Map<string, number>();
      for (const r of [...rows].reverse()) {
        const d = String(r.local_date ?? "");
        grouped.set(d, (grouped.get(d) ?? 0) + 1);
      }
      const chartData = Array.from(grouped.entries()).map(([local_date, count]) => ({
        local_date,
        count,
      }));
      const count = rows.length;

      const columns: ColumnDef<Record<string, unknown>>[] = [
        { key: "employee_name", label: "Employee", total: `Total (${count} exceptions)` },
        { key: "local_date", label: "Date" },
        {
          key: "status",
          label: "Status",
          format: (v) => <Badge tone={statusTone(String(v ?? ""))}>{humanize(String(v ?? ""))}</Badge>,
        },
        { key: "clock_in_utc", label: "Clock In (IST)", format: (v) => formatUtcTime(v) },
        { key: "clock_out_utc", label: "Clock Out (IST)", format: (v) => formatUtcTime(v) },
      ];

      return {
        title: "Attendance Exceptions",
        xKey: "local_date",
        yKey: "count",
        yLabel: "Exception Records",
        chartData,
        columns,
        summaryMetrics: [
          { label: "Exceptions", value: count, tone: count > 0 ? "rose" : "green" },
        ] as SummaryMetric[],
        summaryLabel: `${count} attendance exceptions`,
        chartTotalLabel: `Total exceptions: ${count}`,
      };
    }

    if (kind === "payroll-changes") {
      const totalPrevPaise = rows.reduce((sum, r) => sum + toPaise(r.prev_net_inr), 0);
      const totalNetPaise = rows.reduce((sum, r) => sum + toPaise(r.net_inr), 0);
      const totalDeltaPaise = rows.reduce((sum, r) => sum + toPaise(r.delta_inr), 0);

      const chartData = rows.map((r) => ({
        employee_name: String(r.employee_name ?? ""),
        prev_net: Number(r.prev_net_inr ?? 0),
        net: Number(r.net_inr ?? 0),
      }));

      const columns: ColumnDef<Record<string, unknown>>[] = [
        { key: "employee_name", label: "Employee", total: `Total (${rows.length})` },
        {
          key: "prev_net_inr",
          label: "Prev Net",
          align: "right",
          format: (v) => formatInrValue(v),
          total: formatInrFromPaise(totalPrevPaise),
        },
        {
          key: "net_inr",
          label: "Current Net",
          align: "right",
          format: (v) => formatInrValue(v),
          total: formatInrFromPaise(totalNetPaise),
        },
        {
          key: "delta_inr",
          label: "Delta",
          align: "right",
          format: (v) => {
            const p = toPaise(v);
            return (
              <span className={p > 0 ? "text-forest font-semibold" : p < 0 ? "text-rose-700 font-semibold" : ""}>
                {p > 0 ? "+" : ""}
                {formatInrFromPaise(p)}
              </span>
            );
          },
          total: (totalDeltaPaise > 0 ? "+" : "") + formatInrFromPaise(totalDeltaPaise),
        },
        { key: "change_reason", label: "Reason" },
      ];

      return {
        title: "Monthly Net Salary & Deltas",
        xKey: "employee_name",
        yKey: "net",
        yLabel: "Salary (INR)",
        series: [
          { key: "prev_net", label: "Prev Net", color: "#9eb3a8" },
          { key: "net", label: "Current Net", color: "#145c4c" },
        ],
        valueFormatter: (val: number) =>
          "₹" + val.toLocaleString("en-IN", { maximumFractionDigits: 0 }),
        chartData,
        columns,
        summaryMetrics: [
          { label: "Employees", value: rows.length, tone: "slate" },
          { label: "Current net", value: formatInrFromPaise(totalNetPaise), tone: "indigo" },
          {
            label: "Total delta",
            value: (totalDeltaPaise > 0 ? "+" : "") + formatInrFromPaise(totalDeltaPaise),
            tone: totalDeltaPaise >= 0 ? "green" : "amber",
          },
        ] as SummaryMetric[],
        summaryLabel: `${rows.length} employees, total delta ${formatInrFromPaise(totalDeltaPaise)}`,
        chartTotalLabel: `Prev: ${formatInrFromPaise(totalPrevPaise)} · Current: ${formatInrFromPaise(totalNetPaise)}`,
      };
    }

    // bonus-spend
    const totalProposedPaise = rows.reduce((sum, r) => sum + toPaise(r.proposed_inr), 0);
    const chartData = rows.map((r) => ({
      employee_name: String(r.employee_name ?? ""),
      proposed: Number(r.proposed_inr ?? 0),
    }));

    const hasCycleSummary = summary.budget_inr !== undefined;
    const summaryMetrics: SummaryMetric[] = hasCycleSummary
      ? [
          { label: "Budget", value: formatInrValue(summary.budget_inr), tone: "slate" },
          { label: "Approved", value: formatInrValue(summary.approved_inr), tone: "green" },
          { label: "Pending", value: formatInrValue(summary.pending_inr), tone: "amber" },
          {
            label: "Remaining",
            value: formatInrValue(summary.remaining_inr),
            tone: toPaise(summary.remaining_inr) >= 0 ? "indigo" : "rose",
          },
        ]
      : [{ label: "Total proposed", value: formatInrFromPaise(totalProposedPaise), tone: "slate" }];

    const columns: ColumnDef<Record<string, unknown>>[] = [
      { key: "employee_name", label: "Employee", total: `Total (${rows.length})` },
      {
        key: "status",
        label: "Status",
        format: (v) => <Badge tone={statusTone(String(v ?? ""))}>{humanize(String(v ?? ""))}</Badge>,
      },
      {
        key: "proposed_inr",
        label: "Proposed INR",
        align: "right",
        format: (v) => formatInrValue(v),
        total: formatInrFromPaise(totalProposedPaise),
      },
    ];

    return {
      title: "Bonus Spend vs Cycle Budget",
      xKey: "employee_name",
      yKey: "proposed",
      yLabel: "Proposed Bonus (INR)",
      valueFormatter: (val: number) =>
        "₹" + val.toLocaleString("en-IN", { maximumFractionDigits: 0 }),
      chartData,
      columns,
      summaryMetrics,
      summaryLabel: `${rows.length} proposals, total ${formatInrFromPaise(totalProposedPaise)}`,
      chartTotalLabel: `Total proposed: ${formatInrFromPaise(totalProposedPaise)}`,
      emptyTitle: "No bonus proposals for this period",
      emptyDescription: "Choose a month with an active bonus cycle (e.g. 2026-12).",
    };
  }, [kind, report?.summary, rows]);

  return (
    <div className="page-flow">
      <PageHeader
        title="Reports & Scenarios"
        description="Operational metrics paired with accessible data tables and read-only scenario previews."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {["attendance-exceptions", "payroll-changes", "bonus-spend"].includes(kind) && (
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-muted">
                <span>Period</span>
                <Input
                  aria-label="Report period month"
                  type="month"
                  value={periodMonth}
                  onChange={(e) => updateReportParams(kind, e.target.value)}
                  className="w-40"
                />
              </label>
            )}
          </div>
        }
      />

      {isRestrictedTab && (
        <ErrorState title="Finance role is required to view Payroll Changes and Bonus Spend reports." />
      )}

      <div className="toolbar">
        <ViewTabs
          label="Report categories"
          options={reportTabs}
          value={kind}
          onChange={(nextKind) => updateReportParams(nextKind, periodMonth)}
        />
      </div>

      {reportQuery.isPending && (
        <Card className="quick-card">
          <LoadingState label="Loading report…" />
        </Card>
      )}

      {reportQuery.isError && (
        <Card className="quick-card">
          <ErrorState
            title={`Couldn’t load report: ${formatErr(reportQuery.error)}`}
            onRetry={() => void reportQuery.refetch()}
          />
        </Card>
      )}

      {report && (
        <ChartWithTable
          title={presentation.title}
          period={report.period}
          data={rows}
          chartData={presentation.chartData}
          xKey={presentation.xKey}
          yKey={presentation.yKey}
          yLabel={presentation.yLabel}
          series={presentation.series}
          valueFormatter={presentation.valueFormatter}
          columns={presentation.columns}
          summaryMetrics={presentation.summaryMetrics}
          summaryLabel={presentation.summaryLabel}
          chartTotalLabel={presentation.chartTotalLabel}
          emptyTitle={presentation.emptyTitle}
          emptyDescription={presentation.emptyDescription}
        />
      )}

      {(isManagerOrHr || canBonusScenario) && (
        <section aria-label="Scenario previews" className="grid gap-4 lg:grid-cols-2">
          {isManagerOrHr && (
            <Card className="quick-card">
              <div className="quick-head">
                <span className="tile-icon">
                  <Users size={20} aria-hidden />
                </span>
                <div>
                  <h2>Staffing & Deadline Scenario</h2>
                  <p>Test leave coverage and task handoffs before approving</p>
                </div>
                <Badge tone="slate">Read-only preview</Badge>
              </div>

              {(teamsQuery.isPending || empsQuery.isPending) && (
                <LoadingState label="Loading teams and employees…" />
              )}
              {(teamsQuery.isError || empsQuery.isError) && (
                <ErrorState
                  title="Couldn’t load team options."
                  onRetry={() => {
                    void teamsQuery.refetch();
                    void empsQuery.refetch();
                  }}
                />
              )}

              <form
                className="stacked-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitStaffingScenario();
                }}
              >
                <div className="field-grid">
                  <label>
                    Team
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
                  </label>

                  <label>
                    Employee
                    <Select
                      aria-label="Employee"
                      value={staffEmp}
                      onChange={(e) => setStaffEmp(e.target.value)}
                    >
                      {teamMembers.map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.full_name}
                        </option>
                      ))}
                    </Select>
                  </label>

                  <label>
                    Proposed leave date
                    <Input
                      aria-label="Leave date"
                      type="date"
                      value={staffDate}
                      onChange={(e) => setStaffDate(e.target.value)}
                    />
                  </label>

                  <label>
                    Alternate task owner
                    <Select
                      aria-label="Alternate task owner"
                      value={newOwnerId}
                      onChange={(e) => setNewOwnerId(e.target.value)}
                      disabled={!reassignTask || altOwners.length === 0}
                    >
                      {altOwners.length === 0 && <option value="">No alternate owner</option>}
                      {altOwners.map((e) => (
                        <option key={e.id} value={e.id}>
                          To: {e.full_name}
                        </option>
                      ))}
                    </Select>
                  </label>

                  <label className="col-span-full">
                    Reassign task (optional)
                    <Select
                      aria-label="Reassign task"
                      value={reassignTask}
                      onChange={(e) => setReassignTask(e.target.value)}
                    >
                      <option value="">Keep current task assignments</option>
                      {openTeamTasks.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title} ({t.due_date})
                        </option>
                      ))}
                    </Select>
                  </label>
                </div>

                <div className="quick-actions">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!teamId || !staffEmp || !staffDate || staffingScenario.isPending}
                  >
                    {staffingScenario.isPending ? "Running preview…" : "Run staffing preview"}
                  </Button>
                </div>
              </form>

              {staffingScenario.isError && (
                <ErrorState title={formatErr(staffingScenario.error)} />
              )}

              {staffingPreview && (
                <div className="rounded-xl border border-line bg-canvas p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-muted">
                      Preview Snapshot
                    </span>
                    {staffingDraftDirty && (
                      <Badge tone="amber">Draft changed — run preview to update</Badge>
                    )}
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-lg border border-line bg-surface p-3 text-xs space-y-1.5">
                      <div className="font-semibold text-ink">Submitted inputs</div>
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                        <dt className="text-muted">Team</dt>
                        <dd className="font-medium text-ink">{staffingPreview.inputs.teamName}</dd>
                        <dt className="text-muted">Employee</dt>
                        <dd className="font-medium text-ink">
                          {staffingPreview.inputs.employeeName}
                        </dd>
                        <dt className="text-muted">Leave date</dt>
                        <dd className="font-medium text-ink tabular-nums">
                          {staffingPreview.inputs.leaveDate}
                        </dd>
                        <dt className="text-muted">Task handoff</dt>
                        <dd className="font-medium text-ink break-words">
                          {staffingPreview.inputs.reassignedTaskLabel}
                        </dd>
                        {staffingPreview.inputs.reassignedTaskId && (
                          <>
                            <dt className="text-muted">New owner</dt>
                            <dd className="font-medium text-ink">
                              {staffingPreview.inputs.newOwnerName}
                            </dd>
                          </>
                        )}
                      </dl>
                    </div>

                    <div className="rounded-lg border border-line bg-surface p-3 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink">Projected impact</span>
                        <Badge
                          tone={
                            (staffingPreview.result.daily_coverage[0]?.gap ?? 0) > 0
                              ? "rose"
                              : "green"
                          }
                        >
                          Min {staffingPreview.result.min_staff_per_day}/day
                        </Badge>
                      </div>

                      {staffingPreview.result.daily_coverage.map((day) => (
                        <div
                          key={day.local_date}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-2.5 py-1.5"
                        >
                          <span className="font-medium text-ink tabular-nums">
                            {day.local_date}
                          </span>
                          <span className="text-ink">
                            {day.projected_available} available of {day.scheduled} scheduled (gap{" "}
                            {day.gap})
                          </span>
                        </div>
                      ))}

                      <div>
                        <div className="font-medium text-ink">
                          At-risk tasks remaining:{" "}
                          {staffingPreview.result.remaining_at_risk_tasks.length}
                        </div>
                        {staffingPreview.result.remaining_at_risk_tasks.length > 0 && (
                          <ul className="mt-1.5 space-y-1">
                            {staffingPreview.result.remaining_at_risk_tasks.map((t) => (
                              <li
                                key={t.id}
                                className="flex items-center justify-between gap-2 rounded bg-slate-50 px-2 py-1"
                              >
                                <span className="min-w-0 truncate text-ink">
                                  {t.title} (due {t.due_date})
                                </span>
                                <Link to={`/work?task=${t.id}`} className="text-link shrink-0">
                                  Open
                                </Link>
                              </li>
                            ))}
                          </ul>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </Card>
          )}

          {canBonusScenario && (
            <Card className="quick-card">
              <div className="quick-head">
                <span className="tile-icon tile-icon--warm">
                  <Coins size={20} aria-hidden />
                </span>
                <div>
                  <h2>Bonus Pool Scenario</h2>
                  <p>Model budget headroom and payout rates across reviews</p>
                </div>
                <Badge tone="slate">Read-only preview</Badge>
              </div>

              {cyclesQuery.isPending && <LoadingState label="Loading bonus cycles…" />}
              {cyclesQuery.isError && (
                <ErrorState
                  title="Couldn’t load bonus cycles."
                  onRetry={() => void cyclesQuery.refetch()}
                />
              )}

              <form
                className="stacked-form"
                onSubmit={(e) => {
                  e.preventDefault();
                  submitBonusScenario();
                }}
              >
                <div className="field-grid">
                  {cycles.length > 0 && (
                    <label className="col-span-full">
                      Bonus cycle
                      <Select
                        aria-label="Bonus cycle"
                        value={cycleId}
                        onChange={(e) => {
                          const nextId = e.target.value;
                          setCycleId(nextId);
                          const found = cycles.find((c) => c.id === nextId);
                          if (found?.budget_inr) setPoolBudget(String(found.budget_inr));
                          if (found?.target_rate_bps != null)
                            setPoolRate(String(found.target_rate_bps));
                        }}
                      >
                        {cycles.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name} ({c.period_month})
                          </option>
                        ))}
                      </Select>
                    </label>
                  )}

                  <label>
                    Budget (INR)
                    <Input
                      aria-label="Budget INR"
                      value={poolBudget}
                      onChange={(e) => setPoolBudget(e.target.value)}
                      placeholder="25000.00"
                    />
                  </label>

                  <label>
                    Target rate (bps, 500 = 5%)
                    <Input
                      aria-label="Target bps"
                      type="number"
                      min={0}
                      value={poolRate}
                      onChange={(e) => setPoolRate(e.target.value)}
                      placeholder="500"
                    />
                  </label>
                </div>

                <div className="quick-actions">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={!poolBudget.trim() || bonusScenario.isPending}
                  >
                    {bonusScenario.isPending ? "Simulating…" : "Simulate bonus pool"}
                  </Button>
                </div>
              </form>

              {bonusScenario.isError && <ErrorState title={formatErr(bonusScenario.error)} />}

              {bonusPreview && (
                <div className="rounded-xl border border-line bg-canvas p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold uppercase tracking-wide text-muted">
                      Preview Snapshot
                    </span>
                    {bonusDraftDirty && (
                      <Badge tone="amber">Draft changed — simulate to update</Badge>
                    )}
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="rounded-lg border border-line bg-surface p-3 text-xs space-y-1.5">
                      <div className="font-semibold text-ink">Submitted inputs</div>
                      <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1">
                        <dt className="text-muted">Cycle</dt>
                        <dd className="font-medium text-ink">{bonusPreview.inputs.cycleName}</dd>
                        <dt className="text-muted">Proposed budget</dt>
                        <dd className="font-medium text-ink tabular-nums">
                          {formatInrValue(bonusPreview.inputs.proposedBudgetInr)}
                        </dd>
                        <dt className="text-muted">Target rate</dt>
                        <dd className="font-medium text-ink tabular-nums">
                          {bonusPreview.inputs.targetRateBps} bps (
                          {(bonusPreview.inputs.targetRateBps / 100).toFixed(2)}%)
                        </dd>
                      </dl>
                    </div>

                    <div className="rounded-lg border border-line bg-surface p-3 text-xs space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-ink">Simulated outcome</span>
                        <Badge tone={bonusPreview.result.within_budget ? "green" : "rose"}>
                          Within budget: {bonusPreview.result.within_budget ? "Yes" : "No"}
                        </Badge>
                      </div>
                      <div className="space-y-1 tabular-nums">
                        <div>
                          Projected total:{" "}
                          <strong>{formatInrValue(bonusPreview.result.total_projected_inr)}</strong>
                        </div>
                        <div>
                          Surplus / Shortfall:{" "}
                          <strong>
                            {formatInrValue(bonusPreview.result.surplus_or_shortfall_inr)}
                          </strong>
                        </div>
                      </div>
                    </div>
                  </div>

                  {bonusPreview.result.rows && bonusPreview.result.rows.length > 0 ? (
                    <ul className="record-list rounded-lg border border-line bg-surface text-xs">
                      {bonusPreview.result.rows.map((r) => (
                        <li
                          key={r.employee_name}
                          className="flex flex-wrap items-center justify-between gap-2 px-3 py-2"
                        >
                          <div className="min-w-0">
                            <span className="font-semibold text-ink">{r.employee_name}</span>
                            <span className="ml-2 text-muted">({humanize(r.rating)})</span>
                          </div>
                          <span className="font-semibold text-ink tabular-nums">
                            {formatInrValue(r.simulated_inr)}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <EmptyState
                      title="No bonus proposals in this cycle"
                      description="Proposals appear once performance reviews enter the cycle."
                    />
                  )}
                </div>
              )}
            </Card>
          )}
        </section>
      )}

      {!isManagerOrHr && !canBonusScenario && (
        <Card className="quick-card">
          <div className="quick-head">
            <span className="tile-icon">
              <BarChart3 size={20} aria-hidden />
            </span>
            <div>
              <h2>Scenario previews</h2>
              <p>Staffing and bonus pool simulations are restricted to managers, HR, finance, and org admins.</p>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
