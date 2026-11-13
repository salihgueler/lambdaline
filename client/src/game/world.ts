/**
 * The world: sky, ringed planet, star field, a sea of clouds far below and the
 * floating circuit itself. Every asset is generated in code at load time, so
 * the whole game ships without a single texture or model file.
 */
import * as THREE from 'three';
import { TRACK_HALF_WIDTH, type Track } from '../../../shared/track.ts';
import { COLORS } from './palette.ts';
import { glowTexture, textTexture } from './textures.ts';

const BANK = 7.5; // meters of bank per unit curvature * half width

/** Bank angle helper shared by the track mesh and the cars. */
export function bankAt(track: Track, i: number): number {
  // Average curvature over a few samples so banking rolls in smoothly.
  let k = 0;
  for (let o = -6; o <= 6; o++) k += track.k[(i + o + track.n) % track.n];
  k /= 13;
  return Math.max(-0.22, Math.min(0.22, k * BANK * TRACK_HALF_WIDTH));
}

export interface Surface {
  y: number;
  bank: number;
}

/** Surface height and roll under a point given its segment index and lateral offset. */
export function surfaceAt(track: Track, idx: number, along: number, lateral: number, banks: Float32Array): Surface {
  const j = (idx + 1) % track.n;
  const segStart = track.s[idx];
  const segLen = (j === 0 ? track.length : track.s[j]) - segStart;
  const t = Math.max(0, Math.min(1, (along - segStart) / (segLen || 1)));
  const y = track.y[idx] + (track.y[j] - track.y[idx]) * t;
  const bank = banks[idx] + (banks[j] - banks[idx]) * t;
  return { y: y - Math.sin(bank) * lateral, bank };
}

const roadVertex = /* glsl */ `
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFog;
  void main() {
    vUv = uv;
    vec4 w = modelMatrix * vec4(position, 1.0);
    vWorld = w.xyz;
    vec4 mv = viewMatrix * w;
    vFog = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const roadFragment = /* glsl */ `
  uniform float uTime;
  uniform float uLength;
  uniform vec3 uRail;
  uniform vec3 uSignal;
  uniform vec3 uFog;
  uniform float uFogDensity;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFog;

  float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

  void main() {
    float u = vUv.x;          // 0 = right edge, 1 = left edge
    float s = vUv.y;          // meters along the lap
    vec3 base = vec3(0.035, 0.042, 0.06);
    // Fine asphalt grain and panel seams every 8 m.
    float grain = hash(floor(vWorld.xz * 6.0)) * 0.012 * exp(-vFog * 0.03);
    float seam = smoothstep(0.035, 0.0, abs(fract(s / 8.0) - 0.5) - 0.465);
    base += grain - seam * 0.01;
    // Hex-ish micro grid that only shows near the camera.
    vec2 g = abs(fract(vec2(u * 18.0, s / 1.6)) - 0.5);
    float grid = smoothstep(0.48, 0.5, max(g.x, g.y)) * exp(-vFog * 0.02);
    base += vec3(0.03, 0.05, 0.08) * grid;

    // Lane dashes
    float lanes = 0.0;
    for (int i = 1; i < 3; i++) {
      float lu = float(i) / 3.0;
      float d = abs(u - lu);
      float dash = step(0.5, fract(s / 10.0));
      lanes += smoothstep(0.006, 0.0, d) * dash;
    }
    base += vec3(0.25, 0.32, 0.4) * lanes * 0.35;

    // Glowing edge bands with energy pulses running in race direction.
    float edge = max(smoothstep(0.035, 0.0, u), smoothstep(0.965, 1.0, u));
    float pulse = pow(fract(s / 70.0 - uTime * 0.55), 6.0);
    vec3 rail = uRail * (0.55 + 1.8 * pulse);
    vec3 col = mix(base, rail, edge);
    // Inner warning stripe
    float stripe = max(smoothstep(0.075, 0.06, u) * smoothstep(0.05, 0.06, u), smoothstep(0.925, 0.94, u) * smoothstep(0.95, 0.94, u));
    float zig = step(0.5, fract((s + u * 10.0) / 3.0));
    col = mix(col, uSignal * 0.8, stripe * zig);

    // Start/finish checkers across 0..4 m.
    float sl = s < 4.0 ? 1.0 : (s > uLength - 0.5 ? 1.0 : 0.0);
    float ck = mod(floor(u * 16.0) + floor(s / 1.0), 2.0);
    col = mix(col, vec3(0.04 + ck * 0.5), sl);

    float fog = 1.0 - exp(-uFogDensity * uFogDensity * vFog * vFog);
    gl_FragColor = vec4(mix(col, uFog, fog), 1.0);
    #include <colorspace_fragment>
  }
