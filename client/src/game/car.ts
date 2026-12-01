/**
 * The hover racer, modeled in code: an extruded wedge hull, twin thruster
 * pods, a glass canopy, a rear wing and light strips. Ghost cars reuse the
 * geometry with a spectral fresnel material and a wireframe shell.
 */
import * as THREE from 'three';
import { COLORS } from './palette.ts';
import { DEFAULT_LIVERY, liveryById, type Livery } from './liveries.ts';
import { DEFAULT_BODY, type BodyId } from '../../../shared/cars.ts';
import { wingPlane, wingTexture } from './decals.ts';
import { glowTexture } from './textures.ts';

let glow: THREE.Texture | null = null;

interface Geometries {
  hull: THREE.BufferGeometry;
  pod: THREE.BufferGeometry;
  canopy: THREE.BufferGeometry;
  wing: THREE.BufferGeometry;
  strut: THREE.BufferGeometry;
  nozzle: THREE.BufferGeometry;
  flame: THREE.BufferGeometry;
  strip: THREE.BufferGeometry;
  fin: THREE.BufferGeometry;
  /** Manta: the flat flying-wing body, and the raised spine down its middle. */
  mantaHull: THREE.BufferGeometry;
  spine: THREE.BufferGeometry;
  /** Halo: the hoop over the cockpit, its front pylon, and the arms out to the pods. */
  arch: THREE.BufferGeometry;
  pylon: THREE.BufferGeometry;
  arm: THREE.BufferGeometry;
}

let shared: Geometries | null = null;

function geometries(): Geometries {
  if (shared) return shared;
  // Side profile in (z, y): nose at +z.
  const profile = new THREE.Shape();
  profile.moveTo(2.7, 0.18);
  profile.bezierCurveTo(1.6, 0.34, 0.9, 0.62, 0.15, 0.78);
  profile.lineTo(-1.2, 0.74);
  profile.bezierCurveTo(-1.8, 0.72, -2.1, 0.64, -2.25, 0.5);
  profile.lineTo(-2.25, 0.1);
  profile.lineTo(1.9, 0.05);
  profile.closePath();
  const hull = new THREE.ExtrudeGeometry(profile, {
    depth: 1.5,
    bevelEnabled: true,
    bevelThickness: 0.18,
    bevelSize: 0.12,
    bevelSegments: 4,
    curveSegments: 18,
  });
  // Shape x -> world z, extrude z -> world x.
  hull.rotateY(-Math.PI / 2);
  hull.translate(0.75, 0, 0);
  // Taper the nose so the wedge reads as a dart from above.
  const p = hull.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < p.count; i++) {
    const z = p.getZ(i);
    const taper = THREE.MathUtils.lerp(1, 0.32, THREE.MathUtils.smoothstep(z, -0.5, 2.8));
    p.setX(i, p.getX(i) * taper);
  }
  hull.computeVertexNormals();

  const pod = new THREE.CapsuleGeometry(0.34, 3.2, 6, 14);
  pod.rotateX(Math.PI / 2);
  const canopy = new THREE.SphereGeometry(1, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2);
  canopy.scale(0.48, 0.42, 1.25);
  const wing = new THREE.BoxGeometry(2.9, 0.07, 0.62);
  const strut = new THREE.BoxGeometry(0.08, 0.5, 0.36);
  const nozzle = new THREE.CylinderGeometry(0.3, 0.38, 0.4, 18, 1, true);
  nozzle.rotateX(Math.PI / 2);
  const flame = new THREE.ConeGeometry(0.28, 1, 18, 1, true);
  flame.translate(0, 0.5, 0);
  flame.rotateX(-Math.PI / 2); // points toward -z
  const strip = new THREE.BoxGeometry(0.04, 0.05, 2.6);
  const fin = new THREE.BoxGeometry(0.05, 0.42, 0.7);

  // Manta outline from above as (x, z), nose at +z, left half; the right half mirrors it.
  // The trailing edge has a notch in the middle, so it reads as a ray from behind.
  const half: Array<[number, number]> = [
    [0, 2.9],
    [0.35, 2.4],
    [1.2, 0.3],
    [2.05, -1.6],
    [2.0, -2.05],
    [1.0, -1.75],
    [0.45, -2.1],
    [0, -1.9],
  ];
  const outline = new THREE.Shape();
  // Shape y becomes world -z once the extrusion is turned to stand on y.
  outline.moveTo(half[0][0], -half[0][1]);
  for (const [x, z] of half.slice(1)) outline.lineTo(x, -z);
  for (const [x, z] of half.slice(1, -1).reverse()) outline.lineTo(-x, -z);
  outline.closePath();
  const mantaHull = new THREE.ExtrudeGeometry(outline, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 3 });
  mantaHull.rotateX(-Math.PI / 2);
  const spine = new THREE.SphereGeometry(1, 28, 12, 0, Math.PI * 2, 0, Math.PI / 2);
  spine.scale(0.42, 0.17, 1.5);

  // Half a ring standing across the car, from the left side over the top to the right.
  const arch = new THREE.TorusGeometry(0.62, 0.085, 10, 32, Math.PI);
  const pylon = new THREE.BoxGeometry(0.09, 1.03, 0.09);
  const arm = new THREE.BoxGeometry(0.42, 0.12, 1.2);

  shared = { hull, pod, canopy, wing, strut, nozzle, flame, strip, fin, mantaHull, spine, arch, pylon, arm };
  return shared;
}

