import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, Button, Card, Input, Select, statusTone } from "@/components/ui";

export default function WorkPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [searchParams] = useSearchParams();
  const canManage = hasRole("manager", "hr", "org_admin");

  const [tab, setTab] = useState<"tasks" | "schedule" | "recurring">("tasks");
  const [viewMode, setViewMode] = useState<"list" | "board">("list");
  const [ownerFilter, setOwnerFilter] = useState("");
  const [teamFilter, setTeamFilter] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [scheduleTeamFilter, setScheduleTeamFilter] = useState("");
  const [scheduleDateFilter, setScheduleDateFilter] = useState("");
  const [selectedTaskId, setSelectedTaskId] = useState<string | null>(null);

  // Task creation fields
  const [newTitle, setNewTitle] = useState("");
  const [newDue, setNewDue] = useState("2026-12-19");
  const [newProjectId, setNewProjectId] = useState("");
  const [newPriority, setNewPriority] = useState("medium");
  const [newOwnerId, setNewOwnerId] = useState("");

  const [commentBody, setCommentBody] = useState("");
  const [swapProposerId, setSwapProposerId] = useState("");
  const [swapTargetId, setSwapTargetId] = useState("");

  // Shift edit state
  const [editingShiftId, setEditingShiftId] = useState<string | null>(null);
  const [shiftDate, setShiftDate] = useState("");
  const [shiftStart, setShiftStart] = useState("09:30");
  const [shiftEnd, setShiftEnd] = useState("18:30");
  const [shiftMode, setShiftMode] = useState("office");

  // Recurring creation fields
  const [recTitle, setRecTitle] = useState("");
  const [recProjectId, setRecProjectId] = useState("");
  const [recPriority, setRecPriority] = useState("medium");
  const [recAssigneeId, setRecAssigneeId] = useState("");
  const [recCadence, setRecCadence] = useState("weekly");
  const [recWeekdays, setRecWeekdays] = useState("1");
  const [recDayOfMonth, setRecDayOfMonth] = useState("1");

  const [notice, setNotice] = useState("");

  useEffect(() => {
    const paramTab = searchParams.get("tab");
    const paramTask = searchParams.get("task");
    const paramDate = searchParams.get("date");
    const paramTeam = searchParams.get("team");
    if (paramTask) {
      setTab("tasks");
      setSelectedTaskId(paramTask);
      return;
    }
    if (paramDate || paramTeam) {
      setTab("schedule");
      setScheduleDateFilter(paramDate || "");
      setScheduleTeamFilter(paramTeam || "");
      return;
    }
    if (paramTab === "schedule" || paramTab === "recurring" || paramTab === "tasks") {
      setTab(paramTab);
    }
  }, [searchParams]);

  const { data: tasksData } = useQuery({
    queryKey: ["work-tasks", user?.account_id, ownerFilter, teamFilter, overdueOnly],
    queryFn: () => {
      const p = new URLSearchParams();
      if (ownerFilter) p.set("owner_id", ownerFilter);
      if (teamFilter) p.set("team_id", teamFilter);
      if (overdueOnly) p.set("overdue", "true");
      return apiFetch<{ items: any[] }>(`/api/v1/work/tasks?${p.toString()}`);
    },
    enabled: Boolean(user),
  });

  const { data: teamsData } = useQuery({
    queryKey: ["teams-list", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/people/teams"),
    enabled: Boolean(user),
  });

  const { data: attToday } = useQuery({
    queryKey: ["attendance-today", user?.account_id],
    queryFn: () => apiFetch<{ today_ist: string }>("/api/v1/attendance/days"),
    enabled: Boolean(user),
  });

  const { data: emps } = useQuery({
    queryKey: ["employees-list", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/people/employees?page_size=100"),
    enabled: Boolean(user),
  });

  const { data: projectsData } = useQuery({
    queryKey: ["projects-list", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/work/projects"),
    enabled: Boolean(user),
  });

  useEffect(() => {
    const projects = projectsData?.items || [];
    if (projects.length > 0) {
      if (!newProjectId) setNewProjectId(projects[0].id);
      if (!recProjectId) setRecProjectId(projects[0].id);
    }
  }, [projectsData, newProjectId, recProjectId]);

  useEffect(() => {
    if (user?.employee_id && !newOwnerId) {
      setNewOwnerId(user.employee_id);
    }
  }, [user?.employee_id, newOwnerId]);

  const { data: taskDetail } = useQuery({
    queryKey: ["task-detail", user?.account_id, selectedTaskId],
    queryFn: () => apiFetch<any>(`/api/v1/work/tasks/${selectedTaskId}`),
    enabled: Boolean(user) && Boolean(selectedTaskId),
  });

  const { data: shiftsData } = useQuery({
    queryKey: ["shifts", user?.account_id, scheduleTeamFilter, scheduleDateFilter],
    queryFn: () => {
      const p = new URLSearchParams();
      if (scheduleTeamFilter) p.set("team_id", scheduleTeamFilter);
      if (scheduleDateFilter) {
        p.set("date_from", scheduleDateFilter);
        p.set("date_to", scheduleDateFilter);
      }
      return apiFetch<{ items: any[] }>(`/api/v1/work/shifts?${p.toString()}`);
    },
    enabled: Boolean(user),
  });

  const { data: allShiftsData } = useQuery({
    queryKey: ["shifts", user?.account_id, "all"],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/work/shifts"),
    enabled: Boolean(user) && tab === "schedule",
  });

  const { data: recData } = useQuery({
    queryKey: ["recurring-templates", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/work/recurring-templates"),
    enabled: Boolean(user),
  });

  const createTask = useMutation({
    mutationFn: () => {
      const proj = (projectsData?.items || []).find((p) => p.id === newProjectId);
      return apiFetch("/api/v1/work/tasks", {
        method: "POST",
        body: JSON.stringify({
          project_id: newProjectId || "proj_platform",
          team_id: proj?.team_id || user?.team_id || "team_eng",
          title: newTitle,
          owner_id: newOwnerId || null,
          priority: newPriority,
          due_date: newDue,
        }),
      });
    },
    onSuccess: () => {
      setNewTitle("");
      setNotice("Task created.");
      void qc.invalidateQueries({ queryKey: ["work-tasks"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const updateShift = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/work/shifts/${id}`, {
        method: "PUT",
        body: JSON.stringify({
          local_date: shiftDate,
          start_time: shiftStart,
          end_time: shiftEnd,
          work_mode: shiftMode,
        }),
      }),
    onSuccess: () => {
      setEditingShiftId(null);
      setNotice("Shift updated.");
      void qc.invalidateQueries({ queryKey: ["shifts"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const createRecurring = useMutation({
    mutationFn: () => {
      const proj = (projectsData?.items || []).find((p) => p.id === recProjectId);
      const parsedWeekdays =
        recCadence === "weekly"
          ? recWeekdays
              .split(",")
              .map((s) => Number(s.trim()))
              .filter((n) => !Number.isNaN(n) && n >= 0 && n <= 6)
          : null;
      return apiFetch("/api/v1/work/recurring-templates", {
        method: "POST",
        body: JSON.stringify({
          project_id: recProjectId || "proj_platform",
          team_id: proj?.team_id || user?.team_id || "team_eng",
          title: recTitle,
          priority: recPriority,
          assignee_id: recAssigneeId || null,
          cadence: recCadence,
          weekdays: parsedWeekdays,
          day_of_month: recCadence === "monthly" ? Number(recDayOfMonth) || 1 : null,
        }),
      });
    },
    onSuccess: () => {
      setRecTitle("");
      setNotice("Recurring template created.");
      void qc.invalidateQueries({ queryKey: ["recurring-templates"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const toggleRecurring = useMutation({
    mutationFn: (arg: { id: string; active: boolean }) =>
      apiFetch(`/api/v1/work/recurring-templates/${arg.id}`, {
        method: "PATCH",
        body: JSON.stringify({ active: arg.active }),
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["recurring-templates"] }),
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const runRecurringNow = useMutation({
    mutationFn: () => apiFetch<{ created_tasks: number; ist_date: string }>("/api/v1/integrations/jobs/run", { method: "POST" }),
    onSuccess: (res) => {
      setNotice(`Generated ${res.created_tasks} due recurring task(s) for ${res.ist_date}.`);
      void qc.invalidateQueries({ queryKey: ["work-tasks"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const updateTask = useMutation({
    mutationFn: (arg: { id: string; status?: string; owner_id?: string | null; expected_version: number }) =>
      apiFetch(`/api/v1/work/tasks/${arg.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: arg.status, owner_id: arg.owner_id, expected_version: arg.expected_version }),
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ["work-tasks"] });
      void qc.invalidateQueries({ queryKey: ["task-detail"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const addComment = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/work/tasks/${id}/comments`, { method: "POST", body: JSON.stringify({ body: commentBody }) }),
    onSuccess: () => {
      setCommentBody("");
      void qc.invalidateQueries({ queryKey: ["task-detail"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const proposeSwap = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/swaps", {
        method: "POST",
        body: JSON.stringify({ proposer_shift_id: swapProposerId, target_shift_id: swapTargetId }),
      }),
    onSuccess: () => {
      setSwapProposerId("");
      setSwapTargetId("");
      setNotice("Shift swap proposed to teammate.");
      void qc.invalidateQueries({ queryKey: ["requests-inbox"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const todayIst = attToday?.today_ist || "2026-12-11";
  const swapPool = allShiftsData?.items || shiftsData?.items || [];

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
              <Select aria-label="Filter by team" value={teamFilter} onChange={(e) => setTeamFilter(e.target.value)} className="w-40">
                <option value="">All teams</option>
                {(teamsData?.items || []).map((tm) => (
                  <option key={tm.id} value={tm.id}>
                    {tm.name}
                  </option>
                ))}
              </Select>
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
            <Select aria-label="Task project" value={newProjectId} onChange={(e) => setNewProjectId(e.target.value)} className="w-40">
              {(projectsData?.items || []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </Select>
            <Select aria-label="Task priority" value={newPriority} onChange={(e) => setNewPriority(e.target.value)} className="w-28">
              <option value="low">low</option>
              <option value="medium">medium</option>
              <option value="high">high</option>
              <option value="urgent">urgent</option>
            </Select>
            <Select aria-label="Task assignee" value={newOwnerId} onChange={(e) => setNewOwnerId(e.target.value)} className="w-40">
              <option value="">Unassigned</option>
              {(emps?.items || []).map((e) => (
                <option key={e.id} value={e.id}>
                  {e.full_name}
                </option>
              ))}
            </Select>
            <Input aria-label="Task due date" type="date" value={newDue} onChange={(e) => setNewDue(e.target.value)} className="w-40" />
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
                          disabled={updateTask.isPending}
                          onChange={(e) => updateTask.mutate({ id: t.id, status: e.target.value, expected_version: t.version })}
                          className="w-32 text-xs py-1"
                        >
                          {statuses.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </Select>
                        {canManage && (
                          <Select
                            aria-label={`Owner for ${t.title}`}
                            value={t.owner_id || ""}
                            disabled={updateTask.isPending}
                            onChange={(e) =>
                              updateTask.mutate({ id: t.id, owner_id: e.target.value || null, expected_version: t.version })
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
          <Card className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <Select
                aria-label="Filter schedule by team"
                value={scheduleTeamFilter}
                onChange={(e) => setScheduleTeamFilter(e.target.value)}
                className="w-44 text-xs"
              >
                <option value="">All teams</option>
                {(teamsData?.items || []).map((tm) => (
                  <option key={tm.id} value={tm.id}>
                    {tm.name}
                  </option>
                ))}
              </Select>
              <Input
                aria-label="Filter schedule by date"
                type="date"
                value={scheduleDateFilter}
                onChange={(e) => setScheduleDateFilter(e.target.value)}
                className="w-40 text-xs"
              />
              {(scheduleTeamFilter || scheduleDateFilter) && (
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => {
                    setScheduleTeamFilter("");
                    setScheduleDateFilter("");
                  }}
                >
                  Clear filters
                </Button>
              )}
            </div>
            <span className="text-xs text-slate-500">Showing {shiftsData?.items?.length ?? 0} shift(s)</span>
          </Card>

          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Propose Shift Swap</h2>
            <div className="grid gap-2 sm:grid-cols-3">
              <Select aria-label="Your shift" value={swapProposerId} onChange={(e) => setSwapProposerId(e.target.value)}>
                <option value="">Select your future shift...</option>
                {swapPool
                  .filter((s) => s.employee_id === user?.employee_id && s.local_date > todayIst)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.local_date} ({s.work_mode})
                    </option>
                  ))}
              </Select>
              <Select aria-label="Teammate shift" value={swapTargetId} onChange={(e) => setSwapTargetId(e.target.value)}>
                <option value="">Select teammate future shift...</option>
                {swapPool
                  .filter((s) => s.employee_id !== user?.employee_id && s.team_id === user?.team_id && s.local_date > todayIst)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.employee_name} — {s.local_date} ({s.work_mode})
                    </option>
                  ))}
              </Select>
              <Button onClick={() => proposeSwap.mutate()} disabled={!swapProposerId || !swapTargetId || proposeSwap.isPending}>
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
                  <th className="py-2 pr-4">Mode</th>
                  {canManage && <th className="py-2">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {(shiftsData?.items || []).map((s) => (
                  <tr key={s.id}>
                    <td className="py-2 pr-4 text-xs font-medium">
                      {editingShiftId === s.id ? (
                        <Input aria-label="Shift date" type="date" value={shiftDate} onChange={(e) => setShiftDate(e.target.value)} className="w-36 text-xs py-1" />
                      ) : (
                        s.local_date
                      )}
                    </td>
                    <td className="py-2 pr-4 text-xs">{s.employee_name}</td>
                    <td className="py-2 pr-4 text-xs text-slate-600">{s.team_name}</td>
                    <td className="py-2 pr-4 text-xs">
                      {editingShiftId === s.id ? (
                        <div className="flex items-center gap-1">
                          <Input aria-label="Shift start" value={shiftStart} onChange={(e) => setShiftStart(e.target.value)} className="w-16 text-xs py-1" />
                          <span>–</span>
                          <Input aria-label="Shift end" value={shiftEnd} onChange={(e) => setShiftEnd(e.target.value)} className="w-16 text-xs py-1" />
                        </div>
                      ) : (
                        `${s.start_time}–${s.end_time}`
                      )}
                    </td>
                    <td className="py-2 pr-4">
                      {editingShiftId === s.id ? (
                        <Select aria-label="Shift work mode" value={shiftMode} onChange={(e) => setShiftMode(e.target.value)} className="w-24 text-xs py-1">
                          <option value="office">office</option>
                          <option value="remote">remote</option>
                        </Select>
                      ) : (
                        <Badge tone={s.work_mode === "office" ? "indigo" : "slate"}>{s.work_mode}</Badge>
                      )}
                    </td>
                    {canManage && (
                      <td className="py-2 text-xs">
                        {editingShiftId === s.id ? (
                          <div className="flex gap-1">
                            <Button size="sm" onClick={() => updateShift.mutate(s.id)} disabled={updateShift.isPending}>
                              Save
                            </Button>
                            <Button size="sm" variant="ghost" onClick={() => setEditingShiftId(null)}>
                              Cancel
                            </Button>
                          </div>
                        ) : (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingShiftId(s.id);
                              setShiftDate(s.local_date);
                              setShiftStart(s.start_time);
                              setShiftEnd(s.end_time);
                              setShiftMode(s.work_mode);
                            }}
                          >
                            Edit shift
                          </Button>
                        )}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </div>
      )}

      {tab === "recurring" && (
        <div className="space-y-4">
          {canManage && (
            <Card className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">Create Recurring Work Template</h2>
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6">
                <Input
                  aria-label="Template title"
                  placeholder="Template title..."
                  value={recTitle}
                  onChange={(e) => setRecTitle(e.target.value)}
                  className="lg:col-span-2"
                />
                <Select aria-label="Template project" value={recProjectId} onChange={(e) => setRecProjectId(e.target.value)}>
                  {(projectsData?.items || []).map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </Select>
                <Select aria-label="Template assignee" value={recAssigneeId} onChange={(e) => setRecAssigneeId(e.target.value)}>
                  <option value="">Unassigned</option>
                  {(emps?.items || []).map((e) => (
                    <option key={e.id} value={e.id}>
                      {e.full_name}
                    </option>
                  ))}
                </Select>
                <Select aria-label="Template cadence" value={recCadence} onChange={(e) => setRecCadence(e.target.value)}>
                  <option value="weekly">weekly</option>
                  <option value="monthly">monthly</option>
                </Select>
                {recCadence === "weekly" ? (
                  <Input
                    aria-label="Weekdays (0=Mon..6=Sun)"
                    placeholder="Weekdays e.g. 1,3"
                    value={recWeekdays}
                    onChange={(e) => setRecWeekdays(e.target.value)}
                  />
                ) : (
                  <Input
                    aria-label="Day of month"
                    type="number"
                    min={1}
                    max={28}
                    value={recDayOfMonth}
                    onChange={(e) => setRecDayOfMonth(e.target.value)}
                  />
                )}
              </div>
              <div className="flex items-center gap-2">
                <Select aria-label="Template priority" value={recPriority} onChange={(e) => setRecPriority(e.target.value)} className="w-32">
                  <option value="low">low</option>
                  <option value="medium">medium</option>
                  <option value="high">high</option>
                  <option value="urgent">urgent</option>
                </Select>
                <Button size="sm" onClick={() => createRecurring.mutate()} disabled={!recTitle.trim() || createRecurring.isPending}>
                  Create template
                </Button>
              </div>
            </Card>
          )}

          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-semibold text-slate-900">Recurring Work Templates</h2>
              {canManage && (
                <Button size="sm" variant="outline" onClick={() => runRecurringNow.mutate()} disabled={runRecurringNow.isPending}>
                  Generate due tasks now
                </Button>
              )}
            </div>
            <div className="divide-y divide-slate-100 text-sm">
              {(recData?.items || []).map((r) => (
                <div key={r.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="font-medium text-slate-900">{r.title}</div>
                    <div className="text-xs text-slate-500">
                      {r.cadence} · Priority: {r.priority} · Assignee: {r.assignee_name || "Unassigned"} · Project: {r.project_name}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge tone={r.active ? "green" : "slate"}>{r.active ? "Active" : "Paused"}</Badge>
                    {canManage && (
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={toggleRecurring.isPending}
                        onClick={() => toggleRecurring.mutate({ id: r.id, active: !r.active })}
                      >
                        {r.active ? "Pause" : "Resume"}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        </div>
      )}
    </div>
  );
}
