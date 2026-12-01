/**
 * Game engine: owns the renderer, the fixed-step simulation loop, the player,
 * the ghosts and the camera. React only talks to it through this class and
 * the HUD snapshots it emits.
 */
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { encodeInputs } from '../../../shared/codec.ts';
import { pacerInput } from '../../../shared/pacer.ts';
import { DT, MAX_TICKS, TICK_RATE, cloneState, initialState, step, type CarState } from '../../../shared/sim.ts';
import { LAPS, type Track } from '../../../shared/track.ts';
import { Sound } from './audio.ts';
import { buildCar, type Car } from './car.ts';
import { Sparks, Trail, buildPost, type Post } from './effects.ts';
import { Controls, describePad, firstPad } from './input.ts';
import type { Livery } from './liveries.ts';
import { buildLandmark, duomoSite } from './landmarks.ts';
import { liveryById } from './liveries.ts';
import { galleriaSite } from './milan.ts';
import { DEFAULT_BODY, isBodyId, isCarId, type BodyId } from '../../../shared/cars.ts';
import { COLORS, cssHex, ghostColors } from './palette.ts';
import { nameTag } from './textures.ts';
import { AURORA_DISTANCE, buildSky, buildTrack, surfaceAt, type Sky, type World } from './world.ts';
import { torsoSite } from './malmo.ts';

export type Mode = 'loading' | 'attract' | 'countdown' | 'race' | 'finished' | 'paused';

export interface GhostData {
  /** Board entry id (player + driver tag). */
  id: string;
  name: string;
  ticks: number;
  rank: number;
  inputs: Uint8Array;
  self?: boolean;
  /** The car the run was driven in, when the server knows it. */
  car?: string;
  /** Its body shape. Runs from before bodies existed have none and race as arrows. */
  body?: string;
}

/** The last sector you crossed: its time, and how far ahead (-) or behind (+) the lead ghost you were there. */
export interface SectorSplit {
  /** 1-based count of sectors crossed this race, so React can tell two splits apart. */
  n: number;
  /** Sector of the lap, 1 to 3. */
  sector: number;
  lap: number;
  time: number;
  delta: number | null;
}

export interface HudState {
  mode: Mode;
  tick: number;
  lap: number;
  laps: number;
  lapTicks: number[];
  speedKmh: number;
  boost: number;
  driftTier: number;
  delta: number | null;
  deltaVs: string | null;
  position: number;
  racers: number;
  countdown: number;
  wall: boolean;
  player: [number, number] | null;
  ghosts: Array<{ x: number; z: number; self: boolean; name: string; color: string }>;
  attractName: string | null;
  /** Player id of the ghost the title camera is following. */
  followId: string | null;
  /** First connected controller and the driving bits it is sending right now. */
  pad: { name: string; standard: boolean; bits: number } | null;
  /** Shown under the delta for a few seconds after each sector line. */
  split: SectorSplit | null;
}

export interface FinishResult {
  ticks: number;
  lapTicks: number[];
  inputs: Uint8Array;
  encoded: string;
}

export interface EngineCallbacks {
  onHud(h: HudState): void;
  onFinish(r: FinishResult): void;
  onModeChange(m: Mode): void;
}

interface GhostRunner {
  data: GhostData;
  /** 0xRRGGBB, picked per ghost by ghostColors(). */
  color: number;
  car: Car;
  tag: THREE.Sprite;
  trail: Trail;
  state: CarState;
  prev: CarState;
  /** Progress per tick, made monotonic, for the live delta. */
  progress: Float32Array;
}

const FOG = new THREE.Color(0x18122c);
const FOG_DENSITY = 0.0017;
const DRIFT_TIERS = [36, 78, 126];
/** Ghosts closer than this to another ghost start to fade. */
const CROWD_RADIUS = 7;
/** Name tags shown at once, nearest the camera first. */
const MAX_TAGS = 4;
/** Sectors per lap for the split times. */
export const SECTORS = 3;
/** How long a split stays on screen, in seconds. */
const SPLIT_SHOW = 3;