/** One mesh of a body: geometry, material slot, where it sits, and how it is stretched or turned. */
interface Part {
  geo: THREE.BufferGeometry;
  mat: 'hull' | 'trim' | 'podL' | 'podR' | 'finL' | 'finR' | 'glass' | 'halo';
  at: THREE.Vector3;
  scale?: THREE.Vector3;
  rot?: THREE.Euler;
}

/** Everything that differs between body shapes. The thrusters stay at the back, two of them. */
interface Layout {
  parts: Part[];
  /** Thrusters at (+x, y) and (-x, y); flames start at flameZ. */
  thrusterX: number;
  thrusterY: number;
  flameZ: number;
  /** The flat surface that carries the livery's wing paint, and how much to stretch it. */
  decalAt: THREE.Vector3;
  decalScale: [number, number];
  /** Light strips, left then right, and how long they are (1 is the arrow's 2.6 m). */
  strips: Array<{ at: THREE.Vector3; length: number }>;
  lamp: { at: THREE.Vector3; width: number };
  /** Hull roughness. The Manta's wide flat top needs more, or light paint glares under the gate lights. */
  hullRoughness?: number;
}

const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const sc = (x: number, y = x, z = x) => new THREE.Vector3(x, y, z);

function layout(shape: BodyId, g: Geometries): Layout {
  if (shape === 'manta') {
    // A flat ray: one wide body, the pods sunk into its wingtips, no separate wing.
    const top = 0.3 + 0.16 + 0.06;
    return {
      parts: [
        { geo: g.mantaHull, mat: 'hull', at: v(0, 0.3, 0) },
        { geo: g.spine, mat: 'hull', at: v(0, top - 0.03, 0.6) },
        { geo: g.canopy, mat: 'glass', at: v(0, top + 0.08, 0.75), scale: sc(0.6, 0.5, 0.62) },
        { geo: g.pod, mat: 'podL', at: v(1.7, 0.4, -1.2), scale: sc(0.85, 0.85, 0.42) },
        { geo: g.pod, mat: 'podR', at: v(-1.7, 0.4, -1.2), scale: sc(0.85, 0.85, 0.42) },
        { geo: g.fin, mat: 'finL', at: v(1.97, top + 0.2, -1.8) },
        { geo: g.fin, mat: 'finR', at: v(-1.97, top + 0.2, -1.8) },
        { geo: g.nozzle, mat: 'trim', at: v(1.7, 0.4, -2.1), scale: sc(0.85) },
        { geo: g.nozzle, mat: 'trim', at: v(-1.7, 0.4, -2.1), scale: sc(0.85) },
      ],
      thrusterX: 1.7,
      thrusterY: 0.4,
      flameZ: -2.25,
      decalAt: v(0, top + 0.012, -1.58),
      decalScale: [0.95, 0.9],
      strips: [
        { at: v(1.72, 0.7, -1.2), length: 0.55 },
        { at: v(-1.72, 0.7, -1.2), length: 0.55 },
      ],
      lamp: { at: v(0, 0.42, 2.78), width: 0.4 },
      hullRoughness: 0.62,
    };
  }
  if (shape === 'halo') {
    // A slim open-cockpit hull, a glowing hoop over the driver, a high wing on one pylon.
    return {
      parts: [
        { geo: g.hull, mat: 'hull', at: v(0, 0.22, 0), scale: sc(0.62, 0.85, 1.05) },
        { geo: g.arm, mat: 'hull', at: v(0.72, 0.4, -0.6) },
        { geo: g.arm, mat: 'hull', at: v(-0.72, 0.4, -0.6) },
        { geo: g.pod, mat: 'podL', at: v(0.98, 0.4, -0.3), scale: sc(0.78, 0.78, 0.92) },
        { geo: g.pod, mat: 'podR', at: v(-0.98, 0.4, -0.3), scale: sc(0.78, 0.78, 0.92) },
        { geo: g.canopy, mat: 'glass', at: v(0, 0.86, 0.2), scale: sc(0.75, 0.8, 0.75) },
        { geo: g.arch, mat: 'halo', at: v(0, 0.82, 0.05) },
        // From the top of the hoop forward and down onto the nose.
        { geo: g.pylon, mat: 'halo', at: v(0, 1.14, 0.48), rot: new THREE.Euler(-0.963, 0, 0) },
        // The wing sits low, so the chase camera sees the hoop above it.
        { geo: g.wing, mat: 'hull', at: v(0, 1.12, -2.05) },
        { geo: g.strut, mat: 'trim', at: v(0, 0.87, -2.0), scale: sc(1.4, 0.9, 1) },
        { geo: g.fin, mat: 'finL', at: v(1.43, 1.29, -2.1) },
        { geo: g.fin, mat: 'finR', at: v(-1.43, 1.29, -2.1) },
        { geo: g.nozzle, mat: 'trim', at: v(0.98, 0.4, -2.18), scale: sc(0.78) },
        { geo: g.nozzle, mat: 'trim', at: v(-0.98, 0.4, -2.18), scale: sc(0.78) },
      ],
      thrusterX: 0.98,
      thrusterY: 0.4,
      flameZ: -2.32,
      decalAt: v(0, 1.12 + 0.037, -2.05),
      decalScale: [1, 1],
      strips: [
        { at: v(1.25, 0.43, -0.3), length: 0.95 },
        { at: v(-1.25, 0.43, -0.3), length: 0.95 },
      ],
      lamp: { at: v(0, 0.33, 2.85), width: 0.55 },
    };
  }
  // Arrow, the original: a wedge hull, twin pods and a rear wing on two struts.
  return {
    parts: [
      { geo: g.hull, mat: 'hull', at: v(0, 0.25, 0) },
      { geo: g.pod, mat: 'podL', at: v(1.15, 0.42, -0.35) },
      { geo: g.pod, mat: 'podR', at: v(-1.15, 0.42, -0.35) },
      { geo: g.canopy, mat: 'glass', at: v(0, 0.98, 0.15) },
      { geo: g.wing, mat: 'hull', at: v(0, 1.38, -2.0) },
      { geo: g.strut, mat: 'trim', at: v(0.6, 1.12, -1.95) },
      { geo: g.strut, mat: 'trim', at: v(-0.6, 1.12, -1.95) },
      { geo: g.fin, mat: 'finL', at: v(1.43, 1.55, -2.05) },
      { geo: g.fin, mat: 'finR', at: v(-1.43, 1.55, -2.05) },
      { geo: g.nozzle, mat: 'trim', at: v(1.15, 0.42, -2.25) },
      { geo: g.nozzle, mat: 'trim', at: v(-1.15, 0.42, -2.25) },
    ],
    thrusterX: 1.15,
    thrusterY: 0.42,
    flameZ: -2.4,
    decalAt: v(0, 1.38 + 0.037, -2.0),
    decalScale: [1, 1],
    strips: [
      { at: v(1.5, 0.45, -0.35), length: 1 },
      { at: v(-1.5, 0.45, -0.35), length: 1 },
    ],
    lamp: { at: v(0, 0.36, 2.72), width: 0.9 },
  };
}

