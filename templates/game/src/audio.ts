/**
 * Procedural sound (no audio files): a soft dusk pad, a continuous charge drone that swells as you fist, a noise
 * burst + low thump when you open the hand to fire, and a short knock when something breaks. Everything goes
 * through one master gain and a gentle compressor, so loud moments can't clip.
 *
 * The AudioContext is only created / resumed in `start()`, which main.ts calls from the "start game" click —
 * browsers block audio until a user gesture. `scene.ts` drives charge/launch/crack through `activeSound()` so the
 * game's release-to-fire path (which never touches main.ts) still makes sound.
 *
 * Level target: p90 about -29 dBFS while playing (measure with `npm run loud`).
 */
const PENTA = [0, 2, 4, 7, 9];

let _active: Sound | null = null;
/** The live Sound instance, or null before one is constructed. scene.ts uses this to trigger game sounds. */
export function activeSound(): Sound | null { return _active; }

export class Sound {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private verb!: ConvolverNode;
  private pad: GainNode | null = null;
  /** Continuous charge drone: gain and timbre follow the charge level. */
  private chargeGain!: GainNode;
  private chargeFilter!: BiquadFilterNode;
  private chargeOsc: OscillatorNode | null = null;
  muted = false;

  constructor() { _active = this; }

  /** Call from a click or key press (browsers block audio until then). Safe to call again. */
  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext(); } catch { return; }
    const ctx = this.ctx;
    this.master = new GainNode(ctx, { gain: this.muted ? 0 : 0.6 });
    this.master.connect(new DynamicsCompressorNode(ctx, { threshold: -16, ratio: 4 })).connect(ctx.destination);
    this.verb = new ConvolverNode(ctx, { buffer: this.impulse(2.6) });
    this.verb.connect(new GainNode(ctx, { gain: 0.35 })).connect(this.master);
    this.startPad();
    this.startChargeDrone();
  }

  private impulse(secs: number) {
    const ctx = this.ctx!, n = Math.floor(ctx.sampleRate * secs), b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3); }
    return b;
  }

  private startPad() {
    const ctx = this.ctx!;
    this.pad = new GainNode(ctx, { gain: 0 });
    const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 700, Q: 0.4 });
    this.pad.connect(lp).connect(this.master);
    lp.connect(this.verb);
    // a soft open fifth, slightly detuned so it breathes
    for (const [f, d] of [[110, -4], [110, 5], [165, 0], [220, 3]]) {
      const o = new OscillatorNode(ctx, { type: 'triangle', frequency: f, detune: d });
      o.connect(new GainNode(ctx, { gain: 0.05 })).connect(this.pad);
      o.start();
    }
    this.pad.gain.setTargetAtTime(0.5, ctx.currentTime, 2.5);
  }

  /** A low rumble that rises in volume, brightness and pitch while the fist is held. */
  private startChargeDrone() {
    const ctx = this.ctx!;
    this.chargeGain = new GainNode(ctx, { gain: 0 });
    this.chargeFilter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 300, Q: 6 });
    this.chargeGain.connect(this.chargeFilter).connect(this.master);
    this.chargeOsc = new OscillatorNode(ctx, { type: 'sawtooth', frequency: 55 });
    const sub = new OscillatorNode(ctx, { type: 'sine', frequency: 55 });
    this.chargeOsc.connect(new GainNode(ctx, { gain: 0.5 })).connect(this.chargeGain);
    sub.connect(new GainNode(ctx, { gain: 0.8 })).connect(this.chargeGain);
    this.chargeOsc.start(); sub.start();
  }

  /** level 0..1: how charged the fist is. Called every frame by the scene. */
  charge(level: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, l = Math.max(0, Math.min(1, level));
    this.chargeGain.gain.setTargetAtTime(l * 0.32, t, 0.05);
    this.chargeFilter.frequency.setTargetAtTime(250 + l * 1400, t, 0.08);
    this.chargeFilter.Q.setTargetAtTime(4 + l * 8, t, 0.1);
    if (this.chargeOsc) this.chargeOsc.frequency.setTargetAtTime(55 + l * 55, t, 0.1);
  }

  /** A fired shot: noise burst + low thump. `power` 0 (light) .. 1 (heavy) makes it louder and deeper. */
  launch(power: number) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime, p = Math.max(0, Math.min(1, power));
    // noise burst
    const n = Math.floor(ctx.sampleRate * 0.4), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 2);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const bp = new BiquadFilterNode(ctx, { type: 'bandpass', frequency: 900 - p * 500, Q: 0.8 });
    const g = new GainNode(ctx, { gain: 0 });
    src.connect(bp).connect(g); g.connect(this.master); g.connect(this.verb);
    g.gain.linearRampToValueAtTime(0.5 + p * 0.5, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.35);
    src.start(t); src.stop(t + 0.4);
    // low thump, deeper for a heavy hit
    const o = new OscillatorNode(ctx, { type: 'sine', frequency: 160 - p * 90 });
    const og = new GainNode(ctx, { gain: 0 });
    o.connect(og); og.connect(this.master);
    og.gain.linearRampToValueAtTime(0.6 + p * 0.4, t + 0.01);
    og.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
    o.frequency.exponentialRampToValueAtTime(50, t + 0.35);
    o.start(t); o.stop(t + 0.4);
  }

  /** A short, sharp knock when a target breaks. */
  crack() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const n = Math.floor(ctx.sampleRate * 0.09), buf = ctx.createBuffer(1, n, ctx.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, 3);
    const src = ctx.createBufferSource(); src.buffer = buf;
    const hp = new BiquadFilterNode(ctx, { type: 'highpass', frequency: 1200 });
    const g = new GainNode(ctx, { gain: 0 });
    src.connect(hp).connect(g); g.connect(this.master); g.connect(this.verb);
    g.gain.linearRampToValueAtTime(0.35, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    src.start(t); src.stop(t + 0.1);
  }

  /** A hit. `combo` 1, 2, 3… climbs the scale; gold rings an octave up with a second voice. Kept for the wiring. */
  chime(combo: number, gold: boolean) {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const step = Math.min(combo - 1, 9);
    const semis = PENTA[step % 5] + 12 * Math.floor(step / 5) + (gold ? 12 : 0);
    const freq = 440 * Math.pow(2, (semis + 3) / 12);
    for (const [mult, amp] of gold ? [[1, 1], [1.5, 0.5]] : [[1, 1]]) {
      const g = new GainNode(ctx, { gain: 0 });
      g.connect(this.master); g.connect(this.verb);
      for (const [m2, a2, type] of [[1, 1, 'sine'], [2, 0.18, 'triangle']] as const) {
        const o = new OscillatorNode(ctx, { type, frequency: freq * mult * m2 });
        o.connect(new GainNode(ctx, { gain: a2 })).connect(g);
        o.start(t); o.stop(t + 2.2);
      }
      g.gain.linearRampToValueAtTime(0.1 * amp, t + 0.008);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 2);
    }
  }

  /** The round is over: a low settling note. */
  end() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = new OscillatorNode(ctx, { type: 'sine', frequency: 220 });
    const g = new GainNode(ctx, { gain: 0 });
    o.connect(g); g.connect(this.master); g.connect(this.verb);
    g.gain.linearRampToValueAtTime(0.12, t + 0.05); g.gain.exponentialRampToValueAtTime(0.0001, t + 3);
    o.start(t); o.stop(t + 3.1);
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.ctx) this.master.gain.setTargetAtTime(m ? 0 : 0.6, this.ctx.currentTime, 0.05);
  }
}