export class Engine {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.PerspectiveCamera(64, 1, 0.1, 9000);
  private readonly post: Post;
  private readonly sky: Sky;
  private readonly sparks = new Sparks();
  private readonly controls = new Controls();
  readonly sound: Sound;
  private world: World | null = null;
  private track: Track | null = null;
  private player: Car;
  private playerTrails: Trail[];
  private ghosts: GhostRunner[] = [];
  private state: CarState | null = null;
  private prev: CarState | null = null;
  private inputs: number[] = [];
  private mode: Mode = 'loading';
  private pausedFrom: Mode = 'race';
  private acc = 0;
  private last = performance.now();
  private time = 0;
  private countdownLeft = 0;
  private lastCount = 0;
  private hudClock = 0;
  private frame = 0;
  private raf = 0;
  private attractTick = 0;
  /** Player id of the ghost the title-screen camera follows. Null means the fastest one. */
  private follow: string | null = null;
  private camPos = new THREE.Vector3(0, 60, -120);
  private camLook = new THREE.Vector3();
  private shake = 0;
  private lastLap = 0;
  private lastBoost = 0;
  private lastPad = 999;
  private lastSector = 0;
  private lastSectorTick = 0;
  private split: SectorSplit | null = null;
  private splitAt = -Infinity;
  /** Track samples the Galleria covers, on the Duomo circuit only. */
  private galleria: Set<number> | null = null;
  private inGalleria = false;
  private readonly calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
  autopilot = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly cb: EngineCallbacks,
    muted: boolean,
    livery: Livery,
    shape: BodyId = DEFAULT_BODY,
  ) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.75));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.scene.background = FOG.clone();
    this.scene.fog = new THREE.FogExp2(FOG, FOG_DENSITY);

    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.45;
    pmrem.dispose();

    this.scene.add(new THREE.HemisphereLight(0x7f9cff, 0x1a0f22, 0.9));
    const moon = new THREE.DirectionalLight(0xffc6a8, 2.2);
    moon.position.set(-600, 260, -780);
    this.scene.add(moon);
    const rim = new THREE.DirectionalLight(0x7df9ff, 0.9);
    rim.position.set(400, 120, 500);
    this.scene.add(rim);

    this.sky = buildSky(this.scene, FOG);
    this.scene.add(this.sparks.points);

    this.livery = livery;
    this.shape = shape;
    this.player = buildCar('player', COLORS.signal, livery, shape);
    this.scene.add(this.player.root);
    this.playerTrails = trailsFor(this.player, livery);
    for (const t of this.playerTrails) this.scene.add(t.mesh);

    this.post = buildPost(this.renderer, this.scene, this.camera);
    this.sound = new Sound(muted);
    this.resize();
    window.addEventListener('resize', this.resize);
    window.addEventListener('keydown', this.onKey);
    this.raf = requestAnimationFrame(this.loop);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.resize);
    window.removeEventListener('keydown', this.onKey);
    this.controls.dispose();
    this.world?.dispose();
    this.renderer.dispose();
  }

  get currentMode(): Mode {
    return this.mode;
  }

  setTouch(bits: number): void {
    this.controls.touch = bits;
  }

  private setMode(m: Mode): void {
    this.mode = m;
    this.modeSince = performance.now();
    this.cb.onModeChange(m);
  }

  /** When the mode last changed, so a button held across a change does not act twice. */
  private modeSince = 0;

  /** Controller buttons for the menus, sent as the same keys the keyboard uses. */
  private padMenu(now: number): void {
    const a = this.controls.menu();
    if (!a.confirm && !a.back && !a.pause && !a.left && !a.right && !a.up && !a.down) return;
    // A fire button still held from the finish line should not restart the race straight away.
    if (now - this.modeSince < 700) return;
    const key = (code: string, shiftKey = false) => window.dispatchEvent(new KeyboardEvent('keydown', { code, shiftKey }));
    if (this.mode === 'attract') {
      if (a.confirm || a.pause) key('Enter');
      else if (a.left) key('BracketLeft');
      else if (a.right) key('BracketRight');
      else if (a.down) key('KeyC');
      else if (a.up) key('KeyC', true);
    } else if (this.mode === 'race' || this.mode === 'countdown') {
      if (a.pause) key('Escape');
    } else if (this.mode === 'paused') {
      if (a.pause || a.confirm) key('Escape');
    } else if (this.mode === 'finished') {
      if (a.confirm) key('KeyR');
      else if (a.back || a.pause) key('Escape');
    }
  }

  private readonly resize = () => {
    const w = this.canvas.clientWidth || window.innerWidth;
    const h = this.canvas.clientHeight || window.innerHeight;
    this.renderer.setSize(w, h, false);
    this.post.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.sparks.resize(h);
  };

  private readonly onKey = (e: KeyboardEvent) => {
    if (e.target instanceof HTMLInputElement) return;
    if (e.code === 'KeyR' && (this.mode === 'race' || this.mode === 'finished' || this.mode === 'countdown')) {
      this.startRace();
    } else if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.mode === 'race' || this.mode === 'countdown') this.pause();
      else if (this.mode === 'paused') this.resume();
    }
  };

  /** Stop the clock mid-race. Does nothing outside a race or countdown. */
  pause(): void {
    if (this.mode !== 'race' && this.mode !== 'countdown') return;
    this.pausedFrom = this.mode;
    this.setMode('paused');
  }

  resume(): void {
    if (this.mode !== 'paused') return;
    this.last = performance.now();
    this.setMode(this.pausedFrom);
  }

  /** The paint and body your car has now, so changing one keeps the other. */
  private livery: Livery;
  private shape: BodyId;

  /** Repaint your car. Paint only, so it changes nothing about how the car drives. */
  setLivery(livery: Livery): void {
    this.rebuildPlayer(livery, this.shape);
  }

  /** Swap your car's body. Looks only, like the paint. */
  setBody(shape: BodyId): void {
    this.rebuildPlayer(this.livery, shape);
  }

  private rebuildPlayer(livery: Livery, shape: BodyId): void {
    this.livery = livery;
    this.shape = shape;
    const visible = this.player.root.visible;
    this.scene.remove(this.player.root);
    disposeMaterials(this.player.root);
    for (const t of this.playerTrails) {
      this.scene.remove(t.mesh);
      disposeTrail(t);
    }
    this.player = buildCar('player', COLORS.signal, livery, shape);
    this.player.root.visible = visible;
    this.scene.add(this.player.root);
    this.playerTrails = trailsFor(this.player, livery);
    for (const t of this.playerTrails) {
      t.mesh.visible = visible;
      this.scene.add(t.mesh);
    }
  }

  /** Swap in a circuit. Ghosts belong to the old track, so they are dropped. */
  setCircuit(track: Track, label: string, circuitId: string): Track {
    if (this.world) {
      this.scene.remove(this.world.group);
      this.world.dispose();
    }
    this.setGhosts([]);
    this.track = track;
    this.world = buildTrack(track, label, FOG, FOG_DENSITY);
    // Scenery only. It goes in the world group so it is freed with the circuit.
    const landmark = buildLandmark(circuitId, track);
    if (landmark) this.world.group.add(landmark);
    this.scene.add(this.world.group);
    // Milan gets its moon behind the Madonnina, on the line from the Galleria's
    // east arch through the spire; every other circuit keeps the planet.
    if (circuitId === 'duomo') {
      const { arm } = galleriaSite(track);
      const exit = arm[arm.length - 1];
      const from = new THREE.Vector3(track.x[exit], track.y[exit], track.z[exit]);
      const { spire } = duomoSite(track);
      const dir = new THREE.Vector3(spire.x - from.x, 0, spire.z - from.z).normalize();
      this.sky.setMoon(from.addScaledVector(dir, 3000).setY(260));
      this.galleria = new Set(arm);
    } else {
      this.sky.setMoon(null);
      this.galleria = null;
    }
    // Malmö gets northern lights behind the Turning Torso, seen ahead and to
    // the left all the way down the bridge.
    if (circuitId === 'malmo') {
      const t = torsoSite(track);
      const dir = new THREE.Vector3(t.x, 0, t.z).normalize();
      this.sky.setAurora(dir.multiplyScalar(AURORA_DISTANCE));
    } else {
      this.sky.setAurora(null);
    }
    this.state = initialState(track);
    this.prev = cloneState(this.state);
    return track;
  }

  /** Replace the set of ghosts (used for both attract mode and racing). */
  setGhosts(list: GhostData[]): void {
    for (const g of this.ghosts) {
      this.scene.remove(g.car.root, g.tag, g.trail.mesh);
      disposeGhost(g);
    }
    this.ghosts = [];
    const track = this.track;
    if (!track) return;
    const colors = ghostColors(list);
    list.forEach((data, i) => {
      const color = colors[i];
      const car = buildCar('ghost', color, isCarId(data.car) ? liveryById(data.car) : null, isBodyId(data.body) ? data.body : DEFAULT_BODY);
      const tag = nameTag(data.self ? `YOU · ${data.name}` : `#${data.rank} ${data.name}`, fmt(data.ticks), cssHex(color));
      const trail = new Trail(26, 0.09, color, 0.5);
      this.scene.add(car.root, tag, trail.mesh);
      const progress = progressCurve(track, data.inputs);
      const state = initialState(track);
      this.ghosts.push({ data, color, car, tag, trail, state, prev: cloneState(state), progress });
    });
  }

  /** Pick which ghost the title-screen camera follows. Unknown ids fall back to the fastest. */
  setFollow(id: string | null): void {
    this.follow = id;
  }

  private followed(): GhostRunner | undefined {
    return this.ghosts.find((g) => g.data.id === this.follow) ?? this.ghosts[0];
  }

  startAttract(): void {
    if (!this.track) return;
    this.attractTick = 0;
    this.sound.tunnel(false);
    this.resetGhosts();
    this.player.root.visible = false;
    for (const t of this.playerTrails) t.mesh.visible = false;
    this.setMode('attract');
  }

  startRace(): void {
    if (!this.track) return;
    this.sound.unlock();
    this.state = initialState(this.track);
    this.prev = cloneState(this.state);
    this.inputs = [];
    this.acc = 0;
    this.countdownLeft = 3.2;
    this.lastCount = 4;
    this.lastLap = 0;
    this.lastBoost = 0;
    this.lastPad = 999;
    this.lastSector = 0;
    this.lastSectorTick = 0;
    this.split = null;
    this.splitAt = -Infinity;
    this.inGalleria = false;
    this.sound.tunnel(false);
    this.resetGhosts();
    this.player.root.visible = true;
    for (const t of this.playerTrails) {
      t.mesh.visible = true;
      t.reset();
    }
    // Snap the camera behind the grid.
    const s = this.state;
    const fx = Math.sin(s.heading);
    const fz = Math.cos(s.heading);
    this.camPos.set(s.x - fx * 9, 4, s.z - fz * 9);
    this.camLook.set(s.x + fx * 6, 1, s.z + fz * 6);
    this.last = performance.now();
    this.setMode('countdown');
  }

  private resetGhosts(): void {
    if (!this.track) return;
    for (const g of this.ghosts) {
      g.state = initialState(this.track);
      g.prev = cloneState(g.state);
      g.trail.reset();
    }
  }

  private readonly loop = (now: number) => {
    this.raf = requestAnimationFrame(this.loop);
    const frameDt = Math.min((now - this.last) / 1000, 0.1);
    this.last = now;
    this.time += frameDt;
    this.frame++;
    this.padMenu(now);
    if (this.track && this.state && this.prev) this.tick(frameDt);
    this.sky.update(this.time);
    this.world?.update(this.time);
    this.sparks.update(frameDt);
    this.post.lens.uniforms.uTime.value = this.time;
    this.post.composer.render(frameDt);
  };

  private tick(frameDt: number): void {
    const track = this.track as Track;
    if (this.mode === 'paused' || this.mode === 'loading') {
      this.emitHud(frameDt, 0);
      return;
    }

    if (this.mode === 'countdown') {
      this.countdownLeft -= frameDt;
      const n = Math.ceil(this.countdownLeft);
      if (n !== this.lastCount && n >= 0) {
        this.lastCount = n;
        if (n > 0 && n <= 3) this.sound.blip(440, 0.18);
        if (n === 0) this.sound.blip(880, 0.4);
      }
      if (this.countdownLeft <= 0) {
        this.acc = 0;
        this.setMode('race');
      }
    }

    let alpha = 1;
    if (this.mode === 'race' || this.mode === 'finished' || this.mode === 'attract') {
      this.acc += frameDt;
      let steps = 0;
      while (this.acc >= DT && steps < 8) {
        this.acc -= DT;
        steps++;
        this.fixedStep(track);
      }
      alpha = this.acc / DT;
    }

    this.render(track, alpha, frameDt);
    this.emitHud(frameDt, alpha);
  }

  private fixedStep(track: Track): void {
    const s = this.state as CarState;
    if (this.mode === 'race' || this.mode === 'finished') {
      this.prev = cloneState(s);
      if (this.mode === 'race') {
        // Demo mode (?demo) lets the autopilot drive, slightly faster than the Pacer.
        const input = this.autopilot ? pacerInput(track, s, 1.12) : this.controls.read();
        this.inputs.push(input);
        step(track, s, input);
        this.events(s);
        if (s.finished) {
          const inputs = Uint8Array.from(this.inputs.slice(0, s.finishTick));
          this.sound.chord([523, 659, 784, 1047]);
          this.sound.tunnel(false);
          this.setMode('finished');
          this.cb.onFinish({ ticks: s.finishTick, lapTicks: s.lapTicks.slice(), inputs, encoded: encodeInputs(inputs) });
        } else if (this.inputs.length >= MAX_TICKS) {
          this.startRace();
          return;
        }
      } else {
        step(track, s, 0);
      }
    }
    if (this.mode === 'attract') {
      this.attractTick++;
      const longest = Math.max(1, ...this.ghosts.map((g) => g.data.inputs.length));
      if (this.attractTick > longest + TICK_RATE * 4) this.startAttract();
    }
    for (const g of this.ghosts) {
      g.prev = cloneState(g.state);
      const t = g.state.tick;
      step(track, g.state, t < g.data.inputs.length ? g.data.inputs[t] : 0);
    }
  }

  /** Sounds and particles for discrete things that happened this tick. */
  private events(s: CarState): void {
    if (s.lap > this.lastLap && s.lap >= 1 && !s.finished) {
      this.sound.chord([660, 880]);
    }
    if (s.lap > this.lastLap) this.lastLap = s.lap;
    if (s.boostTicks > this.lastBoost + 8) this.sound.whoosh();
    this.lastBoost = s.boostTicks;
    if (s.padTicks === 1 && this.lastPad > 1) this.shake = Math.max(this.shake, 0.25);
    this.lastPad = s.padTicks;
    if (s.wallTicks === 0) this.shake = Math.max(this.shake, 0.18);
    this.sectors(s);
    // The Galleria: a sting and a light shake as you go in, an echo while you are inside.
    if (this.galleria) {
      const inside = this.galleria.has(s.idx) && s.progress > 0;
      if (inside && !this.inGalleria) {
        this.sound.sting();
        if (!this.calm) this.shake = Math.max(this.shake, 0.32);
      }
      if (inside !== this.inGalleria) this.sound.tunnel(inside);
      this.inGalleria = inside;
    }
  }

  /** Split time at each sector line, against the fastest ghost at the same point. */
  private sectors(s: CarState): void {
    const track = this.track as Track;
    const len = track.length / SECTORS;
    const crossed = Math.floor(Math.max(0, s.progress) / len);
    if (crossed <= this.lastSector) return;
    this.lastSector = crossed;
    const ref = this.ghosts[0];
    let delta: number | null = null;
    if (ref) {
      const tg = tickAtProgress(ref.progress, crossed * len);
      if (tg >= 0) delta = (s.tick - tg) / TICK_RATE;
    }
    this.split = {
      n: crossed,
      sector: ((crossed - 1) % SECTORS) + 1,
      lap: Math.floor((crossed - 1) / SECTORS) + 1,
      time: (s.tick - this.lastSectorTick) / TICK_RATE,
      delta,
    };
    this.lastSectorTick = s.tick;
    this.splitAt = this.time;
  }

  /** The current frame as a PNG data URL, for the finish card. */
  snapshot(): string {
    this.post.composer.render(0);
    return this.canvas.toDataURL('image/png');
  }

  private render(track: Track, alpha: number, dt: number): void {
    const banks = (this.world as World).banks;
    const s = this.state as CarState;
    const p = this.prev as CarState;
    const racing = this.mode === 'race' || this.mode === 'finished' || this.mode === 'countdown';

    if (racing) {
      place(this.player, track, banks, p, s, alpha, this.time);
      const throttle = this.mode === 'race' && this.inputs.length > 0 ? this.inputs[this.inputs.length - 1] & 1 : 0;
      const boost = s.boostTicks > 0 ? 1 : 0;
      this.player.update(this.time, throttle, boost, s.drifting ? 1 : 0);
      this.updateTrails(this.player, this.playerTrails, 0.55 + Math.min(1, Math.abs(s.speed) / 60) * 0.6 + boost * 0.8);
      this.emitSparks(s);
    }

    // With many ghosts the grid is a pile of cars. Each ghost fades by how many
    // others sit within a few meters of it, and only the few nearest the camera
    // (plus the one being followed) keep a name tag.
    const pos = this.ghosts.map((g) => g.car.root.position);
    const followed = this.mode === 'attract' ? this.followed() : undefined;
    const tagged = new Set(
      this.ghosts
        .map((g, i) => ({ g, d: pos[i].distanceTo(this.camera.position) }))
        .sort((a, b) => a.d - b.d)
        .slice(0, MAX_TAGS)
        .map((x) => x.g),
    );
    if (followed) tagged.add(followed);
    for (const [i, g] of this.ghosts.entries()) {
      place(g.car, track, banks, g.prev, g.state, alpha, this.time);
      const gi = g.state.tick - 1;
      const thr = gi >= 0 && gi < g.data.inputs.length ? g.data.inputs[gi] & 1 : 0;
      g.car.update(this.time, thr, g.state.boostTicks > 0 ? 1 : 0, g.state.drifting ? 1 : 0);
      g.tag.position.copy(g.car.root.position).add(new THREE.Vector3(0, 3.2, 0));
      // Fade ghosts that sit right on top of the player so they don't block the view.
      let op = 1;
      if (racing) {
        const d = g.car.root.position.distanceTo(this.player.root.position);
        op = THREE.MathUtils.clamp((d - 2) / 10, 0.25, 1);
      }
      let crowd = 0;
      for (const [j, other] of pos.entries()) if (j !== i && other.distanceTo(pos[i]) < CROWD_RADIUS) crowd++;
      if (g !== followed) op = Math.min(op, 1 / (1 + crowd * 0.7));
      // Never let a ghost fill the lens.
      const dc = g.car.root.position.distanceTo(this.camera.position);
      op = Math.min(op, THREE.MathUtils.clamp((dc - 3) / 9, 0, 1));
      g.car.root.visible = op > 0.02;
      g.car.setOpacity(Math.max(op, g.car.root.visible ? 0.12 : 0));
      const tagOp = racing ? THREE.MathUtils.clamp((dc - 8) / 20, 0, 1) : 1;
      g.tag.material.opacity = tagged.has(g) ? tagOp * (g === followed ? 1 : Math.max(0.35, op)) : 0;
      g.tag.visible = g.tag.material.opacity > 0.02;
      this.updateTrails(g.car, [g.trail], op);
    }

    this.updateCamera(track, s, dt, racing);
    const speed = racing ? Math.abs(s.speed) / 92 : 0.2;
    this.post.lens.uniforms.uSpeed.value = speed;
    const boostTarget = racing && s.boostTicks > 0 ? 1 : 0;
    const lb = this.post.lens.uniforms.uBoost;
    lb.value += (boostTarget - lb.value) * Math.min(1, dt * 6);
    if (this.mode === 'race' || this.mode === 'countdown') {
      const input = this.mode === 'race' ? this.inputs[this.inputs.length - 1] ?? 0 : 0;
      this.sound.drive(Math.abs(s.speed) / 92, input & 1, s.boostTicks > 0 ? 1 : 0, s.wallTicks < 2, true);
    } else {
      this.sound.drive(0, 0, 0, false, false);
    }
  }

  private updateTrails(car: Car, trails: Trail[], intensity: number): void {
    car.root.updateMatrixWorld();
    car.thrusters.forEach((local, i) => {
      const t = trails[i % trails.length];
      if (trails.length === 1 && i > 0) return;
      const w = local.clone();
      if (trails.length === 1) w.x = 0;
      t.push(car.body.localToWorld(w), intensity);
    });
  }

  private emitSparks(s: CarState): void {
    const root = this.player.root;
    const back = new THREE.Vector3(0, 0.3, -2.4).applyMatrix4(root.matrixWorld);
    const vel = new THREE.Vector3(Math.sin(s.heading), 0, Math.cos(s.heading)).multiplyScalar(s.speed * 0.6);
    if (s.drifting) {
      const tier = DRIFT_TIERS.filter((t) => s.driftTicks >= t).length;
      const color = new THREE.Color(tier === 0 ? 0xffffff : tier === 1 ? 0x6fd3ff : tier === 2 ? 0xff6a2b : 0xd18cff);
      for (const side of [-1.1, 1.1]) {
        const pos = new THREE.Vector3(side, 0.1, -1.8).applyMatrix4(root.matrixWorld);
        for (let k = 0; k < 2; k++) this.sparks.emit(pos, vel, color, 0.35 + tier * 0.12, 0.35, 1.2);
      }
    }
    if (s.wallTicks === 0) {
      const side = s.lateral > 0 ? 1.4 : -1.4;
      const pos = new THREE.Vector3(side, 0.4, 0.6).applyMatrix4(root.matrixWorld);
      for (let k = 0; k < 6; k++) this.sparks.emit(pos, vel, new THREE.Color(0xfff0b0), 0.3, 0.5, 2.2);
    }
    if (s.boostTicks > 0 && this.frame % 2 === 0) {
      this.sparks.emit(back, vel.clone().multiplyScalar(0.2), new THREE.Color(COLORS.boost), 0.6, 0.25, 0.6);
    }
  }

  private updateCamera(track: Track, s: CarState, dt: number, racing: boolean): void {
    const cam = this.camera;
    const k = 1 - Math.exp(-dt * (racing ? 7.5 : 1.6));
    if (racing) {
      const root = this.player.root;
      const h = root.rotation.y - (this.state?.slip ?? 0) * 0.6;
      const fx = Math.sin(h);
      const fz = Math.cos(h);
      const speed = Math.abs(s.speed);
      const dist = 7.6 + speed * 0.03;
      let target = new THREE.Vector3(root.position.x - fx * dist, root.position.y + 2.9 + speed * 0.006, root.position.z - fz * dist);
      let look = new THREE.Vector3(root.position.x + fx * 7, root.position.y + 1.1, root.position.z + fz * 7);
      if (this.mode === 'finished') {
        const a = this.time * 0.35;
        target = new THREE.Vector3(root.position.x + Math.sin(a) * 13, root.position.y + 4.5, root.position.z + Math.cos(a) * 13);
        look = root.position.clone().add(new THREE.Vector3(0, 1, 0));
      }
      this.camPos.lerp(target, this.mode === 'finished' ? k * 0.25 : k);
      this.camLook.lerp(look, Math.min(1, k * 1.6));
      const fov = 64 + speed * 0.11 + (s.boostTicks > 0 ? 9 : 0);
      cam.fov += (fov - cam.fov) * Math.min(1, dt * 4);
    } else {
      // Attract: a drone shot behind the followed ghost that slowly swings from side to side.
      const g = this.followed();
      const center = g ? g.car.root.position.clone() : new THREE.Vector3(track.x[0], track.y[0], track.z[0]);
      const h = g ? g.car.root.rotation.y : 0;
      const fwd = new THREE.Vector3(Math.sin(h), 0, Math.cos(h));
      const side = new THREE.Vector3(fwd.z, 0, -fwd.x);
      const swing = Math.sin(this.time * 0.18);
      const target = center
        .clone()
        .addScaledVector(fwd, -11 + Math.cos(this.time * 0.11) * 3)
        .addScaledVector(side, swing * 9)
        .add(new THREE.Vector3(0, 4.2 + Math.sin(this.time * 0.23) * 1.2, 0));
      this.camPos.lerp(target, Math.min(1, dt * 2.2));
      // Look a little ahead and to the right so the car sits clear of the left-hand menu.
      const look = center.clone().addScaledVector(fwd, 6).addScaledVector(side, 3.5).add(new THREE.Vector3(0, 1.4, 0));
      this.camLook.lerp(look, Math.min(1, dt * 4));
      cam.fov += (56 - cam.fov) * Math.min(1, dt * 2);
    }
    cam.updateProjectionMatrix();
    cam.position.copy(this.camPos);
    if (this.shake > 0) {
      cam.position.add(new THREE.Vector3((Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake, (Math.random() - 0.5) * this.shake));
      this.shake = Math.max(0, this.shake - dt * 1.4);
    }
    cam.lookAt(this.camLook);
  }

  private emitHud(dt: number, _alpha: number): void {
    this.hudClock += dt;
    if (this.hudClock < 1 / 20) return;
    this.hudClock = 0;
    const track = this.track;
    const s = this.state;
    if (!track || !s) return;
    const racing = this.mode !== 'attract' && this.mode !== 'loading';
    let delta: number | null = null;
    let deltaVs: string | null = null;
    const ref = this.ghosts[0];
    if (racing && ref && s.tick > 30 && s.progress > 0) {
      const tg = tickAtProgress(ref.progress, s.progress);
      if (tg >= 0) {
        delta = (s.tick - tg) / TICK_RATE;
        deltaVs = ref.data.self ? 'YOUR BEST' : ref.data.name;
      }
    }
    const ahead = this.ghosts.filter((g) => g.state.progress > s.progress).length;
    const tier = s.drifting ? DRIFT_TIERS.filter((t) => s.driftTicks >= t).length : 0;
    const attractGhost = this.followed();
    this.cb.onHud({
      mode: this.mode,
      tick: s.tick,
      lap: Math.max(1, Math.min(LAPS, s.lap + 1)),
      laps: LAPS,
      lapTicks: s.lapTicks.slice(),
      speedKmh: Math.round(Math.abs(s.speed) * 3.6),
      boost: Math.min(1, s.boostTicks / 84),
      driftTier: tier,
      delta,
      deltaVs,
      position: ahead + 1,
      racers: this.ghosts.length + 1,
      countdown: Math.max(0, Math.ceil(this.countdownLeft)),
      wall: s.wallTicks < 3,
      player: racing ? [s.x, s.z] : null,
      ghosts: this.ghosts.map((g) => ({ x: g.state.x, z: g.state.z, self: !!g.data.self, name: g.data.name, color: cssHex(g.color) })),
      attractName: this.mode === 'attract' && attractGhost ? `${attractGhost.data.rank > 0 ? `#${attractGhost.data.rank} ` : ''}${attractGhost.data.name} · ${fmt(attractGhost.data.ticks)}` : null,
      followId: this.mode === 'attract' && attractGhost ? attractGhost.data.id : null,
      pad: (() => {
        const p = firstPad();
        return p ? { ...describePad(p), bits: this.controls.padBits(p) } : null;
      })(),
      split: racing && this.time - this.splitAt < SPLIT_SHOW ? this.split : null,
    });
  }
}

