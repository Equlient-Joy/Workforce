import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  BellRing,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  KeyRound,
  Plus,
  RefreshCw,
  ShieldCheck,
} from "lucide-react";
import { apiFetch, ApiError } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorState,
  humanize,
  Input,
  LoadingState,
  PageHeader,
  Select,
  statusTone,
  ViewTabs,
} from "@/components/ui";

const ALL_ROLES = ["employee", "manager", "hr", "finance", "office_services", "org_admin"] as const;
const WEEKDAYS = [
  { id: 1, label: "Mon" },
  { id: 2, label: "Tue" },
  { id: 3, label: "Wed" },
  { id: 4, label: "Thu" },
  { id: 5, label: "Fri" },
  { id: 6, label: "Sat" },
  { id: 7, label: "Sun" },
] as const;

type SectionKey = "calendar" | "access" | "integrations";
type PreviewChannel = "slack" | "teams";

interface CalendarTokenItem {
  id: string;
  scope: string;
  revoked_at: string | null;
  created_at: string;
}

interface HolidayItem {
  id: string;
  local_date: string;
  name: string;
}

interface OrgCalendarResponse {
  calendar: {
    id: string;
    name: string;
    working_days: number[];
    shift_start_local: string;
    shift_end_local: string;
  } | null;
  holidays: HolidayItem[];
}

interface RoleRow {
  account_id: string;
  email: string;
  is_active: number;
  employee_id: string;
  full_name: string;
  role: string | null;
}

interface DestinationItem {
  id: string;
  name: string;
  kind: string;
  mode: "preview" | "live";
  enabled: number | boolean;
}

interface DeliveryItem {
  id: string;
  destination_name: string | null;
  destination_kind: string | null;
  job_kind: string;
  status: string;
  error_text: string | null;
  created_at: string;
}

interface DigestPreviewResponse {
  date: string;
  counts: {
    pending_approvals: number;
    overdue_tasks: number;
    away_today: number;
  };
  summary: string;
  slack_payload: Record<string, unknown>;
  teams_payload: Record<string, unknown>;
}

function formatErr(err: unknown): string {
  if (err instanceof ApiError) return err.detail || err.message;
  if (err instanceof Error) return err.message;
  return "Request failed.";
}

