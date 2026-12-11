import { useEffect, useId, useMemo, useState, type ChangeEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, CalendarClock, CheckCircle2, ClipboardCheck, FileText, Network, Plus, Search, ShieldCheck, UserCheck, Users } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useRecordSelection } from "@/lib/useRecordSelection";
import { DetailPanel, Sheet } from "@/components/DetailPanel";
import { Avatar, Badge, Button, Card, EmptyState, ErrorState, humanize, Input, LoadingState, PageHeader, Select, statusTone, ViewTabs } from "@/components/ui";

const peopleViews = [
  { value: "directory", label: "Directory" },
  { value: "org-chart", label: "Org chart" },
  { value: "attendance", label: "Attendance" },
  { value: "lifecycle", label: "Lifecycle" },
  { value: "policies", label: "Policies" },
  { value: "reviews", label: "Reviews" },
] as const;

type PeopleTab = (typeof peopleViews)[number]["value"];

interface TeamRow {
  id: string;
  name: string;
  lead_name?: string | null;
  active_members?: number;
}

interface EmployeeRow {
  id: string;
  team_id: string;
  team_name: string;
  employee_code: string;
  full_name: string;
  email: string;
  title: string;
  manager_id: string | null;
  manager_name?: string | null;
  start_date: string;
  end_date: string | null;
  status: string;
  phone: string | null;
  work_location: string;
}

interface EmployeeDetail extends EmployeeRow {
  role_assignments?: { role: string; scope_type?: string; scope_id?: string | null }[];
}

interface OrgNode {
  id: string;
  full_name: string;
  title: string;
  team_id: string;
  team_name: string;
  manager_id: string | null;
  status: string;
}

interface AttendanceDayRow {
  id: string;
  local_date: string;
  work_mode: string;
  clock_in_utc: string | null;
  clock_out_utc: string | null;
  status: string;
}

interface LeaveBalanceRow {
  id: string;
  leave_type: string;
  remaining_days: number;
  used_days: number;
  allocated_days: number;
}

interface LeaveRequestRow {
  request_id: string;
  employee_id: string;
  employee_name: string;
  leave_type: string;
  start_date: string;
  end_date: string;
  days_charged: number;
  private_note?: string | null;
  status: string;
}

interface LifecycleTemplateRow {
  id: string;
  name: string;
  kind: string;
}

interface LifecycleTaskRow {
  id: string;
  category: string;
  title: string;
  due_date: string;
  completed_at: string | null;
}

interface LifecycleInstanceRow {
  id: string;
  employee_name: string;
  kind: string;
  anchor_date: string;
  template_name: string;
  active_equipment_loans?: { asset_tag: string; asset_name: string }[];
  tasks: LifecycleTaskRow[];
}

interface PolicyVersionRow {
  id: string;
  version_label: string;
  summary: string;
  attachment_id: string | null;
  acknowledged_by_me: boolean;
}

interface PolicyRow {
  id: string;
  title: string;
  versions: PolicyVersionRow[];
}

interface PolicyAckRow {
  employee_id: string;
  full_name: string;
  acknowledged_at: string | null;
}

interface ReviewRow {
  id: string;
  cycle_id: string;
  cycle_name: string;
  employee_id: string;
  employee_name: string;
  reviewer_name: string;
  goals_json?: string | null;
  outcomes_text?: string | null;
  manager_feedback?: string | null;
  evidence_task_ids_json?: string | null;
  rating?: string | null;
  status: string;
}

interface TaskEvidenceRow {
  id: string;
  title: string;
  owner_id: string | null;
}

function istToUtcIso(dateStr: string, hhmm: string): string {
  const [y, m, d] = dateStr.split("-").map(Number);
  const [hh, mm] = hhmm.split(":").map(Number);
  const utcMs = Date.UTC(y, m - 1, d, hh - 5, mm - 30);
  return new Date(utcMs).toISOString().replace(/\.\d{3}Z$/, "Z");
}

function errorMessage(err: unknown): string {
  if (err instanceof ApiError) return err.detail || err.message;
  if (err instanceof Error) return err.message;
  return "Request failed";
}

