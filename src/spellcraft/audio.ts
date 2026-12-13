/**
 * spellcraft：纯 Web Audio 实时合成（无外部音频文件）。AudioContext 在点击进入游戏时创建。
 *   - drone(p)  法阵旋转：缓慢上升的持续音（随结印进度升高 / 变亮）。
 *   - bell()    结印成功：清亮钟声。
 *   - collapse()溃散：低频下坠音。
 *   - slam()    落地：噪声爆发 + 低频冲击。
 *   - steam()   蒸汽爆发：宽带噪声 + 卷积混响。
 */
const SFX_GAIN = 0.7; // 多音效叠加时保留峰值余量，master 的压缩器继续负责最终限幅。

export class Sound {
  ctx: AudioContext | null = null;
  private master!: GainNode;
  private sfxBus!: GainNode;
  private musicBus!: GainNode;
  private musicTimer: number | null = null;
  private nextMusicNote = 0;
  private musicStep = 0;
  private runMood: 'explore' | 'battle' | 'boss' = 'explore';
  private combatIntensity = 0;
  private musicEnabled = true;
  private sfxEnabled = true;
  private droneGain!: GainNode;
  private droneFilter!: BiquadFilterNode;
  private droneOsc: OscillatorNode | null = null;
  private droneSub: OscillatorNode | null = null;
  private reverb!: ConvolverNode;
  private shortReverb!: ConvolverNode;
  private noiseBuffer: AudioBuffer | null = null;
  private distortionCurve!: Float32Array;
  private lastSfx = new Map<string, number>();
  muted = false;

  start() {
    if (this.ctx) { void this.ctx.resume(); return; }
    try { this.ctx = new AudioContext(); } catch { return; }
    const ctx = this.ctx;
    this.master = new GainNode(ctx, { gain: this.muted ? 0 : 0.55 });
    this.master.connect(new DynamicsCompressorNode(ctx, { threshold: -16, ratio: 4 })).connect(ctx.destination);
    this.sfxBus = new GainNode(ctx, { gain: this.sfxEnabled ? SFX_GAIN : 0 }); this.sfxBus.connect(this.master);
    this.musicBus = new GainNode(ctx, { gain: this.musicEnabled ? 0.22 : 0 }); this.musicBus.connect(this.master);
    this.noiseBuffer = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const noise = this.noiseBuffer.getChannelData(0);
    for (let i = 0; i < noise.length; i++) noise[i] = Math.random() * 2 - 1;
    this.reverb = new ConvolverNode(ctx); this.reverb.buffer = this.impulse(2.4, 2.6);
    this.shortReverb = new ConvolverNode(ctx); this.shortReverb.buffer = this.impulse(0.55, 4.2); this.shortReverb.connect(this.sfxBus);
    this.distortionCurve = new Float32Array(256);
    for (let i = 0; i < this.distortionCurve.length; i++) { const x = i * 2 / (this.distortionCurve.length - 1) - 1; this.distortionCurve[i] = Math.tanh(x * 4.5); }
    this.startDrone();
    this.startMusic();
  }

