import { useEffect, useState, type ChangeEvent } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, Button, Card, Input, Select, statusTone } from "@/components/ui";

export default function RequestsPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const [tab, setTab] = useState<"inbox" | "tickets" | "expenses" | "loans">("inbox");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [decisionComment, setDecisionComment] = useState("");
  const [errorMsg, setErrorMsg] = useState("");
  const [notice, setNotice] = useState("");

  // Ticket form & selection
  const [tktCategory, setTktCategory] = useState("it");
  const [tktSubject, setTktSubject] = useState("");
  const [tktDesc, setTktDesc] = useState("");
  const [selectedTicketId, setSelectedTicketId] = useState<string | null>(null);
  const [tktComment, setTktComment] = useState("");
  const [tktAssigneeDraft, setTktAssigneeDraft] = useState("");
  const [tktResolutionDraft, setTktResolutionDraft] = useState("");

  // Expense form
  const [expAmt, setExpAmt] = useState("1200.00");
  const [expCat, setExpCat] = useState("Travel");
  const [expDate, setExpDate] = useState("2026-12-11");
  const [expAttId, setExpAttId] = useState<string | null>(null);
  const [reimbRefs, setReimbRefs] = useState<Record<string, string>>({});

  // Loan form
  const [loanAssetId, setLoanAssetId] = useState("");
  const [loanDue, setLoanDue] = useState("2026-12-30");

  useEffect(() => {
    const pTab = searchParams.get("tab");
    if (pTab === "inbox" || pTab === "tickets" || pTab === "expenses" || pTab === "loans") {
      setTab(pTab);
    }
    const pId = searchParams.get("id");
    if (pId) {
      setTab("inbox");
      setSelectedId(pId);
    }
  }, [searchParams]);

  const { data: inbox } = useQuery({
    queryKey: ["requests-inbox", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/requests"),
    enabled: Boolean(user),
  });

  const { data: detail } = useQuery({
    queryKey: ["request-detail", user?.account_id, selectedId],
    queryFn: () => apiFetch<any>(`/api/v1/requests/${selectedId}`),
    enabled: Boolean(user) && Boolean(selectedId),
  });

  const { data: leaveImpact } = useQuery({
    queryKey: ["leave-impact", user?.account_id, selectedId],
    queryFn: () => apiFetch<any>(`/api/v1/leave/requests/${selectedId}/impact`),
    enabled: Boolean(user) && Boolean(selectedId && detail?.kind === "leave"),
  });

  const { data: tickets } = useQuery({
    queryKey: ["tickets", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/tickets"),
    enabled: Boolean(user),
  });
  const { data: ticketComments } = useQuery({
    queryKey: ["ticket-comments", user?.account_id, selectedTicketId],
    queryFn: () => apiFetch<{ items: any[] }>(`/api/v1/tickets/${selectedTicketId}/comments`),
    enabled: Boolean(user) && Boolean(selectedTicketId),
  });
  const { data: emps } = useQuery({
    queryKey: ["employees-list", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/people/employees?page_size=100"),
    enabled: Boolean(user) && hasRole("office_services", "hr", "org_admin"),
  });
  const { data: expenses } = useQuery({
    queryKey: ["expenses", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/expenses"),
    enabled: Boolean(user),
  });
  const { data: assets } = useQuery({
    queryKey: ["assets", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/assets"),
    enabled: Boolean(user),
  });

  useEffect(() => {
    const avail = (assets?.items || []).filter((a) => a.status === "available");
    if (avail.length > 0 && !avail.some((a) => a.id === loanAssetId)) {
      setLoanAssetId(avail[0].id);
    } else if (avail.length === 0) {
      setLoanAssetId("");
    }
  }, [assets, loanAssetId]);

  const decide = useMutation({
    mutationFn: (arg: { id: string; action: "approve" | "reject"; version: number }) =>
      apiFetch(`/api/v1/requests/${arg.id}/decide`, {
        method: "POST",
        body: JSON.stringify({ action: arg.action, comment: decisionComment, expected_version: arg.version }),
      }),
    onSuccess: () => {
      setErrorMsg("");
      setNotice("Decision recorded.");
      setDecisionComment("");
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
      void qc.invalidateQueries({ queryKey: ["request-detail"] });
      void qc.invalidateQueries({ queryKey: ["leave-balances"] });
      void qc.invalidateQueries({ queryKey: ["my-leaves"] });
      void qc.invalidateQueries({ queryKey: ["assets"] });
      void qc.invalidateQueries({ queryKey: ["expenses"] });
      void qc.invalidateQueries({ queryKey: ["bonus-proposals"] });
      void qc.invalidateQueries({ queryKey: ["pay-run-detail"] });
      void qc.invalidateQueries({ queryKey: ["notifications"] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
  });

  const acceptSwap = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/swaps/${id}/accept`, { method: "POST" }),
    onSuccess: () => {
      setErrorMsg("");
      setNotice("Shift swap accepted and routed to manager.");
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
      void qc.invalidateQueries({ queryKey: ["request-detail"] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
  });

  const cancelApprovedLeave = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/leave/requests/${id}/cancel`, { method: "POST" }),
    onSuccess: () => {
      setErrorMsg("");
      setNotice("Approved leave cancelled and balance restored.");
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
      void qc.invalidateQueries({ queryKey: ["request-detail"] });
      void qc.invalidateQueries({ queryKey: ["my-leaves"] });
      void qc.invalidateQueries({ queryKey: ["leave-balances"] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
  });

  const createTicket = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/tickets", {
        method: "POST",
        body: JSON.stringify({ category: tktCategory, subject: tktSubject, description: tktDesc }),
      }),
    onSuccess: () => {
      setErrorMsg("");
      setNotice("Ticket submitted.");
      setTktSubject("");
      setTktDesc("");
      void qc.invalidateQueries({ queryKey: ["tickets"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
  });

  const resolveTicket = useMutation({
    mutationFn: (arg: { id: string; status?: string; assignee_employee_id?: string | null; resolution?: string }) =>
      apiFetch(`/api/v1/tickets/${arg.id}`, {
        method: "PATCH",
        body: JSON.stringify({
          status: arg.status,
          resolution: arg.resolution,
          assignee_employee_id: arg.assignee_employee_id,
        }),
      }),
    onSuccess: () => {
      setErrorMsg("");
      setNotice("Ticket updated.");
      void qc.invalidateQueries({ queryKey: ["tickets"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
  });

  const addTicketComment = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/tickets/${id}/comments`, {
        method: "POST",
        body: JSON.stringify({ body: tktComment }),
      }),
    onSuccess: () => {
      setErrorMsg("");
      setTktComment("");
      void qc.invalidateQueries({ queryKey: ["ticket-comments"] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
  });

  const uploadReceipt = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const fd = new FormData();
      fd.append("file", f);
      fd.append("owner_type", "expense");
      fd.append("owner_id", "pending");
      const res = await apiFetch<{ id: string }>("/api/v1/attachments", { method: "POST", body: fd });
      setExpAttId(res.id);
      setErrorMsg("");
    } catch (err) {
      setErrorMsg(err instanceof ApiError ? err.detail : "Receipt upload failed");
    }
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
      setErrorMsg("");
      setNotice("Expense claim submitted.");
      setExpAttId(null);
      void qc.invalidateQueries({ queryKey: ["expenses"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
  });

  const reimburseExpense = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/expenses/${id}/reimburse`, {
        method: "POST",
        body: JSON.stringify({ reimbursement_ref: reimbRefs[id] ?? "UTR-2026-881" }),
      }),
    onSuccess: () => {
      setErrorMsg("");
      setNotice("Expense marked reimbursed.");
      void qc.invalidateQueries({ queryKey: ["expenses"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
  });

  const requestLoan = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/loans", { method: "POST", body: JSON.stringify({ asset_id: loanAssetId, due_date: loanDue }) }),
    onSuccess: () => {
      setErrorMsg("");
      setNotice("Equipment loan requested.");
      void qc.invalidateQueries({ queryKey: ["assets"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
  });

  const issueLoan = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/loans/${id}/issue`, { method: "POST" }),
    onSuccess: () => {
      setErrorMsg("");
      setNotice("Equipment loan issued.");
      void qc.invalidateQueries({ queryKey: ["assets"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
  });

  const returnLoan = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/loans/${id}/return`, { method: "POST" }),
    onSuccess: () => {
      setErrorMsg("");
      setNotice("Equipment return recorded.");
      void qc.invalidateQueries({ queryKey: ["assets"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: ApiError) => setErrorMsg(e.detail || e.message),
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
      {notice && <div className="rounded-md bg-indigo-50 px-3 py-2 text-xs text-indigo-800">{notice}</div>}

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

                {detail.kind === "leave" && detail.detail && (
                  <div className="rounded bg-slate-50 p-2 text-xs space-y-0.5 text-slate-700">
                    <div>
                      Type: <span className="capitalize">{detail.detail.leave_type}</span> · {detail.detail.start_date} →{" "}
                      {detail.detail.end_date} ({detail.detail.days_charged}d)
                    </div>
                    {detail.detail.private_note && <div>Note: {detail.detail.private_note}</div>}
                  </div>
                )}

                {detail.kind === "attendance_correction" && detail.detail && (
                  <div className="rounded bg-slate-50 p-2 text-xs space-y-0.5 text-slate-700">
                    <div>Mode: {detail.detail.requested_mode}</div>
                    <div>
                      Window: {detail.detail.requested_clock_in_utc?.slice(11, 16)}–
                      {detail.detail.requested_clock_out_utc?.slice(11, 16)} UTC
                    </div>
                    <div>Reason: {detail.detail.reason}</div>
                  </div>
                )}

                {detail.kind === "expense" && detail.detail && (
                  <div className="rounded bg-slate-50 p-2 text-xs space-y-0.5 text-slate-700">
                    <div>
                      Category: {detail.detail.category} · Date: {detail.detail.expense_date}
                    </div>
                    {detail.detail.receipt_attachment_id && (
                      <a
                        href={`/api/v1/attachments/${detail.detail.receipt_attachment_id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-600 underline"
                      >
                        View receipt
                      </a>
                    )}
                  </div>
                )}

                {detail.kind === "equipment_loan" && detail.detail && (
                  <div className="rounded bg-slate-50 p-2 text-xs space-y-0.5 text-slate-700">
                    <div>
                      Asset: {detail.detail.asset_tag} — {detail.detail.asset_name}
                    </div>
                    <div>
                      Due: {detail.detail.due_date} · Loan status: {detail.detail.status}
                    </div>
                  </div>
                )}

                {detail.kind === "shift_swap" && detail.detail && (
                  <div className="rounded bg-slate-50 p-2 text-xs text-slate-700">
                    {detail.detail.teammate_accepted_at
                      ? `Teammate accepted (${detail.detail.teammate_accepted_at.slice(0, 10)}) — awaiting manager`
                      : "Awaiting teammate acceptance"}
                  </div>
                )}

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
                      <div className="space-y-1">
                        <div>At-risk tasks:</div>
                        <ul className="list-disc pl-4 space-y-0.5">
                          {leaveImpact.at_risk_tasks.map((t: any) => (
                            <li key={t.id}>
                              <Link to={`/work?task=${t.id}`} className="font-medium text-indigo-700 hover:underline">
                                {t.title}
                              </Link>{" "}
                              <span className="text-slate-600">(due {t.due_date})</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}

                {detail.kind === "shift_swap" &&
                  detail.status === "pending" &&
                  detail.current_approver_employee_id === user?.employee_id && (
                    <Button size="sm" onClick={() => acceptSwap.mutate(detail.id)} disabled={acceptSwap.isPending}>
                      Accept shift swap
                    </Button>
                  )}

                {detail.kind === "leave" &&
                  detail.status === "approved" &&
                  hasRole("hr") && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => cancelApprovedLeave.mutate(detail.id)}
                      disabled={cancelApprovedLeave.isPending}
                    >
                      Cancel approved leave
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
                        disabled={decide.isPending}
                        onClick={() => decide.mutate({ id: detail.id, action: "approve", version: detail.version })}
                      >
                        Approve
                      </Button>
                      <Button
                        size="sm"
                        variant="danger"
                        disabled={decide.isPending}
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
            <Button size="sm" onClick={() => createTicket.mutate()} disabled={!tktSubject.trim() || createTicket.isPending}>
              Submit ticket
            </Button>
          </Card>
          <Card className="md:col-span-2 space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Tickets</h2>
            {(tickets?.items || []).map((t) => {
              const isSelected = selectedTicketId === t.request_id;
              return (
                <div key={t.request_id} className="border-b border-slate-100 py-2.5 text-xs space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <button
                        onClick={() => {
                          setSelectedTicketId(isSelected ? null : t.request_id);
                          setTktAssigneeDraft(t.assignee_employee_id || user?.employee_id || "");
                          setTktResolutionDraft(t.resolution || "");
                        }}
                        className="font-medium text-indigo-700 hover:underline text-left cursor-pointer"
                      >
                        [{t.category.toUpperCase()}] {t.subject}
                      </button>
                      <div className="text-slate-500">
                        Requester: {t.requester_name} · Assignee: {t.assignee_name || "Unassigned"}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                      {hasRole("office_services", "hr", "org_admin") && t.status !== "resolved" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            resolveTicket.mutate({
                              id: t.request_id,
                              status: "resolved",
                              assignee_employee_id: t.assignee_employee_id || user?.employee_id,
                              resolution: t.resolution || "Resolved by office services",
                            })
                          }
                        >
                          Resolve
                        </Button>
                      )}
                    </div>
                  </div>
                  {isSelected && (
                    <div className="rounded-md bg-slate-50 p-3 space-y-2">
                      <div className="text-slate-700">{t.description || "No details."}</div>
                      {t.resolution && <div className="text-emerald-700 font-medium">Resolution: {t.resolution}</div>}
                      {hasRole("office_services", "hr", "org_admin") && (
                        <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-2">
                          <Select
                            aria-label="Ticket assignee"
                            value={tktAssigneeDraft}
                            onChange={(e) => setTktAssigneeDraft(e.target.value)}
                            className="w-40 text-xs py-1"
                          >
                            <option value="">Select assignee...</option>
                            {(emps?.items || []).map((e) => (
                              <option key={e.id} value={e.id}>
                                {e.full_name}
                              </option>
                            ))}
                          </Select>
                          <Input
                            aria-label="Resolution note"
                            placeholder="Resolution note..."
                            value={tktResolutionDraft}
                            onChange={(e) => setTktResolutionDraft(e.target.value)}
                            className="flex-1 min-w-36 text-xs py-1"
                          />
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              resolveTicket.mutate({
                                id: t.request_id,
                                assignee_employee_id: tktAssigneeDraft || undefined,
                                resolution: tktResolutionDraft || undefined,
                              })
                            }
                          >
                            Assign / Save
                          </Button>
                        </div>
                      )}
                      <div className="space-y-1 border-t border-slate-200 pt-2">
                        <div className="font-semibold text-slate-700">Comments</div>
                        {(ticketComments?.items || []).map((c: any) => (
                          <div key={c.id} className="text-slate-700">
                            <span className="font-medium">{c.author_name}:</span> {c.body}
                          </div>
                        ))}
                        <div className="flex gap-2 pt-1">
                          <Input
                            aria-label="Ticket comment"
                            placeholder="Add ticket comment..."
                            value={tktComment}
                            onChange={(e) => setTktComment(e.target.value)}
                            className="text-xs py-1"
                          />
                          <Button
                            size="sm"
                            onClick={() => addTicketComment.mutate(t.request_id)}
                            disabled={!tktComment.trim() || addTicketComment.isPending}
                          >
                            Comment
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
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
            <Button size="sm" onClick={() => submitExpense.mutate()} disabled={!expAmt.trim() || !expCat.trim() || submitExpense.isPending}>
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
                      <Input
                        aria-label={`Reimbursement ref for ${ex.request_id}`}
                        value={reimbRefs[ex.request_id] ?? "UTR-2026-881"}
                        onChange={(e) => setReimbRefs((prev) => ({ ...prev, [ex.request_id]: e.target.value }))}
                        className="w-28 text-xs py-1"
                      />
                      <Button size="sm" onClick={() => reimburseExpense.mutate(ex.request_id)} disabled={reimburseExpense.isPending}>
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
            <Button size="sm" onClick={() => requestLoan.mutate()} disabled={!loanAssetId || requestLoan.isPending}>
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
                  {hasRole("office_services", "org_admin") && a.loan_status === "approved" && (
                    <Button size="sm" onClick={() => issueLoan.mutate(a.active_loan_request_id)} disabled={issueLoan.isPending}>
                      Issue
                    </Button>
                  )}
                  {hasRole("office_services", "org_admin") && a.loan_status === "issued" && (
                    <Button size="sm" variant="outline" onClick={() => returnLoan.mutate(a.active_loan_request_id)} disabled={returnLoan.isPending}>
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
