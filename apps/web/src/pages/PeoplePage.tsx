import { useEffect, useState, type ChangeEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, Button, Card, Input, Select, statusTone } from "@/components/ui";

type PeopleTab = "directory" | "org-chart" | "attendance" | "lifecycle" | "policies" | "reviews";

function istToUtcIso(dateStr: string, hhmm: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const utcMs = Date.UTC(y, m - 1, d, hh - 5, mm - 30);
  return new Date(utcMs).toISOString().replace(/\.\d{3}Z$/, "Z");
}

export default function PeoplePage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const isHrAdmin = hasRole("hr", "org_admin");
  const canInspectOthersAttendance = hasRole("manager", "hr", "finance", "org_admin");
  const [tab, setTab] = useState<PeopleTab>("directory");
  const [search, setSearch] = useState("");
  const [selectedEmpId, setSelectedEmpId] = useState<string | null>(null);
  const [attEmpId, setAttEmpId] = useState("");
  const [corrDate, setCorrDate] = useState("2026-12-08");
  const [corrInTime, setCorrInTime] = useState("09:30");
  const [corrOutTime, setCorrOutTime] = useState("18:30");
  const [corrMode, setCorrMode] = useState("office");
  const [corrReason, setCorrReason] = useState("Badge reader offline");
  const [notice, setNotice] = useState("");

  // Employee create/edit state
  const [empCode, setEmpCode] = useState("");
  const [empName, setEmpName] = useState("");
  const [empEmail, setEmpEmail] = useState("");
  const [empTitle, setEmpTitle] = useState("");
  const [empTeamId, setEmpTeamId] = useState("");
  const [empManagerId, setEmpManagerId] = useState("");
  const [empStartDate, setEmpStartDate] = useState("2026-12-15");
  const [editingEmpId, setEditingEmpId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState("");
  const [editTeamId, setEditTeamId] = useState("");
  const [editManagerId, setEditManagerId] = useState("");
  const [editLocation, setEditLocation] = useState("");

  // Lifecycle create state
  const [lifeTemplateId, setLifeTemplateId] = useState("");
  const [lifeEmployeeId, setLifeEmployeeId] = useState("");
  const [lifeAnchorDate, setLifeAnchorDate] = useState("2026-12-15");

  // Policy publish & ack matrix state
  const [polId, setPolId] = useState("");
  const [polVersionLabel, setPolVersionLabel] = useState("v2.1");
  const [polSummary, setPolSummary] = useState("");
  const [polAttachmentId, setPolAttachmentId] = useState<string | null>(null);
  const [ackMatrixVersionId, setAckMatrixVersionId] = useState<string | null>(null);

  // Per-review editable draft map + new review creation state
  const [revDrafts, setRevDrafts] = useState<
    Record<string, { outcomes: string; feedback: string; rating: string; evidenceIds: string[] }>
  >({});
  const [newRevEmpId, setNewRevEmpId] = useState("");
  const [newRevGoal, setNewRevGoal] = useState("");
  const [newRevOutcomes, setNewRevOutcomes] = useState("");
  const [newRevFeedback, setNewRevFeedback] = useState("");
  const [newRevRating, setNewRevRating] = useState("meets");

  useEffect(() => {
    const pTab = searchParams.get("tab") as PeopleTab | null;
    const pEmp = searchParams.get("emp");
    if (pEmp) {
      setTab("directory");
      setSelectedEmpId(pEmp);
      return;
    }
    if (pTab && ["directory", "org-chart", "attendance", "lifecycle", "policies", "reviews"].includes(pTab)) {
      setTab(pTab);
    }
  }, [searchParams]);

  useEffect(() => {
    if (user?.employee_id && !attEmpId) {
      setAttEmpId(user.employee_id);
    }
  }, [user?.employee_id, attEmpId]);

  const { data: emps } = useQuery({
    queryKey: ["directory", user?.account_id, search],
    queryFn: () => apiFetch<{ items: any[] }>(`/api/v1/people/employees?q=${encodeURIComponent(search)}&page_size=100`),
    enabled: Boolean(user),
  });

  const { data: teamsData } = useQuery({
    queryKey: ["teams-list", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/people/teams"),
    enabled: Boolean(user),
  });

  const { data: empProfile } = useQuery({
    queryKey: ["employee-detail", user?.account_id, selectedEmpId],
    queryFn: () => apiFetch<any>(`/api/v1/people/employees/${selectedEmpId}`),
    enabled: Boolean(user) && Boolean(selectedEmpId),
  });

  const { data: orgChart } = useQuery({
    queryKey: ["org-chart", user?.account_id],
    queryFn: () => apiFetch<{ nodes: any[] }>("/api/v1/people/org-chart"),
    enabled: Boolean(user) && tab === "org-chart",
  });

  const targetAttEmpId = attEmpId || user?.employee_id || "";
  const { data: att } = useQuery({
    queryKey: ["my-attendance", user?.account_id, targetAttEmpId],
    queryFn: () =>
      apiFetch<{ items: any[]; missing_dates: string[]; today_ist: string }>(
        `/api/v1/attendance/days?employee_id=${encodeURIComponent(targetAttEmpId)}`
      ),
    enabled: Boolean(user) && Boolean(targetAttEmpId),
  });

  const { data: leaveBalances } = useQuery({
    queryKey: ["leave-balances", user?.account_id, targetAttEmpId],
    queryFn: () => apiFetch<{ items: any[] }>(`/api/v1/leave/balances?employee_id=${encodeURIComponent(targetAttEmpId)}`),
    enabled: Boolean(user) && Boolean(targetAttEmpId) && tab === "attendance",
  });

  const { data: leaves } = useQuery({
    queryKey: ["my-leaves", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/leave/requests"),
    enabled: Boolean(user),
  });

  const { data: ackMatrix } = useQuery({
    queryKey: ["policy-acks", user?.account_id, ackMatrixVersionId],
    queryFn: () => apiFetch<{ items: any[] }>(`/api/v1/policies/versions/${ackMatrixVersionId}/acknowledgements`),
    enabled: Boolean(user) && isHrAdmin && Boolean(ackMatrixVersionId),
  });

  const { data: lifecycle } = useQuery({
    queryKey: ["lifecycle", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/lifecycle/instances"),
    enabled: Boolean(user),
  });

  const { data: lifeTemplates } = useQuery({
    queryKey: ["lifecycle-templates", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/lifecycle/templates"),
    enabled: Boolean(user) && isHrAdmin,
  });

  const { data: policies } = useQuery({
    queryKey: ["policies", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/policies"),
    enabled: Boolean(user),
  });

  const { data: reviews } = useQuery({
    queryKey: ["reviews", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/reviews"),
    enabled: Boolean(user),
  });

  const { data: tasksData } = useQuery({
    queryKey: ["work-tasks-evidence", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/work/tasks?page_size=100"),
    enabled: Boolean(user) && tab === "reviews" && hasRole("manager", "hr"),
  });

  useEffect(() => {
    const tList = teamsData?.items || [];
    if (tList.length > 0 && !empTeamId) setEmpTeamId(tList[0].id);
  }, [teamsData, empTeamId]);

  useEffect(() => {
    const lList = lifeTemplates?.items || [];
    if (lList.length > 0 && !lifeTemplateId) setLifeTemplateId(lList[0].id);
    const eList = emps?.items || [];
    if (eList.length > 0 && !lifeEmployeeId) setLifeEmployeeId(eList[0].id);
  }, [lifeTemplates, emps, lifeTemplateId, lifeEmployeeId]);

  useEffect(() => {
    const pList = policies?.items || [];
    if (pList.length > 0 && !polId) setPolId(pList[0].id);
  }, [policies, polId]);

  useEffect(() => {
    const eList = emps?.items || [];
    if (eList.length > 0 && !newRevEmpId) setNewRevEmpId(eList[0].id);
  }, [emps, newRevEmpId]);

  const createEmp = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/people/employees", {
        method: "POST",
        body: JSON.stringify({
          employee_code: empCode,
          full_name: empName,
          email: empEmail,
          title: empTitle,
          team_id: empTeamId,
          manager_id: empManagerId || null,
          start_date: empStartDate,
        }),
      }),
    onSuccess: () => {
      setEmpCode("");
      setEmpName("");
      setEmpEmail("");
      setEmpTitle("");
      setNotice("Employee added to directory.");
      void qc.invalidateQueries({ queryKey: ["directory"] });
      void qc.invalidateQueries({ queryKey: ["org-chart"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const updateEmp = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/people/employees/${id}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editTitle,
          team_id: editTeamId,
          manager_id: editManagerId || null,
          work_location: editLocation,
        }),
      }),
    onSuccess: () => {
      setEditingEmpId(null);
      setNotice("Employee profile updated.");
      void qc.invalidateQueries({ queryKey: ["directory"] });
      void qc.invalidateQueries({ queryKey: ["org-chart"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const archiveEmp = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/people/employees/${id}/archive`, { method: "POST" }),
    onSuccess: () => {
      setNotice("Employee archived and sessions revoked.");
      void qc.invalidateQueries({ queryKey: ["directory"] });
      void qc.invalidateQueries({ queryKey: ["org-chart"] });
      void qc.invalidateQueries({ queryKey: ["employee-detail"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const submitCorrection = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/attendance/corrections", {
        method: "POST",
        body: JSON.stringify({
          local_date: corrDate,
          requested_clock_in_utc: istToUtcIso(corrDate, corrInTime),
          requested_clock_out_utc: istToUtcIso(corrDate, corrOutTime),
          requested_mode: corrMode,
          reason: corrReason,
        }),
      }),
    onSuccess: () => {
      setNotice("Attendance correction submitted.");
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
      void qc.invalidateQueries({ queryKey: ["my-attendance"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const withdrawLeave = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/leave/requests/${id}/withdraw`, { method: "POST" }),
    onSuccess: () => {
      setNotice("Leave request withdrawn.");
      void qc.invalidateQueries({ queryKey: ["my-leaves"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const cancelLeave = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/leave/requests/${id}/cancel`, { method: "POST" }),
    onSuccess: () => {
      setNotice("Approved leave cancelled and balance restored.");
      void qc.invalidateQueries({ queryKey: ["my-leaves"] });
      void qc.invalidateQueries({ queryKey: ["leave-balances"] });
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const startLifecycle = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/lifecycle/instances", {
        method: "POST",
        body: JSON.stringify({
          template_id: lifeTemplateId,
          employee_id: lifeEmployeeId,
          anchor_date: lifeAnchorDate,
        }),
      }),
    onSuccess: () => {
      setNotice("Lifecycle checklist started.");
      void qc.invalidateQueries({ queryKey: ["lifecycle"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const completeLifeTask = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/lifecycle/tasks/${id}/complete`, { method: "POST" }),
    onSuccess: () => {
      setNotice("Checklist task completed.");
      void qc.invalidateQueries({ queryKey: ["lifecycle"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const uploadPolicyFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    try {
      const fd = new FormData();
      fd.append("file", f);
      fd.append("owner_type", "policy");
      fd.append("owner_id", polId || "pol_handbook");
      const res = await apiFetch<{ id: string }>("/api/v1/attachments", { method: "POST", body: fd });
      setPolAttachmentId(res.id);
    } catch (err) {
      setNotice(err instanceof ApiError ? err.detail : "File upload failed");
    }
  };

  const publishPolicyVersion = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/policies/${polId}/versions`, {
        method: "POST",
        body: JSON.stringify({
          version_label: polVersionLabel,
          summary: polSummary,
          attachment_id: polAttachmentId,
        }),
      }),
    onSuccess: () => {
      setPolSummary("");
      setPolAttachmentId(null);
      setNotice("Policy version published.");
      void qc.invalidateQueries({ queryKey: ["policies"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const ackPolicy = useMutation({
    mutationFn: (versionId: string) => apiFetch(`/api/v1/policies/versions/${versionId}/acknowledge`, { method: "POST" }),
    onSuccess: () => {
      setNotice("Policy acknowledged.");
      void qc.invalidateQueries({ queryKey: ["policies"] });
      void qc.invalidateQueries({ queryKey: ["policy-acks"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const getRevDraft = (rev: any) =>
    revDrafts[rev.id] || {
      outcomes: rev.outcomes_text || "",
      feedback: rev.manager_feedback || "",
      rating: rev.rating || "meets",
      evidenceIds: JSON.parse(rev.evidence_task_ids_json || "[]") as string[],
    };

  const setRevDraft = (rev: any, patch: Partial<{ outcomes: string; feedback: string; rating: string; evidenceIds: string[] }>) => {
    setRevDrafts((prev) => ({
      ...prev,
      [rev.id]: { ...getRevDraft(rev), ...patch },
    }));
  };

  const submitReview = useMutation({
    mutationFn: (rev: any) => {
      const draft = getRevDraft(rev);
      return apiFetch("/api/v1/reviews", {
        method: "POST",
        body: JSON.stringify({
          cycle_id: rev.cycle_id,
          employee_id: rev.employee_id,
          goals: JSON.parse(rev.goals_json || "[]"),
          outcomes_text: draft.outcomes,
          manager_feedback: draft.feedback,
          evidence_task_ids: draft.evidenceIds,
          rating: draft.rating,
        }),
      });
    },
    onSuccess: () => {
      setNotice("Review submitted for HR publish.");
      void qc.invalidateQueries({ queryKey: ["reviews"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const createReview = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/reviews", {
        method: "POST",
        body: JSON.stringify({
          cycle_id: "cycle_2026_12",
          employee_id: newRevEmpId,
          goals: newRevGoal.trim() ? [newRevGoal.trim()] : [],
          outcomes_text: newRevOutcomes,
          manager_feedback: newRevFeedback,
          evidence_task_ids: [],
          rating: newRevRating,
        }),
      }),
    onSuccess: () => {
      setNewRevGoal("");
      setNewRevOutcomes("");
      setNewRevFeedback("");
      setNotice("Performance review submitted for HR publish.");
      void qc.invalidateQueries({ queryKey: ["reviews"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const publishReview = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/reviews/${id}/publish`, { method: "POST" }),
    onSuccess: () => {
      setNotice("Review published and bonus proposal sent to Finance.");
      void qc.invalidateQueries({ queryKey: ["reviews"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const todayIst = att?.today_ist || "2026-12-11";

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold text-slate-900">People & Operations</h1>
        <div className="flex flex-wrap gap-1 rounded-lg bg-slate-200/70 p-1 text-xs font-medium">
          {(["directory", "org-chart", "attendance", "lifecycle", "policies", "reviews"] as const).map((t) => (
            <button
              key={t}
              onClick={() => setTab(t)}
              className={`rounded-md px-3 py-1.5 capitalize cursor-pointer ${
                tab === t ? "bg-white text-slate-900 shadow-xs" : "text-slate-600"
              }`}
            >
              {t.replace("-", " ")}
            </button>
          ))}
        </div>
      </div>

      {notice && <div className="rounded-md bg-indigo-50 px-3 py-2 text-xs text-indigo-800">{notice}</div>}

      {tab === "directory" && (
        <div className="space-y-4">
          {isHrAdmin && (
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Add Employee</h2>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                <Input aria-label="Employee code" placeholder="Code e.g. EMP-019" value={empCode} onChange={(e) => setEmpCode(e.target.value)} />
                <Input aria-label="Full name" placeholder="Full name" value={empName} onChange={(e) => setEmpName(e.target.value)} />
                <Input aria-label="Email" placeholder="Email" value={empEmail} onChange={(e) => setEmpEmail(e.target.value)} />
                <Input aria-label="Job title" placeholder="Title" value={empTitle} onChange={(e) => setEmpTitle(e.target.value)} />
                <Select aria-label="Team" value={empTeamId} onChange={(e) => setEmpTeamId(e.target.value)}>
                  {(teamsData?.items || []).map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name}
                    </option>
                  ))}
                </Select>
                <Select aria-label="Manager" value={empManagerId} onChange={(e) => setEmpManagerId(e.target.value)}>
                  <option value="">No manager</option>
                  {(emps?.items || []).map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.full_name}
                    </option>
                  ))}
                </Select>
                <Input aria-label="Start date" type="date" value={empStartDate} onChange={(e) => setEmpStartDate(e.target.value)} />
                <Button
                  size="sm"
                  onClick={() => createEmp.mutate()}
                  disabled={!empCode.trim() || !empName.trim() || !empEmail.trim() || !empTitle.trim() || createEmp.isPending}
                >
                  Create employee
                </Button>
              </div>
            </Card>
          )}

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
                    <th className="py-2 pr-4">Location</th>
                    <th className="py-2 pr-4">Status</th>
                    {isHrAdmin && <th className="py-2">Actions</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(emps?.items || []).map((e) => {
                    const isEditing = editingEmpId === e.id;
                    return (
                      <tr key={e.id} className={selectedEmpId === e.id ? "bg-indigo-50/50" : undefined}>
                        <td className="py-2 pr-4">
                          <button
                            type="button"
                            onClick={() => setSelectedEmpId(e.id)}
                            className="text-left font-medium text-indigo-700 hover:underline cursor-pointer"
                          >
                            {e.full_name}
                          </button>
                          <div className="text-xs text-slate-500">{e.email}</div>
                        </td>
                        <td className="py-2 pr-4 text-xs">
                          {isEditing ? (
                            <Input aria-label="Edit title" value={editTitle} onChange={(ev) => setEditTitle(ev.target.value)} className="text-xs py-1 w-36" />
                          ) : (
                            e.title
                          )}
                        </td>
                        <td className="py-2 pr-4 text-xs">
                          {isEditing ? (
                            <Select aria-label="Edit team" value={editTeamId} onChange={(ev) => setEditTeamId(ev.target.value)} className="text-xs py-1 w-32">
                              {(teamsData?.items || []).map((t) => (
                                <option key={t.id} value={t.id}>
                                  {t.name}
                                </option>
                              ))}
                            </Select>
                          ) : (
                            e.team_name
                          )}
                        </td>
                        <td className="py-2 pr-4 text-xs text-slate-600">
                          {isEditing ? (
                            <Select aria-label="Edit manager" value={editManagerId} onChange={(ev) => setEditManagerId(ev.target.value)} className="text-xs py-1 w-36">
                              <option value="">None</option>
                              {(emps?.items || [])
                                .filter((m) => m.id !== e.id)
                                .map((m) => (
                                  <option key={m.id} value={m.id}>
                                    {m.full_name}
                                  </option>
                                ))}
                            </Select>
                          ) : (
                            e.manager_name || "—"
                          )}
                        </td>
                        <td className="py-2 pr-4 text-xs text-slate-600">
                          {isEditing ? (
                            <Input aria-label="Edit location" value={editLocation} onChange={(ev) => setEditLocation(ev.target.value)} className="text-xs py-1 w-32" />
                          ) : (
                            e.work_location
                          )}
                        </td>
                        <td className="py-2 pr-4">
                          <Badge tone={statusTone(e.status)}>{e.status}</Badge>
                        </td>
                        {isHrAdmin && (
                          <td className="py-2">
                            <div className="flex items-center gap-1">
                              {isEditing ? (
                                <>
                                  <Button size="sm" onClick={() => updateEmp.mutate(e.id)}>
                                    Save
                                  </Button>
                                  <Button size="sm" variant="ghost" onClick={() => setEditingEmpId(null)}>
                                    Cancel
                                  </Button>
                                </>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setEditingEmpId(e.id);
                                    setEditTitle(e.title || "");
                                    setEditTeamId(e.team_id || "");
                                    setEditManagerId(e.manager_id || "");
                                    setEditLocation(e.work_location || "");
                                  }}
                                >
                                  Edit
                                </Button>
                              )}
                              {e.status === "active" && e.id !== user?.employee_id && (
                                <Button size="sm" variant="outline" onClick={() => archiveEmp.mutate(e.id)}>
                                  Archive
                                </Button>
                              )}
                            </div>
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </Card>

          {empProfile && (
            <Card className="space-y-3 border-indigo-200">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    {empProfile.full_name} ({empProfile.employee_code})
                  </h2>
                  <p className="text-xs text-slate-500">
                    {empProfile.title} · {empProfile.team_name} · {empProfile.work_location}
                  </p>
                </div>
                <Button size="sm" variant="ghost" onClick={() => setSelectedEmpId(null)}>
                  Close
                </Button>
              </div>
              <div className="grid gap-2 sm:grid-cols-3 text-xs text-slate-700">
                <div>Email: {empProfile.email}</div>
                <div>Manager: {empProfile.manager_name || "None"}</div>
                <div>Phone: {empProfile.phone || "—"}</div>
                <div>Start date: {empProfile.start_date}</div>
                <div>End date: {empProfile.end_date || "Active"}</div>
                <div>Status: {empProfile.status}</div>
              </div>
              {empProfile.role_assignments?.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 text-xs">
                  <span className="font-medium text-slate-600">Roles:</span>
                  {empProfile.role_assignments.map((ra: any, idx: number) => (
                    <Badge key={idx} tone="indigo">
                      {ra.role}
                    </Badge>
                  ))}
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {tab === "org-chart" && (
        <Card className="space-y-4">
          <h2 className="text-sm font-semibold text-slate-900">Reporting Hierarchy (Org Chart)</h2>
          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
            {(() => {
              const nodes = orgChart?.nodes || [];
              const byManager = new Map<string, any[]>();
              for (const n of nodes) {
                const key = n.manager_id || "__root__";
                const list = byManager.get(key) || [];
                list.push(n);
                byManager.set(key, list);
              }
              const managers = nodes.filter((n) => (byManager.get(n.id) || []).length > 0 || !n.manager_id);
              return managers.map((mgr) => (
                <div key={mgr.id} className="rounded-lg border border-slate-200 bg-slate-50/70 p-3 space-y-2 text-xs">
                  <div>
                    <div className="font-semibold text-slate-900">{mgr.full_name}</div>
                    <div className="text-slate-500">
                      {mgr.title} · {mgr.team_name}
                    </div>
                  </div>
                  {(byManager.get(mgr.id) || []).length > 0 && (
                    <ul className="border-t border-slate-200 pt-2 space-y-1">
                      {(byManager.get(mgr.id) || []).map((rep) => (
                        <li key={rep.id} className="flex items-center justify-between text-slate-700">
                          <span>{rep.full_name}</span>
                          <span className="text-slate-500">{rep.title}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ));
            })()}
          </div>
        </Card>
      )}

      {tab === "attendance" && (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Submit Attendance Correction</h2>
              {(att?.missing_dates || []).length > 0 && (
                <div className="text-xs text-amber-700">Missing/incomplete dates: {att?.missing_dates.join(", ")}</div>
              )}
              <div className="grid grid-cols-2 gap-2">
                <Input aria-label="Correction date" type="date" value={corrDate} onChange={(e) => setCorrDate(e.target.value)} />
                <Select aria-label="Correction mode" value={corrMode} onChange={(e) => setCorrMode(e.target.value)}>
                  <option value="office">office</option>
                  <option value="remote">remote</option>
                </Select>
                <Input aria-label="Correction clock in IST" type="time" value={corrInTime} onChange={(e) => setCorrInTime(e.target.value)} />
                <Input aria-label="Correction clock out IST" type="time" value={corrOutTime} onChange={(e) => setCorrOutTime(e.target.value)} />
              </div>
              <Input aria-label="Correction reason" value={corrReason} onChange={(e) => setCorrReason(e.target.value)} placeholder="Reason..." />
              <Button size="sm" onClick={() => submitCorrection.mutate()} disabled={!corrReason.trim() || submitCorrection.isPending}>
                Request correction
              </Button>
            </Card>

            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">2026 Leave Balances</h2>
                <span className="text-xs text-slate-500">
                  {(emps?.items || []).find((e) => e.id === targetAttEmpId)?.full_name || user?.full_name}
                </span>
              </div>
              <div className="divide-y divide-slate-100 text-xs">
                {(leaveBalances?.items || []).map((b: any) => (
                  <div key={b.id} className="py-1.5 flex items-center justify-between">
                    <span className="capitalize font-medium text-slate-800">{b.leave_type}</span>
                    <span className="text-slate-600">
                      {b.remaining_days}d left ({b.used_days} used / {b.allocated_days} allocated)
                    </span>
                  </div>
                ))}
                {(leaveBalances?.items || []).length === 0 && (
                  <div className="text-slate-500 py-2">No leave entitlements recorded.</div>
                )}
              </div>
            </Card>
          </div>

          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Attendance History (Current Month)</h2>
              {canInspectOthersAttendance && (
                <Select
                  aria-label="Inspect employee attendance"
                  value={targetAttEmpId}
                  onChange={(e) => setAttEmpId(e.target.value)}
                  className="w-48 text-xs py-1"
                >
                  {(emps?.items || []).map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name}
                    </option>
                  ))}
                </Select>
              )}
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 uppercase text-slate-500">
                    <th className="py-2 pr-3">Date</th>
                    <th className="py-2 pr-3">Mode</th>
                    <th className="py-2 pr-3">Clock In (UTC)</th>
                    <th className="py-2 pr-3">Clock Out (UTC)</th>
                    <th className="py-2">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(att?.items || []).map((a: any) => (
                    <tr key={a.id}>
                      <td className="py-1.5 pr-3 font-medium text-slate-900">{a.local_date}</td>
                      <td className="py-1.5 pr-3">{a.work_mode}</td>
                      <td className="py-1.5 pr-3 text-slate-600">{a.clock_in_utc?.slice(11, 16) || "—"}</td>
                      <td className="py-1.5 pr-3 text-slate-600">{a.clock_out_utc?.slice(11, 16) || "—"}</td>
                      <td className="py-1.5">
                        <Badge tone={statusTone(a.status)}>{a.status}</Badge>
                      </td>
                    </tr>
                  ))}
                  {(att?.items || []).length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-3 text-slate-500">
                        No attendance records for this month yet.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Leave Requests</h2>
            <div className="divide-y divide-slate-100 text-xs">
              {(leaves?.items || []).map((l) => (
                <div key={l.request_id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">
                      {l.employee_name} · {l.leave_type} ({l.start_date} → {l.end_date})
                    </div>
                    <div className="text-slate-500">
                      {l.days_charged} day(s){l.private_note ? ` · Note: ${l.private_note}` : ""}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={statusTone(l.status)}>{l.status}</Badge>
                    {l.status === "pending" && l.employee_id === user?.employee_id && (
                      <Button size="sm" variant="outline" onClick={() => withdrawLeave.mutate(l.request_id)} disabled={withdrawLeave.isPending}>
                        Withdraw
                      </Button>
                    )}
                    {hasRole("hr") && l.status === "approved" && l.start_date > todayIst && (
                      <Button size="sm" variant="outline" onClick={() => cancelLeave.mutate(l.request_id)} disabled={cancelLeave.isPending}>
                        Cancel leave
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
        <div className="space-y-4">
          {isHrAdmin && (
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Start Onboarding / Offboarding Checklist</h2>
              <div className="flex flex-wrap items-center gap-2">
                <Select aria-label="Lifecycle template" value={lifeTemplateId} onChange={(e) => setLifeTemplateId(e.target.value)} className="w-56">
                  {(lifeTemplates?.items || []).map((tpl) => (
                    <option key={tpl.id} value={tpl.id}>
                      {tpl.name} ({tpl.kind})
                    </option>
                  ))}
                </Select>
                <Select aria-label="Lifecycle employee" value={lifeEmployeeId} onChange={(e) => setLifeEmployeeId(e.target.value)} className="w-48">
                  {(emps?.items || []).map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.full_name}
                    </option>
                  ))}
                </Select>
                <Input aria-label="Anchor date" type="date" value={lifeAnchorDate} onChange={(e) => setLifeAnchorDate(e.target.value)} className="w-40" />
                <Button size="sm" onClick={() => startLifecycle.mutate()} disabled={!lifeTemplateId || !lifeEmployeeId || startLifecycle.isPending}>
                  Start checklist
                </Button>
              </div>
            </Card>
          )}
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
        </div>
      )}

      {tab === "policies" && (
        <div className="space-y-4">
          {isHrAdmin && (
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Publish Policy Version</h2>
              <div className="flex flex-wrap items-center gap-2">
                <Select aria-label="Policy" value={polId} onChange={(e) => setPolId(e.target.value)} className="w-56">
                  {(policies?.items || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.title}
                    </option>
                  ))}
                </Select>
                <Input aria-label="Version label" placeholder="e.g. v2.1" value={polVersionLabel} onChange={(e) => setPolVersionLabel(e.target.value)} className="w-24" />
                <Input aria-label="Policy summary" placeholder="Summary of changes..." value={polSummary} onChange={(e) => setPolSummary(e.target.value)} className="flex-1 min-w-48" />
                <Input aria-label="Policy attachment" type="file" accept=".pdf,.png,.jpg,.jpeg" onChange={uploadPolicyFile} className="w-56 text-xs" />
                <Button size="sm" onClick={() => publishPolicyVersion.mutate()} disabled={!polId || !polVersionLabel.trim() || !polSummary.trim()}>
                  Publish version
                </Button>
              </div>
            </Card>
          )}
          {(policies?.items || []).map((p) => (
            <Card key={p.id} className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">{p.title}</h2>
              {p.versions.map((v: any) => (
                <div key={v.id} className="space-y-2 border-t border-slate-100 pt-2 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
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
                    <div className="flex items-center gap-2">
                      {isHrAdmin && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => setAckMatrixVersionId(ackMatrixVersionId === v.id ? null : v.id)}
                        >
                          {ackMatrixVersionId === v.id ? "Hide acknowledgements" : "View acknowledgements"}
                        </Button>
                      )}
                      {v.acknowledged_by_me ? (
                        <Badge tone="green">Acknowledged</Badge>
                      ) : (
                        <Button size="sm" onClick={() => ackPolicy.mutate(v.id)} disabled={ackPolicy.isPending}>
                          Acknowledge
                        </Button>
                      )}
                    </div>
                  </div>
                  {isHrAdmin && ackMatrixVersionId === v.id && ackMatrix && (
                    <div className="rounded bg-slate-50 p-2 grid gap-1 sm:grid-cols-2 lg:grid-cols-3">
                      {ackMatrix.items.map((row: any) => (
                        <div key={row.employee_id} className="flex items-center justify-between gap-2">
                          <span className="truncate">{row.full_name}</span>
                          <Badge tone={row.acknowledged_at ? "green" : "amber"}>
                            {row.acknowledged_at ? row.acknowledged_at.slice(0, 10) : "Pending"}
                          </Badge>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </Card>
          ))}
        </div>
      )}

      {tab === "reviews" && (
        <div className="space-y-4">
          {hasRole("manager", "hr") && (
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Create / Submit Performance Review (2026 Q4)</h2>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-5">
                <Select aria-label="Review employee" value={newRevEmpId} onChange={(e) => setNewRevEmpId(e.target.value)}>
                  {(emps?.items || []).map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name}
                    </option>
                  ))}
                </Select>
                <Input aria-label="Review goal" placeholder="Goal..." value={newRevGoal} onChange={(e) => setNewRevGoal(e.target.value)} />
                <Input aria-label="Review outcomes" placeholder="Outcomes summary..." value={newRevOutcomes} onChange={(e) => setNewRevOutcomes(e.target.value)} />
                <Input aria-label="Review feedback" placeholder="Manager feedback..." value={newRevFeedback} onChange={(e) => setNewRevFeedback(e.target.value)} />
                <div className="flex gap-2">
                  <Select aria-label="New review rating" value={newRevRating} onChange={(e) => setNewRevRating(e.target.value)} className="w-28">
                    <option value="below">below</option>
                    <option value="meets">meets</option>
                    <option value="exceeds">exceeds</option>
                  </Select>
                  <Button size="sm" onClick={() => createReview.mutate()} disabled={!newRevEmpId || !newRevOutcomes.trim() || createReview.isPending}>
                    Save review
                  </Button>
                </div>
              </div>
            </Card>
          )}
          {(reviews?.items || []).map((rev) => {
            const draft = getRevDraft(rev);
            const empTasks = (tasksData?.items || []).filter((t) => t.owner_id === rev.employee_id || draft.evidenceIds.includes(t.id));
            const goals = (() => {
              try {
                return JSON.parse(rev.goals_json || "[]") as string[];
              } catch {
                return [];
              }
            })();
            return (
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
                {goals.length > 0 && <p className="text-xs text-slate-600">Goals: {goals.join("; ")}</p>}
                {rev.outcomes_text && <p className="text-xs text-slate-700">Outcomes: {rev.outcomes_text}</p>}
                {rev.manager_feedback && <p className="text-xs text-slate-600">Manager feedback: {rev.manager_feedback}</p>}
                <p className="text-xs text-slate-600">Rating: {rev.rating || "Pending"}</p>
                {hasRole("manager", "hr") && rev.status !== "published" && (
                  <div className="space-y-2 border-t border-slate-100 pt-2">
                    <div className="flex flex-wrap gap-2">
                      <Input
                        aria-label={`Outcomes for ${rev.employee_name}`}
                        placeholder="Outcomes summary..."
                        value={draft.outcomes}
                        onChange={(e) => setRevDraft(rev, { outcomes: e.target.value })}
                        className="flex-1 min-w-48"
                      />
                      <Input
                        aria-label={`Manager feedback for ${rev.employee_name}`}
                        placeholder="Manager feedback..."
                        value={draft.feedback}
                        onChange={(e) => setRevDraft(rev, { feedback: e.target.value })}
                        className="flex-1 min-w-48"
                      />
                      <Select
                        aria-label={`Rating for ${rev.employee_name}`}
                        value={draft.rating}
                        onChange={(e) => setRevDraft(rev, { rating: e.target.value })}
                        className="w-32"
                      >
                        <option value="below">below</option>
                        <option value="meets">meets</option>
                        <option value="exceeds">exceeds</option>
                      </Select>
                    </div>
                    {empTasks.length > 0 && (
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
                        <span className="font-medium">Evidence tasks:</span>
                        {empTasks.map((t) => {
                          const checked = draft.evidenceIds.includes(t.id);
                          return (
                            <label key={t.id} className="inline-flex items-center gap-1 cursor-pointer">
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() =>
                                  setRevDraft(rev, {
                                    evidenceIds: checked
                                      ? draft.evidenceIds.filter((x) => x !== t.id)
                                      : [...draft.evidenceIds, t.id],
                                  })
                                }
                              />
                              <span>{t.title}</span>
                            </label>
                          );
                        })}
                      </div>
                    )}
                    <Button size="sm" onClick={() => submitReview.mutate(rev)} disabled={submitReview.isPending}>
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
            );
          })}
        </div>
      )}
    </div>
  );
}
