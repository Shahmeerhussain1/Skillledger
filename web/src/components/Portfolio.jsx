// Portfolio website generator: six distinct, restrained designs from one profile. Each has a quiet wireframe 3D hero.
import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Canvas, useFrame } from '@react-three/fiber';
import { OrbitControls } from '@react-three/drei';
import * as THREE from 'three';
import QRCode from 'qrcode';
import { catColor } from '../themes.js';

export const PORTFOLIOS = [
  { id: 'editorial', name: 'Editorial', note: 'Warm paper, serif headlines', c: ['#b3321d', '#141413'], shape: 'icosa' },
  { id: 'noir', name: 'Noir', note: 'Black, ivory, ember', c: ['#e8613c', '#ece8df'], shape: 'knot' },
  { id: 'gallery', name: 'Gallery', note: 'White space, large type', c: ['#111111', '#777777'], shape: 'octa' },
  { id: 'swiss', name: 'Swiss', note: 'Strict grid, one red', c: ['#e10600', '#111111'], shape: 'cube' },
  { id: 'terminal', name: 'Terminal', note: 'Monospace, phosphor green', c: ['#3dff8b', '#3dff8b'], shape: 'cube' },
  { id: 'monolith', name: 'Monolith', note: 'Graphite and acid lime', c: ['#c8f169', '#e9eaec'], shape: 'rings' },
];

function Wire({ shape, color, color2 }) {
  const geos = useMemo(() => {
    if (shape === 'rings') return [1, 1.5, 2].map((r) => new THREE.WireframeGeometry(new THREE.TorusGeometry(r, 0.012, 4, 120)));
    const g = { knot: new THREE.TorusKnotGeometry(1.1, 0.32, 200, 18), octa: new THREE.OctahedronGeometry(1.7, 2), cube: new THREE.BoxGeometry(2, 2, 2, 4, 4, 4), icosa: new THREE.IcosahedronGeometry(1.7, 2) }[shape];
    return [shape === 'knot' ? new THREE.EdgesGeometry(g, 12) : new THREE.WireframeGeometry(g)];
  }, [shape]);
  return geos.map((g, i) => <lineSegments key={i} geometry={g} rotation={shape === 'rings' ? [i * 0.9, i * 0.5, 0] : [0, 0, 0]}><lineBasicMaterial color={i === 1 ? color2 : color} transparent opacity={0.8} /></lineSegments>);
}
function Spin({ children }) { const g = useRef(); useFrame((_, d) => { g.current.rotation.y += d * 0.15; g.current.rotation.x += d * 0.05; }); return <group ref={g}>{children}</group>; }

function Hero3D({ variant }) {
  const v = PORTFOLIOS.find((p) => p.id === variant) || PORTFOLIOS[0];
  return (
    <Canvas camera={{ position: [0, 0, 5.2], fov: 45 }} dpr={[1, 1.5]} gl={{ alpha: true, antialias: true }}>
      <Spin><Wire shape={v.shape} color={v.c[0]} color2={v.c[1]} /></Spin>
      <OrbitControls enableZoom={false} enablePan={false} autoRotate autoRotateSpeed={1} />
    </Canvas>
  );
}

function QR({ url, dark = '#000000' }) {
  const [src, setSrc] = useState('');
  useEffect(() => { QRCode.toDataURL(url, { margin: 1, width: 240, color: { dark, light: '#ffffff' } }).then(setSrc).catch(() => {}); }, [url, dark]);
  return src ? <img className="pf-qr" src={src} alt="QR code to this profile" /> : null;
}

