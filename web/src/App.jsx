import { lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AnimatePresence } from 'framer-motion';
import { useApp } from './state.jsx';
import Navbar from './components/Navbar.jsx';
import ThemePicker from './components/ThemePicker.jsx';
import { CursorGlow, Spinner, Toasts } from './components/ui.jsx';
import Landing from './pages/Landing.jsx';

const Scene3D = lazy(() => import('./components/Scene3D.jsx'));
const Auth = lazy(() => import('./pages/Auth.jsx'));
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Explore = lazy(() => import('./pages/Explore.jsx'));
const Profile = lazy(() => import('./pages/Profile.jsx'));
const Shortlist = lazy(() => import('./pages/Shortlist.jsx'));
const Lab = lazy(() => import('./pages/Lab.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));

function Guard({ roles, children }) {
  const { user } = useApp();
  if (!user) return <Navigate to="/auth" replace />;
  if (roles && !roles.includes(user.role)) return <Navigate to="/" replace />;
  return children;
}

export default function App() {
  const loc = useLocation();
  const { theme } = useApp();
  return (
    <div className="app" data-theme={theme.id} data-home={loc.pathname === '/' ? '' : undefined}>
      <div className="bg-gradient" />
      <Suspense fallback={null}><Scene3D /></Suspense>
      <CursorGlow />
      <Navbar />
      <Suspense fallback={<Spinner />}>
        <AnimatePresence mode="wait">
          <Routes location={loc} key={loc.pathname.startsWith('/u/') ? '/u' : loc.pathname}>
            <Route path="/" element={<Landing />} />
            <Route path="/auth" element={<Auth />} />
            <Route path="/dashboard" element={<Guard roles={['student']}><Dashboard /></Guard>} />
            <Route path="/explore" element={<Explore />} />
            <Route path="/shortlist" element={<Guard roles={['recruiter']}><Shortlist /></Guard>} />
            <Route path="/u/:username" element={<Profile />} />
            <Route path="/lab" element={<Guard><Lab /></Guard>} />
            <Route path="/admin" element={<Guard roles={['admin']}><Admin /></Guard>} />
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </AnimatePresence>
      </Suspense>
      <ThemePicker />
      <Toasts />
    </div>
  );
}
