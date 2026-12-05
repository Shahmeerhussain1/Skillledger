// Shared interface pieces. Restrained: hairlines, mono labels, no decoration for its own sake.
import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useInView } from 'framer-motion';
import { useApp } from '../state.jsx';

/* ---------- line icons (1.5px stroke, 24 grid) ---------- */
const P = {
  arrow: 'M5 12h14M13 6l6 6-6 6', check: 'M5 12.5l4.5 4.5L19 7.5', close: 'M6 6l12 12M18 6L6 18', plus: 'M12 5v14M5 12h14',
  trash: 'M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12', download: 'M12 4v11M7 11l5 5 5-5M5 20h14', clock: 'M12 7v5l3 2M12 3a9 9 0 100 18 9 9 0 000-18z',
  search: 'M11 4a7 7 0 100 14 7 7 0 000-14zM16 16l4.5 4.5', star: 'M12 4l2.4 5 5.4.7-4 3.8 1 5.4L12 16.3 7.2 19l1-5.4-4-3.8 5.4-.7z',
  lock: 'M6 11h12v9H6zM8.5 11V8a3.5 3.5 0 017 0v3', doc: 'M7 3h7l4 4v14H7zM14 3v4h4M10 12h5M10 16h5', globe: 'M12 3a9 9 0 100 18 9 9 0 000-18zM3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18',
  target: 'M12 3a9 9 0 100 18 9 9 0 000-18zM12 8a4 4 0 100 8 4 4 0 000-8z', link: 'M10 14a4 4 0 005.6 0l3-3a4 4 0 00-5.6-5.6L11.5 7M14 10a4 4 0 00-5.6 0l-3 3a4 4 0 005.6 5.6l1.5-1.5',
  restore: 'M4 12a8 8 0 108-8 8 8 0 00-6 2.7M4 4v4h4', shield: 'M12 3l7 3v6c0 4.5-3 7.5-7 9-4-1.5-7-4.5-7-9V6z', layers: 'M12 3l9 5-9 5-9-5zM3 13l9 5 9-5',
  edit: 'M4 20l1-4L16 5l3 3L8 19zM14 7l3 3', play: 'M8 5l11 7-11 7z', menu: 'M4 8h16M4 16h16', sun: 'M12 8a4 4 0 100 8 4 4 0 000-8zM12 2v2M12 20v2M2 12h2M20 12h2M5 5l1.5 1.5M17.5 17.5L19 19M5 19l1.5-1.5M17.5 6.5L19 5',
  user: 'M12 4a4 4 0 100 8 4 4 0 000-8zM4 20c1-4 4-6 8-6s7 2 8 6', db: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v12c0 1.7 3.6 3 8 3s8-1.3 8-3V6M4 12c0 1.7 3.6 3 8 3s8-1.3 8-3',
  bolt: 'M13 3L5 13h6l-1 8 8-10h-6z', external: 'M14 4h6v6M20 4l-9 9M18 14v5H5V6h5',
};
export function Icon({ name, size = 18, className = '', style }) {
  return <svg className={`ico ${className}`} style={style} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={P[name] || P.arrow} /></svg>;
}

/* ---------- motion helpers ---------- */
export function Reveal({ children, delay = 0, y = 24, className = '' }) {
  const ref = useRef(); const inView = useInView(ref, { once: true, margin: '-50px' });
  return <motion.div ref={ref} className={className} initial={{ opacity: 0, y }} animate={inView ? { opacity: 1, y: 0 } : {}} transition={{ duration: 0.9, delay, ease: [0.16, 1, 0.3, 1] }}>{children}</motion.div>;
}

