import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { THEMES, applyTheme, themeById } from './themes.js';
import { api, session } from './api.js';

const Ctx = createContext(null);
export const useApp = () => useContext(Ctx);

export function AppProvider({ children }) {
  const [user, setUser] = useState(session.user);
  const [themeId, setThemeId] = useState(localStorage.getItem('sl_theme') || 'aurora');
  const [sceneOn, setSceneOn] = useState(true);
  const [toasts, setToasts] = useState([]);
  const tid = useRef(0);

  const theme = useMemo(() => themeById(themeId), [themeId]);
  useEffect(() => { applyTheme(theme); localStorage.setItem('sl_theme', theme.id); }, [theme]);

  const toast = useCallback((msg, type = 'ok') => {
    const id = ++tid.current;
    setToasts((t) => [...t, { id, msg, type }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 4200);
  }, []);

  const login = useCallback((data) => { session.save(data.token, data.user); setUser(data.user); }, []);
  const logout = useCallback(() => { session.clear(); setUser(null); }, []);

  // token expired / revoked -> log out gracefully
  useEffect(() => {
    if (!session.token) return;
    api('/auth/me').catch((e) => { if (e.status === 401) logout(); });
  }, [logout]);

  const value = { user, login, logout, theme, themes: THEMES, setTheme: setThemeId, toast, toasts, sceneOn, setSceneOn };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}
