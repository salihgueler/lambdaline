/**
 * All sound is synthesized with Web Audio: a two-oscillator engine whose pitch
 * follows speed, a filtered-noise wall scrape, a boost whoosh and UI blips.
 */
export class Sound {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private engine: { a: OscillatorNode; b: OscillatorNode; filter: BiquadFilterNode; gain: GainNode } | null = null;
  private scrape: { gain: GainNode; filter: BiquadFilterNode } | null = null;
  private echo: GainNode | null = null;
  private muted = false;

  constructor(muted: boolean) {
    this.muted = muted;
  }

  /** Must be called from a user gesture. */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    const master = ctx.createGain();
    master.gain.value = this.muted ? 0 : 0.55;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp).connect(ctx.destination);
    this.master = master;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600;
    filter.Q.value = 6;
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const a = ctx.createOscillator();
    a.type = 'sawtooth';
    const b = ctx.createOscillator();
    b.type = 'square';
    b.detune.value = -1200 + 7;
    a.connect(filter);
    b.connect(filter);
    filter.connect(gain).connect(master);
    a.start();
    b.start();
    this.engine = { a, b, filter, gain };

    // Echo under the Galleria's vault: a short feedback delay on the engine, off until you are inside.
    const delay = ctx.createDelay(0.5);
    delay.delayTime.value = 0.11;
    const feedback = ctx.createGain();
    feedback.gain.value = 0.42;
    const wet = ctx.createGain();
    wet.gain.value = 0;
    gain.connect(delay);
    delay.connect(feedback).connect(delay);
    delay.connect(wet).connect(master);
    this.echo = wet;

    const noise = ctx.createBufferSource();
    noise.buffer = this.noiseBuffer(2);
    noise.loop = true;
    const nf = ctx.createBiquadFilter();
    nf.type = 'bandpass';
    nf.frequency.value = 2400;
    nf.Q.value = 0.8;
    const ng = ctx.createGain();
    ng.gain.value = 0;
    noise.connect(nf).connect(ng).connect(master);
    noise.start();
    this.scrape = { gain: ng, filter: nf };
  }

  private noiseBuffer(seconds: number): AudioBuffer {
    const ctx = this.ctx as AudioContext;
    const buf = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return buf;
  }

  setMuted(m: boolean): void {
    this.muted = m;
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.55, this.ctx.currentTime, 0.05);
  }

  /** speed 0..1, throttle 0..1, boost 0..1, active false silences the engine. */
  drive(speed: number, throttle: number, boost: number, wall: boolean, active: boolean): void {
    const ctx = this.ctx;
    if (!ctx || !this.engine || !this.scrape) return;
    const t = ctx.currentTime;
    const base = 55 + speed * 150 + boost * 40;
    this.engine.a.frequency.setTargetAtTime(base, t, 0.06);
    this.engine.b.frequency.setTargetAtTime(base * 1.003, t, 0.06);
    this.engine.filter.frequency.setTargetAtTime(400 + speed * 2600 + throttle * 600 + boost * 1500, t, 0.08);
    this.engine.gain.gain.setTargetAtTime(active ? 0.05 + throttle * 0.06 + speed * 0.04 : 0, t, 0.1);
    this.scrape.gain.gain.setTargetAtTime(wall && active ? 0.18 * Math.min(1, speed * 1.5) : 0, t, 0.03);
  }

  blip(freq: number, duration = 0.12, type: OscillatorType = 'square', gain = 0.12): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.value = freq;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + duration);
    o.connect(g).connect(this.master);
    o.start();
    o.stop(ctx.currentTime + duration + 0.02);
  }

  chord(freqs: number[], spacing = 0.07): void {
    freqs.forEach((f, i) => setTimeout(() => this.blip(f, 0.35, 'triangle', 0.1), i * spacing * 1000));
  }

  /** Turn the vault echo on or off. */
  tunnel(on: boolean): void {
    if (this.echo && this.ctx) this.echo.gain.setTargetAtTime(on ? 0.7 : 0, this.ctx.currentTime, on ? 0.08 : 0.25);
  }

  /** Entering the Galleria: a rising fifth over a soft low swell. */
  sting(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const t = ctx.currentTime;
    const swell = ctx.createOscillator();
    swell.type = 'sine';
    swell.frequency.setValueAtTime(70, t);
    swell.frequency.exponentialRampToValueAtTime(110, t + 0.6);
    const sg = ctx.createGain();
    sg.gain.setValueAtTime(0.0001, t);
    sg.gain.exponentialRampToValueAtTime(0.25, t + 0.12);
    sg.gain.exponentialRampToValueAtTime(0.0001, t + 0.9);
    swell.connect(sg).connect(this.master);
    swell.start(t);
    swell.stop(t + 1);
    this.chord([587, 880, 1175], 0.06);
  }

  whoosh(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master) return;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(1);
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 2;
    f.frequency.setValueAtTime(300, ctx.currentTime);
    f.frequency.exponentialRampToValueAtTime(4200, ctx.currentTime + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, ctx.currentTime);
    g.gain.exponentialRampToValueAtTime(0.35, ctx.currentTime + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.8);
    src.connect(f).connect(g).connect(this.master);
    src.start();
    src.stop(ctx.currentTime + 0.9);
  }
}
