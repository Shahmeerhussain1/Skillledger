import { Component, lazy, Suspense } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { useApp } from './state.jsx';
import Navbar from './components/Navbar.jsx';
import ThemePicker from './components/ThemePicker.jsx';
import { Spinner, Toasts } from './components/ui.jsx';
import Landing from './pages/Landing.jsx';

const Scene3D = lazy(() => import('./components/Scene3D.jsx'));
const Auth = lazy(() => import('./pages/Auth.jsx'));
const Dashboard = lazy(() => import('./pages/Dashboard.jsx'));
const Explore = lazy(() => import('./pages/Explore.jsx'));
const Profile = lazy(() => import('./pages/Profile.jsx'));
const Shortlist = lazy(() => import('./pages/Shortlist.jsx'));
const Lab = lazy(() => import('./pages/Lab.jsx'));
const Admin = lazy(() => import('./pages/Admin.jsx'));

// If a page chunk fails to load or a page crashes, show a message with a Reload button instead of a frozen screen.
class Boundary extends Component {
  state = { err: null };
  static getDerivedStateFromError(err) { return { err }; }
  render() {
    if (!this.state.err) return this.props.children;
    return <main className="page" style={{ paddingTop: 140 }}><h2>This page did not load.</h2><p className="muted">{String(this.state.err.message || this.state.err).slice(0, 160)}</p><button className="btn" onClick={() => window.location.reload()}>Reload</button></main>;
  }
}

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
      <Navbar />
      <Suspense fallback={<Spinner />}>
        <Boundary key={loc.pathname}>
          <Routes location={loc}>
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
        </Boundary>
      </Suspense>
      <ThemePicker />
      <Toasts />
    </div>
  );
}