/** Ghost wireframe edges, built once per shared geometry. */
const edgeCache = new WeakMap<THREE.BufferGeometry, THREE.EdgesGeometry>();
function edgeGeometry(geo: THREE.BufferGeometry): THREE.EdgesGeometry {
  let e = edgeCache.get(geo);
  if (!e) {
    e = new THREE.EdgesGeometry(geo, 28);
    edgeCache.set(geo, e);
  }
  return e;
}

/** Place a part's mesh (or its ghost edges) where the layout says. */
function put(obj: THREE.Object3D, p: Part): void {
  obj.position.copy(p.at);
  if (p.scale) obj.scale.copy(p.scale);
  if (p.rot) obj.rotation.copy(p.rot);
}

const flameVertex = /* glsl */ `
  varying vec2 vUv;
  varying float vLen;
  void main() {
    vUv = uv;
    vLen = -position.z;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;
const flameFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform vec3 uCore;
  uniform float uTime;
  uniform float uPower;
  varying vec2 vUv;
  varying float vLen;
  void main() {
    float along = clamp(vLen, 0.0, 1.0);
    float flicker = 0.75 + 0.25 * sin(uTime * 60.0 + vUv.x * 40.0);
    float a = pow(1.0 - along, 1.6) * flicker * uPower;
    vec3 col = mix(uCore, uColor, smoothstep(0.0, 0.5, along));
    gl_FragColor = vec4(col * a * 2.0, a);
  }
`;