`;

const wallFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFog;
  void main() {
    float h = vUv.y;
    float s = vUv.x;
    float base = pow(1.0 - h, 4.0) * 0.32;
    float scan = smoothstep(0.4, 0.5, abs(fract(h * 6.0 - uTime * 0.6) - 0.5)) * 0.06;
    float top = smoothstep(0.92, 1.0, h) * 0.55;
    float tick = smoothstep(0.03, 0.0, abs(fract(s / 12.0) - 0.5) - 0.47) * 0.25;
    float a = (base + scan + top + tick) * exp(-vFog * 0.003);
    gl_FragColor = vec4(uColor * a, a);
    #include <colorspace_fragment>
  }
`;

const padFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying vec3 vWorld;
  varying float vFog;
  void main() {
    vec2 p = vUv;
    // Chevrons pointing forward, scrolling. v runs in the driving direction, so
    // adding the |x| term puts each V's tip at the front edge.
    float c = fract(p.y * 3.0 + abs(p.x - 0.5) * 1.6 - uTime * 2.2);
    float chev = smoothstep(0.0, 0.08, c) * smoothstep(0.5, 0.38, c);
    float border = max(smoothstep(0.06, 0.0, min(p.x, 1.0 - p.x)), smoothstep(0.04, 0.0, min(p.y, 1.0 - p.y)));
    float a = max(chev * 0.85, border);
    // Kept under the bloom threshold's sweet spot so the pad reads as a glow, not a flare.
    gl_FragColor = vec4(uColor * (0.18 + 0.95 * a), 0.18 + 0.6 * a);
    #include <colorspace_fragment>
  }
`;

const skyVertex = /* glsl */ `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    gl_Position = p.xyww;
  }
