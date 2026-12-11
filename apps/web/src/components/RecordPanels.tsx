import { useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, TriangleAlert } from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth, type UserSession } from "@/lib/auth";
import { DetailPanel } from "./DetailPanel";
import { Avatar, Badge, Button, ErrorState, humanize, Input, LoadingState, Select, statusTone } from "./ui";

export const taskStatuses = ["todo", "in_progress", "blocked", "done"];

export interface WorkTask {
  id: string;
  title: string;
  description?: string | null;
  status: string;
  due_date: string | null;
  priority: string;
  owner_id: string | null;
  owner_name?: string | null;
  team_id: string;
  version: number;
}

export interface RequestRow {
  id: string;
  subject: string;
  kind: string;
  status: string;
  requester_employee_id: string;
  requester_name: string;
  current_approver_role: string | null;
  current_approver_employee_id: string | null;
  created_at: string;
}

interface RequestDetail extends RequestRow {
  version: number;
  can_decide: boolean;
  detail: Record<string, string | number | null>;
  decisions: { id: string; actor_name: string; action: string; created_at: string; comment: string | null }[];
}

export function isPendingRequest(status: string) {
  return status === "pending" || status === "awaiting_manager";
}

export function isActionableRequest(row: RequestRow, user: UserSession) {
  if (!isPendingRequest(row.status) || row.requester_employee_id === user.employee_id) return false;
  if (row.kind === "shift_swap" && row.current_approver_employee_id === user.employee_id) return true;
  const role = row.current_approver_role;
  return user.roles.includes("org_admin") || Boolean(role && user.roles.includes(role)) ||
    (role === "manager" && user.roles.includes("hr"));
}

export function useUpdateTask() {
  const qc = useQueryClient();
  const { user } = useAuth();
  return useMutation({
    mutationFn: ({ id, status, owner_id, expected_version }: { id: string; status?: string; owner_id?: string; expected_version: number }) =>
      apiFetch("/api/v1/work/tasks/" + id, {
        method: "PATCH",
        body: JSON.stringify({ status, owner_id, expected_version }),
      }),
    onSuccess: async (_, { id }) => {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["work-tasks"] }),
        qc.invalidateQueries({ queryKey: ["my-tasks"] }),
        qc.invalidateQueries({ queryKey: ["task-detail", user?.account_id, id] }),
      ]);
    },
    onError: async (error, { id }) => {
      if (error instanceof ApiError && error.status === 409) {
        await Promise.all([
          qc.invalidateQueries({ queryKey: ["task-detail", user?.account_id, id] }),
          qc.invalidateQueries({ queryKey: ["work-tasks"] }),
          qc.invalidateQueries({ queryKey: ["my-tasks"] }),
        ]);
      }
    },
  });
}

export function TaskPanel({ id, onClose, returnFocusId, fallbackFocusId, linkToModule }: {
  id: string;
  onClose: () => void;
  returnFocusId: string;
  fallbackFocusId: string;
  linkToModule?: boolean;
}) {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [draftStatus, setDraftStatus] = useState<string | null>(null);
  const [comment, setComment] = useState("");
  const [notice, setNotice] = useState("");
  const key = ["task-detail", user?.account_id, id];
  const task = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => apiFetch<WorkTask & { comments: { id: string; author_name: string; body: string }[] }>("/api/v1/work/tasks/" + id, { signal }),
    enabled: Boolean(user),
  });
  const update = useUpdateTask();
  const addComment = useMutation({
    mutationFn: (body: string) => apiFetch("/api/v1/work/tasks/" + id + "/comments", { method: "POST", body: JSON.stringify({ body }) }),
    onSuccess: async () => {
      setComment("");
      await qc.invalidateQueries({ queryKey: key });
      setNotice("Comment posted.");
    },
  });
  const record = task.data;
  const canUpdate = record && (record.owner_id === user?.employee_id || hasRole("hr", "org_admin") ||
    (hasRole("manager") && record.team_id === user?.team_id));

  return (
    <DetailPanel title={record?.title ?? "Task details"} onClose={onClose} returnFocusId={returnFocusId} fallbackFocusId={fallbackFocusId}>
      {task.isPending && <LoadingState label="Loading task…" />}
      {task.isError && <ErrorState title={task.error.message} onRetry={() => void task.refetch()} />}
      {record && (
        <div className="grid gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={statusTone(record.status)}>{humanize(record.status)}</Badge>
            <span className="text-muted">{record.due_date ? "Due " + record.due_date : "No due date"}</span>
          </div>
          <div className="flex items-center gap-2"><Avatar name={record.owner_name ?? "Unassigned"} size="sm" />{record.owner_name ?? "Unassigned"}</div>
          {record.description && <p className="break-words text-muted">{record.description}</p>}
          {canUpdate && (
            <form className="grid gap-2 border-t border-line pt-4" onSubmit={(event) => {
              event.preventDefault();
              if (!draftStatus || draftStatus === record.status) return;
              setNotice("");
              update.mutate({ id, status: draftStatus, expected_version: record.version }, {
                onSuccess: () => { setDraftStatus(null); setNotice("Task status updated."); },
              });
            }}>
              <label className="grid gap-1.5 font-semibold">Task status
                <Select value={draftStatus ?? record.status} disabled={update.isPending} onChange={(event) => setDraftStatus(event.target.value)}>
                  {taskStatuses.map((status) => <option key={status} value={status}>{humanize(status)}</option>)}
                </Select>
              </label>
              <Button type="submit" size="sm" className="justify-self-start" disabled={update.isPending || !draftStatus || draftStatus === record.status}>Update status</Button>
              {update.isError && <ErrorState title={update.error.message} />}
            </form>
          )}
          <section className="grid gap-2 border-t border-line pt-4">
            <h3 className="font-semibold">Comments</h3>
            {record.comments.map((entry) => (
              <div key={entry.id} className="rounded-lg bg-slate-50 p-3 break-words"><strong>{entry.author_name}</strong><p className="mt-1">{entry.body}</p></div>
            ))}
            {!record.comments.length && <p className="text-muted">No comments yet.</p>}
            <form className="grid gap-2" onSubmit={(event) => { event.preventDefault(); if (comment.trim()) addComment.mutate(comment); }}>
              <Input aria-label="Task comment" placeholder="Write a comment…" value={comment} onChange={(event) => setComment(event.target.value)} />
              <Button type="submit" size="sm" variant="outline" className="justify-self-start" disabled={!comment.trim() || addComment.isPending}>Post comment</Button>
            </form>
            {addComment.isError && <ErrorState title={addComment.error.message} />}
          </section>
          {notice && <p role="status" className="form-note">{notice}</p>}
          {linkToModule && <Link to={"/work?task=" + encodeURIComponent(id)} className="text-link inline-flex items-center gap-1">Open in Work <ArrowUpRight size={14} aria-hidden /></Link>}
        </div>
      )}
    </DetailPanel>
  );
}