const ghostVertex = /* glsl */ `
  varying vec3 vN;
  varying vec3 vV;
  varying float vY;
  void main() {
    vN = normalize(normalMatrix * normal);
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vV = -mv.xyz;
    vY = position.y;
    gl_Position = projectionMatrix * mv;
  }
`;
const ghostFragment = /* glsl */ `
  uniform vec3 uColor;
  uniform float uTime;
  uniform float uOpacity;
  varying vec3 vN;
  varying vec3 vV;
  varying float vY;
  void main() {
    float f = pow(1.0 - abs(dot(normalize(vN), normalize(vV))), 2.2);
    float scan = 0.65 + 0.35 * sin(vY * 40.0 - uTime * 9.0);
    float a = (0.1 + f * 0.9) * scan * uOpacity;
    gl_FragColor = vec4(uColor * a * 1.6, a);
  }
`;

export interface Car {
  root: THREE.Group;
  /** The part that rolls and pitches; root only translates and yaws. */
  body: THREE.Group;
  thrusters: THREE.Vector3[];
  update(time: number, throttle: number, boost: number, drift: number): void;
  setOpacity(o: number): void;
}

/**
 * A ghost takes its hologram color, and shows its driver's wing paint when the
 * run says which car it was. Your own car takes a livery; without one it gets
 * the default LambdaLine paint.
 */