`;

const skyFragment = /* glsl */ `
  uniform vec3 uTop;
  uniform vec3 uMid;
  uniform vec3 uHorizon;
  uniform vec3 uGlowDir;
  uniform float uTime;
  varying vec3 vDir;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(12.9898, 78.233, 37.719))) * 43758.5453); }
  void main() {
    vec3 d = normalize(vDir);
    float h = d.y;
    vec3 col = mix(uHorizon, uMid, smoothstep(-0.05, 0.22, h));
    col = mix(col, uTop, smoothstep(0.2, 0.85, h));
    // Warm glow where the planet rises.
    float g = max(dot(d, normalize(uGlowDir)), 0.0);
    col += vec3(0.55, 0.22, 0.32) * pow(g, 8.0) * 0.5 + vec3(0.25, 0.4, 0.7) * pow(g, 40.0) * 0.4;
    // Faint nebula band.
    float band = exp(-pow((d.y - 0.35 + 0.25 * d.x) * 4.0, 2.0));
    float wisp = 0.5 + 0.25 * sin(d.x * 9.0 + d.z * 5.0) + 0.25 * sin(d.z * 17.0 - d.y * 11.0 + d.x * 3.0);
    col += vec3(0.09, 0.045, 0.16) * band * wisp;
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

const cloudVertex = /* glsl */ `
  varying vec2 vXZ;
  varying float vDist;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vXZ = w.xz;
    vec4 mv = viewMatrix * w;
    vDist = -mv.z;
    gl_Position = projectionMatrix * mv;
  }
`;

const cloudFragment = /* glsl */ `
  uniform float uTime;
  uniform vec3 uDeep;
  uniform vec3 uLit;
  uniform vec3 uFog;
  varying vec2 vXZ;
  varying float vDist;
  float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 15731.743); }
  float noise(vec2 p) {
    vec2 i = floor(p); vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y);
  }
  float fbm(vec2 p) {
    float v = 0.0; float a = 0.5;
    for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(13.1, 7.7); a *= 0.5; }
    return v;
  }
  void main() {
    vec2 p = vXZ * 0.0035 + vec2(uTime * 0.004, uTime * 0.0015);
    float n = fbm(p + fbm(p * 1.7 - uTime * 0.003));
    float billow = smoothstep(0.35, 0.85, n);
    vec3 col = mix(uDeep, uLit, billow);
    col += vec3(0.5, 0.25, 0.35) * pow(billow, 6.0) * 0.35;
    float fog = 1.0 - exp(-vDist * 0.00055);
    gl_FragColor = vec4(mix(col, uFog, fog), 1.0);
    #include <colorspace_fragment>
  }
`;

const planetFragment = /* glsl */ `
  uniform vec3 uLightDir;
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vObj;
  float hash(vec3 p) { return fract(sin(dot(p, vec3(7.1, 157.3, 113.7))) * 43758.5453); }
  void main() {
    vec3 n = normalize(vNormal);
    float lit = max(dot(n, normalize(uLightDir)), 0.0);
    float rim = pow(1.0 - max(dot(n, normalize(vView)), 0.0), 3.0);
    // Banded gas giant
    float bands = sin(vObj.y * 0.035 + sin(vObj.x * 0.01) * 1.5) * 0.5 + 0.5;
    vec3 surface = mix(vec3(0.12, 0.07, 0.16), vec3(0.35, 0.18, 0.26), bands);
    vec3 col = surface * (0.08 + lit * 0.9) + vec3(0.45, 0.75, 1.0) * rim * (0.35 + lit);
    gl_FragColor = vec4(col, 1.0);
    #include <colorspace_fragment>
  }
`;

const planetVertex = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  varying vec3 vObj;
  void main() {
    vObj = position;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vec4 w = modelMatrix * vec4(position, 1.0);
    vView = cameraPosition - w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }
`;

const ringFragment = /* glsl */ `
  varying vec2 vUv;
  uniform float uInner;
  void main() {
    float r = vUv.x;
    float bands = 0.5 + 0.5 * sin(r * 60.0) * sin(r * 23.0 + 1.3);
    float gap = smoothstep(0.42, 0.44, r) * smoothstep(0.5, 0.48, r);
    float a = smoothstep(0.0, 0.08, r) * smoothstep(1.0, 0.85, r) * (0.25 + 0.55 * bands) * (1.0 - gap * 0.85);
    vec3 col = mix(vec3(0.85, 0.55, 0.6), vec3(0.6, 0.85, 1.0), r);
    gl_FragColor = vec4(col * a * 0.7, a * 0.8);
    #include <colorspace_fragment>
  }
`;

const ringVertex = /* glsl */ `
  uniform float uInner;
  uniform float uOuter;
  varying vec2 vUv;
  void main() {
    float r = length(position.xy);
    vUv = vec2((r - uInner) / (uOuter - uInner), 0.0);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

export interface World {
  group: THREE.Group;
  banks: Float32Array;
  update(time: number): void;
  dispose(): void;
}

/** The sky and the things in it a circuit can swap: Milan's moon, Malmö's northern lights. */
export interface Sky {
  update(t: number): void;
  setMoon(at: THREE.Vector3 | null): void;
  setAurora(at: THREE.Vector3 | null): void;
  objects: THREE.Object3D[];
}

export function buildSky(scene: THREE.Scene, fog: THREE.Color): Sky {
  const glowDir = new THREE.Vector3(-0.6, 0.12, -0.78).normalize();
  const sky = new THREE.Mesh(
    new THREE.SphereGeometry(5000, 48, 24),
    new THREE.ShaderMaterial({
      vertexShader: skyVertex,
      fragmentShader: skyFragment,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uTop: { value: new THREE.Color(0x03040a) },
        uMid: { value: new THREE.Color(0x0c1026) },
        uHorizon: { value: fog.clone().lerp(new THREE.Color(COLORS.dusk), 0.35) },
        uGlowDir: { value: glowDir },
        uTime: { value: 0 },
      },
    }),
  );
  sky.renderOrder = -10;
  sky.frustumCulled = false;

  // Stars: 4,000 points on the upper hemisphere with per-star twinkle.
  const count = 4000;
  const pos = new Float32Array(count * 3);
  const seed = new Float32Array(count);
  for (let i = 0; i < count; i++) {
    const u = Math.random();
    const v = Math.random() * 0.9 + 0.08;
    const th = u * Math.PI * 2;
    const ph = Math.acos(1 - v);
    const r = 4200;
    pos[i * 3] = Math.sin(ph) * Math.cos(th) * r;
    pos[i * 3 + 1] = Math.cos(ph) * r - 300;
    pos[i * 3 + 2] = Math.sin(ph) * Math.sin(th) * r;
    seed[i] = Math.random();
  }
  const starGeo = new THREE.BufferGeometry();
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('seed', new THREE.BufferAttribute(seed, 1));
  const starMat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uPixelRatio: { value: Math.min(window.devicePixelRatio, 2) } },
    vertexShader: /* glsl */ `
      attribute float seed;
      uniform float uTime;
      uniform float uPixelRatio;
      varying float vA;
      varying float vSeed;
      void main() {
        vSeed = seed;
        vA = 0.45 + 0.55 * sin(uTime * (0.6 + seed * 2.4) + seed * 60.0);
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_PointSize = (0.8 + pow(seed, 6.0) * 3.6) * uPixelRatio * 1.6;
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: /* glsl */ `
      varying float vA;
      varying float vSeed;
      void main() {
        float d = length(gl_PointCoord - 0.5);
        float a = smoothstep(0.5, 0.0, d) * vA;
        vec3 c = mix(vec3(0.75, 0.85, 1.0), vec3(1.0, 0.8, 0.7), step(0.8, vSeed));
        gl_FragColor = vec4(c * a, a);
      }`,
  });
  const stars = new THREE.Points(starGeo, starMat);
  stars.frustumCulled = false;

  // Ringed gas giant low on the horizon.
  const planet = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(520, 64, 48),
    new THREE.ShaderMaterial({
      vertexShader: planetVertex,
      fragmentShader: planetFragment,
      uniforms: { uLightDir: { value: new THREE.Vector3(0.7, 0.35, 0.6) } },
    }),
  );
  const inner = 640;
  const outer = 1150;
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(inner, outer, 180, 1),
    new THREE.ShaderMaterial({
      vertexShader: ringVertex,
      fragmentShader: ringFragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uInner: { value: inner }, uOuter: { value: outer } },
    }),
  );
  ring.rotation.x = -Math.PI / 2 + 0.32;
  ring.rotation.y = 0.18;
  planet.add(body, ring);
  planet.position.copy(glowDir.clone().multiplyScalar(3300)).add(new THREE.Vector3(0, 120, 0));
  planet.rotation.z = 0.22;

  // Cloud sea
  const clouds = new THREE.Mesh(
    new THREE.PlaneGeometry(14000, 14000, 1, 1),
    new THREE.ShaderMaterial({
      vertexShader: cloudVertex,
      fragmentShader: cloudFragment,
      uniforms: {
        uTime: { value: 0 },
        uDeep: { value: new THREE.Color(0x0a0a1c) },
        uLit: { value: new THREE.Color(0x3a2a55) },
        uFog: { value: fog },
      },
    }),
  );
  clouds.rotation.x = -Math.PI / 2;
  clouds.position.y = -70;

  scene.add(sky, stars, planet, clouds);

  // Milan's sky: a big low moon instead of the planet, placed by the engine
  // behind the Madonnina. Hidden on the other circuits.
  const moon = new THREE.Group();
  moon.name = 'moon';
  moon.add(
    new THREE.Mesh(new THREE.SphereGeometry(240, 48, 32), new THREE.MeshBasicMaterial({ map: moonTexture(), color: 0xe8dcc6, fog: false })),
  );
  const moonGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xffe3b8, transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, fog: false }));
  moonGlow.scale.setScalar(1500);
  moon.add(moonGlow);
  moon.visible = false;
  scene.add(moon);

  // Malmö's sky: curtains of northern lights low over the horizon, placed by
  // the engine behind the Turning Torso. Hidden on the other circuits.
  const aurora = buildAurora();
  aurora.group.visible = false;
  scene.add(aurora.group);

  let moonOn = false;
  let auroraOn = false;
  const mats = [sky.material, starMat, clouds.material, ...aurora.materials] as THREE.ShaderMaterial[];
  return {
    objects: [sky, stars, planet, clouds, moon, aurora.group],
    update(t: number) {
      for (const m of mats) m.uniforms.uTime.value = t;
      planet.rotation.y = t * 0.004;
    },
    setMoon(at: THREE.Vector3 | null) {
      moonOn = at !== null;
      moon.visible = moonOn;
      planet.visible = !moonOn && !auroraOn;
      if (at) moon.position.copy(at);
    },
    setAurora(at: THREE.Vector3 | null) {
      auroraOn = at !== null;
      aurora.group.visible = auroraOn;
      planet.visible = !moonOn && !auroraOn;
      if (at) {
        aurora.group.position.copy(at);
        // Face the circuit, which sits around the origin.
        aurora.group.lookAt(0, at.y, 0);
      }
    },
  };
}

/** How far away the curtains hang, so the engine and the tests agree. */
export const AURORA_DISTANCE = 2600;

const auroraVertex = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  varying vec2 vUv;
  void main() {
    vUv = uv;
    vec3 p = position;
    // Folds that drift slowly along the curtain, and a bend toward the circuit.
    p.z += sin(p.x * 0.004 + uTime * 0.12 + uSeed) * 70.0 + sin(p.x * 0.011 - uTime * 0.08 + uSeed * 2.0) * 25.0;
    p.z += p.x * p.x / ${(2 * 2600).toFixed(1)};
    gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
  }
`;

const auroraFragment = /* glsl */ `
  uniform float uTime;
  uniform float uSeed;
  uniform vec3 uLow;
  uniform vec3 uHigh;
  uniform float uStrength;
  varying vec2 vUv;
  void main() {
    // Bright along the lower hem, fading upward, in vertical rays that shimmer.
    float hem = smoothstep(0.0, 0.07, vUv.y) * pow(1.0 - vUv.y, 1.7);
    float rays = 0.55 + 0.45 * sin(vUv.x * 190.0 + sin(vUv.x * 21.0 + uSeed) * 4.0 + uTime * 0.35);
    float ends = smoothstep(0.0, 0.18, vUv.x) * smoothstep(1.0, 0.82, vUv.x);
    float pulse = 0.8 + 0.2 * sin(uTime * 0.25 + uSeed * 3.0);
    vec3 col = mix(uLow, uHigh, smoothstep(0.3, 0.95, vUv.y));
    float a = hem * rays * ends * pulse * uStrength;
    gl_FragColor = vec4(col * a, a);
  }
`;

/** Three curtains of northern lights, green at the hem and violet at the top. */
export function buildAurora(): { group: THREE.Group; materials: THREE.ShaderMaterial[] } {
  const group = new THREE.Group();
  group.name = 'aurora';
  const materials: THREE.ShaderMaterial[] = [];
  const curtains: Array<{ w: number; h: number; x: number; y: number; z: number; seed: number; strength: number }> = [
    { w: 3200, h: 760, x: 0, y: 520, z: 0, seed: 0.3, strength: 0.75 },
    { w: 2400, h: 560, x: -700, y: 430, z: -300, seed: 1.7, strength: 0.5 },
    { w: 2200, h: 620, x: 800, y: 470, z: -450, seed: 3.1, strength: 0.45 },
  ];
  for (const c of curtains) {
    const mat = new THREE.ShaderMaterial({
      vertexShader: auroraVertex,
      fragmentShader: auroraFragment,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      fog: false,
      uniforms: {
        uTime: { value: 0 },
        uSeed: { value: c.seed },
        uLow: { value: new THREE.Color(0x35ff9e) },
        uHigh: { value: new THREE.Color(0x8a5cff) },
        uStrength: { value: c.strength },
      },
    });
    materials.push(mat);
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(c.w, c.h, 160, 1), mat);
    mesh.position.set(c.x, c.y, c.z);
    mesh.frustumCulled = false;
    mesh.renderOrder = -5;
    group.add(mesh);
  }
  return { group, materials };
}

