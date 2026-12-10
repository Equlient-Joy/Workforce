import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, Button, Card, Input, Select, statusTone } from "@/components/ui";

export default function PeoplePage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"directory" | "attendance" | "lifecycle" | "policies" | "reviews">("directory");
  const [search, setSearch] = useState("");
  const [corrDate, setCorrDate] = useState("2026-12-08");
  const [corrReason, setCorrReason] = useState("Badge reader offline");
  const [revOutcomes, setRevOutcomes] = useState("Delivered D1 batching and CSV export on schedule.");
  const [revRating, setRevRating] = useState("exceeds");
  const [notice, setNotice] = useState("");

  const { data: emps } = useQuery({
    queryKey: ["directory", search],
    queryFn: () => apiFetch<{ items: any[] }>(`/api/v1/people/employees?q=${encodeURIComponent(search)}`),
  });

  const { data: att } = useQuery({
    queryKey: ["my-attendance"],
    queryFn: () => apiFetch<{ items: any[]; missing_dates: string[] }>("/api/v1/attendance/days"),
  });

  const { data: leaves } = useQuery({
    queryKey: ["my-leaves"],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/leave/requests"),
  });

  const { data: lifecycle } = useQuery({
    queryKey: ["lifecycle"],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/lifecycle/instances"),
  });

  const { data: policies } = useQuery({
    queryKey: ["policies"],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/policies"),
  });

  const { data: reviews } = useQuery({
    queryKey: ["reviews"],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/reviews"),
  });

  const archiveEmp = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/people/employees/${id}/archive`, { method: "POST" }),
    onSuccess: () => {
      setNotice("Employee archived and sessions revoked.");
      void qc.invalidateQueries({ queryKey: ["directory"] });
    },
  });

  const submitCorrection = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/attendance/corrections", {
        method: "POST",
        body: JSON.stringify({
          local_date: corrDate,
          requested_clock_in_utc: `${corrDate}T04:00:00Z`,
          requested_clock_out_utc: `${corrDate}T13:00:00Z`,
          requested_mode: "office",
          reason: corrReason,
        }),
      }),
    onSuccess: () => {
      setNotice("Attendance correction submitted.");
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const withdrawLeave = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/leave/requests/${id}/withdraw`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["my-leaves"] }),
  });

  const completeLifeTask = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/lifecycle/tasks/${id}/complete`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["lifecycle"] }),
  });

  const ackPolicy = useMutation({
    mutationFn: (versionId: string) => apiFetch(`/api/v1/policies/versions/${versionId}/acknowledge`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["policies"] }),
  });

  const submitReview = useMutation({
    mutationFn: (rev: any) =>
      apiFetch("/api/v1/reviews", {
        method: "POST",
        body: JSON.stringify({
          cycle_id: rev.cycle_id,
          employee_id: rev.employee_id,
          goals: JSON.parse(rev.goals_json),
          outcomes_text: revOutcomes,
          manager_feedback: "Strong technical leadership.",
          evidence_task_ids: JSON.parse(rev.evidence_task_ids_json || "[]"),
          rating: revRating,
        }),
      }),
    onSuccess: () => {
      setNotice("Review submitted for HR publish.");
      void qc.invalidateQueries({ queryKey: ["reviews"] });
    },
  });

  const publishReview = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/reviews/${id}/publish`, { method: "POST" }),
    onSuccess: () => {
      setNotice("Review published and bonus proposal sent to Finance.");
      void qc.invalidateQueries({ queryKey: ["reviews"] });
    },
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold text-slate-900">People & Operations</h1>
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-200/70 p-1 text-xs font-medium">
          {(["directory", "attendance", "lifecycle", "policies", "reviews"] as const).map((t) => (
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

      {notice && <div className="rounded-md bg-indigo-50 px-3 py-2 text-xs text-indigo-800">{notice}</div>}

      {tab === "directory" && (
        <Card className="space-y-4">
          <Input placeholder="Search directory..." value={search} onChange={(e) => setSearch(e.target.value)} className="max-w-sm" />
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4">Employee</th>
                  <th className="py-2 pr-4">Title</th>
                  <th className="py-2 pr-4">Team</th>
                  <th className="py-2 pr-4">Manager</th>
                  <th className="py-2 pr-4">Status</th>
                  {hasRole("hr", "org_admin") && <th className="py-2">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(emps?.items || []).map((e) => (
                  <tr key={e.id}>
                    <td className="py-2 pr-4">
                      <div className="font-medium text-slate-900">{e.full_name}</div>
                      <div className="text-xs text-slate-500">{e.email}</div>
                    </td>
                    <td className="py-2 pr-4 text-xs">{e.title}</td>
                    <td className="py-2 pr-4 text-xs">{e.team_name}</td>
                    <td className="py-2 pr-4 text-xs text-slate-600">{e.manager_name || "—"}</td>
                    <td className="py-2 pr-4">
                      <Badge tone={statusTone(e.status)}>{e.status}</Badge>
                    </td>
                    {hasRole("hr", "org_admin") && (
                      <td className="py-2">
                        {e.status === "active" && e.id !== user?.employee_id && (
                          <Button size="sm" variant="outline" onClick={() => archiveEmp.mutate(e.id)}>
                            Archive
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {tab === "attendance" && (
        <div className="grid gap-4 md:grid-cols-2">
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Submit Attendance Correction</h2>
            {(att?.missing_dates || []).length > 0 && (
              <div className="text-xs text-amber-700">Missing/incomplete dates: {att?.missing_dates.join(", ")}</div>
            )}
            <Input type="date" value={corrDate} onChange={(e) => setCorrDate(e.target.value)} />
            <Input value={corrReason} onChange={(e) => setCorrReason(e.target.value)} placeholder="Reason..." />
            <Button size="sm" onClick={() => submitCorrection.mutate()}>
              Request correction
            </Button>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Leave Requests</h2>
            <div className="divide-y divide-slate-100 text-xs">
              {(leaves?.items || []).map((l) => (
                <div key={l.request_id} className="py-2 flex items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">
                      {l.employee_name} · {l.leave_type} ({l.start_date} → {l.end_date})
                    </div>
                    <div className="text-slate-500">{l.days_charged} day(s)</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={statusTone(l.status)}>{l.status}</Badge>
                    {l.status === "pending" && l.employee_id === user?.employee_id && (
                      <Button size="sm" variant="outline" onClick={() => withdrawLeave.mutate(l.request_id)}>
                        Withdraw
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}

      {tab === "lifecycle" && (
        <div className="grid gap-4 md:grid-cols-2">
          {(lifecycle?.items || []).map((inst) => (
            <Card key={inst.id} className="space-y-3">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">{inst.employee_name}</h2>
                  <p className="text-xs text-slate-500">
                    {inst.kind} · Anchor date: {inst.anchor_date}
                  </p>
                </div>
                <Badge tone="indigo">{inst.template_name}</Badge>
              </div>
              {inst.active_equipment_loans?.length > 0 && (
                <div className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">
                  Active equipment loans to collect:{" "}
                  {inst.active_equipment_loans.map((l: any) => `${l.asset_tag} (${l.asset_name})`).join(", ")}
                </div>
              )}
              <ul className="space-y-1.5 text-xs">
                {inst.tasks.map((tk: any) => (
                  <li key={tk.id} className="flex items-center justify-between gap-2">
                    <span className={tk.completed_at ? "line-through text-slate-400" : "text-slate-800"}>
                      [{tk.category}] {tk.title} (due {tk.due_date})
                    </span>
                    {!tk.completed_at && (
                      <Button size="sm" variant="outline" onClick={() => completeLifeTask.mutate(tk.id)}>
                        Complete
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}

      {tab === "policies" && (
        <div className="space-y-4">
          {(policies?.items || []).map((p) => (
            <Card key={p.id} className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">{p.title}</h2>
              {p.versions.map((v: any) => (
                <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2 text-xs">
                  <div>
                    <div className="font-medium text-slate-900">
                      {v.version_label} — {v.summary}
                    </div>
                    {v.attachment_id && (
                      <a
                        href={`/api/v1/attachments/${v.attachment_id}`}
                        target="_blank"
                        rel="noreferrer"
                        className="text-indigo-600 hover:underline"
                      >
                        Download handbook PDF
                      </a>
                    )}
                  </div>
                  {v.acknowledged_by_me ? (
                    <Badge tone="green">Acknowledged</Badge>
                  ) : (
                    <Button size="sm" onClick={() => ackPolicy.mutate(v.id)}>
                      Acknowledge
                    </Button>
                  )}
                </div>
              ))}
            </Card>
          ))}
        </div>
      )}

      {tab === "reviews" && (
        <div className="space-y-4">
          {(reviews?.items || []).map((rev) => (
            <Card key={rev.id} className="space-y-2">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">
                    {rev.employee_name} — {rev.cycle_name}
                  </h2>
                  <p className="text-xs text-slate-500">Reviewer: {rev.reviewer_name}</p>
                </div>
                <Badge tone={statusTone(rev.status)}>{rev.status}</Badge>
              </div>
              <p className="text-xs text-slate-700">Outcomes: {rev.outcomes_text}</p>
              <p className="text-xs text-slate-600">Rating: {rev.rating || "Pending"}</p>
              {hasRole("manager") && rev.status === "draft" && (
                <div className="flex flex-wrap gap-2 pt-2">
                  <Input value={revOutcomes} onChange={(e) => setRevOutcomes(e.target.value)} className="flex-1" />
                  <Select value={revRating} onChange={(e) => setRevRating(e.target.value)} className="w-32">
                    <option value="below">below</option>
                    <option value="meets">meets</option>
                    <option value="exceeds">exceeds</option>
                  </Select>
                  <Button size="sm" onClick={() => submitReview.mutate(rev)}>
                    Submit review
                  </Button>
                </div>
              )}
              {hasRole("hr") && rev.status === "submitted" && (
                <Button size="sm" onClick={() => publishReview.mutate(rev.id)}>
                  Publish review
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
