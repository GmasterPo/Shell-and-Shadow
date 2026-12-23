import { DEFAULT_CONFIG, withConfigOverrides, type GameConfig } from "@/game/config";
import { supabase } from "./supabaseClient";

export type TelemetryStatus = "idle" | "syncing" | "synced" | "queued" | "local";

export type TelemetrySnapshot = {
  sessionId: string;
  status: TelemetryStatus;
  sentCount: number;
  queuedCount: number;
};

export type RemoteConfigResult = {
  source: "default" | "remote";
  config: GameConfig;
  version: number;
};

type QueuedRow = {
  session_id: string;
  event_name: string;
  payload: Record<string, unknown>;
  created_at: string;
};

const STORAGE_KEY = "shell-and-shadow:telemetry-queue:v1";
const MAX_QUEUE = 160;
const BATCH_SIZE = 80;
const RETRY_MS = 8000;
const CONFIG_ID = "phase1";

function makeId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID();
  }
  return `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

class TelemetryClient {
  private sessionId = "";
  private started = false;
  private status: TelemetryStatus = supabase ? "idle" : "local";
  private sentCount = 0;
  private localCount = 0;
  private queue: QueuedRow[] = [];
  private flushing = false;
  private flushAgain = false;
  private nextRetryAt = 0;
  private eventWarned = false;
  private configWarned = false;

  /** Safe to call more than once (for example, React Strict Mode). */
  init(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    if (!this.sessionId) this.sessionId = makeId();

    this.loadQueue();
    if (supabase && this.queue.length > 0) this.status = "queued";

    window.addEventListener("online", this.onOnline);
    document.addEventListener("visibilitychange", this.onVisibility);
    window.setInterval(() => {
      if (this.queue.length > 0) {
        this.nextRetryAt = 0;
        void this.flush();
      }
    }, RETRY_MS);

    void this.flush();
    void this.logEvent("session_start", {
      touch:
        "ontouchstart" in window || navigator.maxTouchPoints > 0,
      viewport:
        typeof window.innerWidth === "number"
          ? `${window.innerWidth}x${window.innerHeight}`
          : "unknown",
      config_id: CONFIG_ID,
    });
  }

  getSnapshot(): TelemetrySnapshot {
    return {
      sessionId: this.sessionId,
      status: this.status,
      sentCount: this.sentCount,
      queuedCount: supabase ? this.queue.length : this.localCount,
    };
  }

  async logEvent(
    eventName: string,
    payload: Record<string, unknown> = {},
  ): Promise<void> {
    if (typeof window === "undefined") return;
    if (!this.sessionId) this.sessionId = makeId();

    if (!supabase) {
      this.localCount += 1;
      this.status = "local";
      return;
    }

    const row: QueuedRow = {
      session_id: this.sessionId,
      event_name: eventName,
      payload,
      created_at: new Date().toISOString(),
    };

    this.queue.push(row);
    if (this.queue.length > MAX_QUEUE) {
      this.queue.splice(0, this.queue.length - MAX_QUEUE);
    }
    this.persistQueue();

    if (this.status !== "queued" || performance.now() >= this.nextRetryAt) {
      void this.flush();
    }
  }

  /** Read the live Phase 1 config row. Falls back to local defaults. */
  async fetchConfig(): Promise<RemoteConfigResult> {
    const fallback: RemoteConfigResult = {
      source: "default",
      config: DEFAULT_CONFIG,
      version: 0,
    };
    if (!supabase) return fallback;

    try {
      const { data, error } = await supabase
        .from("game_config")
        .select("id, version, config")
        .eq("id", CONFIG_ID)
        .eq("active", true)
        .maybeSingle();

      if (error || !data) {
        if (error && !this.configWarned) {
          this.configWarned = true;
          console.warn(
            "[telemetry] Remote config is not available. Using local defaults.",
            error.message,
          );
        }
        return fallback;
      }

      const parsedVersion = Number((data as { version?: unknown }).version);
      return {
        source: "remote",
        config: withConfigOverrides((data as { config?: unknown }).config),
        version: Number.isFinite(parsedVersion) ? parsedVersion : 1,
      };
    } catch (error) {
      if (!this.configWarned) {
        this.configWarned = true;
        console.warn(
          "[telemetry] Remote config request failed. Using local defaults.",
          error instanceof Error ? error.message : String(error),
        );
      }
      return fallback;
    }
  }

  private async flush(): Promise<void> {
    if (!supabase || typeof window === "undefined") return;
    if (this.flushing) {
      this.flushAgain = true;
      return;
    }
    if (this.queue.length === 0) {
      if (this.status === "queued" || this.status === "syncing") {
        this.status = "synced";
      }
      return;
    }

    this.flushing = true;
    try {
      if (this.status === "idle") this.status = "syncing";
      let failed = false;
      let sentAny = false;

      while (this.queue.length > 0 && !failed) {
        const batch = this.queue.slice(0, BATCH_SIZE);
        const { error } = await supabase.from("playtest_logs").insert(batch);

        if (error) {
          failed = true;
          this.nextRetryAt = performance.now() + RETRY_MS;
          if (!this.eventWarned) {
            this.eventWarned = true;
            console.warn(
              "[telemetry] Event upload paused. Events stay queued on this device.",
              error.message,
            );
          }
          break;
        }

        this.queue.splice(0, batch.length);
        this.sentCount += batch.length;
        sentAny = true;
        this.persistQueue();
      }

      if (failed) {
        this.status = "queued";
      } else if (sentAny || this.queue.length === 0) {
        this.nextRetryAt = 0;
        this.status = "synced";
      }
    } catch (error) {
      this.nextRetryAt = performance.now() + RETRY_MS;
      this.status = "queued";
      if (!this.eventWarned) {
        this.eventWarned = true;
        console.warn(
          "[telemetry] Event upload failed. Events stay queued on this device.",
          error instanceof Error ? error.message : String(error),
        );
      }
    } finally {
      this.flushing = false;
      if (this.flushAgain) {
        this.flushAgain = false;
        if (this.queue.length > 0) void this.flush();
      }
    }
  }

  private loadQueue(): void {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) return;
      this.queue = parsed.filter(
        (row): row is QueuedRow =>
          typeof row === "object" &&
          row !== null &&
          typeof (row as QueuedRow).event_name === "string" &&
          typeof (row as QueuedRow).session_id === "string",
      );
      if (this.queue.length > MAX_QUEUE) {
        this.queue = this.queue.slice(-MAX_QUEUE);
      }
      if (this.queue.length > 0) {
        this.localCount = this.queue.length;
      }
    } catch {
      this.queue = [];
    }
  }

  private persistQueue(): void {
    if (typeof window === "undefined" || !supabase) return;
    try {
      if (this.queue.length === 0) {
        window.localStorage.removeItem(STORAGE_KEY);
      } else {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(this.queue));
      }
    } catch {
      // Private mode or full storage: keep the in-memory queue.
    }
  }

  private onOnline = (): void => {
    this.nextRetryAt = 0;
    void this.flush();
  };

  private onVisibility = (): void => {
    if (document.visibilityState === "hidden" && this.queue.length > 0) {
      void this.flush();
    }
  };
}

/** One shared client per browser tab. */
export const telemetry = new TelemetryClient();
