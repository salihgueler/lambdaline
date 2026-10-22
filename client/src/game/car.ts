/**
 * The hover racer, modeled in code: an extruded wedge hull, twin thruster
 * pods, a glass canopy, a rear wing and light strips. Ghost cars reuse the
 * geometry with a spectral fresnel material and a wireframe shell.
 */
import * as THREE from 'three';
import { COLORS } from './palette.ts';
import { DEFAULT_LIVERY, liveryById, type Livery } from './liveries.ts';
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
  shared = { hull, pod, canopy, wing, strut, nozzle, flame, strip, fin };
  return shared;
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
export function buildCar(kind: 'player' | 'ghost', accent = COLORS.signal, carLivery: Livery | null = null): Car {
  const livery = carLivery ?? liveryById(DEFAULT_LIVERY);
  const g = geometries();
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
  const parts: Array<[THREE.BufferGeometry, string, THREE.Vector3, THREE.Euler?]> = [
    [g.hull, 'hull', new THREE.Vector3(0, 0.25, 0)],
    [g.pod, 'podL', new THREE.Vector3(1.15, 0.42, -0.35)],
    [g.pod, 'podR', new THREE.Vector3(-1.15, 0.42, -0.35)],
    [g.canopy, 'glass', new THREE.Vector3(0, 0.98, 0.15)],
    [g.wing, 'hull', new THREE.Vector3(0, 1.38, -2.0)],
    [g.strut, 'trim', new THREE.Vector3(0.6, 1.12, -1.95)],
    [g.strut, 'trim', new THREE.Vector3(-0.6, 1.12, -1.95)],
    [g.fin, 'finL', new THREE.Vector3(1.43, 1.55, -2.05)],
    [g.fin, 'finR', new THREE.Vector3(-1.43, 1.55, -2.05)],
    [g.nozzle, 'trim', new THREE.Vector3(1.15, 0.42, -2.25)],
    [g.nozzle, 'trim', new THREE.Vector3(-1.15, 0.42, -2.25)],
  ];
  const decalAt = new THREE.Vector3(0, 1.38 + 0.037, -2.0);

  if (kind === 'player') {
    const env = { envMapIntensity: 1.1 };
    const pod = (c: number) => new THREE.MeshStandardMaterial({ color: c, metalness: 0.55, roughness: 0.32, ...env });
    const fin = (c: number) => new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.6, metalness: 0.4, roughness: 0.4 });
    const mats: Record<string, THREE.Material> = {
      hull: new THREE.MeshStandardMaterial({ color: livery.hull, metalness: livery.metalness, roughness: 0.28, ...env }),
      trim: new THREE.MeshStandardMaterial({ color: livery.trim, emissive: livery.trim, emissiveIntensity: 0.35, metalness: 0.5, roughness: 0.35, side: THREE.DoubleSide, ...env }),
      podL: pod(livery.pods[0]),
      podR: pod(livery.pods[1]),
      finL: fin(livery.pods[0]),
      finR: fin(livery.pods[1]),
      glass: new THREE.MeshPhysicalMaterial({ color: 0x0a1a2a, metalness: 0.1, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.05, envMapIntensity: 2, emissive: 0x0b2440, emissiveIntensity: 0.4 }),
    };
    for (const [geo, mat, at] of parts) {
      const mesh = new THREE.Mesh(geo, mats[mat]);
      mesh.position.copy(at);
      body.add(mesh);
    }
    // The wing paint. A little emissive so it still reads at night, kept low so bloom leaves it alone.
    const wingTex = wingTexture(livery);
    const paint = new THREE.Mesh(
      wingPlane(),
      new THREE.MeshStandardMaterial({ map: wingTex, emissiveMap: wingTex, emissive: 0xffffff, emissiveIntensity: 0.28, metalness: 0.3, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -1 }),
    );
    paint.position.copy(decalAt);
    body.add(paint);
    // Light strips along the pods.
    for (const [i, x] of [1.5, -1.5].entries()) {
      const stripMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(livery.lights[i]).multiplyScalar(3), toneMapped: false });
      const s = new THREE.Mesh(g.strip, stripMat);
      s.position.set(x, 0.45, -0.35);
      body.add(s);
    }
    const head = new THREE.MeshBasicMaterial({ color: new THREE.Color(0xdff6ff).multiplyScalar(3), toneMapped: false });
    const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.05, 0.05), head);
    lamp.position.set(0, 0.36, 2.72);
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
    for (const [geo, , at] of parts) {
      const mesh = new THREE.Mesh(geo, ghostMat);
      mesh.position.copy(at);
      body.add(mesh);
      const edges = new THREE.LineSegments(new THREE.EdgesGeometry(geo, 28), edgeMat);
      edges.position.copy(at);
      body.add(edges);
    }
    // The driver's wing paint, as light: dark bands vanish and the colors glow.
    if (carLivery) {
      decalMat = new THREE.MeshBasicMaterial({ map: wingTexture(carLivery), transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      const paint = new THREE.Mesh(wingPlane(), decalMat);
      paint.position.copy(decalAt);
      body.add(paint);
    }
  }

  // Thruster flames.
  const thrusters: THREE.Vector3[] = [];
  for (const [side, x] of [1.15, -1.15].entries()) {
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
    flame.position.set(x, 0.42, -2.4);
    flame.name = 'flame';
    body.add(flame);
    thrusters.push(new THREE.Vector3(x, 0.42, -2.5));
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