export default function Portfolio({ profile, variant = 'editorial', url }) {
  const p = profile;
  const skills = p.skills || [];
  const link = url || `${window.location.origin}/u/${p.username}`;
  const fade = { initial: { opacity: 0, y: 28 }, whileInView: { opacity: 1, y: 0 }, viewport: { once: true, margin: '-40px' }, transition: { duration: 0.9, ease: [0.16, 1, 0.3, 1] } };
  const verified = skills.filter((s) => s.trust >= 60).length;
  const pv = PORTFOLIOS.some((x) => x.id === variant) ? variant : 'editorial';
  const first = p.full_name.split(' ')[0], rest = p.full_name.split(' ').slice(1).join(' ');
  return (
    <div className={`pf pf-${pv}`}>
      <section className="pf-hero">
        <div className="pf-hero-text">
          <motion.span className="pf-tag" {...fade}>{pv === 'terminal' ? '$ whoami' : 'Portfolio'} / {new Date().getFullYear()}</motion.span>
          <motion.h1 {...fade}>{first} <em>{rest}</em></motion.h1>
          <motion.p className="pf-headline" {...fade}>{p.headline || 'Student and builder'}</motion.p>
          {p.university && <motion.p className="pf-uni" {...fade}>{p.university}{p.location?.city ? `, ${p.location.city}` : ''}</motion.p>}
          <motion.div className="pf-stats" {...fade}>
            <div><b>{skills.length}</b><span>Skills</span></div><div><b>{verified}</b><span>Verified</span></div><div><b>{(p.projects || []).length}</b><span>Projects</span></div>
          </motion.div>
        </div>
        <div className="pf-3d"><Hero3D variant={pv} /></div>
      </section>

      {p.bio && <section className="pf-sec"><motion.h2 {...fade}><small>01</small>{pv === 'terminal' ? '> about' : 'About'}</motion.h2><motion.p className="pf-bio" {...fade}>{p.bio}</motion.p></section>}

      <section className="pf-sec">
        <motion.h2 {...fade}><small>02</small>{pv === 'terminal' ? '> skills --verified' : 'Skills, verified'}</motion.h2>
        <div className="pf-skills">
          {skills.map((s, i) => (
            <motion.div key={s.claim_id} className="pf-skill" {...fade} transition={{ duration: 0.8, delay: Math.min(i, 8) * 0.04, ease: [0.16, 1, 0.3, 1] }} style={{ '--cc': catColor(s.category_id, 60) }}>
              <div className="pf-skill-top"><b>{s.skill}</b><span>{String(Math.round(s.trust)).padStart(2, '0')}</span></div>
              <div className="pf-meter"><motion.i initial={{ width: 0 }} whileInView={{ width: `${s.trust}%` }} viewport={{ once: true }} transition={{ duration: 1.4, delay: 0.2, ease: [0.16, 1, 0.3, 1] }} /></div>
              <small>{s.category} / level {s.level} of 5{s.endorsements?.length ? ` / ${s.endorsements.length} endorsement${s.endorsements.length > 1 ? 's' : ''}` : ''}</small>
            </motion.div>
          ))}
        </div>
      </section>

      {!!(p.projects || []).length && (
        <section className="pf-sec">
          <motion.h2 {...fade}><small>03</small>{pv === 'terminal' ? '> ls projects/' : 'Selected projects'}</motion.h2>
          <div className="pf-projects">
            {p.projects.map((j, i) => (
              <motion.a key={j.project_id} className="pf-project" {...fade} href={j.url || undefined} target="_blank" rel="noreferrer">
                <span className="pf-idx">{String(i + 1).padStart(2, '0')}</span><h3>{j.title}</h3><p>{j.description}</p>
                <div className="pf-tags">{(j.tech || []).map((t) => <span key={t}>{t}</span>)}</div>
              </motion.a>
            ))}
          </div>
        </section>
      )}

      {!!(p.items || []).length && (
        <section className="pf-sec">
          <motion.h2 {...fade}><small>04</small>{pv === 'terminal' ? '> cat journey.log' : 'Journey'}</motion.h2>
          <div className="pf-journey">
            {p.items.map((it) => (
              <motion.div key={it.item_id} className="pf-jitem" {...fade}>
                <span className="pf-kind">{it.kind}</span>
                <div><h4>{it.title}</h4><small>{it.organization}{it.start_date ? ` / ${String(it.start_date).slice(0, 7)} to ${it.end_date ? String(it.end_date).slice(0, 7) : 'present'}` : ''}</small>{it.details && <p>{it.details}</p>}</div>
              </motion.div>
            ))}
          </div>
        </section>
      )}

      <section className="pf-sec pf-contact">
        <motion.div {...fade}><h2><small>05</small>Get in touch</h2><p>Scan to open this live, verified profile.</p><code>{link}</code></motion.div>
        <QR url={link} />
      </section>
      <footer className="pf-foot">Verified on SkillLedger. Every skill is backed by evidence and endorsements.</footer>
    </div>
  );
}
