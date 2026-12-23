/**
 * AudioManager: tiny synthesized WebAudio feedback. No audio files and no
 * Pixi import. Every call is safe when WebAudio is missing (tests, SSR) or
 * when audio is locked before the first user gesture. Audio never changes
 * gameplay state.
 */

export type AudioEvent =
  | "weapon-fire"
  | "projectile-impact"
  | "enemy-hit"
  | "enemy-death"
  | "player-hit"
  | "prop-destroy"
  | "room-clear";

type ToneSpec = {
  freq: number;
  endFreq: number;
  duration: number;
  gain: number;
  type: OscillatorType;
};

const TONES: Record<AudioEvent, ToneSpec> = {
  "weapon-fire": { freq: 520, endFreq: 300, duration: 0.06, gain: 0.07, type: "square" },
  "projectile-impact": { freq: 260, endFreq: 140, duration: 0.05, gain: 0.05, type: "triangle" },
  "enemy-hit": { freq: 340, endFreq: 220, duration: 0.05, gain: 0.05, type: "square" },
  "enemy-death": { freq: 200, endFreq: 70, duration: 0.16, gain: 0.08, type: "sawtooth" },
  "player-hit": { freq: 150, endFreq: 80, duration: 0.18, gain: 0.1, type: "sawtooth" },
  "prop-destroy": { freq: 180, endFreq: 60, duration: 0.14, gain: 0.08, type: "triangle" },
  "room-clear": { freq: 440, endFreq: 660, duration: 0.24, gain: 0.07, type: "sine" },
};

type AudioContextCtor = new () => AudioContext;

export class AudioManager {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private factory: (() => AudioContext | null) | null;
  private muted = false;
  private lastPlayAt: Partial<Record<AudioEvent, number>> = {};
  /** Count of requested sounds; useful for tests and debug tools. */
  played = 0;
  lastEvent: AudioEvent | null = null;

  constructor(factory?: () => AudioContext | null) {
    this.factory = factory ?? null;
  }

  unlock(): void {
    const ctx = this.ensure();
    if (ctx && ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 1;
  }

  play(event: AudioEvent, nowMs?: number): void {
    this.played += 1;
    this.lastEvent = event;
    if (this.muted) return;
    const now = nowMs ?? Date.now();
    const last = this.lastPlayAt[event] ?? -Infinity;
    const spec = TONES[event];
    // Light throttle keeps overlapping effects from stacking into noise.
    if (now - last < Math.max(18, spec.duration * 500)) return;
    this.lastPlayAt[event] = now;

    const ctx = this.ensure();
    if (!ctx || !this.master) return;
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    try {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const t0 = ctx.currentTime;
      osc.type = spec.type;
      osc.frequency.setValueAtTime(spec.freq, t0);
      osc.frequency.exponentialRampToValueAtTime(
        Math.max(20, spec.endFreq),
        t0 + spec.duration,
      );
      gain.gain.setValueAtTime(spec.gain, t0);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + spec.duration);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + spec.duration + 0.01);
    } catch {
      // Audio errors must never break the game loop.
    }
  }

  dispose(): void {
    const ctx = this.ctx;
    this.ctx = null;
    this.master = null;
    if (ctx) {
      void ctx.close().catch(() => {});
    }
  }

  private ensure(): AudioContext | null {
    if (this.ctx) return this.ctx;
    if (this.factory) {
      this.ctx = this.factory();
    } else {
      const g = globalThis as unknown as {
        AudioContext?: AudioContextCtor;
        webkitAudioContext?: AudioContextCtor;
      };
      const Ctor = g.AudioContext ?? g.webkitAudioContext;
      if (typeof Ctor !== "function") return null;
      try {
        this.ctx = new Ctor();
      } catch {
        return null;
      }
    }
    if (this.ctx) {
      try {
        this.master = this.ctx.createGain();
        this.master.gain.value = this.muted ? 0 : 1;
        this.master.connect(this.ctx.destination);
      } catch {
        this.master = null;
      }
    }
    return this.ctx;
  }
}
