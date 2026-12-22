// Quiet 3D backdrop: one large wireframe form in the theme's accent colour, a sparse dust field, slow parallax.
import { useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { useApp } from '../state.jsx';

const reduced = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

function Dust({ color }) {
  const ref = useRef();
  const pos = useMemo(() => {
    const a = new Float32Array(420 * 3);
    for (let i = 0; i < 420; i++) { a[i * 3] = (Math.random() - 0.5) * 26; a[i * 3 + 1] = (Math.random() - 0.5) * 16; a[i * 3 + 2] = -Math.random() * 12; }
    return a;
  }, []);
  useFrame((_, d) => { if (!reduced) ref.current.rotation.y += d * 0.008; });
  return (
    <points ref={ref}>
      <bufferGeometry><bufferAttribute attach="attributes-position" count={420} array={pos} itemSize={3} /></bufferGeometry>
      <pointsMaterial size={0.028} color={color} transparent opacity={0.5} sizeAttenuation depthWrite={false} />
    </points>
  );
}

function Lines({ geo, color, opacity = 0.55, wire }) {
  const edges = useMemo(() => (wire ? new THREE.WireframeGeometry(geo) : new THREE.EdgesGeometry(geo, 12)), [geo, wire]);
  return <lineSegments geometry={edges}><lineBasicMaterial color={color} transparent opacity={opacity} /></lineSegments>;
}

function Form({ shape, color, color2, dark }) {
  const geo = useMemo(() => {
    switch (shape) {
      case 'knot': return new THREE.TorusKnotGeometry(1.25, 0.3, 140, 9);
      case 'octa': return new THREE.OctahedronGeometry(1.8, 2);
      case 'rings': return null;
      case 'cubes': return new THREE.BoxGeometry(2.2, 2.2, 2.2, 4, 4, 4);
      default: return new THREE.IcosahedronGeometry(1.8, 2);
    }
  }, [shape]);
  if (shape === 'rings') {
    return (
      <group>
        {[1.0, 1.55, 2.1].map((r, i) => (
          <group key={r} rotation={[i * 0.9, i * 0.5, 0]}><Lines wire geo={new THREE.TorusGeometry(r, 0.012, 4, 120)} color={i === 1 ? color2 : color} opacity={0.6} /></group>
        ))}
      </group>
    );
  }
  return <group><Lines geo={geo} wire={shape !== 'knot'} color={color} opacity={dark ? (shape === 'knot' ? 0.4 : 0.32) : 0.55} /></group>;
}

function Rig({ children }) {
  const g = useRef();
  const { viewport } = useThree();
  useFrame(({ pointer, clock }) => {
    if (reduced) return;
    g.current.rotation.y = THREE.MathUtils.lerp(g.current.rotation.y, pointer.x * 0.35 + clock.elapsedTime * 0.07, 0.03);
    g.current.rotation.x = THREE.MathUtils.lerp(g.current.rotation.x, -pointer.y * 0.25 + 0.2, 0.03);
    g.current.position.y = Math.sin(clock.elapsedTime * 0.4) * 0.08 + (typeof window !== 'undefined' ? window.scrollY * 0.0006 : 0);
  });
  const wide = viewport.width > 8;
  return <group ref={g} position={[wide ? 3.6 : 0, wide ? 0 : 1.4, -2]} scale={wide ? 1.35 : 0.85}>{children}</group>;
}

export default function Scene3D() {
  const { theme, sceneOn } = useApp();
  const [gen, setGen] = useState(0);
  const lost = useRef(0);   // bumping this rebuilds the canvas after the browser drops the WebGL context
  if (!sceneOn || gen > 2) return null;      // after three lost contexts the browser cannot afford the scene: show the plain background
  return (
    <div className="scene3d" aria-hidden="true">
      <Canvas key={`${theme.id}-${gen}`} camera={{ position: [0, 0, 8], fov: 45 }} dpr={[1, 1.25]} gl={{ alpha: true, antialias: false, powerPreference: 'low-power' }}
        onCreated={({ gl }) => { const el = gl.domElement; el.addEventListener('webglcontextlost', (e) => { e.preventDefault(); setTimeout(() => setGen((g) => g + 1), 400); }, { once: true }); }}>
        <Dust color={theme.c.text} />
        <Rig><Form shape={theme.shape} color={theme.c.accent} color2={theme.c.accent2} dark={theme.dark} /></Rig>
      </Canvas>
    </div>
  );
}
