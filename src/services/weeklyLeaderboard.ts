import {
  validateWeeklyRunLocally,
  type WeeklyValidation,
} from "@/game/weekly";
import { supabase } from "./supabaseClient";

/**
 * Weekly Tower Climb leaderboard submissions.
 *
 * Scores are queued locally first, so an offline Android device never loses
 * a run. Submissions go to the submit_weekly_score RPC, which re-checks the
 * active weekly challenge, the seed and the per-floor validation log on the
 * server. The client never writes to the leaderboard table directly.
 */

export type WeeklySubmission = {
  weekKey: string;
  seed: string;
  floorReached: number;
  durationMs: number;
  floorCount: number;
  minStageMs?: number;
  validation: WeeklyValidation;
  createdAt: string;
};

export type LeaderboardStatus =
  | "idle"
  | "submitting"
  | "submitted"
  | "queued"
  | "rejected"
  | "unavailable";

export type LeaderboardSnapshot = {
  status: LeaderboardStatus;
  message: string;
  queued: number;
  bestFloor: number | null;
  bestDurationMs: number | null;
  rank: number | null;
  weekKey: string | null;
};

const QUEUE_KEY = "shell-and-shadow:weekly-submissions:v1";
const MAX_QUEUE = 16;

function parseRpcResult(data: unknown): Record<string, unknown> | null {
  const value = Array.isArray(data) ? data[0] : data;
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function isMissingFunction(error: { code?: string; message?: string }): boolean {
  if (error.code === "PGRST202" || error.code === "42883") return true;
  return (
    typeof error.message === "string" &&
    error.message.toLowerCase().includes("could not find the function")
  );
}

function toNumberOrNull(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

class WeeklyLeaderboardClient {
  private queue: WeeklySubmission[] = [];
  private status: LeaderboardStatus = "idle";
  private message = "No weekly score sent yet.";
  private bestFloor: number | null = null;
  private bestDurationMs: number | null = null;
  private rank: number | null = null;
  private weekKey: string | null = null;
  private started = false;
  private flushing = false;
  private warned = false;
  private listeners = new Set<(snapshot: LeaderboardSnapshot) => void>();

  init(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    this.loadQueue();
    if (this.queue.length > 0) {
      this.status = "queued";
      this.message = `${this.queue.length} weekly score${this.queue.length === 1 ? "" : "s"} waiting to post.`;
    }

    window.addEventListener("online", this.onOnline);
    window.addEventListener("storage", this.onStorage);
    document.addEventListener("visibilitychange", this.onVisibility);
    if (supabase) {
      supabase.auth.onAuthStateChange(() => {
        if (this.queue.length > 0) void this.flush();
      });
      window.setInterval(() => {
        if (this.queue.length > 0) void this.flush();
      }, 15000);
    }
    if (this.queue.length > 0) void this.flush();
  }

  getSnapshot(): LeaderboardSnapshot {
    return {
      status: this.status,
      message: this.message,
      queued: this.queue.length,
      bestFloor: this.bestFloor,
      bestDurationMs: this.bestDurationMs,
      rank: this.rank,
      weekKey: this.weekKey,
    };
  }

  subscribe(listener: (snapshot: LeaderboardSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /** Queue a finished tower run and try to post it right away. */
  submit(input: Omit<WeeklySubmission, "createdAt">): void {
    const submission: WeeklySubmission = {
      ...input,
      createdAt: new Date().toISOString(),
    };
    const local = validateWeeklyRunLocally(
      {
        weekKey: submission.weekKey,
        seed: submission.seed,
        floorReached: submission.floorReached,
        durationMs: submission.durationMs,
        floorCount: submission.floorCount,
        minStageMs: submission.minStageMs,
      },
      submission.validation.floors,
    );
    if (!local.ok) {
      this.status = "rejected";
      this.message = `Weekly score rejected: ${local.reason}.`;
      this.emit();
      return;
    }

    this.queue.push(submission);
    if (this.queue.length > MAX_QUEUE) {
      this.queue.splice(0, this.queue.length - MAX_QUEUE);
    }
    this.persistQueue();
    this.status = "queued";
    this.message = "Weekly score queued.";
    this.emit();
    void this.flush();
  }

  async flush(): Promise<void> {
    if (typeof window === "undefined" || this.queue.length === 0) return;
    if (!supabase) {
      this.status = "unavailable";
      this.message = "Leaderboard unavailable: no backend configured.";
      this.emit();
      return;
    }
    if (this.flushing) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.status = "queued";
      this.message = "Offline. Weekly score saved on this device.";
      this.emit();
      return;
    }

    this.flushing = true;
    this.status = "submitting";
    this.emit();
    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      if (!userData.user) {
        this.status = "queued";
        this.message =
          "Sign in to post your weekly score. It stays queued on this device.";
        this.emit();
        return;
      }

      while (this.queue.length > 0) {
        const item = this.queue[0];
        const { data, error } = await supabase.rpc("submit_weekly_score", {
          p_week_key: item.weekKey,
          p_seed: item.seed,
          p_floor_reached: item.floorReached,
          p_duration_ms: item.durationMs,
          p_validation: item.validation,
        });

        if (error) {
          if (isMissingFunction(error)) {
            this.status = "unavailable";
            this.message =
              "Leaderboard server function is not installed yet. Score stays queued.";
            this.warn(error.message);
          } else {
            this.status = "queued";
            this.message = "Score upload paused; it stays queued on this device.";
            this.warn(error.message);
          }
          this.emit();
          return;
        }

        const result = parseRpcResult(data);
        this.queue.shift();
        this.persistQueue();

        if (result && result.accepted === true) {
          this.status = "submitted";
          this.bestFloor = toNumberOrNull(result.best_floor);
          this.bestDurationMs = toNumberOrNull(result.best_duration_ms);
          this.rank = toNumberOrNull(result.rank);
          this.weekKey = item.weekKey;
          this.message = `Weekly score posted: floor ${this.bestFloor ?? item.floorReached}${
            this.rank !== null ? ` · rank #${this.rank}` : ""
          }.`;
          this.warned = false;
          this.emit();
        } else {
          const reason =
            result && typeof result.reason === "string"
              ? result.reason
              : "unknown_reason";
          this.status = "rejected";
          this.message = `Weekly score not accepted: ${reason}.`;
          this.emit();
        }
      }
    } catch (error) {
      this.status = "queued";
      this.message = "Score upload paused; it stays queued on this device.";
      this.warn(error instanceof Error ? error.message : String(error));
      this.emit();
    } finally {
      this.flushing = false;
    }
  }

  private warn(message: string): void {
    if (this.warned) return;
    this.warned = true;
    console.warn("[weekly-leaderboard] Submission paused.", message);
  }

  private loadQueue(): void {
    try {
      const raw = window.localStorage.getItem(QUEUE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      this.queue = parsed.filter(
        (entry): entry is WeeklySubmission =>
          typeof entry === "object" &&
          entry !== null &&
          typeof (entry as WeeklySubmission).weekKey === "string" &&
          typeof (entry as WeeklySubmission).seed === "string" &&
          typeof (entry as WeeklySubmission).floorReached === "number" &&
          typeof (entry as WeeklySubmission).durationMs === "number" &&
          typeof (entry as WeeklySubmission).validation === "object",
      );
    } catch {
      this.queue = [];
    }
  }

  private persistQueue(): void {
    if (typeof window === "undefined") return;
    try {
      if (this.queue.length === 0) {
        window.localStorage.removeItem(QUEUE_KEY);
      } else {
        window.localStorage.setItem(QUEUE_KEY, JSON.stringify(this.queue));
      }
    } catch {
      // Keep the in-memory queue when storage is unavailable.
    }
  }

  private emit(): void {
    if (this.listeners.size === 0) return;
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  private onOnline = (): void => {
    void this.flush();
  };

  private onVisibility = (): void => {
    if (document.visibilityState === "hidden" && this.queue.length > 0) {
      void this.flush();
    }
  };

  private onStorage = (event: StorageEvent): void => {
    if (event.key !== QUEUE_KEY) return;
    this.loadQueue();
    if (this.queue.length > 0) void this.flush();
    this.emit();
  };
}

/** One shared leaderboard client per browser tab. */
export const weeklyLeaderboard = new WeeklyLeaderboardClient();
