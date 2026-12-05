import { useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'framer-motion';
import { api } from '../api.js';
import { useApp } from '../state.jsx';
import { Icon, Page } from '../components/ui.jsx';

export default function Auth() {
  const [params] = useSearchParams();
  const [mode, setMode] = useState(params.get('mode') === 'register' ? 'register' : 'login');
  const [f, setF] = useState({ full_name: '', email: '', password: '', role: 'student' });
  const [busy, setBusy] = useState(false);
  const { login, toast } = useApp();
  const nav = useNavigate();
  const set = (k) => (e) => setF({ ...f, [k]: e.target.value });

  const submit = async (e) => {
    e.preventDefault(); setBusy(true);
    try {
      const d = await api(mode === 'login' ? '/auth/login' : '/auth/register', { method: 'POST', body: f });
      login(d); toast(mode === 'register' ? 'Account created' : `Welcome back, ${d.user.name}`);
      nav(d.user.role === 'student' ? '/dashboard' : d.user.role === 'admin' ? '/admin' : '/explore');
    } catch (err) { toast(err.message, 'err'); } finally { setBusy(false); }
  };

  return (
    <Page>
      <div className="auth">
        <div><span className="label">{mode === 'login' ? 'Welcome back' : 'Join SkillLedger'}</span>
          <h1 style={{ marginTop: 18 }}>{mode === 'login' ? <>Pick up <span className="it">where you left off.</span></> : <>Start your <span className="it">ledger.</span></>}</h1>
          <p className="muted" style={{ maxWidth: 380 }}>{mode === 'login' ? 'Demo accounts: student@skillledger.dev, recruiter@skillledger.dev, teacher@skillledger.dev, admin@skillledger.dev. Password demo1234.' : 'Students build a verified profile. Teachers endorse. Recruiters search.'}</p>
        </div>
        <motion.form key={mode} onSubmit={submit} className="auth-form" initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}>
          {mode === 'register' && <label className="f">Full name<input required value={f.full_name} onChange={set('full_name')} placeholder="Alex Rivera" /></label>}
          <label className="f">Email<input required type="email" value={f.email} onChange={set('email')} placeholder="you@university.edu" /></label>
          <label className="f">Password<input required type="password" minLength={6} value={f.password} onChange={set('password')} placeholder="At least 6 characters" /></label>
          {mode === 'register' && <label className="f">I am a<select value={f.role} onChange={set('role')}><option value="student">Student</option><option value="endorser">Teacher or mentor</option><option value="recruiter">Recruiter</option></select></label>}
          <div className="row" style={{ justifyContent: 'space-between', marginTop: 10 }}>
            <button className="btn lg" disabled={busy}>{busy ? 'One moment' : mode === 'login' ? 'Log in' : 'Create account'}<Icon name="arrow" /></button>
            <button type="button" className="linkarrow" onClick={() => setMode(mode === 'login' ? 'register' : 'login')}>{mode === 'login' ? 'Create an account' : 'I have an account'}</button>
          </div>
        </motion.form>
      </div>
    </Page>
  );
}
