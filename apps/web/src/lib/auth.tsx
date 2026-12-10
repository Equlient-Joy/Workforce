import { createContext, useContext, useEffect, useState, type ReactNode } from "react";
import { apiFetch, setCsrfToken } from "./api";

export interface UserSession {
  account_id: string;
  employee_id: string;
  org_id: string;
  email: string;
  full_name: string;
  team_id: string;
  roles: string[];
  csrf_token: string;
}

interface HealthInfo {
  environment: string;
  integration_mode: string;
  timezone: string;
}

interface AuthContextValue {
  user: UserSession | null;
  loading: boolean;
  health: HealthInfo;
  hasRole: (...roles: string[]) => boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refresh: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserSession | null>(null);
  const [loading, setLoading] = useState(true);
  const [health, setHealth] = useState<HealthInfo>({
    environment: "local",
    integration_mode: "preview",
    timezone: "Asia/Kolkata",
  });

  const refresh = async () => {
    try {
      const [h, me] = await Promise.all([
        apiFetch<HealthInfo>("/api/v1/health").catch(() => health),
        apiFetch<UserSession>("/api/v1/auth/me").catch(() => null),
      ]);
      setHealth(h);
      if (me) {
        setCsrfToken(me.csrf_token);
        setUser(me);
      } else {
        setCsrfToken("");
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void refresh();
  }, []);

  const login = async (email: string, password: string) => {
    const res = await apiFetch<UserSession>("/api/v1/auth/login", {
      method: "POST",
      body: JSON.stringify({ email, password }),
    });
    setCsrfToken(res.csrf_token);
    setUser(res);
  };

  const logout = async () => {
    try {
      await apiFetch("/api/v1/auth/logout", { method: "POST" });
    } finally {
      setCsrfToken("");
      setUser(null);
    }
  };

  const hasRole = (...roles: string[]) =>
    Boolean(user && roles.some((r) => user.roles.includes(r)));

  return (
    <AuthContext.Provider value={{ user, loading, health, hasRole, login, logout, refresh }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
