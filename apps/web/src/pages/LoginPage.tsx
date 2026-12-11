import { useState, type FormEvent } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowRight, KeyRound } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { Avatar, Brand, Button, EmptyState, ErrorState, Input, LoadingState, PageHeader } from "@/components/ui";

interface DemoAccount {
  email: string;
  full_name: string;
  title: string;
  roles: string[];
}

const demoPassword = "DemoPass!2026";

export default function LoginPage() {
  const { login, user, loading } = useAuth();
  const navigate = useNavigate();
  const { state } = useLocation();
  const from = state?.from;
  const next = typeof from === "string" && /^\/(?![/\\])/.test(from) ? from : "/today";
  const [email, setEmail] = useState("employee@workforce.demo");
  const [password, setPassword] = useState(demoPassword);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const demo = useQuery({
    queryKey: ["demo-accounts"],
    queryFn: () => apiFetch<{ accounts: DemoAccount[] }>("/api/v1/auth/demo-accounts"),
    enabled: !user,
  });

  const signIn = async (workEmail: string, workPassword: string) => {
    setError("");
    setBusy(true);
    try {
      await login(workEmail, workPassword);
      navigate(next, { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Sign-in failed.");
    } finally {
      setBusy(false);
    }
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void signIn(email, password);
  };

  if (loading) return <main className="p-8"><LoadingState label="Loading Workforce…" /></main>;
  if (user) return <Navigate to={next} replace />;

  return (
    <main className="login-shell">
      <section className="login-main">
        <Brand />
        <div className="login-form">
          <PageHeader title="Sign in to Workforce" description="Use your work account or choose a demo account." />
          <form onSubmit={submit} className="mt-7 grid gap-4">
            <label className="grid gap-1.5 text-sm font-semibold">
              Work email
              <Input type="email" name="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </label>
            <label className="grid gap-1.5 text-sm font-semibold">
              Password
              <Input type="password" name="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </label>
            {error && <ErrorState title={error} />}
            <Button type="submit" disabled={busy}>{busy ? "Signing in…" : "Sign in"}<ArrowRight size={17} aria-hidden /></Button>
          </form>
        </div>
      </section>

      <section className="login-accounts" aria-labelledby="demo-accounts">
        <div className="login-accounts-inner">
          <span className="login-symbol"><KeyRound size={23} aria-hidden /></span>
          <h2 id="demo-accounts">Demo accounts</h2>
          <p>Choose a person to sign in as them.</p>
          {demo.isPending && <LoadingState label="Loading demo accounts…" />}
          {demo.isError && <ErrorState title="Demo accounts couldn’t load." onRetry={() => void demo.refetch()} />}
          {demo.isSuccess && demo.data.accounts.length === 0 && <EmptyState title="No demo accounts available" />}
          <div className="login-account-list">
            {demo.data?.accounts.map((account, index) => (
              <button key={account.email} type="button" className="login-account" disabled={busy} onClick={() => {
                setEmail(account.email);
                setPassword(demoPassword);
                void signIn(account.email, demoPassword);
              }}>
                <Avatar name={account.full_name} variant={index % 2 ? "warm" : "teal"} />
                <span className="min-w-0"><strong>{account.full_name}</strong><span>{account.title}</span></span>
                <ArrowRight size={16} className="ml-auto shrink-0" aria-hidden />
              </button>
            ))}
          </div>
        </div>
      </section>
    </main>
  );
}
