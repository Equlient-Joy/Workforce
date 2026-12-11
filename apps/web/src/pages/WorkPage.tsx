import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, ClipboardList, Plus, Search } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useRecordSelection } from "@/lib/useRecordSelection";
import { Sheet } from "@/components/DetailPanel";
import { TaskPanel, taskStatuses, type WorkTask, useUpdateTask } from "@/components/RecordPanels";
import { Badge, Button, Card, EmptyState, ErrorState, humanize, Input, LoadingState, PageHeader, Select, statusTone, ViewTabs } from "@/components/ui";

const workViews = [
  { value: "tasks", label: "Tasks" },
  { value: "schedule", label: "Schedule" },
  { value: "recurring", label: "Recurring work" },
] as const;

const taskViews = [{ value: "list", label: "List" }, { value: "board", label: "Board" }] as const;

export default function WorkPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { selected: selectedTaskId, select: selectTask } = useRecordSelection("task");
  const canManage = hasRole("manager", "hr", "org_admin");

  const scheduleTeam = searchParams.get("team") ?? "";
  const scheduleDate = searchParams.get("date") ?? "";
  const linkedTab = scheduleTeam || scheduleDate ? "schedule" : searchParams.get("tab");
  const tab = selectedTaskId ? "tasks" : workViews.find((view) => view.value === linkedTab)?.value ?? "tasks";
  function setTab(value: typeof tab) {
    const next = new URLSearchParams(searchParams);
    next.set("tab", value);
    next.delete("task");
    if (value !== "schedule") {
      next.delete("date");
      next.delete("team");
    }
    setSearchParams(next, { replace: Boolean(selectedTaskId), preventScrollReset: true });
  }
  function filterSchedule(field: "team" | "date", value: string) {
    const next = new URLSearchParams(searchParams);
    next.set("tab", "schedule");
    if (value) next.set(field, value);
    else next.delete(field);
    setSearchParams(next, { replace: true, preventScrollReset: true });
  }
  const [viewMode, setViewMode] = useState<"list" | "board">("list");
  const [ownerFilter, setOwnerFilter] = useState("");
  const [teamFilter, setTeamFilter] = useState("");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  // Task creation fields
  const [newTitle, setNewTitle] = useState("");
  const [newDue, setNewDue] = useState("2026-12-19");
  const [newProjectId, setNewProjectId] = useState("");
  const [newPriority, setNewPriority] = useState("medium");
  const [newOwnerId, setNewOwnerId] = useState<string | null>(null);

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

  const taskQuery = useQuery({
    queryKey: ["work-tasks", user?.account_id, ownerFilter, teamFilter, overdueOnly],
    queryFn: () => {
      const p = new URLSearchParams();
      if (ownerFilter) p.set("owner_id", ownerFilter);
      if (teamFilter) p.set("team_id", teamFilter);
      if (overdueOnly) p.set("overdue", "true");
      return apiFetch<{ items: WorkTask[] }>("/api/v1/work/tasks?" + p.toString());
    },
    enabled: Boolean(user) && tab === "tasks",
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

  const ownerValue = newOwnerId ?? user?.employee_id ?? "";

  const shifts = useQuery({
    queryKey: ["shifts", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/work/shifts"),
    enabled: Boolean(user) && tab === "schedule",
  });
  const { data: teams } = useQuery({
    queryKey: ["teams-list", user?.account_id],
    queryFn: () => apiFetch<{ items: { id: string; name: string }[] }>("/api/v1/people/teams"),
    enabled: Boolean(user) && tab !== "recurring",
  });
  const { data: attendance } = useQuery({
    queryKey: ["attendance-days", user?.account_id, "swap-date"],
    queryFn: () => apiFetch<{ today_ist: string }>("/api/v1/attendance/days"),
    enabled: Boolean(user) && tab === "schedule",
  });
  const scheduleRows = shifts.data?.items.filter((shift) =>
    (!scheduleTeam || shift.team_id === scheduleTeam) && (!scheduleDate || shift.local_date === scheduleDate));
  const futureShifts = shifts.data?.items.filter((shift) => attendance && shift.local_date > attendance.today_ist) ?? [];

  const recurring = useQuery({
    queryKey: ["recurring-templates", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/work/recurring-templates"),
    enabled: Boolean(user) && tab === "recurring",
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
          owner_id: ownerValue || null,
          priority: newPriority,
          due_date: newDue,
        }),
      });
    },
    onSuccess: async () => {
      setNewTitle("");
      setNotice("Task created.");
      await Promise.all([qc.invalidateQueries({ queryKey: ["work-tasks"] }), qc.invalidateQueries({ queryKey: ["my-tasks"] })]);
    },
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
    onError: (error: Error) => setNotice(error.message),
  });

  const runJobs = useMutation({
    mutationFn: () => apiFetch<{ created_tasks: number; ist_date: string }>("/api/v1/integrations/jobs/run", { method: "POST" }),
    onSuccess: (result) => {
      setNotice(`Generated ${result.created_tasks} due recurring tasks for ${result.ist_date}.`);
      void qc.invalidateQueries({ queryKey: ["work-tasks"] });
      void qc.invalidateQueries({ queryKey: ["my-tasks"] });
      void qc.invalidateQueries({ queryKey: ["recurring-templates"] });
    },
    onError: (error: Error) => setNotice(error.message),
  });

  const updateTask = useUpdateTask();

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

  const needle = search.trim().toLowerCase();
  const tasks = taskQuery.data?.items.filter((task) => (!statusFilter || task.status === statusFilter) &&
    (!needle || [task.title, task.owner_name].some((value) => value?.toLowerCase().includes(needle)))) ?? [];

  function taskRow(task: WorkTask, board = false) {
    return (
      <button type="button" id={"work-" + task.id} className={board ? "board-task" : "record-row"} aria-expanded={selectedTaskId === task.id} onClick={() => selectTask(task.id)}>
        {!board && <span className="tile-icon"><ClipboardList size={17} aria-hidden /></span>}
        <span className="record-copy"><strong>{task.title}</strong><small>{task.owner_name || "Unassigned"}{task.due_date && " · Due " + task.due_date}{task.priority && " · " + humanize(task.priority) + " priority"}</small></span>
        {!board && <Badge tone={statusTone(task.status)}>{humanize(task.status)}</Badge>}
        <ArrowUpRight size={16} aria-hidden className="row-arrow" />
      </button>
    );
  }

  return (
    <div className="page-flow">
      <PageHeader title="Work" description="Track tasks, coordinate shifts, and schedule recurring work." actions={tab === "tasks" && (
        <Sheet title="New task" trigger={<Button type="button" onClick={() => createTask.reset()}><Plus size={17} aria-hidden /> New task</Button>}>
          {(close) => <form className="stacked-form" onSubmit={(event) => {
            event.preventDefault();
            if (newTitle.trim()) createTask.mutate(undefined, { onSuccess: close });
          }}>
            <label>Title<Input required value={newTitle} onChange={(event) => setNewTitle(event.target.value)} /></label>
            <label>Project<Select required value={newProjectId} onChange={(event) => setNewProjectId(event.target.value)}>
              {(projectsData?.items ?? []).map((project) => <option key={project.id} value={project.id}>{project.name}</option>)}
            </Select></label>
            <label>Priority<Select value={newPriority} onChange={(event) => setNewPriority(event.target.value)}>
              {["low", "medium", "high", "urgent"].map((priority) => <option key={priority} value={priority}>{humanize(priority)}</option>)}
            </Select></label>
            <label>Assignee<Select value={ownerValue} onChange={(event) => setNewOwnerId(event.target.value)}>
              <option value="">Unassigned</option>
              {(emps?.items ?? []).map((employee) => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}
            </Select></label>
            <label>Due date<Input required type="date" value={newDue} onChange={(event) => setNewDue(event.target.value)} /></label>
            {createTask.isError && <ErrorState title={createTask.error.message} />}
            <Button type="submit" className="justify-self-start" disabled={!newTitle.trim() || !newProjectId || createTask.isPending}>Add task</Button>
          </form>}
        </Sheet>
      )} />

      <ViewTabs label="Work sections" options={workViews} value={tab} onChange={setTab} />
      {notice && <p role="status" className="form-note">{notice}</p>}
      {tab === "tasks" && (
        <div className={selectedTaskId ? "list-detail has-detail" : "list-detail"}>
          <div className="grid gap-3 min-w-0">
            <Card className="toolbar">
              <h2 id="work-list" tabIndex={-1}>Tasks {taskQuery.data && <span className="count">{tasks.length}</span>}</h2>
              <ViewTabs label="Task layout" options={taskViews} value={viewMode} onChange={setViewMode} />
              <div className="filter-row">
                <label className="search-field"><Search size={17} aria-hidden /><Input aria-label="Search tasks" type="search" placeholder="Search tasks" value={search} onChange={(event) => setSearch(event.target.value)} /></label>
                <Select aria-label="Filter by owner" value={ownerFilter} onChange={(event) => setOwnerFilter(event.target.value)}>
                  <option value="">All owners</option>
                  <option value="unassigned">Unassigned</option>
                  {(emps?.items ?? []).map((employee) => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}
                </Select>
                <Select aria-label="Filter by team" value={teamFilter} onChange={(event) => setTeamFilter(event.target.value)}>
                  <option value="">All teams</option>
                  {teams?.items.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
                </Select>
                <Select aria-label="Filter by status" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)}>
                  <option value="">All statuses</option>
                  {taskStatuses.map((status) => <option key={status} value={status}>{humanize(status)}</option>)}
                </Select>
                <label className="check-label"><input type="checkbox" checked={overdueOnly} onChange={(event) => setOverdueOnly(event.target.checked)} /> Overdue only</label>
              </div>
            </Card>
            {taskQuery.isPending && <Card><LoadingState label="Loading tasks…" /></Card>}
            {taskQuery.isError && <Card><ErrorState title={taskQuery.error.message} onRetry={() => void taskQuery.refetch()} /></Card>}
            {updateTask.isError && <Card><ErrorState title={updateTask.error.message} /></Card>}
            {taskQuery.isSuccess && !tasks.length && <Card><EmptyState title="No matching tasks" description="Try a different search or filter." /></Card>}
            {viewMode === "list" && tasks.length > 0 && <Card className="list-card">
              <ul className="record-list">
                {tasks.map((task) => <li key={task.id}>
                  <div className="record-with-controls">
                    {taskRow(task)}
                    {canManage && (task.team_id === user?.team_id || hasRole("hr", "org_admin")) && <Select
                      aria-label={"Reassign " + task.title}
                      className="reassign-control"
                      value={task.owner_id ?? ""}
                      disabled={updateTask.isPending}
                      onChange={(event) => updateTask.mutate({ id: task.id, owner_id: event.target.value, expected_version: task.version })}
                    >
                      <option value="" disabled>Unassigned</option>
                      {(emps?.items ?? []).map((employee) => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}
                    </Select>}
                  </div>
                </li>)}
              </ul>
            </Card>}
            {viewMode === "board" && tasks.length > 0 && <div className="task-board">
              {(statusFilter ? [statusFilter] : taskStatuses).map((status) => {
                const matches = tasks.filter((task) => task.status === status);
                return <section className="board-lane" key={status} aria-label={humanize(status)}>
                  <h3><Badge tone={statusTone(status)}>{humanize(status)}</Badge><span className="count">{matches.length}</span></h3>
                  {matches.map((task) => <div key={task.id}>{taskRow(task, true)}</div>)}
                  {!matches.length && <p>No tasks</p>}
                </section>;
              })}
            </div>}
          </div>
          {selectedTaskId && <TaskPanel key={selectedTaskId} id={selectedTaskId} onClose={() => selectTask("")} returnFocusId={"work-" + selectedTaskId} fallbackFocusId="work-list" />}
        </div>
      )}

      {tab === "schedule" && (
        <div className="page-flow">
          {shifts.isPending && <Card><LoadingState label="Loading schedule…" /></Card>}
          {shifts.isError && <Card><ErrorState title={shifts.error.message} onRetry={() => void shifts.refetch()} /></Card>}
          <Card className="space-y-3">
            <h2 className="section-heading">Propose a shift swap</h2>
            <div className="grid gap-2 sm:grid-cols-3">
              <Select aria-label="Your shift" value={swapProposerId} onChange={(e) => setSwapProposerId(e.target.value)}>
                <option value="">Select your shift...</option>
                {futureShifts
                  .filter((s) => s.employee_id === user?.employee_id)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.local_date} ({s.work_mode})
                    </option>
                  ))}
              </Select>
              <Select aria-label="Teammate shift" value={swapTargetId} onChange={(e) => setSwapTargetId(e.target.value)}>
                <option value="">Select teammate shift...</option>
                {futureShifts
                  .filter((s) => s.employee_id !== user?.employee_id && s.team_id === user?.team_id)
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

          <Card className="space-y-3 overflow-x-auto">
            <h2 className="section-heading">Team schedule</h2>
            <div className="filter-row">
              <Select aria-label="Filter schedule by team" value={scheduleTeam} onChange={(event) => filterSchedule("team", event.target.value)}>
                <option value="">All teams</option>
                {teams?.items.map((team) => <option key={team.id} value={team.id}>{team.name}</option>)}
              </Select>
              <Input aria-label="Filter schedule by date" type="date" value={scheduleDate} onChange={(event) => filterSchedule("date", event.target.value)} />
            </div>
            {scheduleRows?.length === 0 && <EmptyState title="No shifts match these filters" />}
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
                {(scheduleRows || []).map((s) => (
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
        <div className="page-flow">
          {recurring.isPending && <Card><LoadingState label="Loading recurring work…" /></Card>}
          {recurring.isError && <Card><ErrorState title={recurring.error.message} onRetry={() => void recurring.refetch()} /></Card>}
          {canManage && (
            <Card className="space-y-3">
              <h2 className="section-heading">Create a recurring template</h2>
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
            <div className="flex items-center justify-between gap-2">
              <h2 className="section-heading">Recurring work templates</h2>
              {canManage && <Button size="sm" variant="outline" onClick={() => runJobs.mutate()} disabled={runJobs.isPending}>Run due jobs</Button>}
            </div>
            {recurring.data?.items.length === 0 && <EmptyState title="No recurring templates" />}
            <div className="divide-y divide-slate-100 text-sm">
              {(recurring.data?.items || []).map((r) => (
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