export function buildCar(kind: 'player' | 'ghost', accent = COLORS.signal, carLivery: Livery | null = null, shape: BodyId = DEFAULT_BODY): Car {
  const livery = carLivery ?? liveryById(DEFAULT_LIVERY);
  const g = geometries();
  const lay = layout(shape, g);
  const root = new THREE.Group();
  const body = new THREE.Group();
  root.add(body);
  const flames: THREE.ShaderMaterial[] = [];
  let ghostMat: THREE.ShaderMaterial | null = null;
  let edgeMat: THREE.LineBasicMaterial | null = null;
  let decalMat: THREE.MeshBasicMaterial | null = null;
  const accentColor = new THREE.Color(kind === 'player' ? livery.glow : accent);
  // Flame color per thruster when not boosting or drifting: left, then right.
  const flameIdle = kind === 'player' ? livery.lights : [accent, accent];

  // The left side of the car is +x.
  const { parts, decalAt } = lay;

  if (kind === 'player') {
    const env = { envMapIntensity: 1.1 };
    const pod = (c: number) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.55, roughness: 0.32, ...env });
    const fin = (c: number) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.6, metalness: 0.4, roughness: 0.4 });
    const mats: Record<Part['mat'], THREE.Material> = {
      hull: new THREE.MeshStandardMaterial({ color: livery.hull, metalness: livery.metalness, roughness: lay.hullRoughness ?? 0.28, ...env }),
      trim: new THREE.MeshStandardMaterial({ color: livery.trim, emissive: livery.trim, emissiveIntensity: 0.35, metalness: 0.5, roughness: 0.35, side: THREE.DoubleSide, ...env }),
      podL: pod(livery.pods[0]),
      podR: pod(livery.pods[1]),
      finL: fin(livery.pods[0]),
      finR: fin(livery.pods[1]),
      glass: new THREE.MeshPhysicalMaterial({ color: 0x0a1a2a, metalness: 0.1, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 2, emissive: 0x0b2440, emissiveIntensity: 0.4 }),
      // The halo hoop glows in the livery's underglow color.
      halo: new THREE.MeshBasicMaterial({ color: new THREE.Color(livery.glow).multiplyScalar(2.2), toneMapped: false }),
    };
    for (const p of parts) {
      const mesh = new THREE.Mesh(p.geo, mats[p.mat]);
      put(mesh, p);
      body.add(mesh);
    }
    // The wing paint. A little emissive so it still reads at night, kept low so bloom leaves it alone.
    const wingTex = wingTexture(livery);
    const paint = new THREE.Mesh(
      wingPlane(),
      new THREE.MeshStandardMaterial({ map: wingTex, emissiveMap: wingTex, emissive: 0xffffff, emissiveIntensity: 0.28, metalness: 0.3, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -1 }),
    );
    paint.position.copy(decalAt);
    paint.scale.set(lay.decalScale[0], 1, lay.decalScale[1]);
    body.add(paint);
    // Light strips along the pods.
    for (const [i, strip] of lay.strips.entries()) {
      const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(livery.lights[i]).multiplyScalar(3), toneMapped: false });
      const s = new THREE.Mesh(g.strip, stripMat);
      s.position.copy(strip.at);
      s.scale.z = strip.length;
      body.add(s);
    }
    const head = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdff6ff).multiplyScalar(3), toneMapped: false });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(lay.lamp.width, 0.05, 0.05), head);
    lamp.position.copy(lay.lamp.at);
    body.add(lamp);
  } else {
    ghostMat = new THREE.ShaderMaterial({
      vertexShader: ghostVertex,
      fragmentShader: ghostFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: { uColor: { value: accentColor }, uTime: { value: 0 }, uOpacity: { value: 1 } },
    });
    edgeMat = new THREE.LineBasicMaterial({ color: accentColor, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false });
    for (const p of parts) {
      const mesh = new THREE.Mesh(p.geo, ghostMat);
      put(mesh, p);
      body.add(mesh);
      const edges = new THREE.LineSegments(edgeGeometry(p.geo), edgeMat);
      put(edges, p);
      body.add(edges);
    }
    // The driver's wing paint, as light: dark bands vanish and the colors glow.
    if (carLivery) {
      decalMat = new THREE.MeshBasicMaterial({ map: wingTexture(carLivery), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      const paint = new THREE.Mesh(wingPlane(), decalMat);
      paint.position.copy(decalAt);
      paint.scale.set(lay.decalScale[0], 1, lay.decalScale[1]);
      body.add(paint);
    }
  }

  // Thruster flames.
  const thrusters: THREE.Vector3[] = [];
  for (const [side, x] of [lay.thrusterX, -lay.thrusterX].entries()) {
    const m = new THREE.ShaderMaterial({
      vertexShader: flameVertex,
      fragmentShader: flameFragment,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      uniforms: {
        uColor: { value: new THREE.Color(flameIdle[side]) },
        uCore: { value: new THREE.Color(kind === 'player' ? 0xfff1c9 : 0xe8ffff) },
        uTime: { value: 0 },
        uPower: { value: 0.5 },
      },
    });
    flames.push(m);
    const flame = new THREE.Mesh(g.flame, m);
    flame.position.set(x, lay.thrusterY, lay.flameZ);
    flame.name = 'flame';
    body.add(flame);
    thrusters.push(new THREE.Vector3(x, lay.thrusterY, lay.flameZ - 0.1));
  }

  // Underglow.
  glow ??= glowTexture();
  const under = new THREE.Mesh(
    new THREE.PlaneGeometry(5.5, 8),
    new THREE.MeshBasicMaterial({ map: glow, color: accentColor, transparent: true, opacity: kind === 'player' ? 0.85 : 0.45, blending: THREE.AdditiveBlending, depthWrite: false, toneMapped: false }),
  );
  under.rotation.x = -Math.PI / 2;
  under.position.y = 0.04;
  root.add(under);

  return {
    root,
    body,
    thrusters,
    update(time, throttle, boost, drift) {
      const power = 0.35 + throttle * 0.5 + boost * 0.9;
      for (const [side, m] of flames.entries()) {
        m.uniforms.uTime.value = time;
        m.uniforms.uPower.value = power;
        if (kind === 'player') (m.uniforms.uColor.value as THREE.Color).set(boost > 0 ? COLORS.boost : drift > 0 ? 0x6fd3ff : flameIdle[side]);
      }
      body.children.forEach((c) => {
        if (c.name === 'flame') c.scale.set(1 + boost * 0.4, 1 + boost * 0.4, 0.8 + throttle * 1.6 + boost * 3.2);
      });
      body.position.y = Math.sin(time * 3.1) * 0.06;
      if (ghostMat) ghostMat.uniforms.uTime.value = time;
    },
    setOpacity(o) {
      if (ghostMat) ghostMat.uniforms.uOpacity.value = o;
      if (edgeMat) edgeMat.opacity = 0.55 * o;
      if (decalMat) decalMat.opacity = 0.85 * o;
    },
  };
}
