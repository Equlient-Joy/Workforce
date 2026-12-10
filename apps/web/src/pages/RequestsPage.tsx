import { useState, type ChangeEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, Button, Card, Input, Select, statusTone } from "@/components/ui";

export default function RequestsPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"inbox" | "tickets" | "expenses" | "loans">("inbox");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decisionComment, setDecisionComment] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  // Ticket form
  const [tktCategory, setTktCategory] = useState("it");
  const [tktSubject, setTktSubject] = useState("");
  const [tktDesc, setTktDesc] = useState("");

  // Expense form
  const [expAmt, setExpAmt] = useState("1200.00");
  const [expCat, setExpCat] = useState("Travel");
  const [expDate, setExpDate] = useState("2026-12-11");
  const [expAttId, setExpAttId] = useState<string | null>(null);
  const [reimbRef, setReimbRef] = useState("UTR-2026-881");

  // Loan form
  const [loanAssetId, setLoanAssetId] = useState("asset_monitor_02");
  const [loanDue, setLoanDue] = useState("2026-12-30");

  const { data: inbox } = useQuery({
    queryKey: ["requests-inbox"],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/requests"),
  });

  const { data: detail } = useQuery({
    queryKey: ["request-detail", selectedId],
    queryFn: () => apiFetch<any>(`/api/v1/requests/${selectedId}`),
    enabled: Boolean(selectedId),
  });

  const { data: leaveImpact } = useQuery({
    queryKey: ["leave-impact", selectedId],
    queryFn: () => apiFetch<any>(`/api/v1/leave/requests/${selectedId}/impact`),
    enabled: Boolean(selectedId && detail?.kind === "leave"),
  });

  const { data: tickets } = useQuery({ queryKey: ["tickets"], queryFn: () => apiFetch<{ items: any[] }>("/api/v1/tickets") });
  const { data: expenses } = useQuery({ queryKey: ["expenses"], queryFn: () => apiFetch<{ items: any[] }>("/api/v1/expenses") });
  const { data: assets } = useQuery({ queryKey: ["assets"], queryFn: () => apiFetch<{ items: any[] }>("/api/v1/assets") });

  const decide = useMutation({
    mutationFn: (arg: { id: string; action: "approve" | "reject"; version: number }) =>
      apiFetch(`/api/v1/requests/${arg.id}/decide`, {
        method: "POST",
        body: JSON.stringify({ action: arg.action, comment: decisionComment, expected_version: arg.version }),
      }),
    onSuccess: () => {
      setErrorMsg("");
      setDecisionComment("");
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
      void qc.invalidateQueries({ queryKey: ["request-detail", selectedId] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
  });

  const acceptSwap = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/swaps/${id}/accept`, { method: "POST" }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
      void qc.invalidateQueries({ queryKey: ["request-detail", selectedId] });
    },
  });

  const createTicket = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/tickets", {
        method: "POST",
        body: JSON.stringify({ category: tktCategory, subject: tktSubject, description: tktDesc }),
      }),
    onSuccess: () => {
      setTktSubject("");
      setTktDesc("");
      void qc.invalidateQueries({ queryKey: ["tickets"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
  });

  const resolveTicket = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/tickets/${id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: "resolved", resolution: "Resolved by office services", assignee_employee_id: user?.employee_id }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["tickets"] }),
  });

  const uploadReceipt = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const fd = new FormData();
    fd.append("file", f);
    fd.append("owner_type", "expense");
    fd.append("owner_id", "pending");
    const res = await apiFetch<{ id: string }>("/api/v1/attachments", { method: "POST", body: fd });
    setExpAttId(res.id);
  };

  const submitExpense = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/expenses", {
        method: "POST",
        body: JSON.stringify({
          amount_inr: expAmt,
          category: expCat,
          expense_date: expDate,
          receipt_attachment_id: expAttId,
        }),
      }),
    onSuccess: () => {
      setExpAttId(null);
      void qc.invalidateQueries({ queryKey: ["expenses"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
  });

  const reimburseExpense = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/expenses/${id}/reimburse`, {
        method: "POST",
        body: JSON.stringify({ reimbursement_ref: reimbRef }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["expenses"] }),
  });

  const requestLoan = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/loans", { method: "POST", body: JSON.stringify({ asset_id: loanAssetId, due_date: loanDue }) }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["assets"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
  });

  const issueLoan = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/loans/${id}/issue`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["assets"] }),
  });

  const returnLoan = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/loans/${id}/return`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["assets"] }),
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold text-slate-900">Requests & Office Services</h1>
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-200/70 p-1 text-xs font-medium">
          {(["inbox", "tickets", "expenses", "loans"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-md px-3 py-1.5 capitalize cursor-pointer ${
                tab === t ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
              }`}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {errorMsg && <div className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">{errorMsg}</div>}

      {tab === "inbox" && (
        <div className="grid gap-4 lg:grid-cols-3">
          <Card className="lg:col-span-2 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2 pr-3">Subject</th>
                  <th className="py-2 pr-3">Requester</th>
                  <th className="py-2 pr-3">Approver</th>
                  <th className="py-2 pr-3">Submitted</th>
                  <th className="py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(inbox?.items || []).map((r) => (
                  <tr key={r.id} className={`hover:bg-slate-50 ${selectedId === r.id ? "bg-indigo-50/50" : ""}`}>
                    <td className="py-2 pr-3">
                      <button
                        onClick={() => setSelectedId(r.id)}
                        className="text-left font-medium text-indigo-700 hover:underline cursor-pointer"
                      >
                        {r.subject}
                      </button>
                      <div className="text-[11px] text-slate-500">{r.kind}</div>
                    </td>
                    <td className="py-2 pr-3 text-xs">{r.requester_name}</td>
                    <td className="py-2 pr-3 text-xs text-slate-600">{r.approver_name || r.current_approver_role || "—"}</td>
                    <td className="py-2 pr-3 text-xs text-slate-500">{r.created_at.slice(0, 10)}</td>
                    <td className="py-2">
                      <Badge tone={statusTone(r.status)}>{r.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>

          <Card className="space-y-3">
            {detail ? (
              <>
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-slate-900">{detail.subject}</h2>
                  <Badge tone={statusTone(detail.status)}>{detail.status}</Badge>
                </div>
                <div className="text-xs text-slate-600">
                  Requester: {detail.requester_name} · Version: {detail.version}
                </div>

                {detail.kind === "leave" && leaveImpact && (
                  <div className="rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs space-y-1">
                    <div className="font-semibold text-amber-900">
                      Leave Impact ({leaveImpact.days_charged}d) — Available: {leaveImpact.projected_available} / min{" "}
                      {leaveImpact.min_staff_per_day}
                    </div>
                    {leaveImpact.causes_coverage_gap && <div className="text-rose-700 font-medium">Coverage gap warning!</div>}
                    {leaveImpact.overlapping_absences.length > 0 && (
                      <div>
                        Overlapping: {leaveImpact.overlapping_absences.map((a: any) => a.full_name).join(", ")}
                      </div>
                    )}
                    {leaveImpact.at_risk_tasks.length > 0 && (
                      <div>At-risk tasks: {leaveImpact.at_risk_tasks.map((t: any) => `${t.title} (${t.due_date})`).join("; ")}</div>
                    )}
                  </div>
                )}

                {detail.kind === "shift_swap" &&
                  detail.status === "pending" &&
                  detail.current_approver_employee_id === user?.employee_id && (
                    <Button size="sm" onClick={() => acceptSwap.mutate(detail.id)}>
                      Accept shift swap
                    </Button>
                  )}

                {detail.can_decide && ["pending", "awaiting_manager"].includes(detail.status) && (
                  <div className="space-y-2 border-t border-slate-100 pt-2">
                    <Input
                      aria-label="Decision comment"
                      placeholder="Decision comment..."
                      value={decisionComment}
                      onChange={(e) => setDecisionComment(e.target.value)}
                    />
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        onClick={() => decide.mutate({ id: detail.id, action: "approve", version: detail.version })}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => decide.mutate({ id: detail.id, action: "reject", version: detail.version })}
                      >
                        Reject
                      </Button>
                    </div>
                  </div>
                )}

                <div className="border-t border-slate-100 pt-2 space-y-1">
                  <div className="text-xs font-semibold text-slate-700">History</div>
                  {(detail.decisions || []).map((d: any) => (
                    <div key={d.id} className="text-xs text-slate-600">
                      {d.actor_name} {d.action} ({d.created_at.slice(0, 10)}) {d.comment && `— ${d.comment}`}
                    </div>
                  ))}
                </div>
              </>
            ) : (
              <div className="text-xs text-slate-500">Select a request to inspect details, impact, and approval history.</div>
            )}
          </Card>
        </div>
      )}

      {tab === "tickets" && (
        <div className="grid gap-4 md:grid-cols-3">
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Submit Help Desk Ticket</h2>
            <Select aria-label="Ticket category" value={tktCategory} onChange={(e) => setTktCategory(e.target.value)}>
              <option value="it">IT</option>
              <option value="facilities">Facilities</option>
              <option value="hr">HR</option>
            </Select>
            <Input placeholder="Subject" value={tktSubject} onChange={(e) => setTktSubject(e.target.value)} />
            <Input placeholder="Details" value={tktDesc} onChange={(e) => setTktDesc(e.target.value)} />
            <Button size="sm" onClick={() => createTicket.mutate()} disabled={!tktSubject.trim()}>
              Submit ticket
            </Button>
          </Card>
          <Card className="md:col-span-2 space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">Tickets</h2>
            {(tickets?.items || []).map((t) => (
              <div key={t.request_id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 text-xs">
                <div>
                  <div className="font-medium text-slate-900">
                    [{t.category.toUpperCase()}] {t.subject}
                  </div>
                  <div className="text-slate-500">Requester: {t.requester_name}</div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                  {hasRole("office_services", "hr") && t.status !== "resolved" && (
                    <Button size="sm" variant="outline" onClick={() => resolveTicket.mutate(t.request_id)}>
                      Resolve
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}

      {tab === "expenses" && (
        <div className="grid gap-4 md:grid-cols-3">
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Submit Expense Claim</h2>
            <Input aria-label="Amount INR" value={expAmt} onChange={(e) => setExpAmt(e.target.value)} placeholder="Amount INR" />
            <Input aria-label="Expense category" value={expCat} onChange={(e) => setExpCat(e.target.value)} placeholder="Category" />
            <Input aria-label="Expense date" type="date" value={expDate} onChange={(e) => setExpDate(e.target.value)} />
            <Input aria-label="Receipt upload" type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={uploadReceipt} />
            {expAttId && <Badge tone="green">Receipt uploaded</Badge>}
            <Button size="sm" onClick={() => submitExpense.mutate()}>
              Submit claim
            </Button>
          </Card>
          <Card className="md:col-span-2 space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">Expense Claims</h2>
            {(expenses?.items || []).map((ex) => (
              <div key={ex.request_id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 text-xs">
                <div>
                  <div className="font-medium text-slate-900">
                    {ex.employee_name} · ₹{ex.amount_inr} ({ex.category})
                  </div>
                  <div className="text-slate-500">
                    {ex.expense_date}{" "}
                    {ex.receipt_attachment_id && (
                      <a href={`/api/v1/attachments/${ex.receipt_attachment_id}`} target="_blank" rel="noreferrer" className="text-indigo-600 underline">
                        Receipt
                      </a>
                    )}
                    {ex.reimbursement_ref && ` · Paid: ${ex.reimbursement_ref}`}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={statusTone(ex.status)}>{ex.status}</Badge>
                  {hasRole("finance") && ex.status === "approved" && !ex.reimbursed_at && (
                    <div className="flex items-center gap-1">
                      <Input value={reimbRef} onChange={(e) => setReimbRef(e.target.value)} className="w-28 text-xs py-1" />
                      <Button size="sm" onClick={() => reimburseExpense.mutate(ex.request_id)}>
                        Reimburse
                      </Button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}

      {tab === "loans" && (
        <div className="grid gap-4 md:grid-cols-3">
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Request Equipment Loan</h2>
            <Select aria-label="Asset" value={loanAssetId} onChange={(e) => setLoanAssetId(e.target.value)}>
              {(assets?.items || []).map((a) => (
                <option key={a.id} value={a.id} disabled={a.status !== "available"}>
                  {a.asset_tag} — {a.name} ({a.status})
                </option>
              ))}
            </Select>
            <Input type="date" value={loanDue} onChange={(e) => setLoanDue(e.target.value)} />
            <Button size="sm" onClick={() => requestLoan.mutate()}>
              Request loan
            </Button>
          </Card>
          <Card className="md:col-span-2 space-y-2">
            <h2 className="text-sm font-semibold text-slate-900">Equipment Inventory</h2>
            {(assets?.items || []).map((a) => (
              <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 py-2 text-xs">
                <div>
                  <div className="font-medium text-slate-900">
                    {a.asset_tag} — {a.name}
                  </div>
                  <div className="text-slate-500">
                    {a.holder_name ? `Holder: ${a.holder_name} (due ${a.loan_due_date})` : "In stock"}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={statusTone(a.loan_status || a.status)}>{a.loan_status || a.status}</Badge>
                  {hasRole("office_services") && a.loan_status === "approved" && (
                    <Button size="sm" onClick={() => issueLoan.mutate(a.active_loan_request_id)}>
                      Issue
                    </Button>
                  )}
                  {hasRole("office_services") && a.loan_status === "issued" && (
                    <Button size="sm" variant="outline" onClick={() => returnLoan.mutate(a.active_loan_request_id)}>
                      Record return
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </Card>
        </div>
      )}
    </div>
  );
}
