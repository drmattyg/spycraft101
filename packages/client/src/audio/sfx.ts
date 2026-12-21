import { Music } from './music.ts';

/**
 * Synthesized placeholder sounds (Web Audio). No asset files; each sound is a
 * short noise burst or tone. Real sound design comes after M1.
 */
export type Sfx =
  | 'handgun'
  | 'revolver'
  | 'shotgun'
  | 'swing'
  | 'click'
  | 'punch'
  | 'kick'
  | 'doorBreak'
  | 'snap'
  | 'arming'
  | 'hurt'
  | 'hit'
  | 'pickup'
  | 'died'
  | 'win'
  | 'lose'
  | 'footstep'
  | 'door'
  | 'drawer'
  | 'thud'
  | 'explosion'
  | 'smg'
  | 'taser'
  | 'laser'
  | 'flame'
  | 'blowgun'
  | 'rpg'
  | 'beep'
  | 'hiss'
  | 'web'
  | 'fart'
  | 'cluck';

export class SoundBoard {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noiseBuf: AudioBuffer | null = null;
  muted = false;

  /** Browsers only allow audio after a user gesture; call from one. */
  unlock(): void {
    if (this.ctx) {
      void this.ctx.resume();
      return;
    }
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    this.ctx = new Ctor();
    this.master = this.ctx.createGain();
    this.master.gain.value = 0.5;
    this.master.connect(this.ctx.destination);
    const len = this.ctx.sampleRate;
    this.noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    // Fixed pseudo-random noise; this is presentation only, not game state.
    let x = 1234567;
    for (let i = 0; i < len; i++) {
      x = (x * 1103515245 + 12345) & 0x7fffffff;
      data[i] = (x / 0x7fffffff) * 2 - 1;
    }
    this.music = new Music(this.ctx, this.master, this.noiseBuf);
    if (this.musicOn) this.music.start();
  }

  /** Starts the background music once audio is unlocked, unless turned off. */
  music: Music | null = null;
  musicOn = localStorage.getItem('spycraft.music') !== 'off';

  toggleMusic(): boolean {
    this.musicOn = !this.musicOn;
    localStorage.setItem('spycraft.music', this.musicOn ? 'on' : 'off');
    if (this.musicOn) this.music?.start();
    else this.music?.stop();
    return this.musicOn;
  }