/** A pale moon with soft darker seas, drawn from bytes so it also builds in Node. */
function moonTexture(): THREE.DataTexture {
  const w = 128;
  const h = 64;
  const data = new Uint8Array(w * h * 4);
  const seas: Array<[number, number, number]> = [
    [0.3, 0.4, 0.12],
    [0.42, 0.6, 0.09],
    [0.62, 0.35, 0.1],
    [0.75, 0.55, 0.07],
    [0.18, 0.65, 0.06],
  ];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const u = x / w;
      const v = y / h;
      let shade = 1;
      for (const [cu, cv, r] of seas) {
        const d = Math.hypot((u - cu) * 2, v - cv);
        if (d < r) shade -= 0.22 * (1 - d / r);
      }
      const i = (y * w + x) * 4;
      const c = Math.round(255 * Math.max(0.55, shade));
      data[i] = c;
      data[i + 1] = c;
      data[i + 2] = c;
      data[i + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, w, h);
  tex.magFilter = THREE.LinearFilter;
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.needsUpdate = true;
  return tex;
}

export function buildTrack(track: Track, label: string, fog: THREE.Color, fogDensity: number): World {
  const group = new THREE.Group();
  const n = track.n;
  const banks = new Float32Array(n);
  for (let i = 0; i < n; i++) banks[i] = bankAt(track, i);

  // Road surface: two vertices per sample, closed loop.
  const verts = n + 1;
  const pos = new Float32Array(verts * 2 * 3);
  const uv = new Float32Array(verts * 2 * 2);
  const edgeL: THREE.Vector3[] = [];
  const edgeR: THREE.Vector3[] = [];
  for (let v = 0; v < verts; v++) {
    const i = v % n;
    const b = banks[i];
    const dy = Math.sin(b) * TRACK_HALF_WIDTH;
    const lx = track.x[i] + track.nx[i] * TRACK_HALF_WIDTH;
    const lz = track.z[i] + track.nz[i] * TRACK_HALF_WIDTH;
    const rx = track.x[i] - track.nx[i] * TRACK_HALF_WIDTH;
    const rz = track.z[i] - track.nz[i] * TRACK_HALF_WIDTH;
    const ly = track.y[i] - dy;
    const ry = track.y[i] + dy;
    pos.set([rx, ry, rz, lx, ly, lz], v * 6);
    const s = v === n ? track.length : track.s[i];
    uv.set([0, s, 1, s], v * 4);
    edgeL.push(new THREE.Vector3(lx, ly, lz));
    edgeR.push(new THREE.Vector3(rx, ry, rz));
  }
  const idx: number[] = [];
  for (let v = 0; v < verts - 1; v++) {
    const a = v * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const roadGeo = new THREE.BufferGeometry();
  roadGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  roadGeo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  roadGeo.setIndex(idx);
  roadGeo.computeVertexNormals();
  const roadMat = new THREE.ShaderMaterial({
    vertexShader: roadVertex,
    fragmentShader: roadFragment,
    side: THREE.DoubleSide,
    uniforms: {
      uTime: { value: 0 },
      uLength: { value: track.length },
      uRail: { value: new THREE.Color(COLORS.rail) },
      uSignal: { value: new THREE.Color(COLORS.signal) },
      uFog: { value: fog },
      uFogDensity: { value: fogDensity },
    },
  });
  const road = new THREE.Mesh(roadGeo, roadMat);
  road.receiveShadow = false;
  group.add(road);

  // Glass barrier walls and a dark deck skirt under each edge.
  const wallMat = new THREE.ShaderMaterial({
    vertexShader: roadVertex,
    fragmentShader: wallFragment,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(COLORS.rail) } },
  });
  const skirtMat = new THREE.MeshStandardMaterial({ color: 0x0b0d13, metalness: 0.6, roughness: 0.5, side: THREE.DoubleSide });
  for (const edge of [edgeL, edgeR]) {
    group.add(new THREE.Mesh(ribbon(edge, track, 0, 1.25), wallMat));
    group.add(new THREE.Mesh(ribbon(edge, track, -1.6, 0), skirtMat));
  }
  // Underside of the deck.
  const under = new THREE.Mesh(roadGeo.clone().translate(0, -1.6, 0), skirtMat);
  group.add(under);

  // Lit stripe under the deck edge (signal color), reads as the "ghost line".
  const stripeMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(COLORS.signal).multiplyScalar(2.2), toneMapped: false });
  for (const edge of [edgeL, edgeR]) group.add(new THREE.Mesh(ribbon(edge, track, -0.95, -0.75), stripeMat));

  // Pylons into the clouds, every ~50 m.
  const pylonGeo = new THREE.CylinderGeometry(0.9, 1.6, 1, 10, 1, true);
  pylonGeo.translate(0, -0.5, 0);
  const pylonMat = new THREE.MeshStandardMaterial({ color: 0x10131c, metalness: 0.7, roughness: 0.4 });
  const ringGeo = new THREE.TorusGeometry(1.25, 0.12, 6, 24);
  ringGeo.rotateX(Math.PI / 2);
  const ringMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(COLORS.ghost).multiplyScalar(1.6), toneMapped: false });
  const every = 25;
  const pylonCount = Math.floor(n / every);
  const pylons = new THREE.InstancedMesh(pylonGeo, pylonMat, pylonCount);
  const rings = new THREE.InstancedMesh(ringGeo, ringMat, pylonCount * 3);
  const m = new THREE.Matrix4();
  for (let p = 0; p < pylonCount; p++) {
    const i = p * every;
    const top = track.y[i] - 1.6;
    const height = top + 130;
    m.makeScale(1, height, 1).setPosition(track.x[i], top, track.z[i]);
    pylons.setMatrixAt(p, m);
    for (let r = 0; r < 3; r++) {
      m.makeTranslation(track.x[i], top - 6 - r * 9, track.z[i]);
      rings.setMatrixAt(p * 3 + r, m);
    }
  }
  group.add(pylons, rings);

  // Start/finish gate.
  group.add(buildGate(track, banks, label));

  // Boost pads.
  const padMat = new THREE.ShaderMaterial({
    vertexShader: roadVertex,
    fragmentShader: padFragment,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uTime: { value: 0 }, uColor: { value: new THREE.Color(COLORS.boost) } },
  });
  for (const pad of track.pads) group.add(buildPad(track, banks, pad.s0, pad.s1, pad.lateral, pad.halfWidth, padMat));

  // Holographic circuit signs on the outside of a few straights.
  const signTex = textTexture([label.toUpperCase(), 'LAMBDALINE · REPLAYED ON AWS LAMBDA'], { width: 1024, height: 256, color: '#7df9ff' });
  const signMat = new THREE.MeshBasicMaterial({ map: signTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, toneMapped: false });
  for (const frac of [0.33, 0.71]) {
    const i = Math.floor(n * frac);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(36, 9), signMat);
    const side = track.k[i] > 0 ? -1 : 1; // outside of the bend
    sign.position.set(track.x[i] + track.nx[i] * side * 26, track.y[i] + 12, track.z[i] + track.nz[i] * side * 26);
    sign.lookAt(track.x[i], track.y[i] + 10, track.z[i]);
    group.add(sign);
  }

  const timed = [roadMat, wallMat, padMat];
  return {
    group,
    banks,
    update(t: number) {
      for (const mat of timed) mat.uniforms.uTime.value = t;
    },
    dispose() {
      group.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
      });
    },
  };
}

