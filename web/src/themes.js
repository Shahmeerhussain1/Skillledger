// 8 considered themes. Each sets palette, type pairing and the character of the 3D scene.
// "accent" is the single signature colour; everything else is restrained.
export const THEMES = [
  { id: 'obsidian', name: 'Obsidian', note: 'Ink black, ivory type, ember accent', dark: true, font: ['Instrument Serif', 'Inter'], shape: 'knot',
    c: { bg: '#0b0b0c', bg2: '#131315', text: '#ece8df', muted: '#8c887e', accent: '#e8613c', accent2: '#f0a58c' } },
  { id: 'ivory', name: 'Ivory', note: 'Warm paper, black ink, vermilion', dark: false, font: ['Instrument Serif', 'Inter'], shape: 'icosa',
    c: { bg: '#f2efe8', bg2: '#e9e5db', text: '#141413', muted: '#6f6b61', accent: '#b3321d', accent2: '#d98a7b' } },
  { id: 'midnight', name: 'Midnight', note: 'Deep navy with champagne', dark: true, font: ['Fraunces', 'Inter'], shape: 'rings',
    c: { bg: '#070b14', bg2: '#0e1424', text: '#e6e9f2', muted: '#8590ab', accent: '#c9ab6b', accent2: '#e6d3a3' } },
  { id: 'forest', name: 'Forest', note: 'Moss green and bone', dark: true, font: ['Newsreader', 'Inter'], shape: 'octa',
    c: { bg: '#09120d', bg2: '#101c15', text: '#e4ebe2', muted: '#87998b', accent: '#b8d58a', accent2: '#8fb08a' } },
  { id: 'oxblood', name: 'Oxblood', note: 'Burgundy depth, cream type', dark: true, font: ['Fraunces', 'Inter'], shape: 'icosa',
    c: { bg: '#13080a', bg2: '#1e0f12', text: '#f1e6df', muted: '#a38a85', accent: '#e0a48a', accent2: '#c0605a' } },
  { id: 'sand', name: 'Sand', note: 'Limestone and deep green', dark: false, font: ['Newsreader', 'Inter'], shape: 'rings',
    c: { bg: '#e9e2d3', bg2: '#dfd7c5', text: '#1f1b14', muted: '#756d5c', accent: '#2f5d50', accent2: '#7da08f' } },
  { id: 'graphite', name: 'Graphite', note: 'Cool grey with acid lime', dark: true, font: ['Space Grotesk', 'Inter'], shape: 'cubes',
    c: { bg: '#101113', bg2: '#181a1d', text: '#e9eaec', muted: '#868a92', accent: '#c8f169', accent2: '#8fa958' } },
  { id: 'paper', name: 'Cobalt Paper', note: 'Off-white with ultramarine', dark: false, font: ['Instrument Serif', 'Inter'], shape: 'knot',
    c: { bg: '#f4f4ef', bg2: '#eaeae3', text: '#0f1733', muted: '#666b80', accent: '#2a3cff', accent2: '#8d97ff' } },
];

export const themeById = (id) => THEMES.find((t) => t.id === id) || THEMES[0];

const hexToRgb = (h) => { const n = parseInt(h.slice(1), 16); return `${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255}`; };

export function applyTheme(t) {
  const s = document.documentElement.style;
  const { c } = t;
  const fg = hexToRgb(c.text);
  const set = (k, v) => s.setProperty(k, v);
  set('--bg', c.bg); set('--bg2', c.bg2); set('--text', c.text); set('--muted', c.muted);
  // legacy names kept so older components keep working: primary = accent
  set('--primary', c.accent); set('--secondary', c.accent2); set('--accent', c.accent);
  set('--primary-rgb', hexToRgb(c.accent)); set('--secondary-rgb', hexToRgb(c.accent2)); set('--fg-rgb', fg);
  set('--on-accent', t.dark ? '#0b0b0c' : '#ffffff');
  set('--line', `rgba(${fg}, .14)`); set('--line-strong', `rgba(${fg}, .32)`);
  set('--border', `rgba(${fg}, .14)`);
  set('--surface', `rgba(${fg}, .035)`); set('--surface-solid', c.bg2);
  set('--shadow', t.dark ? '0 30px 80px rgba(0,0,0,.5)' : '0 30px 70px rgba(40,30,10,.12)');
  set('--font-display', `'${t.font[0]}', 'Times New Roman', serif`);
  set('--font-body', `'${t.font[1]}', system-ui, sans-serif`);
  set('--font-mono', `'JetBrains Mono', ui-monospace, monospace`);
  set('color-scheme', t.dark ? 'dark' : 'light');
  document.documentElement.dataset.theme = t.id;
  document.documentElement.classList.toggle('light', !t.dark);
}

// muted, tonal colour per skill category (never neon)
export const catColor = (id, l = 62) => `hsl(${(id * 47) % 360}, 34%, ${l}%)`;
