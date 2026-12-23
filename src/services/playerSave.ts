import {
  clonePlayerSave,
  commitSave,
  createDefaultPlayerSave,
  mergePlayerSaves,
  normalizePlayerSave,
  saveEquals,
  type PlayerSave,
} from "@/game/progression";
import { supabase } from "./supabaseClient";

/**
 * Offline-first player save store.
 *
 * - Every change is committed locally and written to localStorage at once.
 * - One public.player_save row per authenticated player (auth.uid()).
 * - Sync merges per-category timestamps, so newer progression is never
 *   overwritten by an older device or a stale response.
 * - A change made while a sync request is in flight is kept and re-synced.
 */

export const PLAYER_SAVE_STORAGE_KEY = "shell-and-shadow:player-save:v2";
export const LEGACY_SAVE_STORAGE_KEYS = [
  "shell-and-shadow:player-save:v1",
  "shell-and-shadow:player-save",
  "shell-and-shadow:save:v1",
];

export type SaveSyncStatus =
  | "local"
  | "syncing"
  | "synced"
  | "offline"
  | "signed-out"
  | "error";

export type PlayerSaveSnapshot = {
  save: PlayerSave;
  sync: SaveSyncStatus;
  pendingPush: boolean;
  userId: string | null;
};

function parseRpcRow(data: unknown): Record<string, unknown> | null {
  const value = Array.isArray(data) ? data[0] : data;
  if (typeof value === "object" && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function saveFromRow(row: Record<string, unknown>): PlayerSave {
  return normalizePlayerSave({
    schema_version: row.schema_version,
    unlocked_items: row.unlocked_items,
    discovered_artifacts: row.discovered_artifacts,
    story_meta: row.story_meta,
    tower_meta: row.tower_meta,
    endless_meta: row.endless_meta,
    category_updated_at: row.category_updated_at,
    revision: row.revision,
    updatedAt: row.client_updated_at ?? row.updatedAt,
  });
}

function saveToRpcPayload(save: PlayerSave): Record<string, unknown> {
  return {
    schema_version: save.schemaVersion,
    unlocked_items: save.unlocked_items,
    discovered_artifacts: save.discovered_artifacts,
    story_meta: save.story_meta,
    tower_meta: save.tower_meta,
    endless_meta: save.endless_meta,
    category_updated_at: save.categoryUpdatedAt,
  };
}

/** Bump revision/time so a merged save wins the server's newer-wins check. */
function bumpForSync(save: PlayerSave): PlayerSave {
  return {
    ...save,
    revision: save.revision + 1,
    updatedAt: new Date().toISOString(),
  };
}

class PlayerSaveStore {
  private save: PlayerSave = createDefaultPlayerSave();
  private status: SaveSyncStatus = "local";
  private pendingPush = false;
  private userId: string | null = null;
  private started = false;
  private syncing = false;
  private syncAgain = false;
  private changeCounter = 0;
  private syncTimer: number | null = null;
  private warned = false;
  private listeners = new Set<(snapshot: PlayerSaveSnapshot) => void>();

  /** Load the local save and start cloud sync when an account is signed in. */
  init(): void {
    if (this.started || typeof window === "undefined") return;
    this.started = true;
    this.loadLocal();

    if (!supabase) {
      this.status = "local";
      this.emit();
      return;
    }

    window.addEventListener("online", this.onOnline);
    window.addEventListener("offline", this.onOffline);
    window.addEventListener("storage", this.onStorage);
    document.addEventListener("visibilitychange", this.onVisibility);
    supabase.auth.onAuthStateChange(() => {
      void this.refreshUser();
      this.scheduleSync(0);
    });
    window.setInterval(() => {
      if (this.pendingPush || this.status === "offline") void this.syncNow();
    }, 15000);

    void this.refreshUser();
    void this.syncNow();
  }

  getSave(): PlayerSave {
    return this.save;
  }

  getSnapshot(): PlayerSaveSnapshot {
    return {
      save: this.save,
      sync: this.status,
      pendingPush: this.pendingPush,
      userId: this.userId,
    };
  }

  subscribe(listener: (snapshot: PlayerSaveSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Run a pure mutation. The result is written to localStorage immediately
   * and synced to Supabase as soon as the network and session allow it.
   */
  update(mutator: (draft: PlayerSave) => PlayerSave): PlayerSave {
    const prev = this.save;
    const mutated = mutator(clonePlayerSave(prev));
    const next = commitSave(prev, mutated, new Date());
    if (next === prev || saveEquals(prev, next)) return prev;

    this.save = normalizePlayerSave(next);
    this.changeCounter += 1;
    this.pendingPush = true;
    this.persistLocal();
    this.emit();
    this.scheduleSync(500);
    return this.save;
  }

  /* ----------------------------- local ----------------------------- */

  private loadLocal(): void {
    const now = new Date();
    try {
      const current = window.localStorage.getItem(PLAYER_SAVE_STORAGE_KEY);
      if (current) {
        this.save = normalizePlayerSave(JSON.parse(current), now);
        return;
      }
      for (const key of LEGACY_SAVE_STORAGE_KEYS) {
        const legacy = window.localStorage.getItem(key);
        if (!legacy) continue;
        this.save = normalizePlayerSave(JSON.parse(legacy), now);
        // Keep the old key untouched and write the migrated save under v2.
        this.persistLocal();
        return;
      }
      this.save = createDefaultPlayerSave(now);
    } catch {
      this.save = createDefaultPlayerSave(now);
    }
  }

  private persistLocal(): void {
    if (typeof window === "undefined") return;
    try {
      window.localStorage.setItem(PLAYER_SAVE_STORAGE_KEY, JSON.stringify(this.save));
    } catch {
      // Private mode or full storage: the in-memory save still works.
    }
  }

  /* ----------------------------- sync ------------------------------ */

  private async refreshUser(): Promise<void> {
    if (!supabase) return;
    try {
      const { data } = await supabase.auth.getUser();
      const nextId = data.user?.id ?? null;
      if (nextId !== this.userId) {
        this.userId = nextId;
        this.emit();
      }
    } catch {
      // Offline: keep the previous user id until the next attempt.
    }
  }

  private scheduleSync(delayMs: number): void {
    if (!supabase || typeof window === "undefined") return;
    if (this.syncTimer !== null) window.clearTimeout(this.syncTimer);
    this.syncTimer = window.setTimeout(() => {
      this.syncTimer = null;
      void this.syncNow();
    }, delayMs);
  }

  async syncNow(): Promise<void> {
    if (!supabase || typeof window === "undefined") return;
    if (this.syncing) {
      this.syncAgain = true;
      return;
    }
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      this.status = "offline";
      this.emit();
      return;
    }

    this.syncing = true;
    const counterAtStart = this.changeCounter;
    const localAtStart = this.save;

    try {
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError) throw userError;
      const user = userData.user;
      if (!user) {
        this.userId = null;
        this.status = "signed-out";
        this.emit();
        return;
      }
      this.userId = user.id;
      this.status = "syncing";
      this.emit();

      const { data: remoteRow, error: fetchError } = await supabase
        .from("player_save")
        .select("*")
        .eq("user_id", user.id)
        .maybeSingle();
      if (fetchError) throw fetchError;

      let merged = localAtStart;
      let remote: PlayerSave | null = null;
      if (remoteRow) {
        remote = saveFromRow(remoteRow as Record<string, unknown>);
        merged = mergePlayerSaves(localAtStart, remote, new Date());
      }

      let authoritative: PlayerSave;
      const needsPush = !remote || !saveEquals(merged, remote);
      if (needsPush) {
        const pushSave = bumpForSync(merged);
        const { data, error } = await supabase.rpc("sync_player_save", {
          p_save: saveToRpcPayload(pushSave),
          p_updated_at: pushSave.updatedAt,
          p_revision: pushSave.revision,
        });
        if (error) throw error;
        const row = parseRpcRow(data);
        authoritative = row ? saveFromRow(row) : pushSave;
      } else {
        authoritative = remote ?? merged;
      }

      if (this.changeCounter !== counterAtStart) {
        // Local progress changed during the request: merge it and push again.
        const combined = mergePlayerSaves(this.save, authoritative, new Date());
        this.save = normalizePlayerSave(combined);
        this.pendingPush = true;
        this.syncAgain = true;
      } else {
        this.save = normalizePlayerSave(
          mergePlayerSaves(localAtStart, authoritative, new Date()),
        );
        this.pendingPush = !saveEquals(this.save, authoritative);
      }
      this.persistLocal();
      this.status = "synced";
      this.warned = false;
      this.emit();
    } catch (error) {
      this.status =
        typeof navigator !== "undefined" && navigator.onLine === false
          ? "offline"
          : "error";
      if (!this.warned) {
        this.warned = true;
        console.warn(
          "[player-save] Sync paused. Progress stays saved on this device.",
          error instanceof Error ? error.message : String(error),
        );
      }
      this.emit();
    } finally {
      this.syncing = false;
      if (this.syncAgain) {
        this.syncAgain = false;
        if (this.pendingPush) this.scheduleSync(400);
      }
    }
  }

  private emit(): void {
    if (this.listeners.size === 0) return;
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) listener(snapshot);
  }

  private onOnline = (): void => {
    this.scheduleSync(100);
  };

  private onOffline = (): void => {
    this.status = "offline";
    this.emit();
  };

  private onVisibility = (): void => {
    if (document.visibilityState === "hidden" && this.pendingPush) {
      void this.syncNow();
    }
  };

  private onStorage = (event: StorageEvent): void => {
    if (event.key !== PLAYER_SAVE_STORAGE_KEY || !event.newValue) return;
    try {
      const incoming = normalizePlayerSave(JSON.parse(event.newValue), new Date());
      const merged = mergePlayerSaves(incoming, this.save, new Date());
      this.save = merged;
      this.persistLocal();
      this.emit();
    } catch {
      // Ignore malformed writes from other tabs.
    }
  };
}

/** One shared save store per browser tab. */
export const playerSave = new PlayerSaveStore();