function fmt(ticks: number): string {
  const ms = Math.round((ticks * 1000) / TICK_RATE);
  return `${Math.floor(ms / 60000)}:${String(Math.floor((ms % 60000) / 1000)).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

/** Position a car between two sim states and lay it on the banked road. */
function place(car: Car, track: Track, banks: Float32Array, p: CarState, s: CarState, alpha: number, time: number): void {
  const x = p.x + (s.x - p.x) * alpha;
  const z = p.z + (s.z - p.z) * alpha;
  const heading = lerpAngle(p.heading, s.heading, alpha);
  const slip = p.slip + (s.slip - p.slip) * alpha;
  const surf = surfaceAt(track, s.idx, s.along, s.lateral, banks);
  const j = (s.idx + 1) % track.n;
  const segLen = Math.hypot(track.x[j] - track.x[s.idx], track.z[j] - track.z[s.idx]) || 1;
  const slope = (track.y[j] - track.y[s.idx]) / segLen;
  car.root.position.set(x, surf.y + 0.55, z);
  car.root.rotation.set(0, heading + slip, 0);
  const steerLean = (s.heading - p.heading) * 9;
  car.body.rotation.set(-Math.atan(slope) * Math.cos(slip), 0, -(surf.bank + THREE.MathUtils.clamp(steerLean, -0.25, 0.25)) + Math.sin(time * 2.3) * 0.01);
}

/** Replay a ghost once to learn how far along it was at every tick. */
function progressCurve(track: Track, inputs: Uint8Array): Float32Array {
  const s = initialState(track);
  const out = new Float32Array(inputs.length + 1);
  let best = s.progress;
  out[0] = best;
  for (let t = 0; t < inputs.length && !s.finished; t++) {
    step(track, s, inputs[t]);
    if (s.progress > best) best = s.progress;
    out[t + 1] = best;
  }
  for (let t = 1; t < out.length; t++) if (out[t] < out[t - 1]) out[t] = out[t - 1];
  return out;
}

function tickAtProgress(curve: Float32Array, progress: number): number {
  if (curve.length === 0 || curve[curve.length - 1] < progress) return -1;
  let lo = 0;
  let hi = curve.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (curve[mid] < progress) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/**
 * Free a ghost's GPU resources when the selection changes. Geometry from the
 * shared car cache is left alone; materials, the name tag texture and the
 * trail buffer belong to this ghost only.
 */
function disposeGhost(g: GhostRunner): void {
  disposeMaterials(g.car.root);
  g.tag.material.map?.dispose();
  g.tag.material.dispose();
  disposeTrail(g.trail);
}

function disposeMaterials(root: THREE.Object3D): void {
  root.traverse((o) => {
    const m = (o as THREE.Mesh).material;
    if (Array.isArray(m)) m.forEach((x) => x.dispose());
    else m?.dispose();
  });
}

function disposeTrail(t: Trail): void {
  t.mesh.geometry.dispose();
  (t.mesh.material as THREE.Material).dispose();
}

/** One trail per thruster, in that side's light color. */
function trailsFor(car: Car, livery: Livery): Trail[] {
  return car.thrusters.map((_, i) => new Trail(30, 0.11, livery.lights[i % 2], 0.7));
}
