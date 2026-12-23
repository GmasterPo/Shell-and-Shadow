/**
 * RunManager: pure run lifecycle bookkeeping and clean restart creation.
 * Combat state still comes from createRoomCombatState; this module tracks
 * run identity/phase and builds a fresh state on restart without copying
 * temporary combat data.
 */

export type RunPhase = "idle" | "playing" | "victory" | "defeat";

export type RunDescriptor = {
  runId: number;
  phase: RunPhase;
  seed: string | null;
  startedAt: number;
  restarts: number;
  finishedAt: number | null;
};

export type RestartableRun = {
  status: "playing" | "victory" | "defeat";
};

export class RunManager {
  private nextRunId = 1;
  private descriptor: RunDescriptor = {
    runId: 0,
    phase: "idle",
    seed: null,
    startedAt: 0,
    restarts: 0,
    finishedAt: null,
  };
  private restarts = 0;

  get current(): RunDescriptor {
    return { ...this.descriptor };
  }

  start(seed: string | null, nowMs = 0): RunDescriptor {
    this.descriptor = {
      runId: this.nextRunId,
      phase: "playing",
      seed,
      startedAt: nowMs,
      restarts: this.restarts,
      finishedAt: null,
    };
    this.nextRunId += 1;
    return this.current;
  }

  finish(outcome: "victory" | "defeat", nowMs = 0): RunDescriptor {
    if (this.descriptor.phase === "playing") {
      this.descriptor = {
        ...this.descriptor,
        phase: outcome,
        finishedAt: nowMs,
      };
    }
    return this.current;
  }

  /**
   * Build a clean run state from an injected factory. The factory creates
   * fresh combat state; nothing from the previous run is reused.
   */
  restart<T extends RestartableRun>(
    createFresh: (seed: string | null) => T,
    seed: string | null,
    nowMs = 0,
  ): { descriptor: RunDescriptor; state: T } {
    this.restarts += 1;
    const state = createFresh(seed);
    this.descriptor = {
      runId: this.nextRunId,
      phase: state.status === "playing" ? "playing" : state.status,
      seed,
      startedAt: nowMs,
      restarts: this.restarts,
      finishedAt: state.status === "playing" ? null : nowMs,
    };
    this.nextRunId += 1;
    return { descriptor: this.current, state };
  }
}
