/**
 * Placeholder background music: an original spy-surf groove synthesized with Web Audio
 * (walking minor bass, brushed drums, a tremolo guitar stab and a muted horn line).
 * Written for this game; no existing theme is quoted.
 */

export const MUSIC = {
  bpm: 126,
  volume: 0.16,
  /** Seconds of notes scheduled ahead of the clock. */
  lookahead: 0.25,
};

const NOTE: Record<string, number> = {
  D2: 73.42,
  E2: 82.41,
  G2: 98.0,
  A2: 110.0,
  Bb2: 116.54,
  B2: 123.47,
  D3: 146.83,
  E3: 164.81,
  G3: 196.0,
  B3: 246.94,
  Fs4: 369.99,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  D5: 587.33,
  E5: 659.25,
};

/** Bass line, one entry per eighth note over two bars ('' is a rest). */
const BASS = [
  ['E2', '', 'E2', 'G2', '', 'A2', 'Bb2', 'A2', 'E2', '', 'E2', 'G2', '', 'B2', 'A2', 'G2'],
  ['E2', '', 'E2', 'G2', '', 'A2', 'Bb2', 'A2', 'D2', '', 'D2', 'E2', '', 'G2', 'A2', 'B2'],
];

/** Horn phrase over bars 5-8 of every eight (eighths), with room to breathe. */
const HORN = [
  'B4',
  '',
  '',
  'G4',
  'A4',
  '',
  'B4',
  '',
  'D5',
  '',
  '',
  'B4',
  '',
  '',
  '',
  '',
  'E5',
  '',
  'D5',
  'B4',
  '',
  'A4',
  '',
  'G4',
  'Fs4',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
  '',
];

export class Music {
  private gain: GainNode;
  private next = 0;
  private step = 0;
  private timer: ReturnType<typeof setInterval> | null = null;
  private noise: AudioBuffer;

  constructor(
    private ctx: AudioContext,
    out: AudioNode,
    noise: AudioBuffer,
  ) {
    this.gain = ctx.createGain();
    this.gain.gain.value = MUSIC.volume;
    this.gain.connect(out);
    this.noise = noise;
  }

  get playing(): boolean {
    return this.timer !== null;
  }

  start(): void {
    if (this.timer) return;
    this.next = this.ctx.currentTime + 0.1;
    this.timer = setInterval(() => this.schedule(), 50);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  private schedule(): void {
    const eighth = 60 / MUSIC.bpm / 2;
    while (this.next < this.ctx.currentTime + MUSIC.lookahead) {
      this.play(this.step, this.next, eighth);
      this.step = (this.step + 1) % (16 * 8);
      this.next += eighth;
    }
  }

  private play(step: number, t: number, eighth: number): void {
    const inBar = step % 8;
    const bar = Math.floor(step / 8);
    const pattern = BASS[Math.floor(bar / 2) % 2]!;
    const b = pattern[step % 16]!;
    if (b) this.bass(t, NOTE[b]!, eighth * 0.9);
    // Drums: kick on 1 and 3, brush on 2 and 4, soft hats on every eighth (swung a touch).
    if (inBar === 0 || inBar === 4) this.kick(t);
    if (inBar === 2 || inBar === 6) this.hit(t, 0.35, 2500, 0.12);
    this.hit(t + (step % 2 ? eighth * 0.12 : 0), step % 2 ? 0.06 : 0.1, 7000, 0.04);
    // Tremolo guitar stab at the top of every four bars.
    if (step % 32 === 0) this.stab(t, eighth * 6);
    // Horn line over the second half of every eight bars.
    const note = bar >= 4 ? HORN[step - 32] : '';
    if (note) this.horn(t, NOTE[note]!, eighth * 1.8);
  }

  private env(t: number, attack: number, dur: number, vol: number): GainNode {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(this.gain);
    return g;
  }

  private osc(type: OscillatorType, f: number, t: number, dur: number, dest: AudioNode): void {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
  }

  private bass(t: number, f: number, dur: number): void {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.setValueAtTime(900, t);
    lp.frequency.exponentialRampToValueAtTime(220, t + dur);
    lp.connect(this.env(t, 0.008, dur, 0.9));
    this.osc('sawtooth', f, t, dur, lp);
    this.osc('triangle', f / 2, t, dur, lp);
  }

  private kick(t: number): void {
    const g = this.env(t, 0.004, 0.25, 0.9);
    const o = this.ctx.createOscillator();
    o.frequency.setValueAtTime(120, t);
    o.frequency.exponentialRampToValueAtTime(45, t + 0.2);
    o.connect(g);
    o.start(t);
    o.stop(t + 0.3);
  }

  private hit(t: number, vol: number, cutoff: number, dur: number): void {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    const hp = this.ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = cutoff;
    src.connect(hp).connect(this.env(t, 0.003, dur, vol));
    src.start(t, (t * 7.3) % 0.5);
    src.stop(t + dur + 0.05);
  }

  /** E minor add-9 chord on a twangy guitar with tremolo. */
  private stab(t: number, dur: number): void {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1800;
    const trem = this.ctx.createGain();
    trem.gain.value = 0.6;
    const lfo = this.ctx.createOscillator();
    const depth = this.ctx.createGain();
    lfo.frequency.value = 7;
    depth.gain.value = 0.4;
    lfo.connect(depth).connect(trem.gain);
    lfo.start(t);
    lfo.stop(t + dur + 0.1);
    lp.connect(trem).connect(this.env(t, 0.01, dur, 0.35));
    for (const n of ['E3', 'G3', 'B3', 'Fs4']) this.osc('sawtooth', NOTE[n]!, t, dur, lp);
  }

  /** Muted horn: a square wave through a soft filter with a slow attack. */
  private horn(t: number, f: number, dur: number): void {
    const lp = this.ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 1400;
    lp.Q.value = 3;
    lp.connect(this.env(t, 0.04, dur, 0.3));
    this.osc('square', f, t, dur, lp);
  }
}