// Line-mask headline reveal: each word slides up out of a clipped box.
export function SplitText({ text, className = '', delay = 0, as: Tag = 'span', italic = [] }) {
  const words = text.split(' ');
  return (
    <Tag className={`split ${className}`}>
      {words.map((w, i) => (
        <span key={i}><span className="split-w"><motion.span className={italic.includes(i) ? 'it' : ''} initial={{ y: '110%' }} animate={{ y: 0 }} transition={{ duration: 1, delay: delay + i * 0.06, ease: [0.16, 1, 0.3, 1] }}>{w}</motion.span></span>{' '}</span>
      ))}
    </Tag>
  );
}

export function Magnetic({ children, strength = 0.25, className = '' }) {
  const ref = useRef();
  const move = (e) => { const r = ref.current.getBoundingClientRect(); ref.current.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * strength}px, ${(e.clientY - r.top - r.height / 2) * strength}px)`; };
  return <span ref={ref} className={`magnetic ${className}`} onMouseMove={move} onMouseLeave={() => (ref.current.style.transform = '')}>{children}</span>;
}

// Kept for compatibility: now a quiet spotlight card (no tilt).
export function Tilt({ children, className = '', ...rest }) {
  const ref = useRef();
  const move = (e) => { const r = ref.current.getBoundingClientRect(); ref.current.style.setProperty('--gx', `${e.clientX - r.left}px`); ref.current.style.setProperty('--gy', `${e.clientY - r.top}px`); };
  return <div ref={ref} className={`spot ${className}`} onMouseMove={move} {...rest}>{children}</div>;
}

export function Counter({ to = 0, duration = 1600, suffix = '' }) {
  const ref = useRef(); const inView = useInView(ref, { once: true });
  const [v, setV] = useState(0);
  useEffect(() => {
    if (!inView) return;
    const t0 = performance.now(); let raf;
    const tick = (t) => { const p = Math.min(1, (t - t0) / duration); setV(Math.round(to * (1 - Math.pow(1 - p, 4)))); if (p < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [inView, to, duration]);
  return <span ref={ref}>{v.toLocaleString()}{suffix}</span>;
}

export function Typewriter({ words, speed = 70, pause = 1500 }) {
  const [i, setI] = useState(0), [txt, setTxt] = useState(''), [del, setDel] = useState(false);
  useEffect(() => {
    const w = words[i % words.length];
    const t = setTimeout(() => {
      if (!del) { setTxt(w.slice(0, txt.length + 1)); if (txt.length + 1 === w.length) setTimeout(() => setDel(true), pause); }
      else { setTxt(w.slice(0, txt.length - 1)); if (txt.length - 1 === 0) { setDel(false); setI(i + 1); } }
    }, del ? speed / 2 : speed);
    return () => clearTimeout(t);
  }, [txt, del, i, words, speed, pause]);
  return <span>{txt}</span>;
}

/* ---------- data display ---------- */
export function Ring({ value = 0, size = 112, stroke = 1.5, label, sub }) {
  const r = (size - 6) / 2, c = 2 * Math.PI * r, off = c * (1 - Math.min(100, Math.max(0, value)) / 100);
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size} style={{ transform: 'rotate(-90deg)' }}>
        <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--line)" strokeWidth={stroke} />
        <motion.circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="var(--accent)" strokeWidth={stroke + 1} strokeLinecap="butt" strokeDasharray={c}
          initial={{ strokeDashoffset: c }} animate={{ strokeDashoffset: off }} transition={{ duration: 1.6, ease: [0.16, 1, 0.3, 1] }} />
      </svg>
      <div className="ring-in"><b>{label ?? Math.round(value)}</b>{sub && <small>{sub}</small>}</div>
    </div>
  );
}

export function TrustBar({ value = 0, small }) {
  const v = Math.round(value);
  return (
    <div className={`trust ${v >= 60 ? 'hi' : ''} ${small ? 'small' : ''}`} title={`Trust score ${v} of 100`}>
      <div className="trust-track"><motion.div className="trust-fill" initial={{ width: 0 }} animate={{ width: `${v}%` }} transition={{ duration: 1.1, ease: [0.16, 1, 0.3, 1] }} /></div>
      <span>{String(v).padStart(2, '0')}</span>
    </div>
  );
}

export function Level({ value = 0, onChange }) {
  return (
    <div className="level">
      {[1, 2, 3, 4, 5].map((n) => <button key={n} type="button" className={n <= value ? 'on' : ''} onClick={onChange ? () => onChange(n) : undefined} style={{ cursor: onChange ? 'pointer' : 'default' }} aria-label={`level ${n}`} />)}
    </div>
  );
}

/* ---------- overlays ---------- */
export function Modal({ open, onClose, title, children, wide }) {
  useEffect(() => {
    if (!open) return;
    const k = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k);
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="modal-back" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
          <motion.div className={`modal ${wide ? 'wide' : ''}`} initial={{ y: 30, opacity: 0 }} animate={{ y: 0, opacity: 1 }} exit={{ y: 20, opacity: 0 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-head"><h3>{title}</h3><button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button></div>
            <div className="modal-body">{children}</div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

export function Toasts() {
  const { toasts } = useApp();
  return (
    <div className="toasts">
      <AnimatePresence>
        {toasts.map((t) => (
          <motion.div key={t.id} className={`toast ${t.type}`} initial={{ x: 40, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 40, opacity: 0 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}>
            <span className="toast-tag">{t.type === 'err' ? 'Error' : t.type === 'info' ? 'Note' : 'Done'}</span>{t.msg}
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

// Custom cursor: a dot that follows exactly and a ring that trails and grows over interactive elements.
export function CursorGlow() {
  const dot = useRef(), ring = useRef();
  useEffect(() => {
    if (window.matchMedia?.('(pointer: coarse)').matches) return;
    let x = 0, y = 0, rx = 0, ry = 0, raf;
    const m = (e) => { if (!dot.current.style.opacity) { dot.current.style.opacity = 1; ring.current.style.opacity = 1; } x = e.clientX; y = e.clientY; dot.current.style.transform = `translate(${x}px, ${y}px)`; const hot = e.target.closest?.('a, button, input, select, textarea, [role=button], .spot-link'); ring.current.classList.toggle('hot', !!hot); };
    const loop = () => { rx += (x - rx) * 0.16; ry += (y - ry) * 0.16; ring.current.style.transform = `translate(${rx}px, ${ry}px)`; raf = requestAnimationFrame(loop); };
    window.addEventListener('mousemove', m); loop();
    document.documentElement.classList.add('has-cursor');
    return () => { window.removeEventListener('mousemove', m); cancelAnimationFrame(raf); document.documentElement.classList.remove('has-cursor'); };
  }, []);
  return <><div ref={ring} className="cur-ring" aria-hidden="true" /><div ref={dot} className="cur-dot" aria-hidden="true" /></>;
}

export const Spinner = ({ label = 'Loading' }) => <div className="spinner-wrap"><div className="spinner" /><span className="label">{label}</span></div>;
export const Empty = ({ children }) => <div className="empty"><span className="empty-rule" /><p>{children}</p></div>;

export function Page({ children, className = '' }) {
  return (
    <motion.main className={`page ${className}`} initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -10 }} transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}>
      {children}
    </motion.main>
  );
}

export function SectionTitle({ kicker, title, sub, index }) {
  return (
    <div className="section-title">
      <div className="section-meta">{index && <span>{index}</span>}{kicker && <span>{kicker}</span>}</div>
      <h2>{title}</h2>{sub && <p>{sub}</p>}
    </div>
  );
}

export const Label = ({ children }) => <span className="label">{children}</span>;

// Confetti removed on purpose: success is signalled with a quiet toast instead.
export async function celebrate() {}

export const initials = (n = '') => n.split(/\s+/).map((x) => x[0]).slice(0, 2).join('').toUpperCase();
export const fmtDate = (d) => (d ? new Date(d).toLocaleDateString(undefined, { year: 'numeric', month: 'short' }) : '');
export const fmtDateTime = (d) => (d ? new Date(d).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');