  /** Plays a sound at a loudness from 0 to 1 (distance falloff is the caller's). */
  play(s: Sfx, volume = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted || volume <= 0.01) return;
    const t = ctx.currentTime;
    switch (s) {
      // Guns: a sharp crack, a low body thump, and a short room tail.
      case 'handgun':
        this.tone(t, 160, 50, 0.12, volume * 0.8, 'sine');
        this.noise(t + 0.02, 0.35, volume * 0.25, 900, 0.8);
        return this.noise(t, 0.16, volume, 4000, 0.7);
      case 'revolver':
        this.tone(t, 130, 40, 0.2, volume, 'sine');
        this.noise(t + 0.03, 0.6, volume * 0.35, 700, 0.8);
        return this.noise(t, 0.26, volume, 3000, 0.8);
      case 'shotgun':
        this.tone(t, 100, 35, 0.3, volume, 'sine');
        this.noise(t + 0.04, 0.8, volume * 0.4, 600, 0.9);
        this.noise(t, 0.45, volume, 1800, 1);
        // Pump: two clacks.
        this.noise(t + 0.45, 0.05, volume * 0.35, 3500, 0.2);
        return this.noise(t + 0.6, 0.05, volume * 0.35, 3000, 0.2);
      case 'smg':
        this.tone(t, 180, 70, 0.06, volume * 0.5, 'sine');
        return this.noise(t, 0.09, volume * 0.8, 5000, 0.6);
      case 'taser':
        // Electric crackle: a buzzing saw and a few sharp ticks.
        this.tone(t, 90, 110, 0.45, volume * 0.35, 'sawtooth');
        this.tone(t, 2400, 1600, 0.4, volume * 0.06, 'square');
        for (let i = 0; i < 5; i++) this.noise(t + i * 0.08, 0.03, volume * 0.5, 6000, 0.2);
        return;
      case 'laser':
        // Pew.
        this.tone(t, 1800, 260, 0.22, volume * 0.35, 'square');
        return this.tone(t, 2600, 400, 0.18, volume * 0.2, 'sawtooth');
      case 'flame':
        this.noise(t, 0.3, volume * 0.5, 900, 0.3);
        return this.tone(t, 60, 50, 0.3, volume * 0.2, 'sine');
      case 'blowgun':
        // A breathy phut.
        this.noise(t, 0.08, volume * 0.5, 1800, 0.8);
        return this.tone(t + 0.02, 500, 300, 0.05, volume * 0.15, 'sine');
      case 'rpg':
        // Thump, then the rocket motor whooshing away.
        this.tone(t, 110, 40, 0.25, volume, 'sine');
        this.noise(t, 0.2, volume * 0.6, 1500, 0.7);
        return this.noise(t + 0.05, 1.0, volume * 0.45, 2500, 0.95);
      case 'beep':
        return this.tone(t, 1250, 1250, 0.08, volume * 0.35, 'sine');
      case 'hiss':
        return this.noise(t, 0.9, volume * 0.45, 7000, 0.3);
      case 'web':
        // Thwip.
        this.tone(t, 900, 2400, 0.08, volume * 0.2, 'triangle');
        return this.noise(t, 0.12, volume * 0.4, 5000, 0.6);
      case 'fart':
        // A long, wobbling raspberry.
        this.tone(t, 95, 60, 0.6, volume * 0.5, 'sawtooth');
        this.tone(t + 0.02, 120, 70, 0.5, volume * 0.3, 'square');
        return this.noise(t, 0.6, volume * 0.25, 400, 0.5);
      case 'cluck':
        // Bawk-bawk.
        for (let i = 0; i < 2; i++) {
          this.tone(t + i * 0.14, 700, 1100, 0.06, volume * 0.35, 'square');
          this.noise(t + i * 0.14, 0.05, volume * 0.2, 2500, 0.4);
        }
        return;
      case 'footstep':
        return this.noise(t, 0.06, volume * 0.18, 500 + Math.random() * 200, 0.5);
      case 'door':
        this.tone(t, 300, 520, 0.35, volume * 0.08, 'sawtooth');
        return this.noise(t + 0.3, 0.08, volume * 0.4, 900, 0.5);
      case 'drawer':
        return this.noise(t, 0.3, volume * 0.25, 1200, 0.2);
      case 'thud':
        this.tone(t, 90, 40, 0.3, volume * 0.8, 'sine');
        return this.noise(t, 0.2, volume * 0.5, 500, 0.6);
      case 'explosion':
        this.tone(t, 70, 25, 1.2, volume, 'sine');
        this.noise(t, 1.6, volume, 1500, 1);
        return this.noise(t + 0.05, 0.3, volume * 0.6, 5000, 0.9);
      case 'swing':
        return this.noise(t, 0.12, volume * 0.3, 3000, 0.3);
      case 'click':
        return this.tone(t, 1800, 1800, 0.03, volume * 0.3, 'square');
      case 'punch':
        return this.noise(t, 0.1, volume * 0.6, 400, 0.6);
      case 'kick':
        this.tone(t, 90, 50, 0.2, volume, 'sine');
        return this.noise(t, 0.15, volume * 0.5, 600, 0.5);
      case 'doorBreak':
        this.tone(t, 80, 40, 0.4, volume, 'sine');
        return this.noise(t, 0.7, volume, 1200, 1);
      case 'snap':
        this.tone(t, 2500, 600, 0.08, volume * 0.7, 'square');
        return this.noise(t, 0.12, volume * 0.6, 3000, 0.5);
      case 'arming':
        for (let i = 0; i < 3; i++)
          this.tone(t + i * 0.18, 3200, 3000, 0.02, volume * 0.15, 'square');
        return;
      case 'hurt':
        return this.tone(t, 220, 110, 0.25, volume * 0.6, 'sawtooth');
      case 'hit':
        return this.tone(t, 1200, 1200, 0.05, volume * 0.4, 'square');
      case 'pickup':
        this.tone(t, 660, 660, 0.07, volume * 0.4, 'triangle');
        return this.tone(t + 0.07, 990, 990, 0.1, volume * 0.4, 'triangle');
      case 'died':
        return this.tone(t, 440, 55, 1.0, volume * 0.6, 'sawtooth');
      case 'win':
        [523, 659, 784, 1047].forEach((f, i) =>
          this.tone(t + i * 0.15, f, f, 0.2, volume * 0.5, 'triangle'),
        );
        return;
      case 'lose':
        [392, 330, 262].forEach((f, i) =>
          this.tone(t + i * 0.25, f, f, 0.3, volume * 0.5, 'triangle'),
        );
        return;
    }
  }

  private tone(
    t: number,
    f0: number,
    f1: number,
    dur: number,
    vol: number,
    type: OscillatorType,
  ): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(f1, 1), t + dur);
    const g = this.envelope(t, dur, vol);
    o.connect(g);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private noise(t: number, dur: number, vol: number, cutoff: number, body: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, t);
    filter.frequency.exponentialRampToValueAtTime(Math.max(cutoff * (1 - body * 0.8), 60), t + dur);
    const g = this.envelope(t, dur, vol);
    src.connect(filter).connect(g);
    src.start(t, Math.random() * 0.5);
    src.stop(t + dur + 0.05);
  }

  private envelope(t: number, dur: number, vol: number): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(vol, 0.0002), t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.master!);
    return g;
  }
}
