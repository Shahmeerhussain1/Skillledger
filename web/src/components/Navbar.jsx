import { useState } from 'react';
import { NavLink, Link, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { useApp } from '../state.jsx';
import { Icon, initials } from './ui.jsx';

export const Mark = () => (
  <svg className="brand-mark" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true"><rect x="3" y="3" width="18" height="18" /><path d="M3 9h18M3 15h18M9 3v18" opacity=".5" /><rect x="9" y="9" width="6" height="6" fill="var(--accent)" stroke="none" /></svg>
);

export default function Navbar() {
  const { user, logout } = useApp();
  const nav = useNavigate();
  const [open, setOpen] = useState(false);
  const links = [
    ...(user?.role === 'student' ? [['/dashboard', 'My ledger']] : []),
    ['/explore', 'Explore'],
    ...(user?.role === 'recruiter' ? [['/shortlist', 'Shortlist']] : []),
    ...(user?.role === 'admin' ? [['/admin', 'Admin']] : []),
    ...(user ? [['/lab', 'Database lab']] : []),
  ];
  return (
    <motion.header className="navbar" initial={{ y: -72 }} animate={{ y: 0 }} transition={{ duration: 1, ease: [0.16, 1, 0.3, 1] }}>
      <Link to="/" className="brand"><Mark /><span>Skill<i>ledger</i></span></Link>
      <button className="burger" onClick={() => setOpen(!open)} aria-label="Menu"><Icon name="menu" size={22} /></button>
      <nav className={open ? 'open' : ''} onClick={() => setOpen(false)}>
        {links.map(([to, label]) => <NavLink key={to} to={to} className={({ isActive }) => (isActive ? 'active' : '')}>{label}</NavLink>)}
      </nav>
      <div className="nav-right">
        {user ? (
          <>
            <span className="role-chip">{user.role}</span>
            <Link to={user.role === 'student' ? `/u/${user.username}` : '/explore'} className="avatar" title={user.name}>{initials(user.name)}</Link>
            <button className="btn ghost sm" onClick={() => { logout(); nav('/'); }}>Log out</button>
          </>
        ) : (
          <>
            <Link to="/auth" className="btn ghost sm">Log in</Link>
            <Link to="/auth?mode=register" className="btn sm">Join</Link>
          </>
        )}
      </div>
    </motion.header>
  );
}
