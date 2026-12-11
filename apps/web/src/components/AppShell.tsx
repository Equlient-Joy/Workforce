import { useState, type ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell, Calendar, CheckSquare, FileBarChart2, Inbox, LogOut, Settings, Users, Wallet } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, Button } from "./ui";

interface NotificationRow {
  id: string;
  title: string;
  link_path: string;
  read_at: string | null;
  created_at: string;
}

export function AppShell({ children }: { children: ReactNode }) {
  const { user, health, hasRole, logout } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [notifOpen, setNotifOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  const { data: notifData } = useQuery({
    queryKey: ["notifications", user?.account_id],
    queryFn: () => apiFetch<{ items: NotificationRow[]; unread_count: number }>("/api/v1/notifications"),
    enabled: Boolean(user),
  });

  const markRead = useMutation({
    mutationFn: (id: string) => apiFetch(`/api/v1/notifications/${id}/read`, { method: "POST" }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["notifications"] }),
  });

  const navItems = [
    { to: "/today", label: "Today", icon: Calendar },
    { to: "/work", label: "Work", icon: CheckSquare },
    { to: "/people", label: "People", icon: Users },
    { to: "/requests", label: "Requests", icon: Inbox },
    { to: "/reports", label: "Reports", icon: FileBarChart2 },
  ];
  const mobileNavItems = hasRole("finance")
    ? [...navItems, { to: "/payroll", label: "Payroll", icon: Wallet }]
    : navItems;

  return (
    <div className="min-h-screen flex flex-col bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white print:hidden">
        <div className="mx-auto flex h-14 max-w-7xl items-center justify-between px-4">
          <div className="flex items-center gap-6">
            <Link to="/today" className="flex items-center gap-2 font-semibold text-slate-900">
              <span className="inline-flex h-7 w-7 items-center justify-center rounded-md bg-indigo-600 text-xs font-bold text-white">
                WF
              </span>
              <span>Workforce</span>
            </Link>
            <nav aria-label="Primary" className="hidden md:flex items-center gap-1">
              {navItems.map(({ to, label, icon: Icon }) => (
                <NavLink
                  key={to}
                  to={to}
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
                      isActive ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"
                    }`
                  }
                >
                  <Icon className="h-4 w-4" />
                  {label}
                </NavLink>
              ))}
              {hasRole("finance") && (
                <NavLink
                  to="/payroll"
                  className={({ isActive }) =>
                    `inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium ${
                      isActive ? "bg-indigo-50 text-indigo-700" : "text-slate-600 hover:bg-slate-100"
                    }`
                  }
                >
                  <Wallet className="h-4 w-4" />
                  Payroll
                </NavLink>
              )}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            <div className="hidden sm:flex items-center gap-1.5">
              <Badge tone="slate">{health.environment}</Badge>
              <Badge tone="indigo">Slack/Teams: {health.integration_mode}</Badge>
            </div>

            <div className="relative">
              <Button
                variant="ghost"
                size="sm"
                aria-label="Notifications"
                onClick={() => {
                  setNotifOpen((v) => !v);
                  setMenuOpen(false);
                }}
              >
                <Bell className="h-4 w-4" />
                {notifData && notifData.unread_count > 0 && (
                  <span className="rounded-full bg-rose-600 px-1.5 py-0.2 text-[10px] text-white">
                    {notifData.unread_count}
                  </span>
                )}
              </Button>
              {notifOpen && (
                <div className="absolute right-0 mt-2 w-80 rounded-lg border border-slate-200 bg-white p-2 shadow-lg">
                  <div className="px-2 py-1 text-xs font-semibold text-slate-500">Notifications</div>
                  <div className="max-h-64 overflow-y-auto divide-y divide-slate-100">
                    {(notifData?.items || []).slice(0, 10).map((n) => (
                      <button
                        key={n.id}
                        className={`w-full text-left px-2 py-2 text-xs hover:bg-slate-50 ${
                          n.read_at ? "text-slate-500" : "font-medium text-slate-900"
                        }`}
                        onClick={() => {
                          if (!n.read_at) markRead.mutate(n.id);
                          setNotifOpen(false);
                          navigate(n.link_path);
                        }}
                      >
                        <div>{n.title}</div>
                        <div className="text-[10px] text-slate-400">{n.created_at.slice(0, 10)}</div>
                      </button>
                    ))}
                    {(!notifData || notifData.items.length === 0) && (
                      <div className="px-2 py-3 text-xs text-slate-500">No notifications</div>
                    )}
                  </div>
                </div>
              )}
            </div>

            <div className="relative">
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setMenuOpen((v) => !v);
                  setNotifOpen(false);
                }}
              >
                <span className="max-w-32 truncate">{user?.full_name}</span>
              </Button>
              {menuOpen && (
                <div className="absolute right-0 mt-2 w-56 rounded-lg border border-slate-200 bg-white p-1.5 shadow-lg text-sm">
                  <div className="px-2 py-1.5 border-b border-slate-100">
                    <div className="font-medium text-slate-900">{user?.full_name}</div>
                    <div className="text-xs text-slate-500">{user?.roles.join(", ")}</div>
                  </div>
                  <Link
                    to="/payroll"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-slate-700 hover:bg-slate-100"
                  >
                    <Wallet className="h-4 w-4" /> My Salary Statements
                  </Link>
                  <Link
                    to="/settings"
                    onClick={() => setMenuOpen(false)}
                    className="flex items-center gap-2 rounded-md px-2 py-1.5 text-slate-700 hover:bg-slate-100"
                  >
                    <Settings className="h-4 w-4" /> Settings & Integrations
                  </Link>
                  <button
                    onClick={async () => {
                      setMenuOpen(false);
                      await logout();
                      navigate("/login");
                    }}
                    className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-rose-600 hover:bg-rose-50"
                  >
                    <LogOut className="h-4 w-4" /> Sign out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-7xl flex-1 px-4 py-6 pb-20 md:pb-8">{children}</main>

      <nav
        aria-label="Mobile"
        className="fixed bottom-0 inset-x-0 z-30 flex justify-around border-t border-slate-200 bg-white py-2 md:hidden print:hidden"
      >
        {mobileNavItems.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) =>
              `flex flex-col items-center gap-0.5 text-[11px] ${
                isActive ? "text-indigo-700 font-semibold" : "text-slate-600"
              }`
            }
          >
            <Icon className="h-4 w-4" />
            {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