const requestFacts: Record<string, ReadonlyArray<readonly [string, string]>> = {
  leave: [["leave_type", "Leave type"], ["start_date", "Start"], ["end_date", "End"]],
  attendance_correction: [["local_date", "Date"], ["requested_mode", "Work mode"], ["requested_clock_in_utc", "Requested check-in (UTC)"], ["requested_clock_out_utc", "Requested check-out (UTC)"], ["reason", "Reason"]],
  ticket: [["category", "Category"], ["description", "Description"], ["resolution", "Resolution"]],
  expense: [["category", "Category"], ["expense_date", "Date"]],
  equipment_loan: [["asset_name", "Equipment"], ["asset_tag", "Asset tag"], ["due_date", "Due"], ["status", "Loan status"]],
  shift_swap: [["teammate_accepted_at", "Teammate accepted"]],
  bonus_proposal: [["period_month", "Period"], ["rationale", "Rationale"]],
};

export function RequestPanel({ id, onClose, returnFocusId, fallbackFocusId, linkToModule }: {
  id: string;
  onClose: () => void;
  returnFocusId: string;
  fallbackFocusId: string;
  linkToModule?: boolean;
}) {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [comment, setComment] = useState("");
  const [notice, setNotice] = useState("");
  const key = ["request-detail", user?.account_id, id];
  const request = useQuery({
    queryKey: key,
    queryFn: ({ signal }) => apiFetch<RequestDetail>("/api/v1/requests/" + id, { signal }),
    enabled: Boolean(user),
  });
  const record = request.data;
  const impact = useQuery({
    queryKey: ["leave-impact", user?.account_id, id],
    queryFn: ({ signal }) => apiFetch<{
      days_charged: number;
      projected_available: number;
      min_staff_per_day: number;
      causes_coverage_gap: boolean;
      overlapping_absences: { full_name: string }[];
      at_risk_tasks: { id: string; title: string; due_date: string }[];
    }>("/api/v1/leave/requests/" + id + "/impact", { signal }),
    enabled: Boolean(user) && record?.kind === "leave",
  });
  const coverage = impact.data;
  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: key }),
      ...["requests-inbox", "leave-impact", "leave-balances", "my-leaves", "attendance-today", "attendance-days",
        "my-attendance", "shifts", "report", "notifications", "assets", "expenses", "bonus-proposals", "pay-run-detail"].map(
        (scope) => qc.invalidateQueries({ queryKey: [scope] }),
      ),
    ]);
  };
  const decide = useMutation({
    mutationFn: ({ action, version }: { action: "approve" | "reject"; version: number }) =>
      apiFetch("/api/v1/requests/" + id + "/decide", {
        method: "POST",
        body: JSON.stringify({ action, comment, expected_version: version }),
      }),
    onSuccess: async (_, { action }) => {
      setComment("");
      await refresh();
      setNotice(action === "approve" ? "Request approved." : "Request rejected.");
    },
    onError: async (error) => {
      if (error instanceof ApiError && error.status === 409) await refresh();
    },
  });
  const swap = useMutation({
    mutationFn: () => apiFetch("/api/v1/swaps/" + id + "/accept", { method: "POST" }),
    onSuccess: async () => {
      await refresh();
      setNotice("Shift swap accepted.");
    },
  });
  const cancelLeave = useMutation({
    mutationFn: () => apiFetch("/api/v1/leave/requests/" + id + "/cancel", { method: "POST" }),
    onSuccess: async () => {
      await refresh();
      setNotice("Approved leave cancelled.");
    },
  });

  return (
    <DetailPanel title={record?.subject ?? "Request details"} onClose={onClose} returnFocusId={returnFocusId} fallbackFocusId={fallbackFocusId}>
      {request.isPending && <LoadingState label="Loading request…" />}
      {request.isError && <ErrorState title={request.error.message} onRetry={() => void request.refetch()} />}
      {record && (
        <div className="grid gap-4 text-sm">
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone={statusTone(record.status)}>{humanize(record.status)}</Badge><span className="text-muted">{humanize(record.kind)}</span>
          </div>
          <div className="flex items-center gap-2"><Avatar name={record.requester_name} size="sm" /><span>Requested by <strong>{record.requester_name}</strong></span></div>
          <dl className="grid gap-2">
            {requestFacts[record.kind]?.filter(([field]) => record.detail[field] != null && record.detail[field] !== "").map(([field, label]) => (
              <div key={field} className="grid gap-0.5"><dt className="text-xs font-semibold text-muted">{label}</dt><dd className="break-words">{record.detail[field]}</dd></div>
            ))}
          </dl>
          {record.kind === "expense" && typeof record.detail.receipt_attachment_id === "string" && (
            <a className="text-link" href={"/api/v1/attachments/" + encodeURIComponent(record.detail.receipt_attachment_id)} target="_blank" rel="noreferrer">View receipt</a>
          )}

          {record.kind === "leave" && impact.isPending && <LoadingState label="Checking coverage…" />}
          {record.kind === "leave" && impact.isError && <ErrorState title="Coverage impact couldn’t load." onRetry={() => void impact.refetch()} />}
          {coverage && (
            <section className="grid gap-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
              <h3 className="font-semibold text-amber-900">Leave Impact ({coverage.days_charged}d)</h3>
              <p>{coverage.projected_available} available · {coverage.min_staff_per_day} required</p>
              {coverage.causes_coverage_gap && <p className="inline-flex items-center gap-1.5 font-semibold text-rose-800"><TriangleAlert size={15} aria-hidden />Coverage gap warning!</p>}
              {coverage.overlapping_absences.length > 0 && <p>Overlapping: {coverage.overlapping_absences.map((person) => person.full_name).join(", ")}</p>}
              {coverage.at_risk_tasks.length > 0 && <ul className="grid gap-1">{coverage.at_risk_tasks.map((task) => (
                <li key={task.id}><Link to={"/work?task=" + encodeURIComponent(task.id)} className="text-link">{task.title}</Link> <span className="text-muted">· Due {task.due_date}</span></li>
              ))}</ul>}
            </section>
          )}

          {record.kind === "shift_swap" && record.status === "pending" && record.current_approver_employee_id === user?.employee_id && (
            <Button type="button" size="sm" className="justify-self-start" disabled={swap.isPending || decide.isPending} onClick={() => swap.mutate()}>Accept shift swap</Button>
          )}
          {record.can_decide && isPendingRequest(record.status) && (
            <div className="grid gap-2 border-t border-line pt-4">
              <label className="grid gap-1.5 font-semibold">Decision comment <Input placeholder="Optional" value={comment} onChange={(event) => setComment(event.target.value)} /></label>
              <div className="flex flex-wrap gap-2">
                <Button type="button" disabled={decide.isPending || swap.isPending} onClick={() => { setNotice(""); decide.mutate({ action: "approve", version: record.version }); }}>Approve</Button>
                <Button type="button" variant="danger" disabled={decide.isPending || swap.isPending} onClick={() => { setNotice(""); decide.mutate({ action: "reject", version: record.version }); }}>Reject</Button>
              </div>
            </div>
          )}
          {record.kind === "leave" && record.status === "approved" && hasRole("hr") && (
            <Button variant="outline" className="justify-self-start" disabled={cancelLeave.isPending} onClick={() => cancelLeave.mutate()}>Cancel approved leave</Button>
          )}
          {(decide.error || swap.error || cancelLeave.error) && <ErrorState title={(decide.error || swap.error || cancelLeave.error)?.message} />}
          {notice && <p role="status" className="form-note">{notice}</p>}

          <section className="grid gap-1.5 border-t border-line pt-4">
            <h3 className="font-semibold">History</h3>
            {record.decisions.map((entry) => (
              <div key={entry.id} className="rounded-lg bg-slate-50 p-3">
                <p><strong>{entry.actor_name}</strong> · {humanize(entry.action)} · {entry.created_at.slice(0, 10)}</p>
                {entry.comment && <p className="mt-1 break-words text-muted">{entry.comment}</p>}
              </div>
            ))}
            {!record.decisions.length && <p className="text-muted">No decisions recorded yet.</p>}
          </section>
          {linkToModule && <Link to={"/requests?id=" + encodeURIComponent(id)} className="text-link inline-flex items-center gap-1">Open in Requests <ArrowUpRight size={14} aria-hidden /></Link>}
        </div>
      )}
    </DetailPanel>
  );
}
