/**
 * AnimationManager: pure frame-timing helpers shared by renderers. It owns
 * no sprites and never changes gameplay state.
 */
export type AnimationClip =
  | "idle"
  | "move"
  | "attack"
  | "roll"
  | "enemy"
  | "boss"
  | "prop";

const CLIP_FPS: Record<AnimationClip, number> = {
  idle: 5,
  move: 10,
  attack: 14,
  roll: 16,
  enemy: 5,
  boss: 6,
  prop: 0,
};

export type AnimationState = {
  clip: AnimationClip;
  time: number;
  frame: number;
};

export class AnimationManager {
  private states = new Map<string, AnimationState>();

  /** Advance one animation clock and return its current frame index. */
  advance(
    id: string,
    clip: AnimationClip,
    dt: number,
    frameCount: number,
    rateOverride?: number,
  ): number {
    const frames = Math.max(1, Math.round(frameCount));
    const rate = Math.max(0, rateOverride ?? CLIP_FPS[clip]);
    let state = this.states.get(id);
    if (!state || state.clip !== clip) {
      state = { clip, time: 0, frame: 0 };
      this.states.set(id, state);
    }
    state.time += Math.max(0, dt);
    state.frame = rate > 0 ? Math.floor(state.time * rate) % frames : 0;
    return state.frame;
  }

  /** Stateless frame pick, useful when renderers keep their own clock. */
  static frameFor(
    time: number,
    rate: number,
    frameCount: number,
    offset = 0,
  ): number {
    const frames = Math.max(1, Math.round(frameCount));
    if (!(rate > 0)) return 0;
    return ((Math.floor(time * rate + offset) % frames) + frames) % frames;
  }

  static flipFor(facingX: number): number {
    return facingX < 0 ? -1 : 1;
  }

  static clipFps(clip: AnimationClip): number {
    return CLIP_FPS[clip];
  }

  clear(id?: string): void {
    if (id === undefined) this.states.clear();
    else this.states.delete(id);
  }
}
