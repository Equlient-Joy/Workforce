import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, Button, Card, Input, Select, statusTone } from "@/components/ui";

export default function PayrollPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const isFinance = hasRole("finance");
  const [selectedRunId, setSelectedRunId] = useState("");
  const [prepareMonth, setPrepareMonth] = useState("2027-01");
  const [selectedStatementId, setSelectedStatementId] = useState<string | null>(null);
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

  const { data: runs } = useQuery({
    queryKey: ["pay-runs", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/payroll/runs"),
    enabled: Boolean(user) && isFinance,
  });

  useEffect(() => {
    const items = runs?.items || [];
    if (!items.length) return;
    const paramMonth = searchParams.get("month");
    if (paramMonth) {
      const matched = items.find((r) => r.period_month === paramMonth);
      if (matched) {
        setSelectedRunId(matched.id);
        return;
      }
    }
    if (!selectedRunId || !items.some((r) => r.id === selectedRunId)) {
      const preferred = items.find((r) => r.status !== "finalized") || items[0];
      setSelectedRunId(preferred.id);
    }
  }, [runs, selectedRunId, searchParams]);

  const { data: runDetail } = useQuery({
    queryKey: ["pay-run-detail", user?.account_id, selectedRunId],
    queryFn: () => apiFetch<any>(`/api/v1/payroll/runs/${selectedRunId}`),
    enabled: Boolean(user) && isFinance && Boolean(selectedRunId),
  });

  useEffect(() => {
    const stmts = runDetail?.statements || [];
    if (stmts.length > 0 && (!adjStatementId || !stmts.some((s: any) => s.id === adjStatementId))) {
      setAdjStatementId(stmts[0].id);
    }
  }, [runDetail?.statements, adjStatementId]);

  const { data: bonusProposals } = useQuery({
    queryKey: ["bonus-proposals", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/bonuses/proposals"),
    enabled: Boolean(user) && isFinance,
  });

  const { data: bonusCycles } = useQuery({
    queryKey: ["bonus-cycles", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/bonuses/cycles"),
    enabled: Boolean(user) && isFinance,
  });

  const { data: salariesData } = useQuery({
    queryKey: ["salaries", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/payroll/salaries"),
    enabled: Boolean(user) && isFinance,
  });

  const { data: empsData } = useQuery({
    queryKey: ["employees-list", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/people/employees?page_size=100"),
    enabled: Boolean(user) && isFinance,
  });

  useEffect(() => {
    const items = empsData?.items || [];
    if (items.length > 0 && !salEmpId) {
      setSalEmpId(items[0].id);
    }
  }, [empsData, salEmpId]);

  const { data: myStatements } = useQuery({
    queryKey: ["my-statements", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/payroll/my-statements"),
    enabled: Boolean(user),
  });

  const { data: statementDetail } = useQuery({
    queryKey: ["statement-detail", user?.account_id, selectedStatementId],
    queryFn: () => apiFetch<any>(`/api/v1/payroll/statements/${selectedStatementId}`),
    enabled: Boolean(user) && Boolean(selectedStatementId),
  });

  const prepareRun = useMutation({
    mutationFn: () =>
      apiFetch<{ id: string; period_month: string; status: string }>("/api/v1/payroll/runs", {
        method: "POST",
        body: JSON.stringify({ period_month: prepareMonth }),
      }),
    onSuccess: (res) => {
      setNotice(`Pay run ${res.period_month} ready (${res.status}).`);
      setSelectedRunId(res.id);
      void qc.invalidateQueries({ queryKey: ["pay-runs"] });
      void qc.invalidateQueries({ queryKey: ["pay-run-detail", user?.account_id, res.id] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const resolveAdj = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/payroll/adjustments/${id}/resolve`, { method: "POST" }),
    onSuccess: () => {
      setNotice("Adjustment marked resolved.");
      void qc.invalidateQueries({ queryKey: ["pay-run-detail"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const addAdjustment = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/payroll/statements/${adjStatementId}/adjustments`, {
        method: "POST",
        body: JSON.stringify({
          kind: adjKind,
          description: adjDesc,
          amount_inr: adjKind === "deduction" && !adjAmount.trim().startsWith("-") ? `-${adjAmount.trim()}` : adjAmount.trim(),
          resolved: true,
        }),
      }),
    onSuccess: () => {
      setAdjDesc("");
      setNotice("Pay statement adjustment recorded.");
      void qc.invalidateQueries({ queryKey: ["pay-run-detail"] });
      void qc.invalidateQueries({ queryKey: ["statement-detail"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const finalizeRun = useMutation({
    mutationFn: () => apiFetch(`/api/v1/payroll/runs/${selectedRunId}/finalize`, { method: "POST" }),
    onSuccess: () => {
      setNotice("Pay run finalized.");
      void qc.invalidateQueries({ queryKey: ["pay-runs"] });
      void qc.invalidateQueries({ queryKey: ["pay-run-detail"] });
      void qc.invalidateQueries({ queryKey: ["my-statements"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const overrideBonus = useMutation({
    mutationFn: (arg: { reqId: string; proposed_inr: string; override_reason: string }) =>
      apiFetch(`/api/v1/bonuses/proposals/${arg.reqId}`, {
        method: "PATCH",
        body: JSON.stringify({ proposed_inr: arg.proposed_inr, override_reason: arg.override_reason }),
      }),
    onSuccess: () => {
      setNotice("Bonus proposal updated.");
      void qc.invalidateQueries({ queryKey: ["bonus-proposals"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const approveBonus = useMutation({
    mutationFn: (arg: { id: string; version: number }) =>
      apiFetch(`/api/v1/requests/${arg.id}/decide`, {
        method: "POST",
        body: JSON.stringify({ action: "approve", comment: "Approved in payroll cycle", expected_version: arg.version }),
      }),
    onSuccess: () => {
      setNotice("Bonus approved and applied to draft pay run.");
      void qc.invalidateQueries({ queryKey: ["bonus-proposals"] });
      void qc.invalidateQueries({ queryKey: ["pay-run-detail"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const updateCycle = useMutation({
    mutationFn: (arg: { id: string; budget_inr: string; target_rate_bps: number }) =>
      apiFetch(`/api/v1/bonuses/cycles/${arg.id}`, {
        method: "PATCH",
        body: JSON.stringify({ budget_inr: arg.budget_inr, target_rate_bps: arg.target_rate_bps }),
      }),
    onSuccess: () => {
      setNotice("Bonus cycle settings updated.");
      void qc.invalidateQueries({ queryKey: ["bonus-cycles"] });
      void qc.invalidateQueries({ queryKey: ["bonus-proposals"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const saveSalary = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/payroll/salaries", {
        method: "POST",
        body: JSON.stringify({
          employee_id: salEmpId,
          effective_from: salEffFrom,
          monthly_base_inr: salBaseInr,
        }),
      }),
    onSuccess: () => {
      setNotice("Salary record saved.");
      void qc.invalidateQueries({ queryKey: ["salaries"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const activeRun = runDetail?.run;
  const isPreparer = activeRun && activeRun.prepared_by_account_id === user?.account_id;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <h1 className="text-xl font-semibold text-slate-900">Salary & Month-End Payroll</h1>
        {notice && <Badge tone="indigo">{notice}</Badge>}
      </div>

      {isFinance && (
        <div className="space-y-5 print:hidden">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              {(runs?.items || []).map((r) => (
                <Button
                  key={r.id}
                  size="sm"
                  variant={selectedRunId === r.id ? "primary" : "outline"}
                  onClick={() => setSelectedRunId(r.id)}
                >
                  {r.period_month} ({r.status})
                </Button>
              ))}
            </div>
            <div className="flex items-center gap-2">
              <Input
                aria-label="Prepare pay run month"
                type="month"
                value={prepareMonth}
                onChange={(e) => setPrepareMonth(e.target.value)}
                className="w-36 text-xs"
              />
              <Button size="sm" variant="outline" onClick={() => prepareRun.mutate()} disabled={!prepareMonth || prepareRun.isPending}>
                Prepare run
              </Button>
            </div>
          </div>

          {runDetail && (
            <Card className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">Pay Run {activeRun.period_month}</h2>
                  <p className="text-xs text-slate-500">
                    Status: {activeRun.status} · Unresolved items: {runDetail.unresolved_count}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <a
                    href={`/api/v1/payroll/runs/${activeRun.id}/export.csv`}
                    className="inline-flex items-center rounded-md border border-slate-300 bg-white px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
                  >
                    Export CSV
                  </a>
                  {activeRun.status !== "finalized" && (
                    <Button
                      size="sm"
                      disabled={isPreparer || runDetail.unresolved_count > 0 || finalizeRun.isPending}
                      onClick={() => finalizeRun.mutate()}
                      title={isPreparer ? "A different finance reviewer must finalize" : ""}
                    >
                      {isPreparer ? "Reviewer required to finalize" : "Finalize pay run"}
                    </Button>
                  )}
                </div>
              </div>

              {runDetail.unresolved_count > 0 && (
                <div className="rounded-md border border-amber-200 bg-amber-50 p-3 text-xs space-y-2">
                  <div className="font-semibold text-amber-900">Unresolved items blocking finalization:</div>
                  {(runDetail.pending_attendance_corrections || []).map((p: any) => (
                    <div key={p.request_id} className="flex flex-wrap items-center justify-between gap-2">
                      <span>
                        Pending attendance correction ({p.local_date}): {p.subject}
                      </span>
                      <Link
                        to={`/requests?id=${p.request_id}`}
                        className="font-semibold text-indigo-700 hover:underline"
                      >
                        Open in Requests →
                      </Link>
                    </div>
                  ))}
                  {(runDetail.adjustment_lines || [])
                    .filter((l: any) => !l.resolved)
                    .map((l: any) => (
                      <div key={l.id} className="flex items-center justify-between">
                        <span>
                          {l.description} (₹{l.amount_inr})
                        </span>
                        <Button size="sm" variant="outline" onClick={() => resolveAdj.mutate(l.id)} disabled={resolveAdj.isPending}>
                          Mark resolved
                        </Button>
                      </div>
                    ))}
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                      <th className="py-2 pr-3">Employee</th>
                      <th className="py-2 pr-3">Base (INR)</th>
                      <th className="py-2 pr-3">Deductions</th>
                      <th className="py-2 pr-3">Bonus</th>
                      <th className="py-2 pr-3">Net (INR)</th>
                      <th className="py-2 pr-3">Prev Net</th>
                      <th className="py-2">Change Explanation</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(runDetail.statements || []).map((s: any) => (
                      <tr key={s.id} className="hover:bg-slate-50">
                        <td className="py-2 pr-3 font-medium text-slate-900">
                          <button
                            type="button"
                            onClick={() => setSelectedStatementId(s.id)}
                            className="text-left text-indigo-700 hover:underline cursor-pointer"
                          >
                            {s.employee_name}
                          </button>
                        </td>
                        <td className="py-2 pr-3 text-xs">₹{s.base_inr}</td>
                        <td className="py-2 pr-3 text-xs">₹{s.deductions_inr}</td>
                        <td className="py-2 pr-3 text-xs">₹{s.bonus_inr}</td>
                        <td className="py-2 pr-3 text-xs font-semibold">₹{s.net_inr}</td>
                        <td className="py-2 pr-3 text-xs text-slate-500">{s.prev_net_inr ? `₹${s.prev_net_inr}` : "—"}</td>
                        <td className="py-2 text-xs text-slate-600">{s.change_reason}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {activeRun.status !== "finalized" && (runDetail.statements || []).length > 0 && (
                <div className="border-t border-slate-200 pt-3 space-y-2">
                  <div className="text-xs font-semibold text-slate-700">Add Statement Adjustment</div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Select aria-label="Adjustment employee" value={adjStatementId} onChange={(e) => setAdjStatementId(e.target.value)} className="w-44 text-xs py-1">
                      {(runDetail.statements || []).map((s: any) => (
                        <option key={s.id} value={s.id}>
                          {s.employee_name}
                        </option>
                      ))}
                    </Select>
                    <Select aria-label="Adjustment kind" value={adjKind} onChange={(e) => setAdjKind(e.target.value)} className="w-32 text-xs py-1">
                      <option value="addition">addition</option>
                      <option value="deduction">deduction</option>
                      <option value="bonus">bonus</option>
                      <option value="prior_correction">prior_correction</option>
                    </Select>
                    <Input
                      aria-label="Adjustment amount INR"
                      placeholder="Amount INR"
                      value={adjAmount}
                      onChange={(e) => setAdjAmount(e.target.value)}
                      className="w-28 text-xs py-1"
                    />
                    <Input
                      aria-label="Adjustment description"
                      placeholder="Reason / description..."
                      value={adjDesc}
                      onChange={(e) => setAdjDesc(e.target.value)}
                      className="flex-1 min-w-44 text-xs py-1"
                    />
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => addAdjustment.mutate()}
                      disabled={!adjStatementId || !adjDesc.trim() || !adjAmount.trim() || addAdjustment.isPending}
                    >
                      Add adjustment
                    </Button>
                  </div>
                </div>
              )}
            </Card>
          )}

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Bonus Proposals (Cycle 2026-12)</h2>
            {(bonusProposals?.items || []).map((bp) => {
              const draft = overrideDrafts[bp.request_id] ?? { inr: String(bp.proposed_inr ?? ""), reason: bp.override_reason || "" };
              return (
                <div key={bp.request_id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 text-xs">
                  <div>
                    <div className="font-medium text-slate-900">
                      {bp.employee_name} · Rating: {bp.rating} · Policy: ₹{bp.computed_inr} · Proposed: ₹{bp.proposed_inr}
                    </div>
                    <div className="text-slate-500">
                      Cycle budget: ₹{bp.budget_inr} {bp.override_reason && `· Override: ${bp.override_reason}`}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={statusTone(bp.request_status)}>{bp.request_status}</Badge>
                    {bp.request_status === "pending" && (
                      <>
                        <Input
                          aria-label={`New INR for ${bp.employee_name}`}
                          placeholder="New INR"
                          value={draft.inr}
                          onChange={(e) =>
                            setOverrideDrafts((prev) => ({ ...prev, [bp.request_id]: { ...draft, inr: e.target.value } }))
                          }
                          className="w-24 text-xs py-1"
                        />
                        <Input
                          aria-label={`Override reason for ${bp.employee_name}`}
                          placeholder="Override reason"
                          value={draft.reason}
                          onChange={(e) =>
                            setOverrideDrafts((prev) => ({ ...prev, [bp.request_id]: { ...draft, reason: e.target.value } }))
                          }
                          className="w-36 text-xs py-1"
                        />
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={overrideBonus.isPending}
                          onClick={() =>
                            overrideBonus.mutate({ reqId: bp.request_id, proposed_inr: draft.inr, override_reason: draft.reason })
                          }
                        >
                          Override
                        </Button>
                        <Button
                          size="sm"
                          disabled={approveBonus.isPending}
                          onClick={() => approveBonus.mutate({ id: bp.request_id, version: bp.request_version })}
                        >
                          Approve
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </Card>

          <div className="grid gap-4 lg:grid-cols-2">
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Bonus Cycle Settings</h2>
              {(bonusCycles?.items || []).map((c) => {
                const draft = cycleDrafts[c.id] ?? {
                  budget: String(c.budget_inr ?? ""),
                  bps: String(c.target_rate_bps ?? 500),
                };
                return (
                  <div key={c.id} className="space-y-2 border-t border-slate-100 pt-2 text-xs">
                    <div className="font-medium text-slate-900">
                      {c.name} ({c.period_month})
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Input
                        aria-label={`Budget INR for ${c.name}`}
                        value={draft.budget}
                        onChange={(e) => setCycleDrafts((prev) => ({ ...prev, [c.id]: { ...draft, budget: e.target.value } }))}
                        className="w-32 text-xs py-1"
                      />
                      <Input
                        aria-label={`Target bps for ${c.name}`}
                        type="number"
                        value={draft.bps}
                        onChange={(e) => setCycleDrafts((prev) => ({ ...prev, [c.id]: { ...draft, bps: e.target.value } }))}
                        className="w-24 text-xs py-1"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={updateCycle.isPending}
                        onClick={() =>
                          updateCycle.mutate({ id: c.id, budget_inr: draft.budget, target_rate_bps: Number(draft.bps) })
                        }
                      >
                        Save cycle
                      </Button>
                    </div>
                  </div>
                );
              })}
            </Card>

            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Salary Records</h2>
              <div className="flex flex-wrap items-center gap-2">
                <Select aria-label="Salary employee" value={salEmpId} onChange={(e) => setSalEmpId(e.target.value)} className="w-44 text-xs py-1">
                  {(empsData?.items || []).map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name}
                    </option>
                  ))}
                </Select>
                <Input aria-label="Effective from" type="date" value={salEffFrom} onChange={(e) => setSalEffFrom(e.target.value)} className="w-36 text-xs py-1" />
                <Input aria-label="Monthly base INR" value={salBaseInr} onChange={(e) => setSalBaseInr(e.target.value)} className="w-28 text-xs py-1" />
                <Button size="sm" variant="outline" onClick={() => saveSalary.mutate()} disabled={!salEmpId || saveSalary.isPending}>
                  Save salary
                </Button>
              </div>
              <div className="max-h-48 overflow-y-auto divide-y divide-slate-100 text-xs">
                {(salariesData?.items || []).map((sr) => (
                  <div key={sr.id} className="py-1.5 flex items-center justify-between gap-2">
                    <span>
                      {sr.full_name} ({sr.team_name})
                    </span>
                    <span className="text-slate-600">
                      ₹{sr.monthly_base_inr} · eff. {sr.effective_from}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* Employee My Finalized Statements + Print View */}
      <Card className="space-y-3 print:hidden">
        <h2 className="text-sm font-semibold text-slate-900">My Finalized Salary Statements</h2>
        <div className="divide-y divide-slate-100 text-xs">
          {(myStatements?.items || []).map((st) => (
            <div key={st.id} className="py-2 flex items-center justify-between">
              <div>
                <div className="font-medium text-slate-900">
                  {st.period_month} — Net ₹{st.net_inr}
                </div>
                <div className="text-slate-500">
                  Approved by {st.approver_name} on {st.approved_at?.slice(0, 10)}
                </div>
              </div>
              <Button size="sm" variant="outline" onClick={() => setSelectedStatementId(st.id)}>
                Open statement
              </Button>
            </div>
          ))}
          {(myStatements?.items || []).length === 0 && (
            <div className="text-slate-500">No finalized salary statements available yet.</div>
          )}
        </div>
      </Card>

      {statementDetail && (
        <Card className="space-y-3 border-indigo-200">
          <div className="flex items-center justify-between">
            <div>
              <h2 className="text-base font-semibold text-slate-900">
                Salary Statement — {statementDetail.statement.period_month}
              </h2>
              <p className="text-xs text-slate-500">
                {statementDetail.statement.employee_name} ({statementDetail.statement.employee_code}) ·{" "}
                {statementDetail.statement.title}
              </p>
            </div>
            <div className="flex gap-2 print:hidden">
              <Button size="sm" variant="outline" onClick={() => window.print()}>
                Print statement
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setSelectedStatementId(null)}>
                Close
              </Button>
            </div>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
            <div>Base: ₹{statementDetail.statement.base_inr}</div>
            <div>Additions: ₹{statementDetail.statement.additions_inr}</div>
            <div>Deductions: ₹{statementDetail.statement.deductions_inr}</div>
            <div>Bonus: ₹{statementDetail.statement.bonus_inr}</div>
            <div className="font-semibold">Net Pay: ₹{statementDetail.statement.net_inr}</div>
          </div>
          {(statementDetail.adjustment_lines || []).length > 0 && (
            <div className="border-t border-slate-100 pt-2 space-y-1 text-xs">
              <div className="font-semibold text-slate-700">Adjustments</div>
              {statementDetail.adjustment_lines.map((al: any) => (
                <div key={al.id} className="flex items-center justify-between text-slate-600">
                  <span>
                    [{al.kind}] {al.description}
                  </span>
                  <span>₹{al.amount_inr}</span>
                </div>
              ))}
            </div>
          )}
          <div className="text-xs text-slate-500">
            {statementDetail.statement.approver_name
              ? `Approved by ${statementDetail.statement.approver_name} on ${statementDetail.statement.approved_at?.slice(0, 10)}`
              : "Draft statement (pending finalization)"}
          </div>
        </Card>
      )}
    </div>
  );
}
