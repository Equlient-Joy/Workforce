import { useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Badge, Button, Card, Input } from "@/components/ui";

interface DemoAccount {
  email: string;
  full_name: string;
  title: string;
  roles: string[];
}

export default function LoginPage() {
  const { login, health } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState("employee@workforce.demo");
  const [password, setPassword] = useState("DemoPass!2026");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const { data: demo } = useQuery({
    queryKey: ["demo-accounts"],
    queryFn: () => apiFetch<{ accounts: DemoAccount[] }>("/api/v1/auth/demo-accounts"),
  });

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await login(email, password);
      navigate("/today");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 px-4 py-10">
      <div className="w-full max-w-3xl grid gap-6 md:grid-cols-2">
        <Card className="space-y-4">
          <div className="flex items-center justify-between">
            <h1 className="text-xl font-semibold text-slate-900">Sign in to Workforce</h1>
            <Badge tone="indigo">{health.environment}</Badge>
          </div>
          <p className="text-xs text-slate-500">
            Office management demo · Timezone {health.timezone} · Slack/Teams in {health.integration_mode} mode
          </p>
          <form onSubmit={submit} className="space-y-3">
            <div>
              <label htmlFor="email" className="block text-xs font-medium text-slate-700 mb-1">
                Work Email
              </label>
              <Input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            <div>
              <label htmlFor="password" className="block text-xs font-medium text-slate-700 mb-1">
                Password
              </label>
              <Input
                id="password"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
            </div>
            {error && <div className="rounded-md bg-rose-50 px-3 py-2 text-xs text-rose-700">{error}</div>}
            <Button type="submit" disabled={busy} className="w-full">
              {busy ? "Signing in..." : "Sign in"}
            </Button>
          </form>
        </Card>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-slate-900">Demo Role Accounts</h2>
          <p className="text-xs text-slate-500">Click any account to sign in immediately (password: DemoPass!2026).</p>
          <div className="space-y-2 max-h-80 overflow-y-auto">
            {(demo?.accounts || []).map((acc) => (
              <button
                key={acc.email}
                type="button"
                onClick={async () => {
                  setEmail(acc.email);
                  setPassword("DemoPass!2026");
                  setError("");
                  setBusy(true);
                  try {
                    await login(acc.email, "DemoPass!2026");
                    navigate("/today");
                  } catch (err) {
                    setError(err instanceof Error ? err.message : "Sign-in failed");
                  } finally {
                    setBusy(false);
                  }
                }}
                className="w-full rounded-md border border-slate-200 px-3 py-2 text-left hover:border-indigo-400 hover:bg-indigo-50/40 cursor-pointer"
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-medium text-slate-900">{acc.full_name}</span>
                  <Badge tone="slate">{acc.roles.join(", ")}</Badge>
                </div>
                <div className="text-xs text-slate-500">
                  {acc.title} · {acc.email}
                </div>
              </button>
            ))}
          </div>
        </Card>
      </div>
    </div>
  );
}
