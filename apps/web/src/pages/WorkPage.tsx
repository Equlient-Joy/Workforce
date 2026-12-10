import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, Button, Card, Input, Select, statusTone } from "@/components/ui";

export default function WorkPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [tab, setTab] = useState<"tasks" | "schedule" | "recurring">("tasks");
  const [viewMode, setViewMode] = useState<"list" | "board">("list");
  const [ownerFilter, setOwnerFilter] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);
  const [newTitle, setNewTitle] = useState("");
  const [newDue, setNewDue] = useState("2026-12-19");
  const [commentBody, setCommentBody] = useState("");
  const [swapProposerId, setSwapProposerId] = useState("");
  const [swapTargetId, setSwapTargetId] = useState("");
  const [notice, setNotice] = useState("");

  const { data: tasksData } = useQuery({
    queryKey: ["work-tasks", ownerFilter, overdueOnly],
    queryFn: () => {
      const p = new URLSearchParams();
      if (ownerFilter) p.set("owner_id", ownerFilter);
      if (overdueOnly) p.set("overdue", "true");
      return apiFetch<{ items: any[] }>(`/api/v1/work/tasks?${p.toString()}`);
    },
  });

  const { data: emps } = useQuery({
    queryKey: ["employees-list"],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/people/employees?page_size=100"),
  });

  const { data: taskDetail } = useQuery({
    queryKey: ["task-detail", selectedTaskId],
    queryFn: () => apiFetch<any>(`/api/v1/work/tasks/${selectedTaskId}`),
    enabled: Boolean(selectedTaskId),
  });

  const { data: shiftsData } = useQuery({
    queryKey: ["shifts"],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/work/shifts"),
  });

  const { data: recData } = useQuery({
    queryKey: ["recurring-templates"],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/work/recurring-templates"),
  });

  const createTask = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/work/tasks", {
        method: "POST",
        body: JSON.stringify({
          project_id: "proj_platform",
          team_id: user?.team_id || "team_eng",
          title: newTitle,
          owner_id: user?.employee_id,
          priority: "medium",
          due_date: newDue,
        }),
      }),
    onSuccess: () => {
      setNewTitle("");
      void qc.invalidateQueries({ queryKey: ["work-tasks"] });
    },
  });

  const updateTask = useMutation({
    mutationFn: (arg: { id: string; status?: string; owner_id?: string; expected_version: number }) =>
      apiFetch(`/api/v1/work/tasks/${arg.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: arg.status, owner_id: arg.owner_id, expected_version: arg.expected_version }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["work-tasks"] });
      void qc.invalidateQueries({ queryKey: ["task-detail", selectedTaskId] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const addComment = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/work/tasks/${id}/comments`, { method: "POST", body: JSON.stringify({ body: commentBody }) }),
    onSuccess: () => {
      setCommentBody("");
      void qc.invalidateQueries({ queryKey: ["task-detail", selectedTaskId] });
    },
  });

  const proposeSwap = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/swaps", {
        method: "POST",
        body: JSON.stringify({ proposer_shift_id: swapProposerId, target_shift_id: swapTargetId }),
      }),
    onSuccess: () => {
      setNotice("Shift swap proposed to teammate.");
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: Error) => setNotice(e.message),
  });

  const tasks = tasksData?.items || [];
  const statuses = ["todo", "in_progress", "blocked", "done"] as const;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold text-slate-900">Work & Schedules</h1>
        <div className="flex gap-1 rounded-lg bg-slate-200/70 p-1 text-xs font-medium">
          {(["tasks", "schedule", "recurring"] as const).map((t) => (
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

      {tab === "tasks" && (
        <div className="space-y-4">
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <Select aria-label="Filter by owner" value={ownerFilter} onChange={(e) => setOwnerFilter(e.target.value)} className="w-44">
                <option value="">All owners</option>
                <option value="unassigned">Unassigned</option>
                {(emps?.items || []).map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.full_name}
                  </option>
                ))}
              </Select>
              <label className="inline-flex items-center gap-1.5 text-xs text-slate-700">
                <input type="checkbox" checked={overdueOnly} onChange={(e) => setOverdueOnly(e.target.checked)} />
                Overdue only
              </label>
            </div>
            <div className="flex items-center gap-2">
              <Button size="sm" variant={viewMode === "list" ? "primary" : "outline"} onClick={() => setViewMode("list")}>
                List
              </Button>
              <Button size="sm" variant={viewMode === "board" ? "primary" : "outline"} onClick={() => setViewMode("board")}>
                Board
              </Button>
            </div>
          </Card>

          <Card className="flex flex-wrap items-center gap-2">
            <Input
              placeholder="New task title..."
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              className="flex-1 min-w-48"
            />
            <Input type="date" value={newDue} onChange={(e) => setNewDue(e.target.value)} className="w-40" />
            <Button size="sm" onClick={() => createTask.mutate()} disabled={!newTitle.trim() || createTask.isPending}>
              Add task
            </Button>
          </Card>

          {viewMode === "list" ? (
            <Card className="overflow-x-auto">
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                    <th className="py-2 pr-3">Task</th>
                    <th className="py-2 pr-3">Owner</th>
                    <th className="py-2 pr-3">Priority</th>
                    <th className="py-2 pr-3">Due</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {tasks.map((t) => (
                    <tr key={t.id} className="hover:bg-slate-50">
                      <td className="py-2 pr-3 font-medium text-slate-900">
                        <button onClick={() => setSelectedTaskId(t.id)} className="text-left hover:underline cursor-pointer">
                          {t.title}
                        </button>
                      </td>
                      <td className="py-2 pr-3 text-xs text-slate-600">{t.owner_name || "Unassigned"}</td>
                      <td className="py-2 pr-3">
                        <Badge tone={t.priority === "urgent" ? "rose" : "slate"}>{t.priority}</Badge>
                      </td>
                      <td className="py-2 pr-3 text-xs text-slate-600">{t.due_date}</td>
                      <td className="py-2 pr-3">
                        <Badge tone={statusTone(t.status)}>{t.status}</Badge>
                      </td>
                      <td className="py-2 flex items-center gap-1">
                        <Select
                          aria-label={`Status for ${t.title}`}
                          value={t.status}
                          onChange={(e) => updateTask.mutate({ id: t.id, status: e.target.value, expected_version: t.version })}
                          className="w-32 text-xs py-1"
                        >
                          {statuses.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </Select>
                        {hasRole("manager", "hr") && (
                          <Select
                            aria-label={`Owner for ${t.title}`}
                            value={t.owner_id || ""}
                            onChange={(e) =>
                              updateTask.mutate({ id: t.id, owner_id: e.target.value, expected_version: t.version })
                            }
                            className="w-36 text-xs py-1"
                          >
                            <option value="">Unassigned</option>
                            {(emps?.items || []).map((emp) => (
                              <option key={emp.id} value={emp.id}>
                                {emp.full_name}
                              </option>
                            ))}
                          </Select>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-4">
              {statuses.map((st) => (
                <Card key={st} className="space-y-2 bg-slate-100/70">
                  <div className="text-xs font-semibold uppercase text-slate-600">{st.replace("_", " ")}</div>
                  {tasks
                    .filter((t) => t.status === st)
                    .map((t) => (
                      <div
                        key={t.id}
                        onClick={() => setSelectedTaskId(t.id)}
                        className="rounded-md border border-slate-200 bg-white p-2.5 shadow-2xs cursor-pointer hover:border-indigo-400"
                      >
                        <div className="text-xs font-medium text-slate-900">{t.title}</div>
                        <div className="mt-1 flex items-center justify-between text-[11px] text-slate-500">
                          <span>{t.owner_name || "Unassigned"}</span>
                          <span>{t.due_date}</span>
                        </div>
                      </div>
                    ))}
                </Card>
              ))}
            </div>
          )}

          {taskDetail && (
            <Card className="space-y-3 border-indigo-200">
              <div className="flex items-center justify-between">
                <h3 className="text-base font-semibold text-slate-900">{taskDetail.title}</h3>
                <Button size="sm" variant="ghost" onClick={() => setSelectedTaskId(null)}>
                  Close
                </Button>
              </div>
              <p className="text-xs text-slate-600">{taskDetail.description || "No description."}</p>
              <div className="space-y-2 border-t border-slate-100 pt-2">
                <div className="text-xs font-semibold text-slate-700">Comments (@mention with @emp_diya)</div>
                {(taskDetail.comments || []).map((c: any) => (
                  <div key={c.id} className="rounded bg-slate-50 p-2 text-xs">
                    <span className="font-medium text-slate-900">{c.author_name}: </span>
                    <span className="text-slate-700">{c.body}</span>
                  </div>
                ))}
                <div className="flex gap-2">
                  <Input
                    placeholder="Add comment or @emp_diya..."
                    value={commentBody}
                    onChange={(e) => setCommentBody(e.target.value)}
                  />
                  <Button
                    size="sm"
                    onClick={() => addComment.mutate(taskDetail.id)}
                    disabled={!commentBody.trim() || addComment.isPending}
                  >
                    Post
                  </Button>
                </div>
              </div>
            </Card>
          )}
        </div>
      )}

      {tab === "schedule" && (
        <div className="space-y-4">
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Propose Shift Swap</h2>
            <div className="grid gap-2 sm:grid-cols-3">
              <Select aria-label="Your shift" value={swapProposerId} onChange={(e) => setSwapProposerId(e.target.value)}>
                <option value="">Select your shift...</option>
                {(shiftsData?.items || [])
                  .filter((s) => s.employee_id === user?.employee_id)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.local_date} ({s.work_mode})
                    </option>
                  ))}
              </Select>
              <Select aria-label="Teammate shift" value={swapTargetId} onChange={(e) => setSwapTargetId(e.target.value)}>
                <option value="">Select teammate shift...</option>
                {(shiftsData?.items || [])
                  .filter((s) => s.employee_id !== user?.employee_id && s.team_id === user?.team_id)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.employee_name} — {s.local_date} ({s.work_mode})
                    </option>
                  ))}
              </Select>
              <Button onClick={() => proposeSwap.mutate()} disabled={!swapProposerId || !swapTargetId}>
                Propose swap
              </Button>
            </div>
          </Card>

          <Card className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs uppercase text-slate-500">
                  <th className="py-2 pr-4">Date</th>
                  <th className="py-2 pr-4">Employee</th>
                  <th className="py-2 pr-4">Team</th>
                  <th className="py-2 pr-4">Hours</th>
                  <th className="py-2">Mode</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(shiftsData?.items || []).map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-4 text-xs font-medium">{s.local_date}</td>
                    <td className="py-2 pr-4 text-xs">{s.employee_name}</td>
                    <td className="py-2 pr-4 text-xs text-slate-600">{s.team_name}</td>
                    <td className="py-2 pr-4 text-xs">{s.start_time}–{s.end_time}</td>
                    <td className="py-2">
                      <Badge tone={s.work_mode === "office" ? "indigo" : "slate"}>{s.work_mode}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === "recurring" && (
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Recurring Work Templates</h2>
          <div className="divide-y divide-slate-100 text-sm">
            {(recData?.items || []).map((r) => (
              <div key={r.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="font-medium text-slate-900">{r.title}</div>
                  <div className="text-xs text-slate-500">
                    {r.cadence} · Assignee: {r.assignee_name || "Unassigned"} · Project: {r.project_name}
                  </div>
                </div>
                <Badge tone={r.active ? "green" : "slate"}>{r.active ? "Active" : "Paused"}</Badge>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
