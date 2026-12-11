import { useEffect, useRef, type ReactNode } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, CalendarDays, ChevronDown, ChevronRight, ClipboardList, Ellipsis, FileChartColumn, Inbox, LogOut, Settings, Users, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Sheet } from "./DetailPanel";
import { Avatar, Brand, EmptyState, ErrorState, humanize, LoadingState } from "./ui";

interface NotificationRow {
  id: string;
  title: string;
  link_path: string | null;
  read_at: string | null;
}

const primary = [
  { to: "/today", label: "Today", icon: CalendarDays },
  { to: "/work", label: "Work", icon: ClipboardList },
  { to: "/people", label: "People", icon: Users },
  { to: "/requests", label: "Requests", icon: Inbox },
];
const reports = { to: "/reports", label: "Reports", icon: FileChartColumn };
const payroll = { to: "/payroll", label: "Payroll", icon: Wallet };
const statements = { ...payroll, to: "/payroll?view=statements", label: "My salary statements" };
const settings = { to: "/settings", label: "Settings", icon: Settings };

export function AppShell({ children }: { children: ReactNode }) {
  const { user, hasRole, logout } = useAuth();
  const navigate = useNavigate();
  const { pathname, search } = useLocation();
  const qc = useQueryClient();
  const main = useRef<HTMLElement>(null);
  const previousPath = useRef(pathname);
  const finance = hasRole("finance");
  const more = [reports, ...(finance ? [payroll] : [statements]), settings];
  const active = [...primary, ...more].find(({ to }) => to.split("?")[0] === pathname);

  useEffect(() => {
    if (previousPath.current === pathname) return;
    previousPath.current = pathname;
    window.scrollTo(0, 0);
    main.current?.focus({ preventScroll: true });
  }, [pathname]);

  const notifications = useQuery({
    queryKey: ["notifications", user?.account_id],
    queryFn: () => apiFetch<{ items: NotificationRow[]; unread_count: number }>("/api/v1/notifications"),
    enabled: Boolean(user),
  });

  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch("/api/v1/notifications/" + id + "/read", { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications", user?.account_id] }),
  });

  const signOut = useMutation({ mutationFn: logout });

  if (!user) return null;
  const unread = notifications.data?.unread_count ?? 0;

  return (
    <div className="workspace-shell">
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:z-60 focus:m-3 focus:rounded-lg focus:bg-white focus:p-3">Skip to content</a>
      <aside className="workspace-sidebar">
        <Link to="/today" aria-label="Workforce home" title="Workforce home"><Brand /></Link>
        <nav aria-label="Primary" className="grid gap-1">
          {[...primary, reports, ...(finance ? [payroll] : []), settings].map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className="nav-link" aria-label={label} title={label}>
              <Icon size={19} aria-hidden /><span className="side-label">{label}</span>
            </NavLink>
          ))}
        </nav>
      </aside>

      <div className="workspace-body">
        <header className="workspace-topbar">
          <Link to="/today" className="workspace-mobile-brand" aria-label="Workforce home"><Brand /></Link>
          <div className="workspace-crumb">
            <span className="inline-flex items-center gap-2">Workspace <ChevronRight size={13} aria-hidden /> <span className="text-ink">{pathname === "/payroll" && search === "?view=statements" ? "My salary statements" : active?.label}</span></span>
          </div>
          <div className="flex items-center gap-2">
            <Sheet title="Notifications" description={unread ? unread + " unread" : undefined} trigger={
              <button type="button" className="icon-button" aria-label={unread ? "Notifications, " + unread + " unread" : "Notifications"}>
                <Bell size={18} aria-hidden />{unread > 0 && <span className="unread-dot" aria-hidden />}
              </button>
            }>
              {(close) => (
                <>
                  {notifications.isPending && <LoadingState label="Loading notifications…" />}
                  {notifications.isError && <ErrorState title="Notifications couldn’t load." onRetry={() => void notifications.refetch()} />}
                  {notifications.isSuccess && !notifications.data.items.length && <EmptyState title="You’re caught up" />}
                  {notifications.data?.items.map((row) => (
                    <button key={row.id} type="button" className="menu-row" onClick={() => {
                      if (!row.read_at) markRead.mutate(row.id);
                      if (row.link_path) { close(); navigate(row.link_path); }
                    }}>
                      <span className={row.read_at ? "text-muted" : "font-semibold"}>
                        {!row.read_at && <span className="sr-only">Unread. </span>}{row.title}
                      </span>
                      {row.link_path && <ChevronRight className="ml-auto shrink-0" size={16} aria-hidden />}
                    </button>
                  ))}
                  {markRead.isError && <ErrorState title="Couldn’t mark the notification as read." />}
                </>
              )}
            </Sheet>

            <Sheet title={user.full_name} description={user.roles.map(humanize).join(", ")} trigger={
              <button type="button" className="profile-trigger" aria-label={"Account menu, " + user.full_name}>
                <Avatar name={user.full_name} />
                <span className="profile-name">{user.full_name}</span><ChevronDown size={14} aria-hidden />
              </button>
            }>
              {(close) => (
                <>
                  <Link to={statements.to} className="menu-row" onClick={close}><Wallet size={18} aria-hidden />My salary statements</Link>
                  <button type="button" className="menu-row" disabled={signOut.isPending} onClick={() => { close(); signOut.mutate(); }}><LogOut size={18} aria-hidden />Sign out</button>
                </>
              )}
            </Sheet>
          </div>
        </header>

        <main className="workspace-main" id="main-content" tabIndex={-1} ref={main}>
          {signOut.isError && <ErrorState title={signOut.error.message} onRetry={() => signOut.mutate()} />}
          {children}
        </main>
      </div>

      <nav className="workspace-mobile-nav" aria-label="Mobile navigation">
        {primary.map(({ to, label, icon: Icon }) => (
          <NavLink key={to} to={to} className="nav-link"><Icon size={19} aria-hidden />{label}</NavLink>
        ))}
        <Sheet title="More" trigger={
          <button type="button" className="nav-link" data-current={Boolean(active && more.includes(active))}>
            <Ellipsis size={21} aria-hidden />More
          </button>
        }>
          {(close) => more.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} className="menu-row" onClick={close}><Icon size={18} aria-hidden />{label}</NavLink>
          ))}
        </Sheet>
      </nav>
    </div>
  );
}