  private impulse(seconds: number, decay: number): AudioBuffer {
    const ctx = this.ctx!; const n = Math.floor(ctx.sampleRate * seconds);
    const b = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / n, decay); }
    return b;
  }

  /** 同类短音最小间隔，避免手势抖动把多个高声压包络叠成爆音。 */
  private gate(key: string, intervalMs: number): boolean {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime * 1000, last = this.lastSfx.get(key) ?? -Infinity;
    if (now - last < intervalMs) return false;
    this.lastSfx.set(key, now);
    return true;
  }

  private envelope(g: GainNode, t: number, peak: number, duration: number, attack = 0.01) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + Math.min(attack, duration * 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
  }

  private voice(from: number, to: number, t: number, duration: number, type: OscillatorType, volume: number, attack = 0.01) {
    const ctx = this.ctx!;
    const o = new OscillatorNode(ctx, { type, frequency: from });
    const g = new GainNode(ctx, { gain: 0.0001 });
    o.frequency.setValueAtTime(from, t);
    if (from !== to) o.frequency.exponentialRampToValueAtTime(to, t + duration * 0.85);
    this.envelope(g, t, volume, duration, attack);
    o.start(t); o.stop(t + duration + 0.03);
    return { o, g };
  }

  /** 所有噪声都读取 start() 中生成的同一份两秒白噪声。 */
  private noiseVoice(t: number, duration: number, type: BiquadFilterType, from: number, to: number, volume: number, q = 0.7, attack = 0.005, sweepAt = 1) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource(); src.buffer = this.noiseBuffer;
    const filter = new BiquadFilterNode(ctx, { type, frequency: from, Q: q });
    const g = new GainNode(ctx, { gain: 0.0001 });
    src.connect(filter);
    filter.frequency.setValueAtTime(from, t);
    filter.frequency.exponentialRampToValueAtTime(to, t + duration * sweepAt);
    this.envelope(g, t, volume, duration, attack);
    const offset = Math.random() * Math.max(0, 1.95 - duration);
    src.start(t, offset); src.stop(t + duration + 0.03);
    return { filter, g };
  }

  private startDrone() {
    const ctx = this.ctx!;
    this.droneGain = new GainNode(ctx, { gain: 0 });
    this.droneFilter = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 400, Q: 4 });
    this.droneGain.connect(this.droneFilter).connect(this.sfxBus);
    this.droneOsc = new OscillatorNode(ctx, { type: 'sawtooth', frequency: 110 });
    this.droneSub = new OscillatorNode(ctx, { type: 'sine', frequency: 55 });
    this.droneOsc.connect(new GainNode(ctx, { gain: 0.5 })).connect(this.droneGain);
    this.droneSub.connect(new GainNode(ctx, { gain: 0.8 })).connect(this.droneGain);
    this.droneOsc.start(); this.droneSub.start();
  }

  /** 探索 / 战斗 / 首领自适应合成循环；前瞻调度避免用 requestAnimationFrame 卡节拍。 */
  private startMusic() {
    if (this.musicTimer !== null || !this.ctx) return;
    this.nextMusicNote = this.ctx.currentTime + 0.08;
    this.musicTimer = window.setInterval(() => this.scheduleMusic(), 100);
    this.scheduleMusic();
  }

  private scheduleMusic() {
    const ctx = this.ctx;
    if (!ctx) return;
    while (this.nextMusicNote < ctx.currentTime + 0.35) {
      const step = this.musicStep++, t = this.nextMusicNote;
      const beat = step % 8, bar = Math.floor(step / 8);
      if (this.runMood === 'explore') {
        const root = [146.83, 130.81, 164.81, 110][bar % 4];
        this.nextMusicNote += 0.44;
        if (beat === 0) {
          for (const ratio of [0.5, 1, 1.4983, 2]) {
            this.musicTone(root * ratio, t, 3.9, ratio === 1 ? 'triangle' : 'sine', ratio === 0.5 ? 0.024 : 0.017, 0.65);
          }
        }
        const pentatonic = [0, 3, 5, 7, 10, 12];
        const phrase = [0, -1, 2, -1, 1, -1, 4, -1];
        const degree = phrase[beat];
        if (degree >= 0) {
          const frequency = root * 2 * Math.pow(2, pentatonic[degree] / 12);
          this.musicTone(frequency, t, 1.15, 'sine', 0.038, 0.025);
          this.musicTone(frequency * 2, t, 0.72, 'sine', 0.012, 0.015);
        }
      } else if (this.runMood === 'battle') {
        const root = [110, 130.81, 98, 123.47][bar % 4];
        this.nextMusicNote += 0.21 - this.combatIntensity * 0.025;
        if (beat === 0) {
          this.musicTone(root, t, 1.5, 'sawtooth', 0.022, 0.12);
          this.musicTone(root * 1.5, t, 1.2, 'triangle', 0.018, 0.1);
        }
        if (beat % 4 === 0) {
          this.musicTone(150, t, 0.16, 'sine', 0.19, 0.002);
          this.musicNoise(t, 0.025, 'lowpass', 900, 240, 0.055);
        }
        if (beat % 4 === 2) {
          this.musicNoise(t, 0.13, 'bandpass', 1900, 850, 0.11);
          this.musicTone(190, t, 0.09, 'triangle', 0.05, 0.002);
        }
        if (beat % 2 === 0 || this.combatIntensity > 0.45) {
          this.musicNoise(t, 0.04, 'highpass', 6500, 9000, 0.025);
        }
        if (beat % 2 === 0 || this.combatIntensity > 0.72) {
          const ratio = beat % 4 === 2 ? 1.5 : 1;
          this.musicTone(root / 2 * ratio, t, 0.24, 'triangle', 0.085 + this.combatIntensity * 0.02, 0.008);
        }
        if (beat % 2 === 1 && this.combatIntensity > 0.3) {
          const ratio = [1, 1.1892, 1.3348, 1.4983][Math.floor(beat / 2)];
          this.musicTone(root * 2 * ratio, t, 0.13, 'square', 0.014 + this.combatIntensity * 0.012, 0.004);
        }
      } else {
        const root = [73.42, 77.78, 69.3, 82.41][bar % 4];
        this.nextMusicNote += 0.155;
        if (beat === 0) {
          for (const ratio of [1, Math.pow(2, 1 / 12), Math.SQRT2, 2]) {
            this.musicTone(root * ratio, t, 1.55, ratio === 1 ? 'sawtooth' : 'triangle', 0.019, 0.16);
          }
        }
        if (beat % 4 === 0 || beat === 3 || beat === 7) {
          this.musicTone(125, t, 0.14, 'sine', 0.16, 0.002);
        }
        if (beat % 4 === 2) {
          this.musicNoise(t, 0.12, 'bandpass', 1700, 720, 0.095);
          this.musicTone(175, t, 0.08, 'square', 0.035, 0.002);
        }
        this.musicNoise(t, beat % 2 ? 0.065 : 0.035, 'highpass', 5600, 9200, beat % 2 ? 0.026 : 0.02);
        const tension = beat % 4 === 3 ? Math.SQRT2 : beat % 2 ? Math.pow(2, 1 / 12) : 1;
        this.musicTone(root / 2 * tension, t, 0.17, 'sawtooth', 0.06, 0.004);
        this.musicTone(root * 2 * tension, t + 0.018, 0.12, 'square', 0.023, 0.003);
      }
    }
  }

  private musicTone(frequency: number, t: number, duration: number, type: OscillatorType, gain: number, attack = 0.025) {
    const ctx = this.ctx!;
    const o = new OscillatorNode(ctx, { type, frequency });
    const g = new GainNode(ctx, { gain: 0.0001 });
    o.connect(g).connect(this.musicBus);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    o.start(t); o.stop(t + duration + 0.02);
  }

  private musicNoise(t: number, duration: number, type: BiquadFilterType, from: number, to: number, gain: number) {
    const noise = this.noiseVoice(t, duration, type, from, to, gain, 0.7, 0.002);
    noise.filter.connect(noise.g).connect(this.musicBus);
  }

  setRunMood(mood: 'explore' | 'battle' | 'boss') {
    if (this.runMood === mood) return;
    this.runMood = mood;
    this.musicStep = 0;
    if (this.ctx) this.nextMusicNote = Math.max(this.nextMusicNote, this.ctx.currentTime + 0.04);
  }
  setCombatIntensity(v: number) { this.combatIntensity = Math.max(0, Math.min(1, v)); }
  setMusicEnabled(on: boolean) {
    this.musicEnabled = on;
    if (this.ctx) this.musicBus.gain.setTargetAtTime(on ? 0.22 : 0, this.ctx.currentTime, 0.08);
  }
  setSfxEnabled(on: boolean) {
    this.sfxEnabled = on;
    if (this.ctx) this.sfxBus.gain.setTargetAtTime(on ? SFX_GAIN : 0, this.ctx.currentTime, 0.05);
  }

  /** 元素专属音色；与通用成功钟声叠加形成短促辨识层。 */
  element(id: string) {
    if (!this.ctx) return;
    if (!['frost', 'fire', 'life', 'thunder', 'whirl', 'rockridge', 'shockwave', 'skyward'].includes(id)) id = 'life';
    if (!this.gate(`element:${id}`, id === 'thunder' ? 130 : id === 'shockwave' ? 160 : 80)) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (id === 'frost') {
      // 高频冰晶下行，叠加短而细的碎冰噪声。
      const chime = this.voice(2400, 680, t, 0.72, 'sine', 0.16, 0.006);
      chime.o.connect(chime.g).connect(this.sfxBus);
      const ice = this.noiseVoice(t + 0.015, 0.3, 'highpass', 7200, 3300, 0.1, 1.4, 0.003);
      ice.filter.connect(ice.g).connect(this.sfxBus);
    } else if (id === 'fire') {
      const burst = this.noiseVoice(t, 0.42, 'lowpass', 2800, 360, 0.46, 0.8, 0.004);
      burst.filter.connect(burst.g).connect(this.sfxBus);
      const flame = this.voice(190, 62, t, 0.52, 'square', 0.16, 0.008);
      const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 1500, Q: 0.8 });
      lp.frequency.setValueAtTime(1500, t); lp.frequency.exponentialRampToValueAtTime(260, t + 0.46);
      flame.o.connect(lp).connect(flame.g).connect(this.sfxBus);
    } else if (id === 'life') {
      for (const f of [261.63, 329.63, 392]) {
        const chord = this.voice(f, f, t, 1.05, 'triangle', 0.075, 0.22);
        chord.o.connect(chord.g).connect(this.sfxBus);
      }
      const breath = this.noiseVoice(t, 0.85, 'bandpass', 900, 2400, 0.035, 0.6, 0.2);
      breath.filter.connect(breath.g).connect(this.sfxBus);
    } else if (id === 'thunder') {
      const crack = this.noiseVoice(t, 0.5, 'lowpass', 8200, 650, 0.5, 0.65, 0.002);
      crack.filter.connect(crack.g).connect(this.sfxBus);
      const impact = this.voice(108, 38, t, 0.66, 'sine', 0.52, 0.004);
      impact.o.connect(impact.g).connect(this.sfxBus);
    } else if (id === 'whirl') {
      const wind = this.noiseVoice(t, 0.95, 'bandpass', 280, 3900, 0.3, 2.8, 0.04);
      wind.filter.connect(wind.g).connect(this.sfxBus);
    } else if (id === 'rockridge') {
      const stone = this.voice(88, 42, t, 0.7, 'square', 0.22, 0.008);
      const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 480, Q: 1.2 });
      stone.o.connect(lp).connect(stone.g).connect(this.sfxBus);
      const scrape = this.noiseVoice(t, 0.72, 'bandpass', 760, 150, 0.25, 1.5, 0.012);
      scrape.filter.connect(scrape.g).connect(this.sfxBus);
    } else if (id === 'shockwave') {
      const hit = this.voice(135, 42, t, 0.65, 'square', 0.2, 0.004);
      hit.o.connect(hit.g).connect(this.sfxBus);
      const air = this.noiseVoice(t, 0.5, 'lowpass', 1800, 180, 0.34, 0.8, 0.003);
      air.filter.connect(air.g).connect(this.sfxBus);
    } else {
      const lift = this.noiseVoice(t, 0.85, 'bandpass', 360, 4800, 0.24, 2, 0.025);
      lift.filter.connect(lift.g).connect(this.sfxBus);
      const tone = this.voice(220, 880, t, 0.8, 'sine', 0.09, 0.025);
      tone.o.connect(tone.g).connect(this.sfxBus);
    }
  }

  /** 双元素共鸣：两个音高叠加，共用一份短脉冲混响。 */
  resonance(first: string, second: string) {
    if (!this.ctx || !this.gate('resonance', 150)) return;
    const t = this.ctx.currentTime;
    const pitches: Record<string, number> = { frost: 659.25, fire: 220, life: 392, thunder: 130.81, whirl: 523.25, rockridge: 98, shockwave: 146.83, skyward: 440 };
    const a = this.voice(pitches[first] ?? 329.63, (pitches[first] ?? 329.63) * 1.01, t, 0.9, 'triangle', 0.12, 0.018);
    const b = this.voice(pitches[second] ?? 493.88, (pitches[second] ?? 493.88) * 1.01, t, 0.9, 'sine', 0.12, 0.018);
    a.o.connect(a.g).connect(this.sfxBus); b.o.connect(b.g).connect(this.sfxBus);
    const wet = new GainNode(this.ctx, { gain: 0.24 });
    a.g.connect(wet); b.g.connect(wet); wet.connect(this.shortReverb);
  }

  /** 超载：波形削波失真 + 低频下坠。 */
  overload() {
    if (!this.ctx || !this.gate('overload', 180)) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const low = this.voice(82, 32, t, 0.88, 'sawtooth', 0.28, 0.006);
    const shaper = new WaveShaperNode(ctx, { curve: this.distortionCurve, oversample: '2x' });
    const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 520, Q: 1.5 });
    lp.frequency.exponentialRampToValueAtTime(120, t + 0.75);
    low.o.connect(shaper).connect(lp).connect(low.g).connect(this.sfxBus);
    const sub = this.voice(48, 28, t, 0.82, 'sine', 0.2, 0.008);
    sub.o.connect(sub.g).connect(this.sfxBus);
  }

  /** 轻量 UI 反馈：净化 / 金币 / 致谢均为三个短音。 */
  feedback(kind: 'purify' | 'coin' | 'thanks') {
    if (!this.ctx || !this.gate(`feedback:${kind}`, 100)) return;
    const t = this.ctx.currentTime;
    const notes = kind === 'purify' ? [523.25, 659.25, 783.99] : kind === 'coin' ? [1318.51, 1760, 2093] : [392, 493.88, 587.33];
    notes.forEach((frequency, i) => {
      const note = this.voice(frequency, frequency, t + i * 0.075, kind === 'coin' ? 0.16 : 0.24, kind === 'thanks' ? 'triangle' : 'sine', kind === 'coin' ? 0.075 : 0.1, 0.004);
      note.o.connect(note.g).connect(this.sfxBus);
    });
  }

  /** 完美施法：保留元素音色，叠加暖金三角波与冷青正弦波的短促和声。 */
  perfectCast(element: string) {
    if (!this.ctx) return;
    this.element(element);
    if (!this.gate('perfect-cast', 120)) return;
    const t = this.ctx.currentTime;
    const wet = new GainNode(this.ctx, { gain: 0.13 });
    wet.connect(this.shortReverb);
    const layers = [
      { notes: [523.25, 659.25, 783.99], type: 'triangle', delay: 0, gain: 0.045 },
      { notes: [1046.5, 1318.51, 1567.98], type: 'sine', delay: 0.045, gain: 0.05 },
    ] as const;
    for (const layer of layers) {
      for (const frequency of layer.notes) {
        const note = this.voice(frequency, frequency * 1.005, t + layer.delay, 0.38, layer.type, layer.gain, 0.004);
        note.o.connect(note.g).connect(this.sfxBus);
        note.g.connect(wet);
      }
    }
  }

  /** 一局游戏中的奖励、胜负与战斗反馈；每类独立 gate，主压缩器负责最终限幅。 */
  runCue(kind: 'reward' | 'victory' | 'defeat' | 'player-hit' | 'enemy-down') {
    if (!this.ctx) return;
    const intervals = { reward: 160, victory: 700, defeat: 700, 'player-hit': 100, 'enemy-down': 130 };
    if (!this.gate(`run:${kind}`, intervals[kind])) return;
    const ctx = this.ctx, t = ctx.currentTime;
    if (kind === 'reward') {
      [659.25, 783.99, 1046.5, 1318.51].forEach((frequency, i) => {
        const note = this.voice(frequency, frequency * 1.008, t + i * 0.065, 0.24, i % 2 ? 'sine' : 'triangle', 0.065, 0.004);
        note.o.connect(note.g).connect(this.sfxBus);
      });
    } else if (kind === 'victory') {
      const wet = new GainNode(ctx, { gain: 0.18 });
      wet.connect(this.shortReverb);
      [392, 523.25, 659.25, 783.99].forEach((frequency, i) => {
        const note = this.voice(frequency, frequency, t + i * 0.13, 0.34, 'triangle', 0.085, 0.008);
        note.o.connect(note.g).connect(this.sfxBus);
        note.g.connect(wet);
      });
      for (const frequency of [523.25, 659.25, 783.99]) {
        const chord = this.voice(frequency, frequency * 1.003, t + 0.52, 0.72, 'sine', 0.065, 0.018);
        chord.o.connect(chord.g).connect(this.sfxBus);
        chord.g.connect(wet);
      }
    } else if (kind === 'defeat') {
      [293.66, 261.63, 220, 146.83].forEach((frequency, i) => {
        const note = this.voice(frequency, frequency * 0.94, t + i * 0.17, 0.42, i === 3 ? 'sawtooth' : 'triangle', 0.07, 0.012);
        note.o.connect(note.g).connect(this.sfxBus);
      });
      const low = this.voice(82, 36, t + 0.48, 0.7, 'sine', 0.16, 0.012);
      low.o.connect(low.g).connect(this.sfxBus);
    } else if (kind === 'player-hit') {
      const hit = this.noiseVoice(t, 0.2, 'lowpass', 2600, 320, 0.28, 0.8, 0.002);
      hit.filter.connect(hit.g).connect(this.sfxBus);
      const impact = this.voice(170, 52, t, 0.28, 'sawtooth', 0.24, 0.003);
      impact.o.connect(impact.g).connect(this.sfxBus);
    } else {
      const impact = this.voice(115, 42, t, 0.3, 'sine', 0.28, 0.003);
      impact.o.connect(impact.g).connect(this.sfxBus);
      const thud = this.noiseVoice(t, 0.18, 'lowpass', 1100, 180, 0.18, 0.7, 0.003);
      thud.filter.connect(thud.g).connect(this.sfxBus);
      [440, 659.25].forEach((frequency, i) => {
        const note = this.voice(frequency, frequency, t + 0.07 + i * 0.075, 0.26, 'sine', 0.055, 0.004);
        note.o.connect(note.g).connect(this.sfxBus);
      });
    }
  }

  /** 敌人出手仅提供警示演出；玩家没有生命值或受伤判定。 */
  enemyAttack() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const f of [73, 77]) {
      const o = new OscillatorNode(ctx, { type: 'sawtooth', frequency: f });
      const g = new GainNode(ctx, { gain: 0.0001 });
      o.connect(g).connect(this.sfxBus); g.gain.exponentialRampToValueAtTime(0.055, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.32);
      o.start(t); o.stop(t + 0.34);
    }
  }

  /** p 0..1 结印进度：未结印时 p=0 静音。 */
  drone(p: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime, l = Math.max(0, Math.min(1, p));
    this.droneGain.gain.setTargetAtTime(l * 0.16, t, 0.06);
    this.droneFilter.frequency.setTargetAtTime(300 + l * 1500, t, 0.08);
    this.droneFilter.Q.setTargetAtTime(3 + l * 6, t, 0.1);
    if (this.droneOsc) this.droneOsc.frequency.setTargetAtTime(110 + l * 120, t, 0.1);
    if (this.droneSub) this.droneSub.frequency.setTargetAtTime(55 + l * 55, t, 0.1);
  }

  /** 结印成功：清亮钟声。 */
  bell() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    for (const [f, a] of [[880, 1], [1320, 0.45], [2640, 0.18]] as const) {
      const o = new OscillatorNode(ctx, { type: 'sine', frequency: f });
      const g = new GainNode(ctx, { gain: 0 });
      o.connect(g); g.connect(this.sfxBus);
      g.gain.linearRampToValueAtTime(0.22 * a, t + 0.005);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.6);
      o.start(t); o.stop(t + 1.7);
    }
  }

  /** 溃散：低频下坠。 */
  collapse() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = new OscillatorNode(ctx, { type: 'sawtooth', frequency: 240 });
    const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 800 });
    const g = new GainNode(ctx, { gain: 0 });
    o.connect(lp).connect(g); g.connect(this.sfxBus);
    g.gain.linearRampToValueAtTime(0.32, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.1);
    o.frequency.exponentialRampToValueAtTime(55, t + 1.0);
    lp.frequency.exponentialRampToValueAtTime(180, t + 1.0);
    o.start(t); o.stop(t + 1.1);
  }

  /** 落地：噪声爆发 + 低频冲击。 */
  slam() {
    if (!this.ctx || !this.gate('slam', 100)) return;
    const t = this.ctx.currentTime;
    const noise = this.noiseVoice(t, 0.6, 'lowpass', 1200, 200, 0.6, 0.7, 0.005);
    noise.filter.connect(noise.g).connect(this.sfxBus);
    const impact = this.voice(140, 45, t, 0.6, 'sine', 0.7, 0.01);
    impact.o.connect(impact.g).connect(this.sfxBus);
  }

  /** 蒸汽爆发：宽带噪声扫频 + 卷积混响。 */
  steam() {
    if (!this.ctx || !this.gate('steam', 240)) return;
    const t = this.ctx.currentTime;
    const noise = this.noiseVoice(t, 1.4, 'bandpass', 500, 4000, 0.55, 0.6, 0.1, 0.7);
    noise.filter.frequency.exponentialRampToValueAtTime(1200, t + 1.4);
    noise.filter.connect(noise.g).connect(this.sfxBus);
    noise.g.connect(this.reverb).connect(this.sfxBus);
  }

  /** 无效施法（目标过远 / 射线未命中）：短促钝音。 */
  invalid() {
    if (!this.ctx) return;
    const ctx = this.ctx, t = ctx.currentTime;
    const o = new OscillatorNode(ctx, { type: 'square', frequency: 150 });
    const lp = new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 700 });
    const g = new GainNode(ctx, { gain: 0 });
    o.connect(lp).connect(g); g.connect(this.sfxBus);
    g.gain.linearRampToValueAtTime(0.16, t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.frequency.exponentialRampToValueAtTime(80, t + 0.15);
    o.start(t); o.stop(t + 0.17);
  }

  setMuted(m: boolean, immediate = false) {
    this.muted = m;
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.cancelScheduledValues(t);
    if (immediate) this.master.gain.setValueAtTime(m ? 0 : 0.55, t);
    else this.master.gain.setTargetAtTime(m ? 0 : 0.55, t, 0.05);
  }

  /** 颁奖演出合成短句；调用前由 Ceremony 控制静音冻结拍。 */
  ceremony(stage: 'opening' | 'final') {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const notes = stage === 'opening' ? [261.63, 329.63, 392, 523.25] : [392, 493.88, 587.33, 783.99];
    notes.forEach((frequency, i) => {
      const t = ctx.currentTime + i * 0.16;
      const o = new OscillatorNode(ctx, { type: i % 2 ? 'sine' : 'triangle', frequency });
      const g = new GainNode(ctx, { gain: 0 });
      o.connect(g); g.connect(this.sfxBus); g.connect(this.reverb).connect(this.sfxBus);
      g.gain.linearRampToValueAtTime(0.12, t + 0.025);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 1.25);
      o.start(t); o.stop(t + 1.3);
    });
  }
}
