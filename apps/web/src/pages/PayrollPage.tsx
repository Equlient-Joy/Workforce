import { useEffect, useId, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowUpRight,
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  Download,
  FileText,
  Plus,
  Printer,
  Search,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useRecordSelection } from "@/lib/useRecordSelection";
import { DetailPanel, Sheet } from "@/components/DetailPanel";
import {
  Avatar,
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
import "./PayrollPage.css";

interface PayRun {
  id: string;
  org_id: string;
  period_month: string;
  status: string;
  prepared_by_account_id: string;
  finalized_by_account_id: string | null;
  finalized_at: string | null;
  version: number;
  prepared_by_name?: string | null;
  finalized_by_name?: string | null;
}

interface PayStatementRow {
  id: string;
  pay_run_id: string;
  employee_id: string;
  employee_name: string;
  employee_code: string;
  team_name?: string;
  period_month?: string;
  run_status?: string;
  title?: string;
  base_inr: string;
  additions_inr: string;
  deductions_inr: string;
  bonus_inr: string;
  net_inr: string;
  prev_net_inr: string | null;
  change_reason: string;
  approver_name?: string | null;
  approved_at?: string | null;
}

interface AdjustmentLine {
  id: string;
  statement_id: string;
  employee_id?: string;
  kind: string;
  description: string;
  amount_inr: string;
  source_ref_type?: string | null;
  source_ref_id?: string | null;
  resolved: number | boolean;
}

interface PendingAttendanceCorrection {
  request_id: string;
  subject: string;
  status: string;
  employee_id: string;
  local_date: string;
}

interface PayRunDetailResponse {
  run: PayRun;
  statements: PayStatementRow[];
  adjustment_lines: AdjustmentLine[];
  pending_attendance_corrections: PendingAttendanceCorrection[];
  unresolved_count: number;
}

interface BonusProposal {
  request_id: string;
  cycle_id: string;
  review_id: string;
  employee_id: string;
  employee_name: string;
  rating: string;
  review_status: string;
  request_status: string;
  request_version: number;
  base_snapshot_inr: string;
  computed_inr: string | null;
  proposed_inr: string | null;
  override_reason: string;
  budget_inr: string;
  target_rate_bps: number;
}

interface BonusCycle {
  id: string;
  org_id: string;
  name: string;
  period_month: string;
  budget_inr: string;
  target_rate_bps: number;
}

interface SalaryRecord {
  id: string;
  employee_id: string;
  employee_code: string;
  full_name: string;
  employee_status: string;
  team_name: string;
  effective_from: string;
  monthly_base_inr: string;
}

interface EmployeeOption {
  id: string;
  full_name: string;
  employee_code: string;
  team_name: string;
}

interface StatementDetailResponse {
  statement: PayStatementRow;
  adjustment_lines: AdjustmentLine[];
}

const payrollViews = [
  { value: "runs", label: "Pay runs" },
  { value: "statements", label: "My statements" },
] as const;

type PayrollView = (typeof payrollViews)[number]["value"];

function formatErr(err: unknown): string {
  if (err instanceof ApiError) return err.detail || err.message;
  if (err instanceof Error) return err.message;
  return "Request failed.";
}

function StatementDetailBody({
  data,
  isPending,
  isError,
  error,
  onRetry,
}: {
  data: StatementDetailResponse | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  onRetry: () => void;
}) {
  if (isPending) return <LoadingState label="Loading salary statement…" />;
  if (isError) return <ErrorState title={formatErr(error)} onRetry={onRetry} />;
  if (!data) return <EmptyState title="Statement unavailable" />;

  return <StatementDocument data={data} showPrintAction />;
}

function StatementDocument({ data, showPrintAction = false }: {
  data: StatementDetailResponse;
  showPrintAction?: boolean;
}) {
  const { statement, adjustment_lines } = data;
  const approvedDate = statement.approved_at ? statement.approved_at.slice(0, 10) : "";

  return (
    <div className="grid gap-4 text-sm">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-3">
        <div className="flex items-center gap-2.5 min-w-0">
          <Avatar name={statement.employee_name} size="md" />
          <div className="min-w-0">
            <p className="font-semibold text-ink truncate">{statement.employee_name}</p>
            <p className="text-xs text-muted">
              {statement.employee_code}
              {statement.title ? ` · ${statement.title}` : ""}
            </p>
          </div>
        </div>
        {showPrintAction && (
          <Button type="button" size="sm" variant="outline" onClick={() => window.print()}>
            <Printer size={15} aria-hidden />
            Print statement
          </Button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={statusTone(statement.run_status || (statement.approver_name ? "finalized" : "draft"))}>
          {statement.approver_name ? "Finalized" : humanize(statement.run_status || "draft")}
        </Badge>
        <span className="text-xs text-muted">Period {statement.period_month}</span>
      </div>

      <dl className="payroll-statement-grid">
        <div className="payroll-stat-cell">
          <dt>Base salary</dt>
          <dd>₹{statement.base_inr}</dd>
        </div>
        <div className="payroll-stat-cell">
          <dt>Additions</dt>
          <dd>₹{statement.additions_inr}</dd>
        </div>
        <div className="payroll-stat-cell">
          <dt>Deductions</dt>
          <dd>₹{statement.deductions_inr}</dd>
        </div>
        <div className="payroll-stat-cell">
          <dt>Bonus</dt>
          <dd>₹{statement.bonus_inr}</dd>
        </div>
        <div className="payroll-stat-cell payroll-stat-cell--net">
          <dt>Net pay</dt>
          <dd>
            ₹{statement.net_inr}
            {statement.prev_net_inr && (
              <span className="ml-2 text-xs font-medium text-muted">
                (Prev: ₹{statement.prev_net_inr})
              </span>
            )}
          </dd>
        </div>
      </dl>

      {statement.change_reason && (
        <div className="rounded-lg bg-slate-50 px-3 py-2.5 text-xs">
          <span className="font-semibold text-ink">Summary note: </span>
          <span className="text-muted">{statement.change_reason}</span>
        </div>
      )}

      {adjustment_lines.length > 0 && (
        <section className="grid gap-2 border-t border-line pt-3">
          <h3 className="text-xs font-bold uppercase tracking-wider text-muted">Adjustments</h3>
          <ul className="grid gap-1.5 text-xs">
            {adjustment_lines.map((line) => (
              <li
                key={line.id}
                className="flex items-start justify-between gap-2 rounded-lg border border-line bg-surface px-3 py-2"
              >
                <div className="min-w-0">
                  <span className="font-semibold text-ink">{humanize(line.kind)}</span>
                  <p className="text-muted break-words">{line.description}</p>
                </div>
                <span className="payroll-money font-semibold text-ink">₹{line.amount_inr}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="border-t border-line pt-3 text-xs text-muted">
        {statement.approver_name
          ? `Approved by ${statement.approver_name}${approvedDate ? ` on ${approvedDate}` : ""}`
          : "Draft statement (pending independent review and finalization)"}
      </p>
    </div>
  );
}

export default function PayrollPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { selected: selectedStatementId, select: selectStatement } = useRecordSelection("statement");
  const isFinance = hasRole("finance");
  const accountId = user?.account_id ?? "";

  const paramView = searchParams.get("view");
  const paramMonth = searchParams.get("month") || "";
  const activeView: PayrollView = !isFinance || paramView === "statements" ? "statements" : "runs";

  const formIds = {
    prepareMonth: useId(),
    stmtSearch: useId(),
    adjEmp: useId(),
    adjKind: useId(),
    adjAmount: useId(),
    adjDesc: useId(),
    salEmp: useId(),
    salEffFrom: useId(),
    salBaseInr: useId(),
  };

  const [prepareMonth, setPrepareMonth] = useState(paramMonth || "2027-01");
  const [stmtSearch, setStmtSearch] = useState("");
  const [changedOnly, setChangedOnly] = useState(false);

  const [overrideDrafts, setOverrideDrafts] = useState<Record<string, { inr: string; reason: string }>>({});
  const [adjStatementId, setAdjStatementId] = useState("");
  const [adjKind, setAdjKind] = useState("addition");
  const [adjDesc, setAdjDesc] = useState("");
  const [adjAmount, setAdjAmount] = useState("1000.00");
  const [cycleDrafts, setCycleDrafts] = useState<Record<string, { budget: string; bps: string }>>({});
  const [salEmpId, setSalEmpId] = useState("");
  const [salEffFrom, setSalEffFrom] = useState("2027-01-01");
  const [salBaseInr, setSalBaseInr] = useState("150000.00");
  const [notice, setNotice] = useState("");
  const [actionError, setActionError] = useState("");

  // Clear local transient state if account changes without full unmount
  useEffect(() => {
    setOverrideDrafts({});
    setCycleDrafts({});
    setAdjStatementId("");
    setAdjDesc("");
    setSalEmpId("");
    setStmtSearch("");
    setChangedOnly(false);
    setNotice("");
    setActionError("");
  }, [accountId]);

  const runsQuery = useQuery({
    queryKey: ["pay-runs", accountId],
    queryFn: () => apiFetch<{ items: PayRun[] }>("/api/v1/payroll/runs"),
    enabled: Boolean(accountId) && isFinance && activeView === "runs",
  });

  const runsList = runsQuery.data?.items ?? [];
  const matchedParamRun = paramMonth ? runsList.find((r) => r.period_month === paramMonth) : undefined;
  const preferredRun = runsList.find((r) => r.status !== "finalized") || runsList[0];
  const selectedRunSummary = paramMonth ? matchedParamRun : preferredRun;
  const selectedRunId = selectedRunSummary?.id ?? "";

  const runDetailQuery = useQuery({
    queryKey: ["pay-run-detail", accountId, selectedRunId],
    queryFn: () => apiFetch<PayRunDetailResponse>(`/api/v1/payroll/runs/${selectedRunId}`),
    enabled: Boolean(accountId) && isFinance && activeView === "runs" && Boolean(selectedRunId),
  });

  const bonusProposalsQuery = useQuery({
    queryKey: ["bonus-proposals", accountId],
    queryFn: () => apiFetch<{ items: BonusProposal[] }>("/api/v1/bonuses/proposals"),
    enabled: Boolean(accountId) && isFinance && activeView === "runs",
  });

  const bonusCyclesQuery = useQuery({
    queryKey: ["bonus-cycles", accountId],
    queryFn: () => apiFetch<{ items: BonusCycle[] }>("/api/v1/bonuses/cycles"),
    enabled: Boolean(accountId) && isFinance && activeView === "runs",
  });

  const salariesQuery = useQuery({
    queryKey: ["salaries", accountId],
    queryFn: () => apiFetch<{ items: SalaryRecord[] }>("/api/v1/payroll/salaries"),
    enabled: Boolean(accountId) && isFinance && activeView === "runs",
  });

  const empsQuery = useQuery({
    queryKey: ["employees-list", accountId],
    queryFn: () => apiFetch<{ items: EmployeeOption[] }>("/api/v1/people/employees?page_size=100"),
    enabled: Boolean(accountId) && isFinance && activeView === "runs",
  });

  const myStatementsQuery = useQuery({
    queryKey: ["my-statements", accountId],
    queryFn: () => apiFetch<{ items: PayStatementRow[] }>("/api/v1/payroll/my-statements"),
    enabled: Boolean(accountId) && activeView === "statements",
  });

  const statementDetailQuery = useQuery({
    queryKey: ["statement-detail", accountId, selectedStatementId],
    queryFn: () => apiFetch<StatementDetailResponse>(`/api/v1/payroll/statements/${selectedStatementId}`),
    enabled: Boolean(accountId) && Boolean(selectedStatementId),
  });

  function switchView(nextView: PayrollView) {
    if (nextView === activeView) return;
    setNotice("");
    setActionError("");
    const next = new URLSearchParams(searchParams);
    next.delete("statement");
    if (nextView === "statements") {
      next.set("view", "statements");
      next.delete("month");
    } else {
      next.delete("view");
    }
    setSearchParams(next, { preventScrollReset: true });
  }

  function selectRunMonth(periodMonth: string, replace = false) {
    setNotice("");
    setActionError("");
    const next = new URLSearchParams(searchParams);
    next.set("month", periodMonth);
    next.delete("view");
    next.delete("statement");
    setSearchParams(next, { replace, preventScrollReset: true });
  }

  const prepareRun = useMutation({
    mutationFn: (monthToPrepare: string) =>
      apiFetch<{ id: string; period_month: string; status: string }>("/api/v1/payroll/runs", {
        method: "POST",
        body: JSON.stringify({ period_month: monthToPrepare }),
      }),
    onSuccess: async (res) => {
      setActionError("");
      setNotice(`Pay run ${res.period_month} ready (${res.status}).`);
      selectRunMonth(res.period_month);
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["pay-runs", accountId] }),
        qc.invalidateQueries({ queryKey: ["pay-run-detail", accountId, res.id] }),
      ]);
    },
    onError: (e) => {
      setNotice("");
      setActionError(formatErr(e));
    },
  });

  const resolveAdj = useMutation({
    mutationFn: ({ adjId }: { adjId: string; runId: string }) =>
      apiFetch(`/api/v1/payroll/adjustments/${adjId}/resolve`, { method: "POST" }),
    onSuccess: async (_, vars) => {
      setActionError("");
      setNotice("Adjustment marked resolved.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["pay-run-detail", accountId, vars.runId] }),
        ...(selectedStatementId
          ? [qc.invalidateQueries({ queryKey: ["statement-detail", accountId, selectedStatementId] })]
          : []),
      ]);
    },
    onError: (e) => {
      setNotice("");
      setActionError(formatErr(e));
    },
  });

  const addAdjustment = useMutation({
    mutationFn: (vars: { runId: string; statementId: string; kind: string; description: string; amount: string }) =>
      apiFetch(`/api/v1/payroll/statements/${vars.statementId}/adjustments`, {
        method: "POST",
        body: JSON.stringify({
          kind: vars.kind,
          description: vars.description.trim(),
          amount_inr:
            vars.kind === "deduction" && !vars.amount.trim().startsWith("-")
              ? `-${vars.amount.trim()}`
              : vars.amount.trim(),
          resolved: true,
        }),
      }),
    onSuccess: async (_, vars) => {
      setAdjDesc("");
      setActionError("");
      setNotice("Pay statement adjustment recorded.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["pay-run-detail", accountId, vars.runId] }),
        qc.invalidateQueries({ queryKey: ["statement-detail", accountId, vars.statementId] }),
      ]);
    },
    onError: (e) => {
      setNotice("");
      setActionError(formatErr(e));
    },
  });

  const finalizeRun = useMutation({
    mutationFn: (runId: string) => apiFetch(`/api/v1/payroll/runs/${runId}/finalize`, { method: "POST" }),
    onSuccess: async (_, runId) => {
      setActionError("");
      setNotice("Pay run finalized.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["pay-runs", accountId] }),
        qc.invalidateQueries({ queryKey: ["pay-run-detail", accountId, runId] }),
        qc.invalidateQueries({ queryKey: ["my-statements", accountId] }),
        ...(selectedStatementId
          ? [qc.invalidateQueries({ queryKey: ["statement-detail", accountId, selectedStatementId] })]
          : []),
      ]);
    },
    onError: (e) => {
      setNotice("");
      setActionError(formatErr(e));
    },
  });

  const overrideBonus = useMutation({
    mutationFn: (arg: { reqId: string; proposed_inr: string; override_reason: string }) =>
      apiFetch(`/api/v1/bonuses/proposals/${arg.reqId}`, {
        method: "PATCH",
        body: JSON.stringify({
          proposed_inr: arg.proposed_inr.trim(),
          override_reason: arg.override_reason.trim(),
        }),
      }),
    onSuccess: async () => {
      setActionError("");
      setNotice("Bonus proposal updated.");
      await qc.invalidateQueries({ queryKey: ["bonus-proposals", accountId] });
    },
    onError: (e) => {
      setNotice("");
      setActionError(formatErr(e));
    },
  });

  const approveBonus = useMutation({
    mutationFn: (arg: { id: string; version: number; cycleId: string }) =>
      apiFetch(`/api/v1/requests/${arg.id}/decide`, {
        method: "POST",
        body: JSON.stringify({
          action: "approve",
          comment: "Approved in payroll cycle",
          expected_version: arg.version,
        }),
      }),
    onSuccess: async (_, arg) => {
      setActionError("");
      setNotice("Bonus approved and applied to draft pay run.");
      const cycleMonth = bonusCyclesQuery.data?.items.find((c) => c.id === arg.cycleId)?.period_month;
      const matchingRun = cycleMonth
        ? runsList.find((r) => r.period_month === cycleMonth && r.status !== "finalized")
        : undefined;
      const runIdsToInvalidate = Array.from(
        new Set([matchingRun?.id, selectedRunId].filter((id): id is string => Boolean(id)))
      );
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["bonus-proposals", accountId] }),
        qc.invalidateQueries({ queryKey: ["requests-inbox", accountId] }),
        qc.invalidateQueries({ queryKey: ["pay-runs", accountId] }),
        ...runIdsToInvalidate.map((runId) =>
          qc.invalidateQueries({ queryKey: ["pay-run-detail", accountId, runId] })
        ),
        ...(selectedStatementId
          ? [qc.invalidateQueries({ queryKey: ["statement-detail", accountId, selectedStatementId] })]
          : []),
      ]);
    },
    onError: (e) => {
      setNotice("");
      setActionError(formatErr(e));
    },
  });

  const updateCycle = useMutation({
    mutationFn: (arg: { id: string; budget_inr: string; target_rate_bps: number }) =>
      apiFetch(`/api/v1/bonuses/cycles/${arg.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          budget_inr: arg.budget_inr.trim(),
          target_rate_bps: arg.target_rate_bps,
        }),
      }),
    onSuccess: async () => {
      setActionError("");
      setNotice("Bonus cycle settings updated.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["bonus-cycles", accountId] }),
        qc.invalidateQueries({ queryKey: ["bonus-proposals", accountId] }),
      ]);
    },
    onError: (e) => {
      setNotice("");
      setActionError(formatErr(e));
    },
  });

  const saveSalary = useMutation({
    mutationFn: (vars: { employee_id: string; effective_from: string; monthly_base_inr: string }) =>
      apiFetch("/api/v1/payroll/salaries", {
        method: "POST",
        body: JSON.stringify(vars),
      }),
    onSuccess: async () => {
      setActionError("");
      setNotice("Salary record saved.");
      await qc.invalidateQueries({ queryKey: ["salaries", accountId] });
    },
    onError: (e) => {
      setNotice("");
      setActionError(formatErr(e));
    },
  });

  const runDetail = runDetailQuery.data;
  const activeRun = runDetail?.run;
  const statements = runDetail?.statements ?? [];
  const effectiveAdjStatementId = statements.some((s) => s.id === adjStatementId)
    ? adjStatementId
    : (statements[0]?.id ?? "");

  const employees = empsQuery.data?.items ?? [];
  const effectiveSalEmpId = employees.some((e) => e.id === salEmpId)
    ? salEmpId
    : (employees[0]?.id ?? "");

  const isPreparer = Boolean(activeRun && activeRun.prepared_by_account_id === user?.account_id);
  const preparerLabel = selectedRunSummary?.prepared_by_name || (isPreparer ? user?.full_name : "Finance preparer");
  const finalizerLabel = selectedRunSummary?.finalized_by_name || "Independent reviewer";

  const filteredStatements = useMemo(() => {
    const needle = stmtSearch.trim().toLowerCase();
    return statements.filter((s) => {
      if (changedOnly && (!s.prev_net_inr || s.prev_net_inr === s.net_inr)) return false;
      if (!needle) return true;
      return [s.employee_name, s.employee_code, s.team_name, s.change_reason].some((v) =>
        v?.toLowerCase().includes(needle)
      );
    });
  }, [statements, stmtSearch, changedOnly]);

  const proposals = bonusProposalsQuery.data?.items ?? [];
  const pendingProposalCount = proposals.filter((p) => p.request_status === "pending").length;
  const bonusCycles = bonusCyclesQuery.data?.items ?? [];
  const salaryRecords = salariesQuery.data?.items ?? [];
  const myStatementsList = myStatementsQuery.data?.items ?? [];

  // Scope guard: ensure statement detail panel only reveals records valid for the active view/account
  const statementBelongsToActiveRun =
    activeView === "runs" &&
    Boolean(selectedStatementId) &&
    (statements.some((s) => s.id === selectedStatementId) ||
      statementDetailQuery.data?.statement.pay_run_id === selectedRunId);
  const statementBelongsToSelf =
    activeView === "statements" &&
    Boolean(selectedStatementId) &&
    myStatementsList.some((s) => s.id === selectedStatementId);

  const canRenderStatementData =
    activeView === "runs"
      ? Boolean(isFinance && statementBelongsToActiveRun)
      : Boolean(statementBelongsToSelf);

  const visibleStatementData = canRenderStatementData ? statementDetailQuery.data : undefined;

  return (
    <div className="page-flow">
      {visibleStatementData && createPortal(
        <article className="payroll-printout">
          <h1>Salary Statement — {visibleStatementData.statement.period_month}</h1>
          <StatementDocument data={visibleStatementData} />
        </article>,
        document.body,
      )}
      <div className="grid gap-4 print:hidden">
        <PageHeader
          title={activeView === "statements" ? "My salary statements" : "Payroll"}
          description={
            activeView === "statements"
              ? "Review and print your finalized monthly salary statements."
              : "Prepare monthly pay runs, resolve blockers, complete independent signoff, and manage compensation."
          }
          actions={
            isFinance && activeView === "runs" ? (
              <Sheet
                title="Prepare pay run"
                description="Generate draft salary statements from active employee salary records at period open."
                trigger={
                  <Button type="button" onClick={() => prepareRun.reset()}>
                    <Plus size={17} aria-hidden />
                    Prepare pay run
                  </Button>
                }
              >
                {(close) => (
                  <form
                    className="stacked-form"
                    onSubmit={(event) => {
                      event.preventDefault();
                      if (!prepareMonth) return;
                      prepareRun.mutate(prepareMonth, { onSuccess: () => close() });
                    }}
                  >
                    <label htmlFor={formIds.prepareMonth}>
                      Pay period month
                      <Input
                        id={formIds.prepareMonth}
                        name="period_month"
                        type="month"
                        required
                        value={prepareMonth}
                        onChange={(e) => setPrepareMonth(e.target.value)}
                      />
                    </label>
                    {prepareRun.isError && <ErrorState title={formatErr(prepareRun.error)} />}
                    <Button
                      type="submit"
                      className="justify-self-start"
                      disabled={!prepareMonth || prepareRun.isPending}
                    >
                      {prepareRun.isPending ? "Preparing…" : "Prepare run"}
                    </Button>
                  </form>
                )}
              </Sheet>
            ) : undefined
          }
        />

        {isFinance && (
          <ViewTabs
            label="Payroll views"
            options={payrollViews}
            value={activeView}
            onChange={switchView}
          />
        )}

        {notice && (
          <p role="status" className="form-note">
            {notice}
          </p>
        )}
        {actionError && <ErrorState title={actionError} />}
      </div>

      {isFinance && activeView === "runs" && (
        <div className="grid gap-5">
          <Card className="toolbar print:hidden">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-xs font-bold uppercase tracking-wider text-muted mr-1">
                Pay periods
              </span>
              {runsQuery.isPending && <LoadingState label="Loading pay runs…" />}
              {runsQuery.isError && (
                <ErrorState title={formatErr(runsQuery.error)} onRetry={() => void runsQuery.refetch()} />
              )}
              {runsList.map((r) => (
                <Button
                  key={r.id}
                  type="button"
                  size="sm"
                  variant={selectedRunId === r.id ? "primary" : "outline"}
                  aria-pressed={selectedRunId === r.id}
                  onClick={() => selectRunMonth(r.period_month)}
                >
                  {r.period_month} ({r.status})
                </Button>
              ))}
              {runsQuery.isSuccess && runsList.length === 0 && (
                <span className="text-sm text-muted">No pay runs created yet.</span>
              )}
            </div>
          </Card>

          {runsQuery.isSuccess && paramMonth && !matchedParamRun && (
            <Card className="grid gap-3 print:hidden">
              <EmptyState
                title={`No pay run found for ${paramMonth}`}
                description="Prepare a draft pay run for this month or return to the latest available period."
              />
              <div className="flex flex-wrap gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={prepareRun.isPending}
                  onClick={() => prepareRun.mutate(paramMonth)}
                >
                  {prepareRun.isPending ? "Preparing…" : `Prepare ${paramMonth} run`}
                </Button>
                {preferredRun && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => selectRunMonth(preferredRun.period_month)}
                  >
                    Open {preferredRun.period_month}
                  </Button>
                )}
              </div>
            </Card>
          )}

          {selectedRunId && runDetailQuery.isPending && (
            <Card className="print:hidden">
              <LoadingState label="Loading pay run…" />
            </Card>
          )}

          {selectedRunId && runDetailQuery.isError && (
            <Card className="print:hidden">
              <ErrorState
                title={formatErr(runDetailQuery.error)}
                onRetry={() => void runDetailQuery.refetch()}
              />
            </Card>
          )}

          {runDetail && activeRun && (
            <div className={selectedStatementId ? "list-detail has-detail" : "list-detail"}>
              <div className="grid gap-4 min-w-0 print:hidden">
                <Card className="grid gap-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="grid gap-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="section-heading">Pay Run {activeRun.period_month}</h2>
                        <Badge tone={statusTone(activeRun.status)}>{humanize(activeRun.status)}</Badge>
                      </div>
                      <p className="text-xs text-muted">
                        Prepared by {preparerLabel} · Unresolved blockers: {runDetail.unresolved_count}
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a
                        href={`/api/v1/payroll/runs/${activeRun.id}/export.csv`}
                        className="ui-button ui-button--outline ui-button--sm"
                      >
                        <Download size={15} aria-hidden />
                        Export CSV
                      </a>
                      {activeRun.status !== "finalized" && (
                        <Button
                          type="button"
                          size="sm"
                          disabled={isPreparer || runDetail.unresolved_count > 0 || finalizeRun.isPending}
                          onClick={() => finalizeRun.mutate(activeRun.id)}
                          title={
                            isPreparer
                              ? "A different finance reviewer must finalize"
                              : runDetail.unresolved_count > 0
                                ? "Resolve all blockers before finalizing"
                                : ""
                          }
                        >
                          {isPreparer
                            ? "Reviewer required to finalize"
                            : finalizeRun.isPending
                              ? "Finalizing…"
                              : "Finalize pay run"}
                        </Button>
                      )}
                    </div>
                  </div>

                  {/* 3-stage workflow indicator */}
                  <ol aria-label="Pay run workflow" className="payroll-workflow-steps">
                    <li
                      className={
                        runDetail.unresolved_count === 0
                          ? "payroll-step payroll-step--done"
                          : "payroll-step payroll-step--current"
                      }
                    >
                      <div className="payroll-step-head">
                        <span>1. Preparation &amp; Blockers</span>
                        <Badge tone={runDetail.unresolved_count === 0 ? "green" : "amber"}>
                          {runDetail.unresolved_count === 0
                            ? "Clear"
                            : `${runDetail.unresolved_count} open`}
                        </Badge>
                      </div>
                      <p>
                        {runDetail.unresolved_count === 0
                          ? `Prepared by ${preparerLabel}; all attendance and adjustment checks cleared.`
                          : `${runDetail.unresolved_count} unresolved item(s) must be cleared before signoff.`}
                      </p>
                    </li>

                    <li
                      className={
                        activeRun.status === "finalized"
                          ? "payroll-step payroll-step--done"
                          : runDetail.unresolved_count === 0 && !isPreparer
                            ? "payroll-step payroll-step--ready"
                            : "payroll-step payroll-step--current"
                      }
                    >
                      <div className="payroll-step-head">
                        <span>2. Independent Review</span>
                        <Badge
                          tone={
                            activeRun.status === "finalized"
                              ? "green"
                              : isPreparer || runDetail.unresolved_count > 0
                                ? "amber"
                                : "indigo"
                          }
                        >
                          {activeRun.status === "finalized"
                            ? "Signed off"
                            : isPreparer
                              ? "Needs 2nd reviewer"
                              : runDetail.unresolved_count > 0
                                ? "Waiting"
                                : "Ready"}
                        </Badge>
                      </div>
                      <p>
                        {activeRun.status === "finalized"
                          ? `Reviewed and approved by ${finalizerLabel}.`
                          : isPreparer
                            ? "Two-person signoff enforced: another finance reviewer must finalize."
                            : runDetail.unresolved_count > 0
                              ? "Clear all pending blockers to unlock finalization."
                              : "Blockers cleared; ready for independent signoff."}
                      </p>
                    </li>

                    <li
                      className={
                        activeRun.status === "finalized"
                          ? "payroll-step payroll-step--done"
                          : "payroll-step"
                      }
                    >
                      <div className="payroll-step-head">
                        <span>3. Finalization</span>
                        <Badge tone={activeRun.status === "finalized" ? "green" : "slate"}>
                          {activeRun.status === "finalized" ? "Finalized" : "Pending"}
                        </Badge>
                      </div>
                      <p>
                        {activeRun.status === "finalized"
                          ? `Statements locked & published${activeRun.finalized_at ? ` on ${activeRun.finalized_at.slice(0, 10)}` : ""}.`
                          : "Finalizing locks pay statements and publishes them to employees."}
                      </p>
                    </li>
                  </ol>

                  {runDetail.unresolved_count > 0 ? (
                    <section
                      aria-label="Unresolved finalization blockers"
                      className="grid gap-2.5 rounded-xl border border-amber-200 bg-amber-50 p-3.5 text-xs"
                    >
                      <div className="flex items-center gap-2 font-semibold text-amber-900">
                        <AlertTriangle size={15} aria-hidden />
                        <span>Unresolved items blocking finalization</span>
                      </div>

                      {(runDetail.pending_attendance_corrections || []).map((p) => (
                        <div
                          key={p.request_id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-surface px-3 py-2"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <CalendarClock size={14} className="shrink-0 text-amber-800" aria-hidden />
                            <span className="text-ink break-words">
                              Pending attendance correction ({p.local_date}): {p.subject}
                            </span>
                          </div>
                          <Link to={`/requests?id=${p.request_id}`} className="text-link">
                            Open in Requests →
                          </Link>
                        </div>
                      ))}

                      {(runDetail.adjustment_lines || [])
                        .filter((l) => !l.resolved)
                        .map((l) => (
                          <div
                            key={l.id}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200/80 bg-surface px-3 py-2"
                          >
                            <span className="text-ink break-words">
                              {l.description} (<span className="payroll-money">₹{l.amount_inr}</span>)
                            </span>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={resolveAdj.isPending}
                              onClick={() => resolveAdj.mutate({ adjId: l.id, runId: activeRun.id })}
                            >
                              Mark resolved
                            </Button>
                          </div>
                        ))}
                    </section>
                  ) : (
                    activeRun.status !== "finalized" && (
                      <div className="flex items-center gap-2 rounded-lg bg-mint px-3 py-2 text-xs font-medium text-forest">
                        <CheckCircle2 size={15} aria-hidden />
                        <span>
                          {isPreparer
                            ? "All blockers are resolved. Ask a second finance reviewer to finalize this run."
                            : "All blockers are resolved. You can finalize this pay run."}
                        </span>
                      </div>
                    )
                  )}
                </Card>

                <Card className="list-card">
                  <div className="queue-head">
                    <h3 id="payrun-statements-heading" className="section-heading" tabIndex={-1}>
                      Employee statements <span className="count">{filteredStatements.length}</span>
                    </h3>
                    <div className="filter-row">
                      <label htmlFor={formIds.stmtSearch} className="search-field">
                        <Search size={16} aria-hidden />
                        <Input
                          id={formIds.stmtSearch}
                          type="search"
                          className="ui-input"
                          placeholder="Filter employee or change reason"
                          value={stmtSearch}
                          onChange={(e) => setStmtSearch(e.target.value)}
                        />
                      </label>
                      <label className="check-label">
                        <input
                          type="checkbox"
                          checked={changedOnly}
                          onChange={(e) => setChangedOnly(e.target.checked)}
                        />
                        Changed vs prior month
                      </label>
                    </div>
                  </div>

                  {filteredStatements.length === 0 ? (
                    <EmptyState
                      title="No matching employee statements"
                      description="Try clearing your search or filter."
                    />
                  ) : (
                    <div
                      tabIndex={0}
                      role="region"
                      aria-labelledby="payrun-statements-heading"
                      className="payroll-table-wrap"
                    >
                      <table className="payroll-table">
                        <thead>
                          <tr>
                            <th scope="col">Employee</th>
                            <th scope="col">Base (INR)</th>
                            <th scope="col">Deductions</th>
                            <th scope="col">Bonus</th>
                            <th scope="col">Net (INR)</th>
                            <th scope="col">Prev Net</th>
                            <th scope="col">Change Explanation</th>
                          </tr>
                        </thead>
                        <tbody>
                          {filteredStatements.map((s) => (
                            <tr key={s.id} data-selected={selectedStatementId === s.id}>
                              <th scope="row">
                                <button
                                  type="button"
                                  id={"statement-" + s.id}
                                  aria-expanded={selectedStatementId === s.id}
                                  onClick={() => selectStatement(s.id)}
                                  className="text-link text-left"
                                >
                                  {s.employee_name}
                                  <ArrowUpRight size={14} aria-hidden />
                                </button>
                                <div className="text-xs font-normal text-muted">
                                  {s.employee_code}
                                  {s.team_name ? ` · ${s.team_name}` : ""}
                                </div>
                              </th>
                              <td className="payroll-money">₹{s.base_inr}</td>
                              <td className="payroll-money">₹{s.deductions_inr}</td>
                              <td className="payroll-money">₹{s.bonus_inr}</td>
                              <td className="payroll-money font-semibold text-ink">₹{s.net_inr}</td>
                              <td className="payroll-money text-muted">
                                {s.prev_net_inr ? `₹${s.prev_net_inr}` : "—"}
                              </td>
                              <td className="text-xs text-muted">{s.change_reason}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </Card>

                {activeRun.status !== "finalized" && statements.length > 0 && (
                  <details className="ui-card payroll-disclosure">
                    <summary className="payroll-disclosure-summary">
                      <div className="grid gap-0.5">
                        <h3 className="section-heading">
                          Statement Adjustments{" "}
                          <span className="count">{runDetail.adjustment_lines.length}</span>
                        </h3>
                        <p className="text-xs text-muted">
                          Add one-off additions, deductions, bonuses, or prior-period corrections to this draft run.
                        </p>
                      </div>
                      <ChevronDown size={18} className="payroll-disclosure-chevron" aria-hidden />
                    </summary>
                    <div className="payroll-disclosure-body">
                      <form
                        className="grid gap-3"
                        onSubmit={(e) => {
                          e.preventDefault();
                          if (!effectiveAdjStatementId || !adjDesc.trim() || !adjAmount.trim()) return;
                          addAdjustment.mutate({
                            runId: activeRun.id,
                            statementId: effectiveAdjStatementId,
                            kind: adjKind,
                            description: adjDesc,
                            amount: adjAmount,
                          });
                        }}
                      >
                        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                          <label htmlFor={formIds.adjEmp} className="grid gap-1 text-xs font-semibold">
                            Employee
                            <Select
                              id={formIds.adjEmp}
                              value={effectiveAdjStatementId}
                              onChange={(e) => setAdjStatementId(e.target.value)}
                            >
                              {statements.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.employee_name}
                                </option>
                              ))}
                            </Select>
                          </label>
                          <label htmlFor={formIds.adjKind} className="grid gap-1 text-xs font-semibold">
                            Adjustment type
                            <Select
                              id={formIds.adjKind}
                              value={adjKind}
                              onChange={(e) => setAdjKind(e.target.value)}
                            >
                              <option value="addition">Addition</option>
                              <option value="deduction">Deduction</option>
                              <option value="bonus">Bonus</option>
                              <option value="prior_correction">Prior correction</option>
                            </Select>
                          </label>
                          <label htmlFor={formIds.adjAmount} className="grid gap-1 text-xs font-semibold">
                            Amount (INR)
                            <Input
                              id={formIds.adjAmount}
                              inputMode="decimal"
                              required
                              placeholder="1000.00"
                              value={adjAmount}
                              onChange={(e) => setAdjAmount(e.target.value)}
                            />
                          </label>
                          <label htmlFor={formIds.adjDesc} className="grid gap-1 text-xs font-semibold">
                            Reason / description
                            <Input
                              id={formIds.adjDesc}
                              required
                              placeholder="Reason for adjustment"
                              value={adjDesc}
                              onChange={(e) => setAdjDesc(e.target.value)}
                            />
                          </label>
                        </div>
                        <div className="flex justify-end">
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={
                              !effectiveAdjStatementId ||
                              !adjDesc.trim() ||
                              !adjAmount.trim() ||
                              addAdjustment.isPending
                            }
                          >
                            {addAdjustment.isPending ? "Recording…" : "Add adjustment"}
                          </Button>
                        </div>
                      </form>

                      {runDetail.adjustment_lines.length > 0 && (
                        <ul className="grid gap-1.5 border-t border-line pt-3 text-xs">
                          {runDetail.adjustment_lines.map((line) => (
                            <li
                              key={line.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2"
                            >
                              <div className="flex items-center gap-2 min-w-0">
                                <Badge tone={line.resolved ? "green" : "amber"}>
                                  {line.resolved ? "Resolved" : "Open"}
                                </Badge>
                                <span className="font-semibold text-ink">{humanize(line.kind)}</span>
                                <span className="text-muted break-words">{line.description}</span>
                              </div>
                              <span className="payroll-money font-semibold">₹{line.amount_inr}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </div>
                  </details>
                )}
              </div>

              {selectedStatementId && (
                <DetailPanel
                  key={selectedStatementId}
                  title={
                    visibleStatementData
                      ? `Salary Statement — ${visibleStatementData.statement.period_month}`
                      : "Salary Statement"
                  }
                  onClose={() => selectStatement("")}
                  returnFocusId={"statement-" + selectedStatementId}
                  fallbackFocusId="payrun-statements-heading"
                >
                  <StatementDetailBody
                    data={visibleStatementData}
                    isPending={
                      statementDetailQuery.isPending ||
                      runsQuery.isPending ||
                      runDetailQuery.isPending
                    }
                    isError={
                      statementDetailQuery.isError ||
                      (!statementDetailQuery.isPending &&
                        !runsQuery.isPending &&
                        !runDetailQuery.isPending &&
                        !canRenderStatementData)
                    }
                    error={
                      statementDetailQuery.isError
                        ? statementDetailQuery.error
                        : new Error("Statement does not belong to the active pay run.")
                    }
                    onRetry={() => void statementDetailQuery.refetch()}
                  />
                </DetailPanel>
              )}
            </div>
          )}

          {/* Bonus Proposals */}
          <Card className="grid gap-3 print:hidden">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="section-heading">
                  Bonus Proposals <span className="count">{proposals.length}</span>
                </h2>
                {bonusCycles[0] && (
                  <span className="text-xs text-muted">Cycle {bonusCycles[0].period_month}</span>
                )}
              </div>
              {pendingProposalCount > 0 && (
                <Badge tone="amber">{pendingProposalCount} awaiting approval</Badge>
              )}
            </div>

            {bonusProposalsQuery.isPending && <LoadingState label="Loading bonus proposals…" />}
            {bonusProposalsQuery.isError && (
              <ErrorState
                title={formatErr(bonusProposalsQuery.error)}
                onRetry={() => void bonusProposalsQuery.refetch()}
              />
            )}
            {bonusProposalsQuery.isSuccess && proposals.length === 0 && (
              <EmptyState
                title="No bonus proposals yet"
                description="Published performance reviews will appear here for finance review."
              />
            )}

            <ul className="record-list border-t border-line">
              {proposals.map((bp) => {
                const draft = overrideDrafts[bp.request_id] ?? {
                  inr: String(bp.proposed_inr ?? ""),
                  reason: bp.override_reason || "",
                };
                const inrInputId = `override-inr-${bp.request_id}`;
                const reasonInputId = `override-reason-${bp.request_id}`;

                return (
                  <li key={bp.request_id} className="py-3 grid gap-2.5">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div className="grid gap-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <strong className="text-sm text-ink">{bp.employee_name}</strong>
                          <Badge tone={statusTone(bp.request_status)}>{humanize(bp.request_status)}</Badge>
                          <Badge tone="slate">Rating: {humanize(bp.rating)}</Badge>
                        </div>
                        <p className="text-xs text-muted">
                          Policy: <span className="payroll-money">₹{bp.computed_inr}</span> · Proposed:{" "}
                          <span className="payroll-money font-semibold text-ink">₹{bp.proposed_inr}</span> ·
                          Cycle budget: <span className="payroll-money">₹{bp.budget_inr}</span>
                          {bp.override_reason && ` · Override: ${bp.override_reason}`}
                        </p>
                      </div>

                      {bp.request_status === "pending" && (
                        <div className="flex flex-wrap items-center gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={approveBonus.isPending}
                            onClick={() =>
                              approveBonus.mutate({
                                id: bp.request_id,
                                version: bp.request_version,
                                cycleId: bp.cycle_id,
                              })
                            }
                          >
                            <ShieldCheck size={15} aria-hidden />
                            Approve
                          </Button>
                        </div>
                      )}
                    </div>

                    {bp.request_status === "pending" && (
                      <details className="payroll-override-toggle">
                        <summary>Override proposed amount</summary>
                        <form
                          className="mt-2.5 grid gap-2.5 sm:grid-cols-[9rem_1fr_auto] sm:items-end"
                          onSubmit={(e) => {
                            e.preventDefault();
                            if (!draft.inr.trim() || !draft.reason.trim()) return;
                            overrideBonus.mutate({
                              reqId: bp.request_id,
                              proposed_inr: draft.inr,
                              override_reason: draft.reason,
                            });
                          }}
                        >
                          <label htmlFor={inrInputId} className="grid gap-1 text-xs font-semibold">
                            New INR
                            <Input
                              id={inrInputId}
                              required
                              inputMode="decimal"
                              value={draft.inr}
                              onChange={(e) =>
                                setOverrideDrafts((prev) => ({
                                  ...prev,
                                  [bp.request_id]: { ...draft, inr: e.target.value },
                                }))
                              }
                            />
                          </label>
                          <label htmlFor={reasonInputId} className="grid gap-1 text-xs font-semibold">
                            Override reason
                            <Input
                              id={reasonInputId}
                              required
                              placeholder="Reason for overriding policy amount"
                              value={draft.reason}
                              onChange={(e) =>
                                setOverrideDrafts((prev) => ({
                                  ...prev,
                                  [bp.request_id]: { ...draft, reason: e.target.value },
                                }))
                              }
                            />
                          </label>
                          <Button
                            type="submit"
                            size="sm"
                            variant="outline"
                            disabled={!draft.inr.trim() || !draft.reason.trim() || overrideBonus.isPending}
                          >
                            Override
                          </Button>
                        </form>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
          </Card>

          {/* Progressive Disclosure Management Panels: Bonus Cycle Settings & Salary Records */}
          <div className="grid gap-4 lg:grid-cols-2 items-start print:hidden">
            <details className="ui-card payroll-disclosure">
              <summary className="payroll-disclosure-summary">
                <div className="grid gap-0.5">
                  <h2 className="section-heading">Bonus Cycle Settings</h2>
                  <p className="text-xs text-muted">
                    {bonusCycles.length > 0
                      ? `${bonusCycles[0].name} · ₹${bonusCycles[0].budget_inr} budget · ${bonusCycles[0].target_rate_bps} bps`
                      : "Configure cycle pool budget and target rate"}
                  </p>
                </div>
                <ChevronDown size={18} className="payroll-disclosure-chevron" aria-hidden />
              </summary>
              <div className="payroll-disclosure-body">
                {bonusCyclesQuery.isPending && <LoadingState label="Loading bonus cycles…" />}
                {bonusCyclesQuery.isError && (
                  <ErrorState
                    title={formatErr(bonusCyclesQuery.error)}
                    onRetry={() => void bonusCyclesQuery.refetch()}
                  />
                )}
                {bonusCycles.map((c) => {
                  const draft = cycleDrafts[c.id] ?? {
                    budget: String(c.budget_inr ?? ""),
                    bps: String(c.target_rate_bps ?? 500),
                  };
                  const budgetId = `cycle-budget-${c.id}`;
                  const bpsId = `cycle-bps-${c.id}`;

                  return (
                    <form
                      key={c.id}
                      className="grid gap-3 border-t border-line pt-3 first:border-t-0 first:pt-0"
                      onSubmit={(e) => {
                        e.preventDefault();
                        updateCycle.mutate({
                          id: c.id,
                          budget_inr: draft.budget,
                          target_rate_bps: Number(draft.bps),
                        });
                      }}
                    >
                      <div className="text-sm font-semibold text-ink">
                        {c.name} ({c.period_month})
                      </div>
                      <div className="grid gap-2.5 sm:grid-cols-2">
                        <label htmlFor={budgetId} className="grid gap-1 text-xs font-semibold">
                          Budget (INR)
                          <Input
                            id={budgetId}
                            required
                            inputMode="decimal"
                            value={draft.budget}
                            onChange={(e) =>
                              setCycleDrafts((prev) => ({
                                ...prev,
                                [c.id]: { ...draft, budget: e.target.value },
                              }))
                            }
                          />
                        </label>
                        <label htmlFor={bpsId} className="grid gap-1 text-xs font-semibold">
                          Target rate (bps)
                          <Input
                            id={bpsId}
                            required
                            type="number"
                            min={0}
                            value={draft.bps}
                            onChange={(e) =>
                              setCycleDrafts((prev) => ({
                                ...prev,
                                [c.id]: { ...draft, bps: e.target.value },
                              }))
                            }
                          />
                        </label>
                      </div>
                      <div className="flex justify-end">
                        <Button type="submit" size="sm" variant="outline" disabled={updateCycle.isPending}>
                          Save cycle
                        </Button>
                      </div>
                    </form>
                  );
                })}
              </div>
            </details>

            <details className="ui-card payroll-disclosure">
              <summary className="payroll-disclosure-summary">
                <div className="grid gap-0.5">
                  <h2 className="section-heading">Salary Records</h2>
                  <p className="text-xs text-muted">
                    {salaryRecords.length} base compensation record(s) on file
                  </p>
                </div>
                <ChevronDown size={18} className="payroll-disclosure-chevron" aria-hidden />
              </summary>
              <div className="payroll-disclosure-body">
                <form
                  className="grid gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!effectiveSalEmpId || !salEffFrom || !salBaseInr.trim()) return;
                    saveSalary.mutate({
                      employee_id: effectiveSalEmpId,
                      effective_from: salEffFrom,
                      monthly_base_inr: salBaseInr.trim(),
                    });
                  }}
                >
                  <div className="grid gap-2.5 sm:grid-cols-3">
                    <label htmlFor={formIds.salEmp} className="grid gap-1 text-xs font-semibold sm:col-span-3">
                      Employee
                      <Select
                        id={formIds.salEmp}
                        value={effectiveSalEmpId}
                        onChange={(e) => setSalEmpId(e.target.value)}
                      >
                        {employees.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.full_name} ({e.employee_code})
                          </option>
                        ))}
                      </Select>
                    </label>
                    <label htmlFor={formIds.salEffFrom} className="grid gap-1 text-xs font-semibold sm:col-span-1">
                      Effective from
                      <Input
                        id={formIds.salEffFrom}
                        type="date"
                        required
                        value={salEffFrom}
                        onChange={(e) => setSalEffFrom(e.target.value)}
                      />
                    </label>
                    <label htmlFor={formIds.salBaseInr} className="grid gap-1 text-xs font-semibold sm:col-span-2">
                      Monthly base (INR)
                      <Input
                        id={formIds.salBaseInr}
                        required
                        inputMode="decimal"
                        value={salBaseInr}
                        onChange={(e) => setSalBaseInr(e.target.value)}
                      />
                    </label>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      type="submit"
                      size="sm"
                      variant="outline"
                      disabled={!effectiveSalEmpId || saveSalary.isPending}
                    >
                      Save salary
                    </Button>
                  </div>
                </form>

                {salariesQuery.isPending && <LoadingState label="Loading salary records…" />}
                {salariesQuery.isError && (
                  <ErrorState
                    title={formatErr(salariesQuery.error)}
                    onRetry={() => void salariesQuery.refetch()}
                  />
                )}
                {salaryRecords.length > 0 && (
                  <div className="max-h-56 overflow-y-auto divide-y divide-line border-t border-line pt-2 text-xs">
                    {salaryRecords.map((sr) => (
                      <div key={sr.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium text-ink">
                          {sr.full_name} <span className="text-muted font-normal">({sr.team_name})</span>
                        </span>
                        <span className="payroll-money text-muted">
                          ₹{sr.monthly_base_inr} · eff. {sr.effective_from}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </details>
          </div>
        </div>
      )}

      {activeView === "statements" && (
        <div className={selectedStatementId ? "list-detail has-detail" : "list-detail"}>
          <Card className="queue-card print:hidden">
            <div className="queue-head">
              <h2 id="my-statements-heading" tabIndex={-1}>
                My Finalized Salary Statements{" "}
                {myStatementsQuery.data && <span className="count">{myStatementsList.length}</span>}
              </h2>
            </div>

            {myStatementsQuery.isPending && <LoadingState label="Loading your salary statements…" />}
            {myStatementsQuery.isError && (
              <ErrorState
                title={formatErr(myStatementsQuery.error)}
                onRetry={() => void myStatementsQuery.refetch()}
              />
            )}
            {myStatementsQuery.isSuccess && myStatementsList.length === 0 && (
              <EmptyState
                title="No finalized salary statements available yet"
                description="Once a monthly pay run completes independent review and finalization, your statement appears here."
              />
            )}

            {myStatementsList.length > 0 && (
              <ul className="record-list">
                {myStatementsList.map((st) => (
                  <li key={st.id} className="record-with-controls px-4 py-3 justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0 flex-1">
                      <span className="tile-icon">
                        <FileText size={17} aria-hidden />
                      </span>
                      <div className="record-copy">
                        <strong>
                          {st.period_month} — Net ₹{st.net_inr}
                        </strong>
                        <small>
                          Approved by {st.approver_name}
                          {st.approved_at ? ` on ${st.approved_at.slice(0, 10)}` : ""}
                        </small>
                      </div>
                    </div>
                    <Button
                      type="button"
                      id={"my-statement-" + st.id}
                      size="sm"
                      variant={selectedStatementId === st.id ? "primary" : "outline"}
                      aria-expanded={selectedStatementId === st.id}
                      onClick={() => selectStatement(st.id)}
                    >
                      Open statement
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {selectedStatementId && (
            <DetailPanel
              key={selectedStatementId}
              title={
                visibleStatementData
                  ? `Salary Statement — ${visibleStatementData.statement.period_month}`
                  : "Salary Statement"
              }
              onClose={() => selectStatement("")}
              returnFocusId={"my-statement-" + selectedStatementId}
              fallbackFocusId="my-statements-heading"
            >
              <StatementDetailBody
                data={visibleStatementData}
                isPending={statementDetailQuery.isPending || myStatementsQuery.isPending}
                isError={
                  statementDetailQuery.isError ||
                  (!statementDetailQuery.isPending &&
                    !myStatementsQuery.isPending &&
                    !statementBelongsToSelf)
                }
                error={
                  statementDetailQuery.isError
                    ? statementDetailQuery.error
                    : new Error("This salary statement is not available for the active account.")
                }
                onRetry={() => void statementDetailQuery.refetch()}
              />
            </DetailPanel>
          )}
        </div>
      )}
    </div>
  );
}
