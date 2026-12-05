// Skill constellation: category = direction, skill = point (size = level, brightness = trust).
import { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import { Html, Line, OrbitControls } from '@react-three/drei';
import { catColor } from '../themes.js';
import { useApp } from '../state.jsx';

function layout(skills) {
  const cats = [...new Set(skills.map((s) => s.category_id))];
  const byCat = {}; skills.forEach((s) => (byCat[s.category_id] ||= []).push(s));
  const out = [];
  cats.forEach((cid, ci) => {
    const base = (ci / Math.max(cats.length, 1)) * Math.PI * 2;
    byCat[cid].forEach((s, k) => {
      const a = base + (k - (byCat[cid].length - 1) / 2) * 0.3;
      const r = 2.0 + (k % 3) * 0.45;
      const y = (((s.skill.length * 37 + s.level * 13) % 100) / 100 - 0.5) * 1.5;
      out.push({ ...s, pos: [Math.cos(a) * r, y, Math.sin(a) * r], color: catColor(cid, 66), size: 0.07 + s.level * 0.03 });
    });
  });
  return out;
}

function Node({ n }) {
  const [hover, setHover] = useState(false);
  return (
    <group position={n.pos}>
      <mesh onPointerOver={(e) => { e.stopPropagation(); setHover(true); document.body.style.cursor = 'pointer'; }} onPointerOut={() => { setHover(false); document.body.style.cursor = ''; }} scale={hover ? 1.5 : 1}>
        <sphereGeometry args={[n.size, 24, 24]} />
        <meshBasicMaterial color={n.color} transparent opacity={0.35 + (n.trust / 100) * 0.65} />
      </mesh>
      <mesh><ringGeometry args={[n.size * 1.7, n.size * 1.8, 40]} /><meshBasicMaterial color={n.color} transparent opacity={n.trust >= 60 ? 0.7 : 0.15} side={2} /></mesh>
      {hover && (
        <Html distanceFactor={9} center position={[0, n.size + 0.22, 0]} style={{ pointerEvents: 'none' }}>
          <div className={`galaxy-tip ${hover ? 'on' : ''}`}><b>{n.skill}</b>{hover && <span>Level {n.level} of 5 / Trust {Math.round(n.trust)}</span>}</div>
        </Html>
      )}
    </group>
  );
}

function Core({ color }) {
  const ref = useRef();
  useFrame((_, d) => { ref.current.rotation.y += d * 0.3; ref.current.rotation.x += d * 0.12; });
  return <mesh ref={ref}><icosahedronGeometry args={[0.5, 1]} /><meshBasicMaterial color={color} wireframe /></mesh>;
}

export default function SkillGalaxy({ skills = [], height = 380, autoRotate = true }) {
  const { theme } = useApp();
  const nodes = useMemo(() => layout(skills), [skills]);
  return (
    <div className="galaxy" style={{ height }}>
      {!nodes.length && <div className="galaxy-empty">Add skills to begin your constellation</div>}
      <Canvas camera={{ position: [0, 2.8, 7.2], fov: 46 }} dpr={[1, 1.6]} gl={{ alpha: true }}>
        <Core color={theme.c.accent} />
        {[2.0, 2.9].map((r) => <mesh key={r} rotation={[Math.PI / 2, 0, 0]}><ringGeometry args={[r, r + 0.006, 160]} /><meshBasicMaterial color={theme.c.text} transparent opacity={0.12} side={2} /></mesh>)}
        {nodes.map((n) => (
          <group key={n.claim_id ?? n.skill}>
            <Line points={[[0, 0, 0], n.pos]} color={theme.c.text} transparent opacity={0.1} lineWidth={1} />
            <Node n={n} />
          </group>
        ))}
        <OrbitControls enableZoom={false} enablePan={false} autoRotate={autoRotate} autoRotateSpeed={0.8} minPolarAngle={0.7} maxPolarAngle={2.2} />
      </Canvas>
    </div>
  );
}
