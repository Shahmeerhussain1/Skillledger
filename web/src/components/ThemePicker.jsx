import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { useApp } from '../state.jsx';

export function ThemeGrid({ compact }) {
  const { themes, theme, setTheme } = useApp();
  return (
    <div className={`theme-grid ${compact ? 'compact' : ''}`}>
      {themes.map((t) => (
        <button key={t.id} className={`theme-card ${t.id === theme.id ? 'active' : ''}`} onClick={() => setTheme(t.id)}>
          <span className="tc-swatch"><i style={{ background: t.c.bg }} /><i style={{ background: t.c.accent }} /><i style={{ background: t.c.text }} /></span>
          <span className="tc-name" style={{ fontFamily: `'${t.font[0]}', serif` }}>{t.name}</span>
          {!compact && <span className="tc-note">{t.note}</span>}
        </button>
      ))}
    </div>
  );
}

export default function ThemePicker() {
  const [open, setOpen] = useState(false);
  const { theme, sceneOn, setSceneOn } = useApp();
  return (
    <>
      <button className="theme-fab" onClick={() => setOpen(!open)} aria-label="Change theme"><i />{theme.name}</button>
      <AnimatePresence>
        {open && (
          <motion.div className="theme-panel" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 14 }} transition={{ duration: 0.5, ease: [0.16, 1, 0.3, 1] }}>
            <h4>Theme</h4>
            <p className="muted small" style={{ marginBottom: 18 }}>Palette, typography and the 3D form change together.</p>
            <ThemeGrid compact />
            <label className="switch-row"><input type="checkbox" checked={sceneOn} onChange={(e) => setSceneOn(e.target.checked)} /> 3D backdrop</label>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
