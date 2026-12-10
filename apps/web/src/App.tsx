import type { ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { AuthProvider, useAuth } from "./lib/auth";
import { AppShell } from "./components/AppShell";
import LoginPage from "./pages/LoginPage";
import TodayPage from "./pages/TodayPage";
import WorkPage from "./pages/WorkPage";
import PeoplePage from "./pages/PeoplePage";
import RequestsPage from "./pages/RequestsPage";
import PayrollPage from "./pages/PayrollPage";
import ReportsPage from "./pages/ReportsPage";
import SettingsPage from "./pages/SettingsPage";

function Protected({ children }: { children: ReactNode }) {
  const { user, loading } = useAuth();
  if (loading) {
    return <div className="p-8 text-sm text-slate-500">Loading Workforce...</div>;
  }
  if (!user) {
    return <Navigate to="/login" replace />;
  }
  return <AppShell>{children}</AppShell>;
}

export default function App() {
  return (
    <AuthProvider>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/today" element={<Protected><TodayPage /></Protected>} />
        <Route path="/work" element={<Protected><WorkPage /></Protected>} />
        <Route path="/people" element={<Protected><PeoplePage /></Protected>} />
        <Route path="/requests" element={<Protected><RequestsPage /></Protected>} />
        <Route path="/payroll" element={<Protected><PayrollPage /></Protected>} />
        <Route path="/reports" element={<Protected><ReportsPage /></Protected>} />
        <Route path="/settings" element={<Protected><SettingsPage /></Protected>} />
        <Route path="*" element={<Navigate to="/today" replace />} />
      </Routes>
    </AuthProvider>
  );
}