function AddEmployeeSheet({
  teams,
  employees,
  onCreated,
}: {
  teams: TeamRow[];
  employees: EmployeeRow[];
  onCreated: (message: string) => void;
}) {
  const qc = useQueryClient();
  const baseId = useId();
  const [empCode, setEmpCode] = useState("");
  const [empName, setEmpName] = useState("");
  const [empEmail, setEmpEmail] = useState("");
  const [empTitle, setEmpTitle] = useState("");
  const [empTeamId, setEmpTeamId] = useState("");
  const [empManagerId, setEmpManagerId] = useState("");
  const [empStartDate, setEmpStartDate] = useState("2026-12-15");

  const resolvedTeamId = empTeamId || teams[0]?.id || "";

  const createEmp = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/people/employees", {
        method: "POST",
        body: JSON.stringify({
          employee_code: empCode.trim(),
          full_name: empName.trim(),
          email: empEmail.trim(),
          title: empTitle.trim(),
          team_id: resolvedTeamId,
          manager_id: empManagerId || null,
          start_date: empStartDate,
        }),
      }),
    onSuccess: async () => {
      setEmpCode("");
      setEmpName("");
      setEmpEmail("");
      setEmpTitle("");
      setEmpManagerId("");
      onCreated("Employee added to directory.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["directory"] }),
        qc.invalidateQueries({ queryKey: ["employees-list"] }),
        qc.invalidateQueries({ queryKey: ["org-chart"] }),
      ]);
    },
  });

  return (
    <Sheet
      title="Add employee"
      description="Create a new employee profile in the directory."
      trigger={
        <Button type="button">
          <Plus size={16} aria-hidden />
          Add employee
        </Button>
      }
    >
      {(close) => (
        <form
          className="stacked-form"
          aria-label="Add employee"
          onSubmit={(event) => {
            event.preventDefault();
            createEmp.mutate(undefined, { onSuccess: () => close() });
          }}
        >
          <div>
            <label htmlFor={`${baseId}-code`}>Employee code</label>
            <Input
              id={`${baseId}-code`}
              required
              placeholder="e.g. EMP-019"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              value={empCode}
              onChange={(event) => setEmpCode(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor={`${baseId}-name`}>Full name</label>
            <Input
              id={`${baseId}-name`}
              required
              autoComplete="name"
              placeholder="Full name"
              value={empName}
              onChange={(event) => setEmpName(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor={`${baseId}-email`}>Email</label>
            <Input
              id={`${baseId}-email`}
              type="email"
              required
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="name@company.com"
              value={empEmail}
              onChange={(event) => setEmpEmail(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor={`${baseId}-title`}>Job title</label>
            <Input
              id={`${baseId}-title`}
              required
              placeholder="e.g. Senior Engineer"
              value={empTitle}
              onChange={(event) => setEmpTitle(event.target.value)}
            />
          </div>
          <div>
            <label htmlFor={`${baseId}-team`}>Team</label>
            <Select
              id={`${baseId}-team`}
              required
              value={resolvedTeamId}
              onChange={(event) => setEmpTeamId(event.target.value)}
            >
              {teams.map((team) => (
                <option key={team.id} value={team.id}>
                  {team.name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor={`${baseId}-manager`}>Manager</label>
            <Select
              id={`${baseId}-manager`}
              value={empManagerId}
              onChange={(event) => setEmpManagerId(event.target.value)}
            >
              <option value="">No manager</option>
              {employees.map((mgr) => (
                <option key={mgr.id} value={mgr.id}>
                  {mgr.full_name}
                </option>
              ))}
            </Select>
          </div>
          <div>
            <label htmlFor={`${baseId}-start`}>Start date</label>
            <Input
              id={`${baseId}-start`}
              type="date"
              required
              value={empStartDate}
              onChange={(event) => setEmpStartDate(event.target.value)}
            />
          </div>
          {createEmp.isError && <ErrorState title={errorMessage(createEmp.error)} />}
          <div className="flex flex-wrap justify-end gap-2 pt-2">
            <Button type="button" variant="ghost" onClick={close} disabled={createEmp.isPending}>
              Cancel
            </Button>
            <Button type="submit" disabled={createEmp.isPending}>
              Create employee
            </Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

function EmployeePanel({
  id,
  teams,
  employees,
  isHrAdmin,
  canInspectAttendance,
  currentEmployeeId,
  onClose,
  onInspectAttendance,
  onNotice,
}: {
  id: string;
  teams: TeamRow[];
  employees: EmployeeRow[];
  isHrAdmin: boolean;
  canInspectAttendance: boolean;
  currentEmployeeId: string;
  onClose: () => void;
  onInspectAttendance: (empId: string) => void;
  onNotice: (message: string, isError?: boolean) => void;
}) {
  const { user } = useAuth();
  const qc = useQueryClient();
  const editBaseId = useId();
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState("");
  const [editTeamId, setEditTeamId] = useState("");
  const [editManagerId, setEditManagerId] = useState("");
  const [editLocation, setEditLocation] = useState("");

  const detailKey = ["employee-detail", user?.account_id, id];
  const profileQuery = useQuery({
    queryKey: detailKey,
    queryFn: ({ signal }) => apiFetch<EmployeeDetail>(`/api/v1/people/employees/${encodeURIComponent(id)}`, { signal }),
    enabled: Boolean(user) && Boolean(id),
  });

  const record = profileQuery.data;

  useEffect(() => {
    setIsEditing(false);
  }, [id]);

  const startEditing = () => {
    if (!record) return;
    setEditTitle(record.title || "");
    setEditTeamId(record.team_id || "");
    setEditManagerId(record.manager_id || "");
    setEditLocation(record.work_location || "");
    setIsEditing(true);
  };

  const updateEmp = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/people/employees/${encodeURIComponent(id)}`, {
        method: "PATCH",
        body: JSON.stringify({
          title: editTitle.trim(),
          team_id: editTeamId,
          manager_id: editManagerId || null,
          work_location: editLocation.trim(),
        }),
      }),
    onSuccess: async () => {
      setIsEditing(false);
      onNotice("Employee profile updated.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["directory"] }),
        qc.invalidateQueries({ queryKey: ["employees-list"] }),
        qc.invalidateQueries({ queryKey: ["org-chart"] }),
        qc.invalidateQueries({ queryKey: detailKey }),
      ]);
    },
    onError: (err: ApiError) => onNotice(err.detail || err.message, true),
  });

  const archiveEmp = useMutation({
    mutationFn: () => apiFetch(`/api/v1/people/employees/${encodeURIComponent(id)}/archive`, { method: "POST" }),
    onSuccess: async () => {
      onNotice("Employee archived and sessions revoked.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["directory"] }),
        qc.invalidateQueries({ queryKey: ["employees-list"] }),
        qc.invalidateQueries({ queryKey: ["org-chart"] }),
        qc.invalidateQueries({ queryKey: detailKey }),
      ]);
    },
    onError: (err: ApiError) => onNotice(err.detail || err.message, true),
  });

  return (
    <DetailPanel
      title={record ? `${record.full_name} (${record.employee_code})` : "Employee details"}
      onClose={onClose}
      returnFocusId={"people-emp-" + id}
      fallbackFocusId="people-directory"
    >
      {profileQuery.isPending && <LoadingState label="Loading employee profile…" />}
      {profileQuery.isError && (
        <ErrorState
          title={errorMessage(profileQuery.error)}
          onRetry={() => void profileQuery.refetch()}
        />
      )}
      {record && (
        <div className="grid gap-4 text-sm">
          <div className="flex items-start gap-3">
            <Avatar name={record.full_name} size="lg" variant={record.status === "archived" ? "warm" : "teal"} />
            <div className="min-w-0 flex-1 grid gap-1">
              <p className="font-semibold text-ink">{record.title}</p>
              <p className="text-xs text-muted">
                {record.team_name} · {record.work_location || "Remote"}
              </p>
              <div className="pt-0.5">
                <Badge tone={statusTone(record.status)}>{humanize(record.status)}</Badge>
              </div>
            </div>
          </div>

          <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-line pt-4">
            <div className="grid gap-0.5">
              <dt className="text-xs font-semibold text-muted">Email</dt>
              <dd className="break-all">{record.email}</dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-xs font-semibold text-muted">Manager</dt>
              <dd>{record.manager_name || "None"}</dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-xs font-semibold text-muted">Phone</dt>
              <dd>{record.phone || "—"}</dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-xs font-semibold text-muted">Start date</dt>
              <dd>{record.start_date}</dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-xs font-semibold text-muted">End date</dt>
              <dd>{record.end_date || "Active"}</dd>
            </div>
            <div className="grid gap-0.5">
              <dt className="text-xs font-semibold text-muted">Code</dt>
              <dd>{record.employee_code}</dd>
            </div>
          </dl>

          {record.role_assignments && record.role_assignments.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 border-t border-line pt-3">
              <span className="text-xs font-semibold text-muted mr-1">Roles</span>
              {record.role_assignments.map((ra, idx) => (
                <Badge key={`${ra.role}-${idx}`} tone="slate">
                  {ra.role}
                </Badge>
              ))}
            </div>
          )}

          {(canInspectAttendance || isHrAdmin) && !isEditing && (
            <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
              {canInspectAttendance && (
                <Button type="button" size="sm" variant="outline" onClick={() => onInspectAttendance(record.id)}>
                  View attendance
                </Button>
              )}
              {isHrAdmin && (
                <Button type="button" size="sm" variant="outline" onClick={startEditing}>
                  Edit
                </Button>
              )}
              {isHrAdmin && record.status === "active" && record.id !== currentEmployeeId && (
                <Button
                  type="button"
                  size="sm"
                  variant="danger"
                  disabled={archiveEmp.isPending}
                  onClick={() => archiveEmp.mutate()}
                >
                  Archive
                </Button>
              )}
            </div>
          )}

          {isHrAdmin && isEditing && (
            <form
              className="stacked-form border-t border-line pt-4"
              aria-label={`Edit ${record.full_name}`}
              onSubmit={(event) => {
                event.preventDefault();
                updateEmp.mutate();
              }}
            >
              <h3 className="font-semibold text-ink">Edit profile</h3>
              <div>
                <label htmlFor={`${editBaseId}-title`}>Title</label>
                <Input
                  id={`${editBaseId}-title`}
                  required
                  value={editTitle}
                  onChange={(event) => setEditTitle(event.target.value)}
                />
              </div>
              <div>
                <label htmlFor={`${editBaseId}-team`}>Team</label>
                <Select
                  id={`${editBaseId}-team`}
                  required
                  value={editTeamId}
                  onChange={(event) => setEditTeamId(event.target.value)}
                >
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </Select>
              </div>
              <div>
                <label htmlFor={`${editBaseId}-manager`}>Manager</label>
                <Select
                  id={`${editBaseId}-manager`}
                  value={editManagerId}
                  onChange={(event) => setEditManagerId(event.target.value)}
                >
                  <option value="">None</option>
                  {employees
                    .filter((m) => m.id !== record.id)
                    .map((mgr) => (
                      <option key={mgr.id} value={mgr.id}>
                        {mgr.full_name}
                      </option>
                    ))}
                </Select>
              </div>
              <div>
                <label htmlFor={`${editBaseId}-location`}>Work location</label>
                <Input
                  id={`${editBaseId}-location`}
                  value={editLocation}
                  onChange={(event) => setEditLocation(event.target.value)}
                />
              </div>
              {updateEmp.isError && (
                <ErrorState title={errorMessage(updateEmp.error)} />
              )}
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" disabled={updateEmp.isPending}>
                  Save
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  disabled={updateEmp.isPending}
                  onClick={() => setIsEditing(false)}
                >
                  Cancel
                </Button>
              </div>
            </form>
          )}
          {archiveEmp.isError && (
            <ErrorState title={errorMessage(archiveEmp.error)} />
          )}
        </div>
      )}
    </DetailPanel>
  );
}

export default function PeoplePage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const { selected: selectedEmpId, select: selectEmp } = useRecordSelection("emp");

  const isHrAdmin = hasRole("hr", "org_admin");
  const canInspectOthersAttendance = hasRole("manager", "hr", "finance", "org_admin");
  const canEditReviews = hasRole("manager", "hr");

  const tab: PeopleTab = selectedEmpId
    ? "directory"
    : peopleViews.find((view) => view.value === searchParams.get("tab"))?.value ?? "directory";

  function setTab(value: PeopleTab) {
    const next = new URLSearchParams(searchParams);
    next.set("tab", value);
    next.delete("emp");
    setSearchParams(next, { replace: Boolean(selectedEmpId), preventScrollReset: true });
  }

  const formIds = useId();

  // Directory filters
  const [search, setSearch] = useState("");
  const [teamFilter, setTeamFilter] = useState("");

  // Feedback banner
  const [notice, setNotice] = useState<{ text: string; isError?: boolean } | null>(null);
  const showNotice = (text: string, isError = false) => setNotice({ text, isError });

  // Attendance & leave state
  const [attEmpId, setAttEmpId] = useState("");
  const [corrDate, setCorrDate] = useState("2026-12-08");
  const [corrInTime, setCorrInTime] = useState("09:30");
  const [corrOutTime, setCorrOutTime] = useState("18:30");
  const [corrMode, setCorrMode] = useState("office");
  const [corrReason, setCorrReason] = useState("Badge reader offline");

  // Lifecycle create state
  const [lifeTemplateId, setLifeTemplateId] = useState("");
  const [lifeEmployeeId, setLifeEmployeeId] = useState("");
  const [lifeAnchorDate, setLifeAnchorDate] = useState("2026-12-15");

  // Policy publish & ack matrix state
  const [polId, setPolId] = useState("");
  const [polVersionLabel, setPolVersionLabel] = useState("v2.1");
  const [polSummary, setPolSummary] = useState("");
  const [polAttachmentId, setPolAttachmentId] = useState<string | null>(null);
  const [polAttachmentName, setPolAttachmentName] = useState("");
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
    if (user?.employee_id && !attEmpId) {
      setAttEmpId(user.employee_id);
    }
  }, [user?.employee_id, attEmpId]);

  const directoryQuery = useQuery({
    queryKey: ["directory", user?.account_id, search],
    queryFn: () =>
      apiFetch<{ items: EmployeeRow[]; total?: number }>(
        `/api/v1/people/employees?q=${encodeURIComponent(search)}&page_size=100`,
      ),
    enabled: Boolean(user),
  });

  const allEmployeesQuery = useQuery({
    queryKey: ["employees-list", user?.account_id],
    queryFn: () => apiFetch<{ items: EmployeeRow[] }>("/api/v1/people/employees?page_size=100"),
    enabled: Boolean(user),
  });

  const teamsQuery = useQuery({
    queryKey: ["teams-list", user?.account_id],
    queryFn: () => apiFetch<{ items: TeamRow[] }>("/api/v1/people/teams"),
    enabled: Boolean(user),
  });

  const orgChartQuery = useQuery({
    queryKey: ["org-chart", user?.account_id],
    queryFn: () => apiFetch<{ nodes: OrgNode[] }>("/api/v1/people/org-chart"),
    enabled: Boolean(user) && tab === "org-chart",
  });

  const targetAttEmpId = attEmpId || user?.employee_id || "";
  const attQuery = useQuery({
    queryKey: ["my-attendance", user?.account_id, targetAttEmpId],
    queryFn: () =>
      apiFetch<{ items: AttendanceDayRow[]; missing_dates: string[]; today_ist: string }>(
        `/api/v1/attendance/days?employee_id=${encodeURIComponent(targetAttEmpId)}`,
      ),
    enabled: Boolean(user) && Boolean(targetAttEmpId) && tab === "attendance",
  });

  const leaveBalancesQuery = useQuery({
    queryKey: ["leave-balances", user?.account_id, targetAttEmpId],
    queryFn: () =>
      apiFetch<{ items: LeaveBalanceRow[] }>(`/api/v1/leave/balances?employee_id=${encodeURIComponent(targetAttEmpId)}`),
    enabled: Boolean(user) && Boolean(targetAttEmpId) && tab === "attendance",
  });

  const leavesQuery = useQuery({
    queryKey: ["my-leaves", user?.account_id],
    queryFn: () => apiFetch<{ items: LeaveRequestRow[] }>("/api/v1/leave/requests"),
    enabled: Boolean(user) && tab === "attendance",
  });

  const lifecycleQuery = useQuery({
    queryKey: ["lifecycle", user?.account_id],
    queryFn: () => apiFetch<{ items: LifecycleInstanceRow[] }>("/api/v1/lifecycle/instances"),
    enabled: Boolean(user) && tab === "lifecycle",
  });

  const lifeTemplatesQuery = useQuery({
    queryKey: ["lifecycle-templates", user?.account_id],
    queryFn: () => apiFetch<{ items: LifecycleTemplateRow[] }>("/api/v1/lifecycle/templates"),
    enabled: Boolean(user) && isHrAdmin && tab === "lifecycle",
  });

  const policiesQuery = useQuery({
    queryKey: ["policies", user?.account_id],
    queryFn: () => apiFetch<{ items: PolicyRow[] }>("/api/v1/policies"),
    enabled: Boolean(user) && tab === "policies",
  });

  const ackMatrixQuery = useQuery({
    queryKey: ["policy-acks", user?.account_id, ackMatrixVersionId],
    queryFn: () => apiFetch<{ items: PolicyAckRow[] }>(`/api/v1/policies/versions/${ackMatrixVersionId}/acknowledgements`),
    enabled: Boolean(user) && isHrAdmin && Boolean(ackMatrixVersionId) && tab === "policies",
  });

  const reviewsQuery = useQuery({
    queryKey: ["reviews", user?.account_id],
    queryFn: () => apiFetch<{ items: ReviewRow[] }>("/api/v1/reviews"),
    enabled: Boolean(user) && tab === "reviews",
  });

  const tasksDataQuery = useQuery({
    queryKey: ["work-tasks-evidence", user?.account_id],
    queryFn: () => apiFetch<{ items: TaskEvidenceRow[] }>("/api/v1/work/tasks?page_size=100"),
    enabled: Boolean(user) && tab === "reviews" && canEditReviews,
  });

  const allEmployees = allEmployeesQuery.data?.items ?? directoryQuery.data?.items ?? [];
  const teams = teamsQuery.data?.items ?? [];

  useEffect(() => {
    const tplList = lifeTemplatesQuery.data?.items || [];
    if (tplList.length > 0 && !lifeTemplateId) setLifeTemplateId(tplList[0].id);
    if (allEmployees.length > 0 && !lifeEmployeeId) setLifeEmployeeId(allEmployees[0].id);
  }, [lifeTemplatesQuery.data, allEmployees, lifeTemplateId, lifeEmployeeId]);

  useEffect(() => {
    const pList = policiesQuery.data?.items || [];
    if (pList.length > 0 && !polId) setPolId(pList[0].id);
  }, [policiesQuery.data, polId]);

  useEffect(() => {
    if (allEmployees.length > 0 && !newRevEmpId) setNewRevEmpId(allEmployees[0].id);
  }, [allEmployees, newRevEmpId]);

  const submitCorrection = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/attendance/corrections", {
        method: "POST",
        body: JSON.stringify({
          local_date: corrDate,
          requested_clock_in_utc: istToUtcIso(corrDate, corrInTime),
          requested_clock_out_utc: istToUtcIso(corrDate, corrOutTime),
          requested_mode: corrMode,
          reason: corrReason.trim(),
        }),
      }),
    onSuccess: async () => {
      showNotice("Attendance correction submitted.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["requests-inbox"] }),
        qc.invalidateQueries({ queryKey: ["my-attendance"] }),
      ]);
    },
    onError: (e: ApiError) => showNotice(e.detail || e.message, true),
  });

  const withdrawLeave = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/leave/requests/${id}/withdraw`, { method: "POST" }),
    onSuccess: async () => {
      showNotice("Leave request withdrawn.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["my-leaves"] }),
        qc.invalidateQueries({ queryKey: ["requests-inbox"] }),
      ]);
    },
    onError: (e: ApiError) => showNotice(e.detail || e.message, true),
  });

  const cancelLeave = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/leave/requests/${id}/cancel`, { method: "POST" }),
    onSuccess: async () => {
      showNotice("Approved leave cancelled and balance restored.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["my-leaves"] }),
        qc.invalidateQueries({ queryKey: ["leave-balances"] }),
        qc.invalidateQueries({ queryKey: ["requests-inbox"] }),
      ]);
    },
    onError: (e: ApiError) => showNotice(e.detail || e.message, true),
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
      showNotice("Lifecycle checklist started.");
      void qc.invalidateQueries({ queryKey: ["lifecycle"] });
    },
    onError: (e: ApiError) => showNotice(e.detail || e.message, true),
  });

  const completeLifeTask = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/lifecycle/tasks/${id}/complete`, { method: "POST" }),
    onSuccess: () => {
      showNotice("Checklist task completed.");
      void qc.invalidateQueries({ queryKey: ["lifecycle"] });
    },
    onError: (e: ApiError) => showNotice(e.detail || e.message, true),
  });

  const uploadPolicyFile = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("owner_type", "policy");
      fd.append("owner_id", polId || "pol_handbook");
      const res = await apiFetch<{ id: string }>("/api/v1/attachments", { method: "POST", body: fd });
      setPolAttachmentId(res.id);
      setPolAttachmentName(file.name);
      showNotice(`Attached ${file.name}.`);
    } catch (err) {
      showNotice(err instanceof ApiError ? err.detail : "File upload failed", true);
    }
  };

  const publishPolicyVersion = useMutation({
    mutationFn: () =>
      apiFetch(`/api/v1/policies/${polId}/versions`, {
        method: "POST",
        body: JSON.stringify({
          version_label: polVersionLabel.trim(),
          summary: polSummary.trim(),
          attachment_id: polAttachmentId,
        }),
      }),
    onSuccess: () => {
      setPolSummary("");
      setPolAttachmentId(null);
      setPolAttachmentName("");
      showNotice("Policy version published.");
      void qc.invalidateQueries({ queryKey: ["policies"] });
    },
    onError: (e: ApiError) => showNotice(e.detail || e.message, true),
  });

  const ackPolicy = useMutation({
    mutationFn: (versionId: string) => apiFetch(`/api/v1/policies/versions/${versionId}/acknowledge`, { method: "POST" }),
    onSuccess: async () => {
      showNotice("Policy acknowledged.");
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["policies"] }),
        qc.invalidateQueries({ queryKey: ["policy-acks"] }),
      ]);
    },
    onError: (e: ApiError) => showNotice(e.detail || e.message, true),
  });

  const getRevDraft = (rev: ReviewRow) =>
    revDrafts[rev.id] || {
      outcomes: rev.outcomes_text || "",
      feedback: rev.manager_feedback || "",
      rating: rev.rating || "meets",
      evidenceIds: (() => {
        try {
          return JSON.parse(rev.evidence_task_ids_json || "[]") as string[];
        } catch {
          return [];
        }
      })(),
    };

  const setRevDraft = (
    rev: ReviewRow,
    patch: Partial<{ outcomes: string; feedback: string; rating: string; evidenceIds: string[] }>,
  ) => {
    setRevDrafts((prev) => ({
      ...prev,
      [rev.id]: { ...getRevDraft(rev), ...patch },
    }));
  };

  const submitReview = useMutation({
    mutationFn: (rev: ReviewRow) => {
      const draft = getRevDraft(rev);
      let goals: string[] = [];
      try {
        goals = JSON.parse(rev.goals_json || "[]") as string[];
      } catch {
        goals = [];
      }
      return apiFetch("/api/v1/reviews", {
        method: "POST",
        body: JSON.stringify({
          cycle_id: rev.cycle_id,
          employee_id: rev.employee_id,
          goals,
          outcomes_text: draft.outcomes,
          manager_feedback: draft.feedback,
          evidence_task_ids: draft.evidenceIds,
          rating: draft.rating,
        }),
      });
    },
    onSuccess: () => {
      showNotice("Review submitted for HR publish.");
      void qc.invalidateQueries({ queryKey: ["reviews"] });
    },
    onError: (e: ApiError) => showNotice(e.detail || e.message, true),
  });

  const createReview = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/reviews", {
        method: "POST",
        body: JSON.stringify({
          cycle_id: "cycle_2026_12",
          employee_id: newRevEmpId,
          goals: newRevGoal.trim() ? [newRevGoal.trim()] : [],
          outcomes_text: newRevOutcomes.trim(),
          manager_feedback: newRevFeedback.trim(),
          evidence_task_ids: [],
          rating: newRevRating,
        }),
      }),
    onSuccess: () => {
      setNewRevGoal("");
      setNewRevOutcomes("");
      setNewRevFeedback("");
      showNotice("Performance review submitted for HR publish.");
      void qc.invalidateQueries({ queryKey: ["reviews"] });
    },
    onError: (e: ApiError) => showNotice(e.detail || e.message, true),
  });

  const publishReview = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/reviews/${id}/publish`, { method: "POST" }),
    onSuccess: () => {
      showNotice("Review published and bonus proposal sent to Finance.");
      void qc.invalidateQueries({ queryKey: ["reviews"] });
    },
    onError: (e: ApiError) => showNotice(e.detail || e.message, true),
  });

  const filteredDirectory = useMemo(() => {
    const items = directoryQuery.data?.items ?? [];
    if (!teamFilter) return items;
    return items.filter((emp) => emp.team_id === teamFilter);
  }, [directoryQuery.data, teamFilter]);

  const orgChartGroups = useMemo(() => {
    const nodes = orgChartQuery.data?.nodes ?? [];
    const byManager = new Map<string, OrgNode[]>();
    for (const node of nodes) {
      const key = node.manager_id || "__root__";
      const list = byManager.get(key) || [];
      list.push(node);
      byManager.set(key, list);
    }
    const managers = nodes.filter((n) => (byManager.get(n.id) || []).length > 0 || !n.manager_id);
    return managers.map((mgr) => ({
      manager: mgr,
      reports: byManager.get(mgr.id) || [],
    }));
  }, [orgChartQuery.data]);

  const todayIst = attQuery.data?.today_ist || "2026-12-11";
  const attEmployeeName =
    allEmployees.find((e) => e.id === targetAttEmpId)?.full_name || user?.full_name || "Employee";

  return (
    <div className="page-flow">
      <PageHeader
        title="People"
        description="Directory, reporting structure, attendance, lifecycle checklists, policies, and performance reviews."
        actions={
          isHrAdmin && (
            <AddEmployeeSheet
              teams={teams}
              employees={allEmployees}
              onCreated={(msg) => showNotice(msg)}
            />
          )
        }
      />

      <ViewTabs label="People sections" options={peopleViews} value={tab} onChange={setTab} />

      {notice && (
        notice.isError ? (
          <ErrorState title={notice.text} />
        ) : (
          <div role="status" className="rounded-xl border border-line bg-mint px-4 py-2.5 text-sm font-medium text-forest">
            {notice.text}
          </div>
        )
      )}

      {tab === "directory" && (
        <div className={selectedEmpId ? "list-detail has-detail" : "list-detail"}>
          <Card className="queue-card">
            <div className="queue-head">
              <div className="flex items-center gap-2.5">
                <span className="tile-icon">
                  <Users size={18} aria-hidden />
                </span>
                <div>
                  <h2 id="people-directory" tabIndex={-1}>
                    Directory {directoryQuery.data && <span className="count">{filteredDirectory.length}</span>}
                  </h2>
                  <p>Select a person to inspect profile details and roles.</p>
                </div>
              </div>
              <search className="filter-row">
                <label className="search-field">
                  <Search size={17} aria-hidden />
                  <Input
                    aria-label="Search directory"
                    type="search"
                    className="pl-9"
                    placeholder="Search directory…"
                    autoCorrect="off"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                  />
                </label>
                <Select
                  aria-label="Filter by team"
                  value={teamFilter}
                  onChange={(event) => setTeamFilter(event.target.value)}
                >
                  <option value="">All teams</option>
                  {teams.map((team) => (
                    <option key={team.id} value={team.id}>
                      {team.name}
                    </option>
                  ))}
                </Select>
              </search>
            </div>

            {directoryQuery.isPending && <LoadingState label="Loading directory…" />}
            {directoryQuery.isError && (
              <ErrorState title={directoryQuery.error.message} onRetry={() => void directoryQuery.refetch()} />
            )}
            {directoryQuery.isSuccess && filteredDirectory.length === 0 && (
              <EmptyState title="No matching employees" description="Try a different search keyword or team filter." />
            )}

            {filteredDirectory.length > 0 && (
              <ul className="record-list">
                {filteredDirectory.map((emp) => (
                  <li key={emp.id}>
                    <button
                      id={"people-emp-" + emp.id}
                      type="button"
                      className="record-row"
                      aria-expanded={selectedEmpId === emp.id}
                      onClick={() => selectEmp(emp.id)}
                    >
                      <Avatar name={emp.full_name} size="sm" variant={emp.status === "archived" ? "warm" : "teal"} />
                      <span className="record-copy">
                        <strong>{emp.full_name}</strong>
                        <small>
                          {emp.title} · {emp.team_name} · {emp.email}
                        </small>
                      </span>
                      <Badge tone={statusTone(emp.status)}>{humanize(emp.status)}</Badge>
                      <ArrowUpRight size={16} aria-hidden className="row-arrow" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {selectedEmpId && (
            <EmployeePanel
              key={selectedEmpId}
              id={selectedEmpId}
              teams={teams}
              employees={allEmployees}
              isHrAdmin={isHrAdmin}
              canInspectAttendance={canInspectOthersAttendance}
              currentEmployeeId={user?.employee_id || ""}
              onClose={() => selectEmp("")}
              onInspectAttendance={(empId) => {
                setAttEmpId(empId);
                setTab("attendance");
              }}
              onNotice={showNotice}
            />
          )}
        </div>
      )}

      {tab === "org-chart" && (
        <Card className="quick-card">
          <div className="quick-head">
            <span className="tile-icon">
              <Network size={19} aria-hidden />
            </span>
            <div>
              <h2>Reporting Hierarchy</h2>
              <p>Active managers and direct reports across the organization.</p>
            </div>
          </div>
          {orgChartQuery.isPending && <LoadingState label="Loading org chart…" />}
          {orgChartQuery.isError && (
            <ErrorState title={orgChartQuery.error.message} onRetry={() => void orgChartQuery.refetch()} />
          )}
          {orgChartQuery.isSuccess && orgChartGroups.length === 0 && (
            <EmptyState title="No reporting lines found" />
          )}
          {orgChartGroups.length > 0 && (
            <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-3">
              {orgChartGroups.map(({ manager, reports }) => (
                <section
                  key={manager.id}
                  className="rounded-xl border border-line bg-slate-50 p-3.5 grid content-start gap-2.5 text-sm"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      className="flex items-center gap-2.5 text-left min-w-0 group"
                      onClick={() => selectEmp(manager.id)}
                    >
                      <Avatar name={manager.full_name} size="sm" />
                      <span className="min-w-0 grid">
                        <strong className="font-semibold text-ink group-hover:text-forest group-hover:underline truncate">
                          {manager.full_name}
                        </strong>
                        <small className="text-xs text-muted truncate">
                          {manager.title} · {manager.team_name}
                        </small>
                      </span>
                    </button>
                    {reports.length > 0 && <span className="count">{reports.length}</span>}
                  </div>
                  {reports.length > 0 && (
                    <ul className="border-t border-line pt-2 grid gap-1.5 text-xs">
                      {reports.map((rep) => (
                        <li key={rep.id} className="flex items-center justify-between gap-2">
                          <button
                            type="button"
                            className="text-link text-left text-xs min-h-0"
                            onClick={() => selectEmp(rep.id)}
                          >
                            {rep.full_name}
                          </button>
                          <span className="text-muted truncate">{rep.title}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </section>
              ))}
            </div>
          )}
        </Card>
      )}

      {tab === "attendance" && (
        <div className="page-flow">
          <div className="overview-grid">
            <Card className="quick-card">
              <div className="quick-head">
                <span className="tile-icon">
                  <CalendarClock size={19} aria-hidden />
                </span>
                <div>
                  <h2>Submit Attendance Correction</h2>
                  <p>India Standard Time (IST) · Routed for manager approval</p>
                </div>
              </div>

              {(attQuery.data?.missing_dates || []).length > 0 && (
                <div className="attendance-alert">
                  <span>
                    Missing/incomplete dates: <strong>{attQuery.data?.missing_dates.join(", ")}</strong>
                  </span>
                  <button
                    type="button"
                    className="text-link"
                    onClick={() => setCorrDate(attQuery.data!.missing_dates[0])}
                  >
                    Use {attQuery.data?.missing_dates[0]}
                  </button>
                </div>
              )}

              <form
                className="stacked-form"
                aria-label="Submit attendance correction"
                onSubmit={(event) => {
                  event.preventDefault();
                  submitCorrection.mutate();
                }}
              >
                <div className="field-grid">
                  <div>
                    <label htmlFor={`${formIds}-corr-date`}>Date</label>
                    <Input
                      id={`${formIds}-corr-date`}
                      type="date"
                      required
                      value={corrDate}
                      onChange={(event) => setCorrDate(event.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor={`${formIds}-corr-mode`}>Work mode</label>
                    <Select
                      id={`${formIds}-corr-mode`}
                      value={corrMode}
                      onChange={(event) => setCorrMode(event.target.value)}
                    >
                      <option value="office">Office</option>
                      <option value="remote">Remote</option>
                    </Select>
                  </div>
                  <div>
                    <label htmlFor={`${formIds}-corr-in`}>Clock in (IST)</label>
                    <Input
                      id={`${formIds}-corr-in`}
                      type="time"
                      required
                      value={corrInTime}
                      onChange={(event) => setCorrInTime(event.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor={`${formIds}-corr-out`}>Clock out (IST)</label>
                    <Input
                      id={`${formIds}-corr-out`}
                      type="time"
                      required
                      value={corrOutTime}
                      onChange={(event) => setCorrOutTime(event.target.value)}
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor={`${formIds}-corr-reason`}>Reason</label>
                  <Input
                    id={`${formIds}-corr-reason`}
                    required
                    value={corrReason}
                    onChange={(event) => setCorrReason(event.target.value)}
                    placeholder="Reason for correction…"
                  />
                </div>
                {submitCorrection.isError && (
                  <ErrorState title={errorMessage(submitCorrection.error)} />
                )}
                <Button type="submit" size="sm" className="justify-self-start" disabled={submitCorrection.isPending}>
                  Request correction
                </Button>
              </form>
            </Card>

            <Card className="quick-card">
              <div className="quick-head">
                <span className="tile-icon tile-icon--warm">
                  <UserCheck size={19} aria-hidden />
                </span>
                <div>
                  <h2>2026 Leave Balances</h2>
                  <p>{attEmployeeName}</p>
                </div>
              </div>
              {leaveBalancesQuery.isPending && <LoadingState label="Loading leave balances…" />}
              {leaveBalancesQuery.isError && (
                <ErrorState title={leaveBalancesQuery.error.message} onRetry={() => void leaveBalancesQuery.refetch()} />
              )}
              {leaveBalancesQuery.data && leaveBalancesQuery.data.items.length === 0 && (
                <EmptyState title="No leave entitlements recorded" />
              )}
              {leaveBalancesQuery.data && leaveBalancesQuery.data.items.length > 0 && (
                <ul className="divide-y divide-line text-sm">
                  {leaveBalancesQuery.data.items.map((bal) => (
                    <li key={bal.id} className="balance-line py-2.5">
                      <span className="font-semibold">{humanize(bal.leave_type)}</span>
                      <span>
                        <strong>{bal.remaining_days}d</strong> left{" "}
                        <small>
                          ({bal.used_days} used / {bal.allocated_days} allocated)
                        </small>
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card className="quick-card">
            <div className="toolbar">
              <h2 id={`${formIds}-att-history`}>Attendance History (Current Month)</h2>
              {canInspectOthersAttendance && (
                <div className="flex items-center gap-2">
                  <label htmlFor={`${formIds}-att-emp`} className="text-xs font-semibold text-muted">
                    Employee
                  </label>
                  <Select
                    id={`${formIds}-att-emp`}
                    aria-label="Inspect employee attendance"
                    value={targetAttEmpId}
                    onChange={(event) => setAttEmpId(event.target.value)}
                    className="w-52"
                  >
                    {allEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name}
                      </option>
                    ))}
                  </Select>
                </div>
              )}
            </div>

            {attQuery.isPending && <LoadingState label="Loading attendance history…" />}
            {attQuery.isError && (
              <ErrorState title={attQuery.error.message} onRetry={() => void attQuery.refetch()} />
            )}
            {attQuery.data && attQuery.data.items.length === 0 && (
              <EmptyState title="No attendance records for this month yet" />
            )}
            {attQuery.data && attQuery.data.items.length > 0 && (
              <div tabIndex={0} role="region" aria-labelledby={`${formIds}-att-history`} className="data-table">
                <table className="w-full text-left text-sm">
                  <caption className="sr-only">Attendance history for {attEmployeeName}</caption>
                  <thead>
                    <tr className="border-b border-line text-xs uppercase">
                      <th scope="col">Date</th>
                      <th scope="col">Mode</th>
                      <th scope="col">Clock In (UTC)</th>
                      <th scope="col">Clock Out (UTC)</th>
                      <th scope="col">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {attQuery.data.items.map((row) => (
                      <tr key={row.id}>
                        <td className="font-semibold text-ink">{row.local_date}</td>
                        <td>{humanize(row.work_mode)}</td>
                        <td className="text-muted">{row.clock_in_utc?.slice(11, 16) || "—"}</td>
                        <td className="text-muted">{row.clock_out_utc?.slice(11, 16) || "—"}</td>
                        <td>
                          <Badge tone={statusTone(row.status)}>{humanize(row.status)}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card className="quick-card">
            <div className="quick-head">
              <div>
                <h2>Leave Requests</h2>
                <p>Track pending, approved, or past leave requests.</p>
              </div>
            </div>
            {leavesQuery.isPending && <LoadingState label="Loading leave requests…" />}
            {leavesQuery.isError && (
              <ErrorState title={leavesQuery.error.message} onRetry={() => void leavesQuery.refetch()} />
            )}
            {leavesQuery.data && leavesQuery.data.items.length === 0 && (
              <EmptyState title="No leave requests recorded" />
            )}
            {leavesQuery.data && leavesQuery.data.items.length > 0 && (
              <ul className="divide-y divide-line text-sm">
                {leavesQuery.data.items.map((leave) => (
                  <li key={leave.request_id} className="py-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="grid gap-0.5 min-w-0">
                      <strong className="font-semibold text-ink">
                        {leave.employee_name} · {humanize(leave.leave_type)} ({leave.start_date} → {leave.end_date})
                      </strong>
                      <small className="text-xs text-muted">
                        {leave.days_charged} day(s){leave.private_note ? ` · Note: ${leave.private_note}` : ""}
                      </small>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={statusTone(leave.status)}>{humanize(leave.status)}</Badge>
                      {leave.status === "pending" && leave.employee_id === user?.employee_id && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => withdrawLeave.mutate(leave.request_id)}
                          disabled={withdrawLeave.isPending}
                        >
                          Withdraw
                        </Button>
                      )}
                      {hasRole("hr") && leave.status === "approved" && leave.start_date > todayIst && (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => cancelLeave.mutate(leave.request_id)}
                          disabled={cancelLeave.isPending}
                        >
                          Cancel leave
                        </Button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}

      {tab === "lifecycle" && (
        <div className="page-flow">
          {isHrAdmin && (
            <Card className="quick-card">
              <div className="quick-head">
                <span className="tile-icon">
                  <ClipboardCheck size={19} aria-hidden />
                </span>
                <div>
                  <h2>Start Onboarding / Offboarding Checklist</h2>
                  <p>Assign a structured checklist anchored to a start or exit date.</p>
                </div>
              </div>
              <form
                className="filter-row items-end"
                aria-label="Start onboarding or offboarding checklist"
                onSubmit={(event) => {
                  event.preventDefault();
                  startLifecycle.mutate();
                }}
              >
                <div className="grid gap-1 min-w-48">
                  <label htmlFor={`${formIds}-life-tpl`} className="text-xs font-semibold">
                    Checklist template
                  </label>
                  <Select
                    id={`${formIds}-life-tpl`}
                    required
                    value={lifeTemplateId}
                    onChange={(event) => setLifeTemplateId(event.target.value)}
                  >
                    {(lifeTemplatesQuery.data?.items || []).map((tpl) => (
                      <option key={tpl.id} value={tpl.id}>
                        {tpl.name} ({tpl.kind})
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="grid gap-1 min-w-44">
                  <label htmlFor={`${formIds}-life-emp`} className="text-xs font-semibold">
                    Employee
                  </label>
                  <Select
                    id={`${formIds}-life-emp`}
                    required
                    value={lifeEmployeeId}
                    onChange={(event) => setLifeEmployeeId(event.target.value)}
                  >
                    {allEmployees.map((emp) => (
                      <option key={emp.id} value={emp.id}>
                        {emp.full_name}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="grid gap-1">
                  <label htmlFor={`${formIds}-life-date`} className="text-xs font-semibold">
                    Anchor date
                  </label>
                  <Input
                    id={`${formIds}-life-date`}
                    type="date"
                    required
                    value={lifeAnchorDate}
                    onChange={(event) => setLifeAnchorDate(event.target.value)}
                  />
                </div>
                <Button type="submit" disabled={!lifeTemplateId || !lifeEmployeeId || startLifecycle.isPending}>
                  Start checklist
                </Button>
              </form>
            </Card>
          )}

          {lifecycleQuery.isPending && <Card><LoadingState label="Loading checklists…" /></Card>}
          {lifecycleQuery.isError && (
            <Card><ErrorState title={lifecycleQuery.error.message} onRetry={() => void lifecycleQuery.refetch()} /></Card>
          )}
          {lifecycleQuery.data && lifecycleQuery.data.items.length === 0 && (
            <Card><EmptyState title="No active lifecycle checklists" /></Card>
          )}

          <div className="overview-grid">
            {(lifecycleQuery.data?.items || []).map((inst) => (
              <Card key={inst.id} className="quick-card">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="section-heading">{inst.employee_name}</h2>
                    <p className="text-xs text-muted">
                      {humanize(inst.kind)} · Anchor date: {inst.anchor_date}
                    </p>
                  </div>
                  <Badge tone="slate">{inst.template_name}</Badge>
                </div>
                {inst.active_equipment_loans && inst.active_equipment_loans.length > 0 && (
                  <div className="attendance-alert">
                    <span>
                      Active equipment loans to collect:{" "}
                      <strong>
                        {inst.active_equipment_loans.map((loan) => `${loan.asset_tag} (${loan.asset_name})`).join(", ")}
                      </strong>
                    </span>
                  </div>
                )}
                <ul className="divide-y divide-line text-sm">
                  {inst.tasks.map((tk) => (
                    <li key={tk.id} className="py-2 flex items-center justify-between gap-2">
                      <span className={tk.completed_at ? "line-through text-muted" : "text-ink"}>
                        <span className="font-semibold">[{tk.category}]</span> {tk.title}{" "}
                        <small className="text-muted">(due {tk.due_date})</small>
                      </span>
                      {tk.completed_at ? (
                        <Badge tone="green">Done</Badge>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          aria-label={`Complete ${tk.title}`}
                          disabled={completeLifeTask.isPending}
                          onClick={() => completeLifeTask.mutate(tk.id)}
                        >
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
        <div className="page-flow">
          {isHrAdmin && (
            <Card className="quick-card">
              <div className="quick-head">
                <span className="tile-icon">
                  <ShieldCheck size={19} aria-hidden />
                </span>
                <div>
                  <h2>Publish Policy Version</h2>
                  <p>Release updated policy versions and track employee acknowledgements.</p>
                </div>
              </div>
              <form
                className="stacked-form"
                aria-label="Publish policy version"
                onSubmit={(event) => {
                  event.preventDefault();
                  publishPolicyVersion.mutate();
                }}
              >
                <div className="filter-row items-end">
                  <div className="grid gap-1 min-w-48">
                    <label htmlFor={`${formIds}-pol-id`} className="text-xs font-semibold">
                      Policy
                    </label>
                    <Select
                      id={`${formIds}-pol-id`}
                      required
                      value={polId}
                      onChange={(event) => setPolId(event.target.value)}
                    >
                      {(policiesQuery.data?.items || []).map((pol) => (
                        <option key={pol.id} value={pol.id}>
                          {pol.title}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div className="grid gap-1 w-28">
                    <label htmlFor={`${formIds}-pol-ver`} className="text-xs font-semibold">
                      Version
                    </label>
                    <Input
                      id={`${formIds}-pol-ver`}
                      required
                      placeholder="e.g. v2.1"
                      value={polVersionLabel}
                      onChange={(event) => setPolVersionLabel(event.target.value)}
                    />
                  </div>
                  <div className="grid gap-1 flex-1 min-w-52">
                    <label htmlFor={`${formIds}-pol-sum`} className="text-xs font-semibold">
                      Summary of changes
                    </label>
                    <Input
                      id={`${formIds}-pol-sum`}
                      required
                      placeholder="Summary of changes…"
                      value={polSummary}
                      onChange={(event) => setPolSummary(event.target.value)}
                    />
                  </div>
                  <div className="grid gap-1">
                    <label htmlFor={`${formIds}-pol-file`} className="text-xs font-semibold">
                      Attachment {polAttachmentName ? `(${polAttachmentName})` : "(optional)"}
                    </label>
                    <Input
                      id={`${formIds}-pol-file`}
                      type="file"
                      accept=".pdf,.png,.jpg,.jpeg"
                      onChange={uploadPolicyFile}
                    />
                  </div>
                  <Button type="submit" disabled={!polId || publishPolicyVersion.isPending}>
                    Publish version
                  </Button>
                </div>
              </form>
            </Card>
          )}

          {policiesQuery.isPending && <Card><LoadingState label="Loading policies…" /></Card>}
          {policiesQuery.isError && (
            <Card><ErrorState title={policiesQuery.error.message} onRetry={() => void policiesQuery.refetch()} /></Card>
          )}
          {policiesQuery.data && policiesQuery.data.items.length === 0 && (
            <Card><EmptyState title="No policies published yet" /></Card>
          )}

          {(policiesQuery.data?.items || []).map((pol) => (
            <Card key={pol.id} className="quick-card">
              <div className="quick-head">
                <span className="tile-icon">
                  <FileText size={18} aria-hidden />
                </span>
                <div>
                  <h2>{pol.title}</h2>
                  <p>{pol.versions.length} published version(s)</p>
                </div>
              </div>
              <div className="divide-y divide-line">
                {pol.versions.map((ver) => (
                  <div key={ver.id} className="py-3 grid gap-2.5 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="grid gap-0.5 min-w-0">
                        <strong className="font-semibold text-ink">
                          {ver.version_label} — {ver.summary}
                        </strong>
                        {ver.attachment_id && (
                          <a
                            href={`/api/v1/attachments/${ver.attachment_id}`}
                            target="_blank"
                            rel="noreferrer"
                            className="text-link w-fit"
                          >
                            Download handbook PDF
                          </a>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2">
                        {isHrAdmin && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-expanded={ackMatrixVersionId === ver.id}
                            onClick={() => setAckMatrixVersionId(ackMatrixVersionId === ver.id ? null : ver.id)}
                          >
                            {ackMatrixVersionId === ver.id ? "Hide acknowledgements" : "View acknowledgements"}
                          </Button>
                        )}
                        {ver.acknowledged_by_me ? (
                          <Badge tone="green">Acknowledged</Badge>
                        ) : (
                          <Button
                            type="button"
                            size="sm"
                            aria-label={`Acknowledge ${pol.title} ${ver.version_label}`}
                            onClick={() => ackPolicy.mutate(ver.id)}
                            disabled={ackPolicy.isPending}
                          >
                            Acknowledge
                          </Button>
                        )}
                      </div>
                    </div>

                    {isHrAdmin && ackMatrixVersionId === ver.id && (
                      <div className="inline-form">
                        {ackMatrixQuery.isPending && <LoadingState label="Loading acknowledgement matrix…" />}
                        {ackMatrixQuery.isError && (
                          <ErrorState
                            title={ackMatrixQuery.error.message}
                            onRetry={() => void ackMatrixQuery.refetch()}
                          />
                        )}
                        {ackMatrixQuery.data && (
                          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3 text-xs">
                            {ackMatrixQuery.data.items.map((row) => (
                              <div
                                key={row.employee_id}
                                className="flex items-center justify-between gap-2 rounded-lg border border-line bg-surface px-2.5 py-1.5"
                              >
                                <span className="truncate font-medium text-ink">{row.full_name}</span>
                                <Badge tone={row.acknowledged_at ? "green" : "amber"}>
                                  {row.acknowledged_at ? row.acknowledged_at.slice(0, 10) : "Pending"}
                                </Badge>
                              </div>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}

      {tab === "reviews" && (
        <div className="page-flow">
          {canEditReviews && (
            <Card className="quick-card">
              <div className="quick-head">
                <span className="tile-icon tile-icon--warm">
                  <CheckCircle2 size={19} aria-hidden />
                </span>
                <div>
                  <h2>Create / Submit Performance Review (2026 Q4)</h2>
                  <p>Draft outcomes, feedback, and ratings for HR publication.</p>
                </div>
              </div>
              <form
                className="stacked-form"
                aria-label="Create performance review"
                onSubmit={(event) => {
                  event.preventDefault();
                  createReview.mutate();
                }}
              >
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5 items-end">
                  <div>
                    <label htmlFor={`${formIds}-rev-emp`}>Employee</label>
                    <Select
                      id={`${formIds}-rev-emp`}
                      required
                      value={newRevEmpId}
                      onChange={(event) => setNewRevEmpId(event.target.value)}
                    >
                      {allEmployees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.full_name}
                        </option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label htmlFor={`${formIds}-rev-goal`}>Goal</label>
                    <Input
                      id={`${formIds}-rev-goal`}
                      placeholder="Primary cycle goal…"
                      value={newRevGoal}
                      onChange={(event) => setNewRevGoal(event.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor={`${formIds}-rev-out`}>Outcomes summary</label>
                    <Input
                      id={`${formIds}-rev-out`}
                      required
                      placeholder="Outcomes summary…"
                      value={newRevOutcomes}
                      onChange={(event) => setNewRevOutcomes(event.target.value)}
                    />
                  </div>
                  <div>
                    <label htmlFor={`${formIds}-rev-fb`}>Manager feedback</label>
                    <Input
                      id={`${formIds}-rev-fb`}
                      placeholder="Manager feedback…"
                      value={newRevFeedback}
                      onChange={(event) => setNewRevFeedback(event.target.value)}
                    />
                  </div>
                  <div className="flex items-end gap-2">
                    <div className="flex-1 min-w-24">
                      <label htmlFor={`${formIds}-rev-rate`}>Rating</label>
                      <Select
                        id={`${formIds}-rev-rate`}
                        value={newRevRating}
                        onChange={(event) => setNewRevRating(event.target.value)}
                      >
                        <option value="below">Below</option>
                        <option value="meets">Meets</option>
                        <option value="exceeds">Exceeds</option>
                      </Select>
                    </div>
                    <Button type="submit" disabled={!newRevEmpId || createReview.isPending}>
                      Save review
                    </Button>
                  </div>
                </div>
              </form>
            </Card>
          )}

          {reviewsQuery.isPending && <Card><LoadingState label="Loading performance reviews…" /></Card>}
          {reviewsQuery.isError && (
            <Card><ErrorState title={reviewsQuery.error.message} onRetry={() => void reviewsQuery.refetch()} /></Card>
          )}
          {reviewsQuery.data && reviewsQuery.data.items.length === 0 && (
            <Card><EmptyState title="No performance reviews found" /></Card>
          )}

          {(reviewsQuery.data?.items || []).map((rev) => {
            const draft = getRevDraft(rev);
            const empTasks = (tasksDataQuery.data?.items || []).filter(
              (task) => task.owner_id === rev.employee_id || draft.evidenceIds.includes(task.id),
            );
            const goals = (() => {
              try {
                return JSON.parse(rev.goals_json || "[]") as string[];
              } catch {
                return [];
              }
            })();

            return (
              <Card key={rev.id} className="quick-card">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="section-heading">
                      {rev.employee_name} — {rev.cycle_name}
                    </h2>
                    <p className="text-xs text-muted">Reviewer: {rev.reviewer_name}</p>
                  </div>
                  <Badge tone={statusTone(rev.status)}>{humanize(rev.status)}</Badge>
                </div>

                <dl className="grid gap-2 text-sm">
                  {goals.length > 0 && (
                    <div>
                      <dt className="text-xs font-semibold text-muted">Goals</dt>
                      <dd>{goals.join("; ")}</dd>
                    </div>
                  )}
                  {rev.outcomes_text && (
                    <div>
                      <dt className="text-xs font-semibold text-muted">Outcomes</dt>
                      <dd>{rev.outcomes_text}</dd>
                    </div>
                  )}
                  {rev.manager_feedback && (
                    <div>
                      <dt className="text-xs font-semibold text-muted">Manager feedback</dt>
                      <dd>{rev.manager_feedback}</dd>
                    </div>
                  )}
                  <div>
                    <dt className="text-xs font-semibold text-muted">Rating</dt>
                    <dd>{rev.rating ? humanize(rev.rating) : "Pending"}</dd>
                  </div>
                </dl>

                {canEditReviews && rev.status !== "published" && (
                  <form
                    className="inline-form"
                    aria-label={`Update review for ${rev.employee_name}`}
                    onSubmit={(event) => {
                      event.preventDefault();
                      submitReview.mutate(rev);
                    }}
                  >
                    <div className="grid gap-3 md:grid-cols-3">
                      <div className="grid gap-1">
                        <label htmlFor={`${formIds}-rev-out-${rev.id}`} className="text-xs font-semibold">
                          Outcomes for {rev.employee_name}
                        </label>
                        <Input
                          id={`${formIds}-rev-out-${rev.id}`}
                          placeholder="Outcomes summary…"
                          value={draft.outcomes}
                          onChange={(event) => setRevDraft(rev, { outcomes: event.target.value })}
                        />
                      </div>
                      <div className="grid gap-1">
                        <label htmlFor={`${formIds}-rev-fb-${rev.id}`} className="text-xs font-semibold">
                          Manager feedback for {rev.employee_name}
                        </label>
                        <Input
                          id={`${formIds}-rev-fb-${rev.id}`}
                          placeholder="Manager feedback…"
                          value={draft.feedback}
                          onChange={(event) => setRevDraft(rev, { feedback: event.target.value })}
                        />
                      </div>
                      <div className="grid gap-1">
                        <label htmlFor={`${formIds}-rev-rate-${rev.id}`} className="text-xs font-semibold">
                          Rating for {rev.employee_name}
                        </label>
                        <Select
                          id={`${formIds}-rev-rate-${rev.id}`}
                          value={draft.rating}
                          onChange={(event) => setRevDraft(rev, { rating: event.target.value })}
                        >
                          <option value="below">Below</option>
                          <option value="meets">Meets</option>
                          <option value="exceeds">Exceeds</option>
                        </Select>
                      </div>
                    </div>

                    {empTasks.length > 0 && (
                      <fieldset className="grid gap-1.5 pt-1">
                        <legend className="text-xs font-semibold text-muted">Evidence tasks</legend>
                        <div className="flex flex-wrap gap-x-4 gap-y-1">
                          {empTasks.map((task) => {
                            const checked = draft.evidenceIds.includes(task.id);
                            return (
                              <label key={task.id} className="check-label">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() =>
                                    setRevDraft(rev, {
                                      evidenceIds: checked
                                        ? draft.evidenceIds.filter((x) => x !== task.id)
                                        : [...draft.evidenceIds, task.id],
                                    })
                                  }
                                />
                                <span>{task.title}</span>
                              </label>
                            );
                          })}
                        </div>
                      </fieldset>
                    )}

                    <div className="flex flex-wrap gap-2 pt-1">
                      <Button type="submit" size="sm" disabled={submitReview.isPending}>
                        Submit review
                      </Button>
                      {hasRole("hr") && rev.status === "submitted" && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={publishReview.isPending}
                          onClick={() => publishReview.mutate(rev.id)}
                        >
                          Publish review
                        </Button>
                      )}
                    </div>
                  </form>
                )}

                {(!canEditReviews || rev.status === "published") && hasRole("hr") && rev.status === "submitted" && (
                  <div>
                    <Button
                      type="button"
                      size="sm"
                      disabled={publishReview.isPending}
                      onClick={() => publishReview.mutate(rev.id)}
                    >
                      Publish review
                    </Button>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
