/** Trails, sparks and the post-processing stack. */
import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { glowTexture } from './textures.ts';

/** A ribbon that follows a point, fading toward its tail. */
export class Trail {
  readonly mesh: THREE.Mesh;
  private readonly points: THREE.Vector3[] = [];
  private readonly geo: THREE.BufferGeometry;
  private readonly pos: Float32Array;
  private readonly alpha: Float32Array;

  constructor(
    private readonly length: number,
    private readonly width: number,
    color: THREE.ColorRepresentation,
    private readonly strength = 1,
  ) {
    this.geo = new THREE.BufferGeometry();
    this.pos = new Float32Array(length * 2 * 3);
    this.alpha = new Float32Array(length * 2);
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    this.geo.setAttribute('alpha', new THREE.BufferAttribute(this.alpha, 1));
    const idx: number[] = [];
    for (let i = 0; i < length - 1; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo.setIndex(idx);
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: { uColor: { value: new THREE.Color(color) } },
      vertexShader: /* glsl */ `
        attribute float alpha;
        varying float vA;
        void main() { vA = alpha; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vA;
        void main() { gl_FragColor = vec4(uColor * vA * 2.0, vA); }`,
    });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
  }

  reset(): void {
    this.points.length = 0;
    this.alpha.fill(0);
    (this.geo.attributes.alpha as THREE.BufferAttribute).needsUpdate = true;
  }

  push(p: THREE.Vector3, intensity: number): void {
    this.points.unshift(p.clone());
    if (this.points.length > this.length) this.points.pop();
    const pts = this.points;
    for (let i = 0; i < this.length; i++) {
      const a = pts[Math.min(i, pts.length - 1)] ?? p;
      const b = pts[Math.min(i + 1, pts.length - 1)] ?? a;
      const dx = a.x - b.x;
      const dz = a.z - b.z;
      const len = Math.hypot(dx, dz) || 1;
      const w = this.width * (1 - i / this.length);
      const nx = (-dz / len) * w;
      const nz = (dx / len) * w;
      this.pos.set([a.x + nx, a.y, a.z + nz, a.x - nx, a.y, a.z - nz], i * 6);
      const fade = i < pts.length ? Math.pow(1 - i / this.length, 2.2) * intensity * this.strength : 0;
      this.alpha[i * 2] = fade;
      this.alpha[i * 2 + 1] = fade;
    }
    (this.geo.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.attributes.alpha as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** CPU particle pool rendered as additive points. */
export class Sparks {
  readonly points: THREE.Points;
  private readonly pos: Float32Array;
  private readonly col: Float32Array;
  private readonly size: Float32Array;
  private readonly vel: Float32Array;
  private readonly life: Float32Array;
  private readonly maxLife: Float32Array;
  private next = 0;

  constructor(private readonly count = 900) {
    this.pos = new Float32Array(count * 3);
    this.col = new Float32Array(count * 3);
    this.size = new Float32Array(count);
    this.vel = new Float32Array(count * 3);
    this.life = new Float32Array(count);
    this.maxLife = new Float32Array(count);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    geo.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    geo.setAttribute('size', new THREE.BufferAttribute(this.size, 1));
    const mat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      uniforms: { uMap: { value: glowTexture() }, uScale: { value: window.innerHeight * 0.5 } },
      vertexShader: /* glsl */ `
        attribute vec3 color;
        attribute float size;
        uniform float uScale;
        varying vec3 vC;
        void main() {
          vC = color;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = size * uScale / -mv.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap;
        varying vec3 vC;
        void main() {
          float a = texture2D(uMap, gl_PointCoord).a;
          gl_FragColor = vec4(vC * a * 2.0, a);
        }`,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  emit(p: THREE.Vector3, v: THREE.Vector3, color: THREE.Color, size: number, life: number, spread = 1): void {
    const i = this.next;
    this.next = (this.next + 1) % this.count;
    this.pos.set([p.x, p.y, p.z], i * 3);
    this.vel.set([v.x + (Math.random() - 0.5) * spread * 6, v.y + Math.random() * spread * 3, v.z + (Math.random() - 0.5) * spread * 6], i * 3);
    this.col.set([color.r, color.g, color.b], i * 3);
    this.size[i] = size * (0.6 + Math.random() * 0.8);
    this.life[i] = life;
    this.maxLife[i] = life;
  }

  update(dt: number): void {
    for (let i = 0; i < this.count; i++) {
      if (this.life[i] <= 0) {
        this.size[i] = 0;
        continue;
      }
      this.life[i] -= dt;
      const k = i * 3;
      this.vel[k + 1] -= 9 * dt;
      this.pos[k] += this.vel[k] * dt;
      this.pos[k + 1] += this.vel[k + 1] * dt;
      this.pos[k + 2] += this.vel[k + 2] * dt;
      const f = Math.max(this.life[i] / this.maxLife[i], 0);
      this.size[i] *= 0.985;
      if (f <= 0) this.size[i] = 0;
    }
    const g = this.points.geometry;
    (g.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.size as THREE.BufferAttribute).needsUpdate = true;
    (g.attributes.color as THREE.BufferAttribute).needsUpdate = true;
  }

  resize(h: number): void {
    (this.points.material as THREE.ShaderMaterial).uniforms.uScale.value = h * 0.5;
  }
}

/** Vignette, chromatic fringe at speed, film grain and scanlines. */
const LensShader = {
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uSpeed: { value: 0 },
    uBoost: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform float uSpeed;
    uniform float uBoost;
    varying vec2 vUv;
    float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
    void main() {
      vec2 c = vUv - 0.5;
      float r = length(c);
      float ab = (0.0015 + uSpeed * 0.004 + uBoost * 0.008) * r;
      vec3 col;
      col.r = texture2D(tDiffuse, vUv + c * ab * 2.0).r;
      col.g = texture2D(tDiffuse, vUv).g;
      col.b = texture2D(tDiffuse, vUv - c * ab * 2.0).b;
      // Radial streak blur when boosting.
      if (uBoost > 0.01) {
        vec3 acc = vec3(0.0);
        for (int i = 1; i <= 6; i++) acc += texture2D(tDiffuse, vUv - c * float(i) * 0.012 * uBoost).rgb;
        col = mix(col, acc / 6.0, smoothstep(0.15, 0.6, r) * 0.6 * uBoost);
      }
      float vig = smoothstep(0.85, 0.25, r + uBoost * 0.06);
      col *= mix(0.55, 1.0, vig);
      col += (hash(vUv * 900.0 + uTime) - 0.5) * 0.035;
      col *= 0.97 + 0.03 * sin(vUv.y * 900.0);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export interface Post {
  composer: EffectComposer;
  lens: ShaderPass;
  bloom: UnrealBloomPass;
  setSize(w: number, h: number): void;
}

export function buildPost(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera): Post {
  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  const size = renderer.getSize(new THREE.Vector2());
  const bloom = new UnrealBloomPass(new THREE.Vector2(size.x, size.y), 0.62, 0.5, 0.78);
  composer.addPass(bloom);
  const lens = new ShaderPass(LensShader);
  composer.addPass(lens);
  composer.addPass(new OutputPass());
  return {
    composer,
    lens,
    bloom,
    setSize(w, h) {
      composer.setSize(w, h);
      bloom.setSize(w, h);
    },
  };
}
