import { Navigate, Outlet, Route, Routes, useLocation } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { AppShell } from "./components/AppShell";
import { LoadingState } from "./components/ui";
import LoginPage from "./pages/LoginPage";
import TodayPage from "./pages/TodayPage";
import WorkPage from "./pages/WorkPage";
import PeoplePage from "./pages/PeoplePage";
import RequestsPage from "./pages/RequestsPage";
import PayrollPage from "./pages/PayrollPage";
import ReportsPage from "./pages/ReportsPage";
import SettingsPage from "./pages/SettingsPage";

function Protected() {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <main className="p-8"><LoadingState label="Loading Workforce…" /></main>;
  if (!user) {
    const from = location.pathname + location.search + location.hash;
    return <Navigate to="/login" state={{ from }} replace />;
  }
  return <AppShell key={user.account_id}><Outlet /></AppShell>;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route element={<Protected />}>
          <Route path="/today" element={<TodayPage />} />
          <Route path="/work" element={<WorkPage />} />
          <Route path="/people" element={<PeoplePage />} />
          <Route path="/requests" element={<RequestsPage />} />
          <Route path="/payroll" element={<PayrollPage />} />
          <Route path="/reports" element={<ReportsPage />} />
          <Route path="/settings" element={<SettingsPage />} />
        </Route>
        <Route path="*" element={<Navigate to="/today" replace />} />
      </Routes>
    </AuthProvider>
  );
}