export default function SettingsPage() {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();
  const isAdmin = hasRole("org_admin");
  const canEditCalendar = hasRole("org_admin", "hr");
  const canRunIntegrations = hasRole("org_admin", "hr", "manager");

  const sectionParam = searchParams.get("section") as SectionKey | null;
  const [openSections, setOpenSections] = useState<Record<SectionKey, boolean>>({
    calendar: true,
    access: true,
    integrations: true,
  });

  useEffect(() => {
    if (sectionParam && ["calendar", "access", "integrations"].includes(sectionParam)) {
      setOpenSections((prev) => ({ ...prev, [sectionParam]: true }));
    }
  }, [sectionParam]);

  const toggleSection = (key: SectionKey) => {
    setOpenSections((prev) => {
      const nextVal = !prev[key];
      const nextParams = new URLSearchParams(searchParams);
      if (nextVal) {
        nextParams.set("section", key);
      } else if (nextParams.get("section") === key) {
        nextParams.delete("section");
      }
      setSearchParams(nextParams, { replace: true, preventScrollReset: true });
      return { ...prev, [key]: nextVal };
    });
  };

  // Calendar state
  const [calScope, setCalScope] = useState("team");
  const [createdFeed, setCreatedFeed] = useState("");
  const [copiedFeed, setCopiedFeed] = useState(false);
  const [showRevokedTokens, setShowRevokedTokens] = useState(false);
  const [showHolidayForm, setShowHolidayForm] = useState(false);
  const [holidayDate, setHolidayDate] = useState("2027-01-26");
  const [holidayName, setHolidayName] = useState("Republic Day");
  const [calDays, setCalDays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [calStart, setCalStart] = useState("09:30");
  const [calEnd, setCalEnd] = useState("18:30");

  // Access state
  const [roleSearch, setRoleSearch] = useState("");
  const [expandedAccountId, setExpandedAccountId] = useState<string | null>(null);
  const [roleDrafts, setRoleDrafts] = useState<Record<string, string[]>>({});

  // Integrations state
  const [previewChannel, setPreviewChannel] = useState<PreviewChannel>("slack");
  const [showRawPayload, setShowRawPayload] = useState(false);
  const [showDeliveries, setShowDeliveries] = useState(false);

  // Feedback state
  const [feedback, setFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const tokensQuery = useQuery({
    queryKey: ["cal-tokens", user?.account_id],
    queryFn: () => apiFetch<{ items: CalendarTokenItem[] }>("/api/v1/integrations/calendar-tokens"),
    enabled: Boolean(user),
  });

  const previewQuery = useQuery({
    queryKey: ["digest-preview", user?.account_id],
    queryFn: () => apiFetch<DigestPreviewResponse>("/api/v1/integrations/digests/preview"),
    enabled: Boolean(user),
  });

  const destsQuery = useQuery({
    queryKey: ["destinations", user?.account_id],
    queryFn: () => apiFetch<{ items: DestinationItem[] }>("/api/v1/integrations/destinations"),
    enabled: Boolean(user),
  });

  const deliveriesQuery = useQuery({
    queryKey: ["deliveries", user?.account_id],
    queryFn: () => apiFetch<{ items: DeliveryItem[] }>("/api/v1/integrations/deliveries"),
    enabled: Boolean(user),
  });

  const calQuery = useQuery({
    queryKey: ["org-calendar", user?.account_id],
    queryFn: () => apiFetch<OrgCalendarResponse>("/api/v1/people/calendar"),
    enabled: Boolean(user),
  });

  useEffect(() => {
    if (calQuery.data?.calendar) {
      setCalDays(calQuery.data.calendar.working_days || [1, 2, 3, 4, 5]);
      setCalStart(calQuery.data.calendar.shift_start_local || "09:30");
      setCalEnd(calQuery.data.calendar.shift_end_local || "18:30");
    }
  }, [calQuery.data?.calendar]);

  const rolesQuery = useQuery({
    queryKey: ["roles-list", user?.account_id],
    queryFn: () => apiFetch<{ items: RoleRow[] }>("/api/v1/people/roles"),
    enabled: Boolean(user) && isAdmin,
  });

  const accountsWithRoles = useMemo(() => {
    const map = new Map<
      string,
      { account_id: string; full_name: string; email: string; is_active: number; roles: string[] }
    >();
    for (const row of rolesQuery.data?.items || []) {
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
    const list = Array.from(map.values());
    const q = roleSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter(
      (a) => a.full_name.toLowerCase().includes(q) || a.email.toLowerCase().includes(q)
    );
  }, [rolesQuery.data, roleSearch]);

  const activeTokens = useMemo(
    () => (tokensQuery.data?.items || []).filter((t) => !t.revoked_at),
    [tokensQuery.data]
  );
  const revokedTokens = useMemo(
    () => (tokensQuery.data?.items || []).filter((t) => Boolean(t.revoked_at)),
    [tokensQuery.data]
  );

  // Mutations
  const updateRoles = useMutation({
    mutationFn: (arg: { account_id: string; roles: string[]; name: string }) =>
      apiFetch("/api/v1/people/roles", {
        method: "PUT",
        body: JSON.stringify({
          account_id: arg.account_id,
          assignments: arg.roles.map((r) => ({ role: r, scope_type: "org", scope_id: null })),
        }),
      }),
    onSuccess: (_, arg) => {
      setRoleDrafts((prev) => {
        const next = { ...prev };
        delete next[arg.account_id];
        return next;
      });
      setFeedback({ kind: "success", text: `Role assignments updated for ${arg.name}.` });
      void qc.invalidateQueries({ queryKey: ["roles-list"] });
    },
    onError: (e) => setFeedback({ kind: "error", text: formatErr(e) }),
  });

  const createCalToken = useMutation({
    mutationFn: (scopeOverride?: string) =>
      apiFetch<{ feed_path: string }>(
        `/api/v1/integrations/calendar-token?scope=${encodeURIComponent(scopeOverride || calScope)}`,
        { method: "POST" }
      ),
    onSuccess: (res) => {
      setCreatedFeed(window.location.origin + res.feed_path);
      setCopiedFeed(false);
      setFeedback({ kind: "success", text: "Calendar subscription link generated." });
      void qc.invalidateQueries({ queryKey: ["cal-tokens"] });
    },
    onError: (e) => setFeedback({ kind: "error", text: formatErr(e) }),
  });

  const revokeCalToken = useMutation({
    mutationFn: (id: string) =>
      apiFetch(`/api/v1/integrations/calendar-token/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      setFeedback({ kind: "success", text: "Calendar link revoked." });
      void qc.invalidateQueries({ queryKey: ["cal-tokens"] });
    },
    onError: (e) => setFeedback({ kind: "error", text: formatErr(e) }),
  });

  const rotateCalToken = useMutation({
    mutationFn: async (arg: { id: string; scope: string }) => {
      await apiFetch(`/api/v1/integrations/calendar-token/${arg.id}`, { method: "DELETE" });
      return apiFetch<{ feed_path: string }>(
        `/api/v1/integrations/calendar-token?scope=${encodeURIComponent(arg.scope)}`,
        { method: "POST" }
      );
    },
    onSuccess: (res, arg) => {
      setCreatedFeed(window.location.origin + res.feed_path);
      setCopiedFeed(false);
      setFeedback({
        kind: "success",
        text: `Calendar link rotated (${arg.scope} scope). Previous URL is now revoked.`,
      });
      void qc.invalidateQueries({ queryKey: ["cal-tokens"] });
    },
    onError: (e) => {
      void qc.invalidateQueries({ queryKey: ["cal-tokens"] });
      setFeedback({ kind: "error", text: formatErr(e) });
    },
  });

  const sendDigest = useMutation({
    mutationFn: () =>
      apiFetch<{ results: { status: string }[] }>("/api/v1/integrations/digests/send", {
        method: "POST",
        body: JSON.stringify({}),
      }),
    onSuccess: (res) => {
      const count = res.results?.length ?? 0;
      setFeedback({
        kind: "success",
        text: count > 0 ? `Digest dispatched to ${count} enabled destination(s).` : "Digest dispatched.",
      });
      void qc.invalidateQueries({ queryKey: ["deliveries"] });
    },
    onError: (e) => setFeedback({ kind: "error", text: formatErr(e) }),
  });

  const updateDestination = useMutation({
    mutationFn: (arg: { id: string; mode?: string; enabled?: boolean; name: string }) =>
      apiFetch(`/api/v1/integrations/destinations/${arg.id}`, {
        method: "PATCH",
        body: JSON.stringify({ mode: arg.mode, enabled: arg.enabled }),
      }),
    onSuccess: (_, arg) => {
      setFeedback({ kind: "success", text: `Updated ${arg.name} destination settings.` });
      void qc.invalidateQueries({ queryKey: ["destinations"] });
    },
    onError: (e) => setFeedback({ kind: "error", text: formatErr(e) }),
  });

  const runJobs = useMutation({
    mutationFn: () =>
      apiFetch<{ created_tasks: number; digests_logged: number; ist_date: string }>(
        "/api/v1/integrations/jobs/run",
        { method: "POST" }
      ),
    onSuccess: (res) => {
      setFeedback({
        kind: "success",
        text: `Scheduled jobs ran for ${res.ist_date}: ${res.created_tasks} task(s), ${res.digests_logged} digest(s).`,
      });
      void qc.invalidateQueries({ queryKey: ["deliveries"] });
      void qc.invalidateQueries({ queryKey: ["work-tasks"] });
    },
    onError: (e) => setFeedback({ kind: "error", text: formatErr(e) }),
  });

  const updateCalendar = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/people/calendar", {
        method: "PUT",
        body: JSON.stringify({
          working_days: calDays,
          shift_start_local: calStart,
          shift_end_local: calEnd,
        }),
      }),
    onSuccess: () => {
      setFeedback({ kind: "success", text: "Work calendar updated." });
      void qc.invalidateQueries({ queryKey: ["org-calendar"] });
    },
    onError: (e) => setFeedback({ kind: "error", text: formatErr(e) }),
  });

  const addHoliday = useMutation({
    mutationFn: () =>
      apiFetch("/api/v1/people/holidays", {
        method: "POST",
        body: JSON.stringify({ local_date: holidayDate, name: holidayName.trim() }),
      }),
    onSuccess: () => {
      setShowHolidayForm(false);
      setFeedback({ kind: "success", text: `Holiday "${holidayName.trim()}" added.` });
      void qc.invalidateQueries({ queryKey: ["org-calendar"] });
    },
    onError: (e) => setFeedback({ kind: "error", text: formatErr(e) }),
  });

  const removeHoliday = useMutation({
    mutationFn: (arg: { id: string; name: string }) =>
      apiFetch(`/api/v1/people/holidays/${arg.id}`, { method: "DELETE" }),
    onSuccess: (_, arg) => {
      setFeedback({ kind: "success", text: `Holiday "${arg.name}" removed.` });
      void qc.invalidateQueries({ queryKey: ["org-calendar"] });
    },
    onError: (e) => setFeedback({ kind: "error", text: formatErr(e) }),
  });

  const copyFeedUrl = async () => {
    if (!createdFeed) return;
    try {
      await navigator.clipboard.writeText(createdFeed);
      setCopiedFeed(true);
    } catch {
      setFeedback({ kind: "error", text: "Copy failed — select and copy the URL manually." });
    }
  };

  const weekdayLabels = useMemo(() => {
    const days = calQuery.data?.calendar?.working_days ?? calDays;
    return WEEKDAYS.filter((w) => days.includes(w.id))
      .map((w) => w.label)
      .join(", ");
  }, [calQuery.data?.calendar?.working_days, calDays]);

  const holidayCount = calQuery.data?.holidays?.length ?? 0;
  const destinations = destsQuery.data?.items || [];
  const deliveries = deliveriesQuery.data?.items || [];
  const shiftWindowInvalid = Boolean(calStart && calEnd && calStart >= calEnd);

  return (
    <div className="page-flow">
      <PageHeader
        title="Settings"
        description="Calendars, role-based access, and workspace notification integrations."
      />

      {feedback &&
        (feedback.kind === "error" ? (
          <ErrorState title={feedback.text} />
        ) : (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[#9ec8b6] bg-mint px-3.5 py-2.5 text-sm font-medium text-forest"
          >
            <span>{feedback.text}</span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => setFeedback(null)}
            >
              Dismiss
            </Button>
          </div>
        ))}

      {/* 1. Calendar Section */}
      <Card className="quick-card">
        <button
          type="button"
          aria-expanded={openSections.calendar}
          onClick={() => toggleSection("calendar")}
          className="quick-head w-full text-left"
        >
          <span className="tile-icon">
            <CalendarDays size={20} aria-hidden />
          </span>
          <div>
            <h2>Calendar</h2>
            <p>
              {weekdayLabels || "Working days"} ·{" "}
              {calQuery.data?.calendar
                ? `${calQuery.data.calendar.shift_start_local}–${calQuery.data.calendar.shift_end_local}`
                : "Shift hours"}{" "}
              · {holidayCount} holiday(s) · {activeTokens.length} active .ics link(s)
            </p>
          </div>
          {openSections.calendar ? (
            <ChevronDown size={18} className="shrink-0 text-muted" aria-hidden />
          ) : (
            <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
          )}
        </button>

        {openSections.calendar && (
          <div className="grid gap-5 border-t border-line pt-4">
            {/* Personal .ics feeds */}
            <section aria-label="Calendar subscriptions" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">Calendar Subscription (.ics)</h3>
                  <p className="text-xs text-muted">
                    Subscribe to shifts and approved time away in external calendar apps.
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-end gap-2">
                <label className="grid gap-1 text-xs font-semibold text-ink">
                  <span>Feed scope</span>
                  <Select
                    aria-label="Calendar scope"
                    value={calScope}
                    onChange={(e) => setCalScope(e.target.value)}
                    className="w-32"
                  >
                    <option value="team">Team</option>
                    <option value="org">Org</option>
                  </Select>
                </label>

                <Button
                  type="button"
                  size="sm"
                  onClick={() => createCalToken.mutate(calScope)}
                  disabled={createCalToken.isPending}
                >
                  {createCalToken.isPending ? "Generating…" : "Generate revocable .ics link"}
                </Button>

                {createdFeed && (
                  <a
                    href={createdFeed}
                    className="ui-button ui-button--outline ui-button--sm"
                  >
                    Download .ics
                  </a>
                )}
              </div>

              {createdFeed && (
                <div className="inline-form">
                  <label className="grid gap-1 text-xs font-semibold text-ink">
                    <span>Generated calendar feed URL (shown once — copy or download now)</span>
                    <div className="flex flex-wrap gap-2">
                      <Input
                        readOnly
                        aria-label="Generated calendar feed URL"
                        value={createdFeed}
                        className="flex-1 text-xs"
                      />
                      <Button type="button" size="sm" variant="outline" onClick={() => void copyFeedUrl()}>
                        {copiedFeed ? <Check size={14} aria-hidden /> : <Copy size={14} aria-hidden />}
                        {copiedFeed ? "Copied" : "Copy URL"}
                      </Button>
                    </div>
                  </label>
                </div>
              )}

              {tokensQuery.isPending && <LoadingState label="Loading calendar links…" />}
              {tokensQuery.isError && (
                <ErrorState
                  title={`Couldn’t load calendar links: ${formatErr(tokensQuery.error)}`}
                  onRetry={() => void tokensQuery.refetch()}
                />
              )}

              {tokensQuery.isSuccess && activeTokens.length === 0 && (
                <EmptyState
                  title="No active calendar links"
                  description="Generate a revocable .ics link above to subscribe from Outlook, Apple, or Google Calendar."
                />
              )}

              {activeTokens.length > 0 && (
                <ul className="record-list rounded-xl border border-line bg-surface">
                  {activeTokens.map((t) => (
                    <li
                      key={t.id}
                      className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                    >
                      <div className="min-w-0 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-ink">{t.id}</span>
                          <Badge tone="indigo">{humanize(t.scope)} scope</Badge>
                          <Badge tone="green">Active</Badge>
                        </div>
                        <div className="text-muted">Created {t.created_at.slice(0, 10)}</div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => rotateCalToken.mutate({ id: t.id, scope: t.scope })}
                          disabled={rotateCalToken.isPending || revokeCalToken.isPending}
                        >
                          <RefreshCw size={13} aria-hidden />
                          Rotate
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => revokeCalToken.mutate(t.id)}
                          disabled={revokeCalToken.isPending || rotateCalToken.isPending}
                        >
                          Revoke
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              )}

              {revokedTokens.length > 0 && (
                <div>
                  <button
                    type="button"
                    className="text-link text-xs"
                    aria-expanded={showRevokedTokens}
                    onClick={() => setShowRevokedTokens((v) => !v)}
                  >
                    {showRevokedTokens
                      ? "Hide revoked links"
                      : `Show revoked links (${revokedTokens.length})`}
                  </button>
                  {showRevokedTokens && (
                    <ul className="record-list mt-2 rounded-xl border border-line bg-canvas">
                      {revokedTokens.map((t) => (
                        <li
                          key={t.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2 text-xs text-muted"
                        >
                          <span>
                            {t.id} ({humanize(t.scope)})
                          </span>
                          <Badge tone="slate">
                            Revoked {t.revoked_at ? t.revoked_at.slice(0, 10) : ""}
                          </Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>

            {/* Organization Work Calendar & Holidays */}
            <section
              aria-label="Organization work calendar and holidays"
              className="space-y-3 border-t border-line pt-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-ink">
                    Organization Work Calendar & Holidays
                  </h3>
                  {calQuery.data?.calendar && (
                    <p className="text-xs text-muted">
                      {calQuery.data.calendar.name} · Shift{" "}
                      {calQuery.data.calendar.shift_start_local}–
                      {calQuery.data.calendar.shift_end_local} · {weekdayLabels}
                    </p>
                  )}
                </div>
                {!canEditCalendar && <Badge tone="slate">Read-only</Badge>}
              </div>

              {calQuery.isPending && <LoadingState label="Loading organization calendar…" />}
              {calQuery.isError && (
                <ErrorState
                  title={`Couldn’t load work calendar: ${formatErr(calQuery.error)}`}
                  onRetry={() => void calQuery.refetch()}
                />
              )}

              {canEditCalendar && (
                <form
                  className="inline-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    updateCalendar.mutate();
                  }}
                >
                  <fieldset className="space-y-2">
                    <legend className="text-xs font-semibold text-ink">Working weekdays</legend>
                    <div className="flex flex-wrap items-center gap-3">
                      {WEEKDAYS.map((wd) => {
                        const checked = calDays.includes(wd.id);
                        return (
                          <label key={wd.id} className="check-label">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() =>
                                setCalDays((prev) =>
                                  checked
                                    ? prev.filter((d) => d !== wd.id)
                                    : [...prev, wd.id].sort((a, b) => a - b)
                                )
                              }
                            />
                            <span>{wd.label}</span>
                          </label>
                        );
                      })}
                    </div>
                  </fieldset>

                  <div className="flex flex-wrap items-end gap-3">
                    <label className="grid gap-1 text-xs font-semibold text-ink">
                      <span>Default shift start</span>
                      <Input
                        aria-label="Default shift start"
                        type="time"
                        value={calStart}
                        onChange={(e) => setCalStart(e.target.value)}
                        className="w-32"
                      />
                    </label>
                    <label className="grid gap-1 text-xs font-semibold text-ink">
                      <span>Default shift end</span>
                      <Input
                        aria-label="Default shift end"
                        type="time"
                        value={calEnd}
                        onChange={(e) => setCalEnd(e.target.value)}
                        className="w-32"
                      />
                    </label>
                    <Button
                      type="submit"
                      size="sm"
                      variant="outline"
                      disabled={
                        calDays.length === 0 || shiftWindowInvalid || updateCalendar.isPending
                      }
                    >
                      {updateCalendar.isPending ? "Saving…" : "Save calendar"}
                    </Button>
                  </div>
                  {shiftWindowInvalid && (
                    <p role="alert" className="text-xs text-rose-700">
                      Shift end time must be after shift start time.
                    </p>
                  )}
                </form>
              )}

              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-ink">
                    Holidays ({holidayCount})
                  </span>
                  {canEditCalendar && (
                    <button
                      type="button"
                      className="text-link text-xs"
                      aria-expanded={showHolidayForm}
                      onClick={() => setShowHolidayForm((v) => !v)}
                    >
                      <Plus size={13} aria-hidden />
                      {showHolidayForm ? "Hide holiday form" : "Add holiday"}
                    </button>
                  )}
                </div>

                {calQuery.isSuccess && holidayCount === 0 ? (
                  <EmptyState title="No holidays scheduled" />
                ) : (
                  <div className="flex flex-wrap gap-2 text-xs">
                    {(calQuery.data?.holidays || []).map((h) => (
                      <span
                        key={h.id}
                        className="inline-flex items-center gap-1.5 rounded-full border border-line bg-slate-50 px-3 py-1 font-medium text-ink"
                      >
                        <span>
                          {h.local_date}: {h.name}
                        </span>
                        {canEditCalendar && (
                          <button
                            type="button"
                            aria-label={`Remove holiday ${h.name}`}
                            onClick={() => removeHoliday.mutate({ id: h.id, name: h.name })}
                            disabled={removeHoliday.isPending}
                            className="ml-0.5 text-muted hover:text-rose-700"
                          >
                            ×
                          </button>
                        )}
                      </span>
                    ))}
                  </div>
                )}

                {canEditCalendar && showHolidayForm && (
                  <form
                    className="inline-form"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addHoliday.mutate();
                    }}
                  >
                    <div className="field-grid">
                      <label>
                        Holiday date
                        <Input
                          aria-label="Holiday date"
                          type="date"
                          required
                          value={holidayDate}
                          onChange={(e) => setHolidayDate(e.target.value)}
                        />
                      </label>
                      <label>
                        Holiday name
                        <Input
                          aria-label="Holiday name"
                          required
                          value={holidayName}
                          onChange={(e) => setHolidayName(e.target.value)}
                        />
                      </label>
                    </div>
                    <div className="flex flex-wrap justify-end gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => setShowHolidayForm(false)}
                        disabled={addHoliday.isPending}
                      >
                        Cancel
                      </Button>
                      <Button
                        type="submit"
                        size="sm"
                        disabled={!holidayDate || !holidayName.trim() || addHoliday.isPending}
                      >
                        {addHoliday.isPending ? "Adding…" : "Add holiday"}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            </section>
          </div>
        )}
      </Card>

      {/* 2. Access Section */}
      <Card className="quick-card">
        <button
          type="button"
          aria-expanded={openSections.access}
          onClick={() => toggleSection("access")}
          className="quick-head w-full text-left"
        >
          <span className="tile-icon tile-icon--warm">
            <ShieldCheck size={20} aria-hidden />
          </span>
          <div>
            <h2>Access</h2>
            <p>
              {isAdmin
                ? `Role assignments across ${accountsWithRoles.length} account(s)`
                : `Your active roles: ${(user?.roles || []).map(humanize).join(", ")}`}
            </p>
          </div>
          {openSections.access ? (
            <ChevronDown size={18} className="shrink-0 text-muted" aria-hidden />
          ) : (
            <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
          )}
        </button>

        {openSections.access && (
          <div className="space-y-3 border-t border-line pt-4">
            {!isAdmin ? (
              <div className="rounded-xl border border-line bg-canvas p-3.5 text-xs space-y-2">
                <div className="font-semibold text-ink">
                  {user?.full_name} ({user?.email})
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(user?.roles || []).map((r) => (
                    <Badge key={r} tone="indigo">
                      {humanize(r)}
                    </Badge>
                  ))}
                </div>
                <p className="text-muted">
                  Only Organization Admins can view or update role assignments for workspace accounts.
                </p>
              </div>
            ) : (
              <>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="grid gap-1 text-xs font-semibold text-ink sm:w-72">
                    <span>Filter accounts</span>
                    <Input
                      aria-label="Filter accounts"
                      placeholder="Search by name or email…"
                      value={roleSearch}
                      onChange={(e) => setRoleSearch(e.target.value)}
                    />
                  </label>
                  <Badge tone="slate">Org Admin</Badge>
                </div>

                {rolesQuery.isPending && <LoadingState label="Loading role assignments…" />}
                {rolesQuery.isError && (
                  <ErrorState
                    title={`Couldn’t load role assignments: ${formatErr(rolesQuery.error)}`}
                    onRetry={() => void rolesQuery.refetch()}
                  />
                )}

                {rolesQuery.isSuccess && accountsWithRoles.length === 0 && (
                  <EmptyState
                    title="No matching accounts"
                    description="Clear the search filter to see all accounts."
                  />
                )}

                {accountsWithRoles.length > 0 && (
                  <ul className="record-list rounded-xl border border-line bg-surface">
                    {accountsWithRoles.map((acc) => {
                      const current = roleDrafts[acc.account_id] ?? acc.roles;
                      const isExpanded = expandedAccountId === acc.account_id;
                      const isDirty =
                        roleDrafts[acc.account_id] !== undefined &&
                        ([...current].sort().join(",") !== [...acc.roles].sort().join(","));

                      const toggleRole = (role: string) => {
                        const next = current.includes(role)
                          ? current.filter((r) => r !== role)
                          : [...current, role];
                        setRoleDrafts((prev) => ({ ...prev, [acc.account_id]: next }));
                      };

                      return (
                        <li key={acc.account_id} className="p-3.5 space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-ink">
                                  {acc.full_name}
                                </span>
                                <Badge tone={acc.is_active ? "green" : "slate"}>
                                  {acc.is_active ? "Active" : "Inactive"}
                                </Badge>
                                {isDirty && <Badge tone="amber">Unsaved</Badge>}
                              </div>
                              <div className="text-xs text-muted break-all">{acc.email}</div>
                              <div className="flex flex-wrap gap-1 pt-0.5">
                                {acc.roles.map((r) => (
                                  <Badge key={r} tone="indigo">
                                    {humanize(r)}
                                  </Badge>
                                ))}
                              </div>
                            </div>

                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              aria-expanded={isExpanded}
                              onClick={() =>
                                setExpandedAccountId((prev) =>
                                  prev === acc.account_id ? null : acc.account_id
                                )
                              }
                            >
                              <KeyRound size={13} aria-hidden />
                              {isExpanded ? "Hide roles" : "Manage roles"}
                            </Button>
                          </div>

                          {isExpanded && (
                            <div className="inline-form">
                              <fieldset className="space-y-2">
                                <legend className="text-xs font-semibold text-ink">
                                  Assigned roles for {acc.full_name}
                                </legend>
                                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                  {ALL_ROLES.map((r) => (
                                    <label key={r} className="check-label">
                                      <input
                                        type="checkbox"
                                        checked={current.includes(r)}
                                        onChange={() => toggleRole(r)}
                                      />
                                      <span>{humanize(r)}</span>
                                    </label>
                                  ))}
                                </div>
                              </fieldset>

                              <div className="flex flex-wrap justify-end gap-2">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="ghost"
                                  onClick={() => {
                                    setRoleDrafts((prev) => {
                                      const next = { ...prev };
                                      delete next[acc.account_id];
                                      return next;
                                    });
                                    setExpandedAccountId(null);
                                  }}
                                  disabled={updateRoles.isPending}
                                >
                                  Cancel
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  onClick={() =>
                                    updateRoles.mutate({
                                      account_id: acc.account_id,
                                      roles: current,
                                      name: acc.full_name,
                                    })
                                  }
                                  disabled={updateRoles.isPending || current.length === 0}
                                >
                                  {updateRoles.isPending ? "Saving…" : "Save roles"}
                                </Button>
                              </div>
                            </div>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </>
            )}
          </div>
        )}
      </Card>

      {/* 3. Integrations Section */}
      <Card className="quick-card">
        <button
          type="button"
          aria-expanded={openSections.integrations}
          onClick={() => toggleSection("integrations")}
          className="quick-head w-full text-left"
        >
          <span className="tile-icon">
            <BellRing size={20} aria-hidden />
          </span>
          <div>
            <h2>Integrations</h2>
            <p>
              {destinations.length} destination(s) · {deliveries.length} recent delivery log(s)
            </p>
          </div>
          {openSections.integrations ? (
            <ChevronDown size={18} className="shrink-0 text-muted" aria-hidden />
          ) : (
            <ChevronRight size={18} className="shrink-0 text-muted" aria-hidden />
          )}
        </button>

        {openSections.integrations && (
          <div className="space-y-5 border-t border-line pt-4">
            {/* Action bar */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-ink">Scheduled Jobs & Digest Dispatch</h3>
                <p className="text-xs text-muted">
                  Run recurring task & digest jobs or manually dispatch a digest to enabled channels.
                </p>
              </div>
              {canRunIntegrations ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => runJobs.mutate()}
                    disabled={runJobs.isPending}
                  >
                    {runJobs.isPending ? "Running jobs…" : "Run scheduled jobs"}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => sendDigest.mutate()}
                    disabled={sendDigest.isPending}
                  >
                    {sendDigest.isPending ? "Dispatching…" : "Dispatch digest"}
                  </Button>
                </div>
              ) : (
                <Badge tone="slate">Manager, HR, or Admin required to dispatch</Badge>
              )}
            </div>

            {/* Destinations */}
            <section aria-label="Integration destinations" className="space-y-2">
              <h3 className="text-xs font-bold uppercase tracking-wide text-muted">Destinations</h3>
              {destsQuery.isPending && <LoadingState label="Loading destinations…" />}
              {destsQuery.isError && (
                <ErrorState
                  title={`Couldn’t load destinations: ${formatErr(destsQuery.error)}`}
                  onRetry={() => void destsQuery.refetch()}
                />
              )}
              {destsQuery.isSuccess && destinations.length === 0 && (
                <EmptyState title="No integration destinations configured" />
              )}
              {destinations.length > 0 && (
                <ul className="record-list rounded-xl border border-line bg-surface">
                  {destinations.map((d) => {
                    const isEnabled = Boolean(d.enabled);
                    return (
                      <li
                        key={d.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center gap-2 min-w-0">
                          <span className="font-semibold text-ink">{d.name}</span>
                          <Badge tone="slate">{humanize(d.kind)}</Badge>
                          <Badge tone={isEnabled ? "green" : "slate"}>
                            {isEnabled ? "Enabled" : "Disabled"}
                          </Badge>
                        </div>

                        {isAdmin ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Select
                              aria-label={`Mode for ${d.name}`}
                              value={d.mode}
                              onChange={(e) =>
                                updateDestination.mutate({
                                  id: d.id,
                                  mode: e.target.value,
                                  name: d.name,
                                })
                              }
                              disabled={updateDestination.isPending}
                              className="w-28 text-xs"
                            >
                              <option value="preview">preview</option>
                              <option value="live">live</option>
                            </Select>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              onClick={() =>
                                updateDestination.mutate({
                                  id: d.id,
                                  enabled: !isEnabled,
                                  name: d.name,
                                })
                              }
                              disabled={updateDestination.isPending}
                            >
                              {isEnabled ? "Disable" : "Enable"}
                            </Button>
                          </div>
                        ) : (
                          <Badge tone="indigo">{d.mode} mode</Badge>
                        )}
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>

            {/* Slack & Teams Digest Preview */}
            <section aria-label="Slack and Teams digest preview" className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-xs font-bold uppercase tracking-wide text-muted">
                  Slack & Teams Digest Preview
                </h3>
                <ViewTabs
                  label="Digest preview channel"
                  options={[
                    { value: "slack", label: "Slack" },
                    { value: "teams", label: "Teams" },
                  ]}
                  value={previewChannel}
                  onChange={setPreviewChannel}
                />
              </div>

              {previewQuery.isPending && <LoadingState label="Loading digest preview…" />}
              {previewQuery.isError && (
                <ErrorState
                  title={`Couldn’t load digest preview: ${formatErr(previewQuery.error)}`}
                  onRetry={() => void previewQuery.refetch()}
                />
              )}

              {previewQuery.data && (
                <div className="rounded-xl border border-line bg-canvas p-3.5 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      {previewChannel === "slack" ? "Slack Block Kit Preview" : "Microsoft Teams Adaptive Card Preview"}
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      <Badge tone="amber">
                        Pending approvals: {previewQuery.data.counts?.pending_approvals ?? 0}
                      </Badge>
                      <Badge tone="rose">
                        Overdue tasks: {previewQuery.data.counts?.overdue_tasks ?? 0}
                      </Badge>
                      <Badge tone="indigo">
                        Away today: {previewQuery.data.counts?.away_today ?? 0}
                      </Badge>
                    </div>
                  </div>

                  <div className="rounded-lg border border-line bg-surface p-3 space-y-2">
                    <p className="font-medium text-ink">{previewQuery.data.summary}</p>
                    <p className="text-muted">
                      {previewChannel === "slack"
                        ? "Includes quick links to Open Requests and Open Work in Slack."
                        : "Includes AdaptiveCard v1.4 action button to Open Workforce Requests in Teams."}
                    </p>
                  </div>

                  <div>
                    <button
                      type="button"
                      className="text-link text-xs"
                      aria-expanded={showRawPayload}
                      onClick={() => setShowRawPayload((v) => !v)}
                    >
                      {showRawPayload
                        ? `Hide raw ${humanize(previewChannel)} JSON`
                        : `Show raw ${humanize(previewChannel)} JSON`}
                    </button>
                    {showRawPayload && (
                      <pre className="mt-2 overflow-x-auto rounded-lg border border-line bg-surface p-3 text-[11px] text-muted">
                        {JSON.stringify(
                          previewChannel === "slack"
                            ? previewQuery.data.slack_payload
                            : previewQuery.data.teams_payload,
                          null,
                          2
                        )}
                      </pre>
                    )}
                  </div>
                </div>
              )}
            </section>

            {/* Recent Delivery Attempts (progressively disclosed) */}
            <section aria-label="Recent delivery attempts" className="border-t border-line pt-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  className="text-link text-xs"
                  aria-expanded={showDeliveries}
                  onClick={() => setShowDeliveries((v) => !v)}
                >
                  {showDeliveries
                    ? "Hide recent delivery attempts"
                    : `Recent delivery attempts (${deliveries.length})`}
                </button>
                {deliveries[0] && !showDeliveries && (
                  <span className="text-xs text-muted">
                    Latest: {deliveries[0].destination_name || deliveries[0].job_kind} ·{" "}
                    <Badge tone={statusTone(deliveries[0].status)}>{deliveries[0].status}</Badge>
                  </span>
                )}
              </div>

              {showDeliveries && (
                <div className="mt-3">
                  {deliveriesQuery.isPending && <LoadingState label="Loading delivery attempts…" />}
                  {deliveriesQuery.isError && (
                    <ErrorState
                      title={`Couldn’t load delivery history: ${formatErr(deliveriesQuery.error)}`}
                      onRetry={() => void deliveriesQuery.refetch()}
                    />
                  )}
                  {deliveriesQuery.isSuccess && deliveries.length === 0 && (
                    <EmptyState title="No delivery attempts recorded yet" />
                  )}
                  {deliveries.length > 0 && (
                    <ul className="record-list rounded-xl border border-line bg-surface">
                      {deliveries.slice(0, 10).map((del) => (
                        <li
                          key={del.id}
                          className="flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5 text-xs"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <div className="font-semibold text-ink">
                              {del.destination_name || humanize(del.job_kind)}
                            </div>
                            <div className="text-muted tabular-nums">
                              {del.created_at.slice(0, 16).replace("T", " ")} UTC
                            </div>
                            {del.error_text && (
                              <div className="text-rose-700 break-words">{del.error_text}</div>
                            )}
                          </div>
                          <Badge tone={statusTone(del.status)}>{del.status}</Badge>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              )}
            </section>
          </div>
        )}
      </Card>
    </div>
  );
}
