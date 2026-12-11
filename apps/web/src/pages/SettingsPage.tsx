import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, Button, Card, Input, Select, statusTone } from "@/components/ui";

const ALL_ROLES = ["employee", "manager", "hr", "finance", "office_services", "org_admin"] as const;
const WEEKDAYS = [
  { id: 1, label: "Mon" },
  { id: 2, label: "Tue" },
  { id: 3, label: "Wed" },
  { id: 4, label: "Thu" },
  { id: 5, label: "Fri" },
  { id: 6, label: "Sat" },
  { id: 7, label: "Sun" },
];

export default function SettingsPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const isAdmin = hasRole("org_admin");
  const canEditCalendar = hasRole("org_admin", "hr");
  const [calScope, setCalScope] = useState("team");
  const [createdFeed, setCreatedFeed] = useState("");
  const [holidayDate, setHolidayDate] = useState("2027-01-26");
  const [holidayName, setHolidayName] = useState("Republic Day");
  const [calDays, setCalDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [calStart, setCalStart] = useState("09:30");
  const [calEnd, setCalEnd] = useState("18:30");
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string[]>>({});
  const [notice, setNotice] = useState("");

  const { data: tokens } = useQuery({
    queryKey: ["cal-tokens", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/integrations/calendar-tokens"),
    enabled: Boolean(user),
  });

  const { data: preview } = useQuery({
    queryKey: ["digest-preview", user?.account_id],
    queryFn: () => apiFetch<any>("/api/v1/integrations/digests/preview"),
    enabled: Boolean(user),
  });

  const { data: dests } = useQuery({
    queryKey: ["destinations", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/integrations/destinations"),
    enabled: Boolean(user),
  });

  const { data: deliveries } = useQuery({
    queryKey: ["deliveries", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/integrations/deliveries"),
    enabled: Boolean(user),
  });

  const { data: cal } = useQuery({
    queryKey: ["org-calendar", user?.account_id],
    queryFn: () => apiFetch<any>("/api/v1/people/calendar"),
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (cal?.calendar) {
      setCalDays(cal.calendar.working_days || [1, 2, 3, 4, 5]);
      setCalStart(cal.calendar.shift_start_local || "09:30");
      setCalEnd(cal.calendar.shift_end_local || "18:30");
    }
  }, [cal?.calendar]);

  const { data: rolesData } = useQuery({
    queryKey: ["roles-list", user?.account_id],
    queryFn: () => apiFetch<{ items: any[] }>("/api/v1/people/roles"),
    enabled: Boolean(user) && isAdmin,
  });

  const accountsWithRoles = useMemo(() => {
    const map = new Map<string, { account_id: string; full_name: string; email: string; is_active: number; roles: string[] }>();
    for (const row of rolesData?.items || []) {
      const existing = map.get(row.account_id) || {
        account_id: row.account_id,
        full_name: row.full_name,
        email: row.email,
        is_active: Number(row.is_active),
        roles: [] as string[],
      };
      if (row.role && !existing.roles.includes(row.role)) {
        existing.roles.push(row.role);
      }
      map.set(row.account_id, existing);
    }
    return Array.from(map.values());
  }, [rolesData]);

  const updateRoles = useMutation({
    mutationFn: (arg: { account_id: string; roles: string[] }) =>
      apiFetch("/api/v1/people/roles", {
        method: "PUT",
        body: JSON.stringify({
          account_id: arg.account_id,
          assignments: arg.roles.map((r) => ({ role: r, scope_type: "org", scope_id: null })),
        }),
      }),
    onSuccess: () => {
      setNotice("Role assignments updated.");
      void qc.invalidateQueries({ queryKey: ["roles-list"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const createCalToken = useMutation({
    mutationFn: () =>
      apiFetch<{ feed_path: string }>(`/api/v1/integrations/calendar-token?scope=${encodeURIComponent(calScope)}`, {
        method: "POST",
      }),
    onSuccess: (res) => {
      setCreatedFeed(window.location.origin + res.feed_path);
      setNotice("Calendar subscription link generated.");
      void qc.invalidateQueries({ queryKey: ["cal-tokens"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const revokeCalToken = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/integrations/calendar-token/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setNotice("Calendar link revoked.");
      void qc.invalidateQueries({ queryKey: ["cal-tokens"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const sendDigest = useMutation({
    mutationFn: () => apiFetch("/api/v1/integrations/digests/send", { method: "POST", body: JSON.stringify({}) }),
    onSuccess: () => {
      setNotice("Digest dispatched.");
      void qc.invalidateQueries({ queryKey: ["deliveries"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const updateDestination = useMutation({
    mutationFn: (arg: { id: string; mode?: string; enabled?: boolean }) =>
      apiFetch(`/api/v1/integrations/destinations/${arg.id}`, {
        method: "PATCH",
        body: JSON.stringify({ mode: arg.mode, enabled: arg.enabled }),
      }),
    onSuccess: () => {
      setNotice("Integration destination updated.");
      void qc.invalidateQueries({ queryKey: ["destinations"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const runJobs = useMutation({
    mutationFn: () => apiFetch<{ created_tasks: number; digests_logged: number; ist_date: string }>("/api/v1/integrations/jobs/run", { method: "POST" }),
    onSuccess: (res) => {
      setNotice(`Scheduled jobs ran for ${res.ist_date}: ${res.created_tasks} task(s), ${res.digests_logged} digest(s).`);
      void qc.invalidateQueries({ queryKey: ["deliveries"] });
      void qc.invalidateQueries({ queryKey: ["work-tasks"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const updateCalendar = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/people/calendar", {
        method: "PUT",
        body: JSON.stringify({ working_days: calDays, shift_start_local: calStart, shift_end_local: calEnd }),
      }),
    onSuccess: () => {
      setNotice("Work calendar updated.");
      void qc.invalidateQueries({ queryKey: ["org-calendar"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const addHoliday = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/people/holidays", {
        method: "POST",
        body: JSON.stringify({ local_date: holidayDate, name: holidayName }),
      }),
    onSuccess: () => {
      setNotice("Holiday added.");
      void qc.invalidateQueries({ queryKey: ["org-calendar"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  const removeHoliday = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/people/holidays/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setNotice("Holiday removed.");
      void qc.invalidateQueries({ queryKey: ["org-calendar"] });
    },
    onError: (e: ApiError) => setNotice(e.detail || e.message),
  });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-xl font-semibold text-slate-900">Settings, Calendars & Integrations</h1>
        {notice && <Badge tone="indigo">{notice}</Badge>}
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Calendar Subscription (.ics)</h2>
          <div className="flex flex-wrap items-center gap-2">
            <Select aria-label="Calendar scope" value={calScope} onChange={(e) => setCalScope(e.target.value)} className="w-28 text-xs">
              <option value="team">Team</option>
              <option value="org">Org</option>
            </Select>
            <Button size="sm" onClick={() => createCalToken.mutate()} disabled={createCalToken.isPending}>
              Generate revocable .ics link
            </Button>
            {createdFeed && (
              <a
                href={createdFeed}
                className="inline-flex items-center rounded-md border border-slate-300 px-3 py-1.5 text-xs font-medium text-slate-800 hover:bg-slate-50"
              >
                Download .ics
              </a>
            )}
          </div>
          {createdFeed && <Input readOnly aria-label="Generated calendar feed URL" value={createdFeed} className="text-xs" />}
          <div className="divide-y divide-slate-100 text-xs">
            {(tokens?.items || []).map((t) => (
              <div key={t.id} className="py-1.5 flex items-center justify-between">
                <span>
                  {t.id} ({t.scope}) — {t.revoked_at ? "Revoked" : "Active"}
                </span>
                {!t.revoked_at && (
                  <Button size="sm" variant="outline" onClick={() => revokeCalToken.mutate(t.id)} disabled={revokeCalToken.isPending}>
                    Revoke
                  </Button>
                )}
              </div>
            ))}
          </div>
        </Card>

        <Card className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-slate-900">Slack & Teams Digest Preview</h2>
            {hasRole("org_admin", "hr", "manager") && (
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => runJobs.mutate()} disabled={runJobs.isPending}>
                  Run scheduled jobs
                </Button>
                <Button size="sm" onClick={() => sendDigest.mutate()} disabled={sendDigest.isPending}>
                  Dispatch digest
                </Button>
              </div>
            )}
          </div>
          {preview && (
            <div className="rounded bg-slate-50 p-3 text-xs space-y-1">
              <div className="font-medium text-slate-900">{preview.summary}</div>
              <pre className="overflow-x-auto text-[11px] text-slate-600">{JSON.stringify(preview.slack_payload, null, 2)}</pre>
            </div>
          )}
          <div className="space-y-2 text-xs">
            {(dests?.items || []).map((d) => (
              <div key={d.id} className="flex flex-wrap items-center justify-between gap-2">
                <span>{d.name}</span>
                {isAdmin ? (
                  <div className="flex items-center gap-2">
                    <Select
                      aria-label={`Mode for ${d.name}`}
                      value={d.mode}
                      onChange={(e) => updateDestination.mutate({ id: d.id, mode: e.target.value })}
                      disabled={updateDestination.isPending}
                      className="w-24 text-xs py-1"
                    >
                      <option value="preview">preview</option>
                      <option value="live">live</option>
                    </Select>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updateDestination.mutate({ id: d.id, enabled: !Boolean(d.enabled) })}
                      disabled={updateDestination.isPending}
                    >
                      {d.enabled ? "Disable" : "Enable"}
                    </Button>
                  </div>
                ) : (
                  <Badge tone="indigo">{d.mode} mode</Badge>
                )}
              </div>
            ))}
          </div>
          <div className="border-t border-slate-100 pt-2 space-y-1 text-xs">
            <div className="font-semibold text-slate-700">Recent Delivery Attempts</div>
            {(deliveries?.items || []).slice(0, 5).map((del) => (
              <div key={del.id} className="flex items-center justify-between">
                <span>
                  {del.destination_name || del.job_kind} ({del.created_at.slice(0, 16)})
                </span>
                <Badge tone={statusTone(del.status)}>{del.status}</Badge>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Organization Work Calendar & Holidays</h2>
        {cal?.calendar && (
          <div className="text-xs text-slate-600">
            {cal.calendar.name} · Shift {cal.calendar.shift_start_local}–{cal.calendar.shift_end_local} · Working weekdays:{" "}
            {cal.calendar.working_days.join(", ")}
          </div>
        )}
        {canEditCalendar && (
          <div className="flex flex-wrap items-center gap-3 rounded-md border border-slate-200 bg-slate-50 p-2.5 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              {WEEKDAYS.map((wd) => {
                const checked = calDays.includes(wd.id);
                return (
                  <label key={wd.id} className="inline-flex items-center gap-1 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setCalDays((prev) => (checked ? prev.filter((d) => d !== wd.id) : [...prev, wd.id].sort()))
                      }
                    />
                    <span>{wd.label}</span>
                  </label>
                );
              })}
            </div>
            <Input aria-label="Default shift start" type="time" value={calStart} onChange={(e) => setCalStart(e.target.value)} className="w-28 text-xs py-1" />
            <Input aria-label="Default shift end" type="time" value={calEnd} onChange={(e) => setCalEnd(e.target.value)} className="w-28 text-xs py-1" />
            <Button size="sm" variant="outline" onClick={() => updateCalendar.mutate()} disabled={calDays.length === 0 || updateCalendar.isPending}>
              Save calendar
            </Button>
          </div>
        )}
        <div className="flex flex-wrap gap-2 text-xs">
          {(cal?.holidays || []).map((h: any) => (
            <span key={h.id} className="inline-flex items-center gap-1.5 rounded-full bg-slate-100 px-2.5 py-0.5 font-medium text-slate-700">
              <span>
                {h.local_date}: {h.name}
              </span>
              {canEditCalendar && (
                <button
                  type="button"
                  aria-label={`Remove holiday ${h.name}`}
                  onClick={() => removeHoliday.mutate(h.id)}
                  disabled={removeHoliday.isPending}
                  className="text-slate-400 hover:text-rose-600 cursor-pointer"
                >
                  ×
                </button>
              )}
            </span>
          ))}
        </div>
        {canEditCalendar && (
          <div className="flex flex-wrap gap-2 max-w-md">
            <Input aria-label="Holiday date" type="date" value={holidayDate} onChange={(e) => setHolidayDate(e.target.value)} className="w-40" />
            <Input aria-label="Holiday name" value={holidayName} onChange={(e) => setHolidayName(e.target.value)} className="flex-1" />
            <Button size="sm" onClick={() => addHoliday.mutate()} disabled={!holidayDate || !holidayName.trim() || addHoliday.isPending}>
              Add holiday
            </Button>
          </div>
        )}
      </Card>

      {isAdmin && (
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Role Assignments (Org Admin)</h2>
          <div className="divide-y divide-slate-100 text-xs">
            {accountsWithRoles.map((acc) => {
              const current = roleDrafts[acc.account_id] ?? acc.roles;
              const toggleRole = (role: string) => {
                const next = current.includes(role) ? current.filter((r) => r !== role) : [...current, role];
                setRoleDrafts((prev) => ({ ...prev, [acc.account_id]: next }));
              };
              return (
                <div key={acc.account_id} className="py-2.5 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-slate-900">{acc.full_name}</div>
                    <div className="text-slate-500">{acc.email}</div>
                  </div>
                  <div className="flex flex-wrap items-center gap-3">
                    {ALL_ROLES.map((r) => (
                      <label key={r} className="inline-flex items-center gap-1 cursor-pointer">
                        <input type="checkbox" checked={current.includes(r)} onChange={() => toggleRole(r)} />
                        <span>{r}</span>
                      </label>
                    ))}
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => updateRoles.mutate({ account_id: acc.account_id, roles: current })}
                      disabled={updateRoles.isPending}
                    >
                      Save roles
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