/** A vertical strip following an edge, between y offsets lo and hi. */
function ribbon(edge: THREE.Vector3[], track: Track, lo: number, hi: number): THREE.BufferGeometry {
  const count = edge.length;
  const pos = new Float32Array(count * 2 * 3);
  const uv = new Float32Array(count * 2 * 2);
  for (let v = 0; v < count; v++) {
    const p = edge[v];
    pos.set([p.x, p.y + lo, p.z, p.x, p.y + hi, p.z], v * 6);
    const s = v === count - 1 ? track.length : track.s[v % track.n];
    uv.set([s, 0, s, 1], v * 4);
  }
  const idx: number[] = [];
  for (let v = 0; v < count - 1; v++) {
    const a = v * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function sampleAt(track: Track, s: number): number {
  return Math.floor(((s % track.length) + track.length) % track.length / 2) % track.n;
}

function buildPad(track: Track, banks: Float32Array, s0: number, s1: number, lateral: number, hw: number, mat: THREE.Material): THREE.Mesh {
  const i0 = sampleAt(track, s0);
  const i1 = sampleAt(track, s1);
  const steps = Math.max(1, (i1 - i0 + track.n) % track.n);
  const pos: number[] = [];
  const uv: number[] = [];
  for (let k = 0; k <= steps; k++) {
    const i = (i0 + k) % track.n;
    const b = banks[i];
    for (const side of [-1, 1]) {
      const lat = lateral + side * hw;
      pos.push(track.x[i] + track.nx[i] * lat, track.y[i] - Math.sin(b) * lat + 0.06, track.z[i] + track.nz[i] * lat);
      uv.push(side < 0 ? 0 : 1, k / steps);
    }
  }
  const idx: number[] = [];
  for (let k = 0; k < steps; k++) {
    const a = k * 2;
    idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return new THREE.Mesh(g, mat);
}

function buildGate(track: Track, banks: Float32Array, label: string): THREE.Group {
  const gate = new THREE.Group();
  const i = 1;
  const b = banks[i];
  const frame = new THREE.MeshStandardMaterial({ color: 0x151925, metalness: 0.8, roughness: 0.35 });
  const glow = new THREE.MeshBasicMaterial({ color: new THREE.Color(COLORS.signal).multiplyScalar(2.6), toneMapped: false });
  const span = TRACK_HALF_WIDTH + 2.2;
  for (const side of [-1, 1]) {
    const lat = side * span;
    const y = track.y[i] - Math.sin(b) * lat;
    const pillar = new THREE.Mesh(new THREE.BoxGeometry(1.4, 12, 1.4), frame);
    pillar.position.set(track.x[i] + track.nx[i] * lat, y + 6, track.z[i] + track.nz[i] * lat);
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.2, 11, 1.5), glow);
    strip.position.copy(pillar.position).add(new THREE.Vector3(track.nx[i] * -side * 0.75, 0, track.nz[i] * -side * 0.75));
    gate.add(pillar, strip);
  }
  const beamLen = span * 2 + 1.4;
  const beam = new THREE.Mesh(new THREE.BoxGeometry(beamLen, 2.6, 1.6), frame);
  beam.position.set(track.x[i], track.y[i] + 12.6, track.z[i]);
  const heading = Math.atan2(track.tx[i], track.tz[i]);
  beam.rotation.y = heading;
  const tex = textTexture(['START · FINISH', label.toUpperCase()], { width: 1024, height: 128, color: '#ff6a2b', size: 54 });
  const faceMat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, toneMapped: false });
  for (const dir of [1, -1]) {
    const face = new THREE.Mesh(new THREE.PlaneGeometry(beamLen - 1, 2.2), faceMat);
    face.position.set(0, 0, dir * 0.82);
    if (dir < 0) face.rotation.y = Math.PI;
    beam.add(face);
  }
  gate.add(beam);
  return gate;
}
