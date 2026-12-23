"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { DEFAULT_CONFIG, type GameConfig } from "@/game/config";
import { AudioManager } from "@/game/audio";
import {
  createCombatTelemetry,
  recordCombatTelemetry,
  syncTelemetryStats,
} from "@/game/combatTelemetry";
import {
  buildDebugSnapshot,
  isDebugEnabled,
  type DebugSnapshot,
} from "@/game/debugTools";
import {
  addDamageNumber,
  addGlow,
  addRing,
  addSparks,
  createEffects,
  updateEffects,
  type Effects,
  type TrailPoint,
} from "@/game/effects";
import { InputHandler, type ControlsVisual } from "@/game/inputHandler";
import { ARTIFACTS, ITEMS } from "@/game/items";
import {
  applyChestReward,
  describeChestReward,
  rollChestReward,
} from "@/game/loot";
import { GAME_MODES, MODE_INFO, type GameMode } from "@/game/modes";
import { PixiRenderer, type ScreenName } from "@/game/PixiRenderer";
import {
  applyModeBonuses,
  getModeBonuses,
  listUpgrades,
  purchaseUpgrade,
  recordRunFinished,
  upgradeCost,
  upgradeLevel,
  type UpgradeId,
} from "@/game/progression";
import { ROOM_TEMPLATES } from "@/game/roomGenerator";
import {
  createModeRng,
  randomSeed,
  towerFloorRng,
  towerFloorSeed,
  type ModeRng,
  type Rng,
} from "@/game/rng";
import {
  createRoomCombatState,
  currentRoom,
  isBossActive,
  stepRoomCombat,
  type RoomCombatEvent,
  type RoomCombatState,
} from "@/game/roomSim";
import {
  createPatternState,
  patternLabel,
  turretPositions,
  type PatternEvent,
  type PatternKind,
  type PatternPhase,
  type PatternState,
} from "@/game/turretPatterns";
import { playerSave, type SaveSyncStatus } from "@/services/playerSave";
import { telemetry, type TelemetrySnapshot } from "@/services/telemetry";
import {
  fetchWeeklyChallenge,
  getCachedWeeklyChallenge,
  localWeeklyChallenge,
  type WeeklyChallenge,
} from "@/services/weeklyChallenge";
import {
  weeklyLeaderboard,
  type LeaderboardSnapshot,
} from "@/services/weeklyLeaderboard";
import {
  appendWeeklyStage,
  buildWeeklyValidation,
  type WeeklyRunLog,
} from "@/game/weekly";

/** Fallback stream for idle rendering; real runs pass their mode Rng. */
const fallbackRng: Rng = createModeRng("story").rng;

/** Resting control visuals when no input handler is attached. */
const IDLE_CONTROLS: ControlsVisual = {
  joystick: {
    active: false,
    originX: 0,
    originY: 0,
    knobX: 0,
    knobY: 0,
    baseRadius: 56,
    knobRadius: 22,
    deadZone: 0.15,
  },
  attack: { pressed: false, x: 0, y: 0, radius: 50 },
  dodge: { pressed: false, x: 0, y: 0, radius: 40 },
};

/** Muted dust and smoke colors, kept low-contrast against the floor. */
const DUST_COLORS = [0x8d9a9c, 0xb4a48a, 0x6e7f82, 0xd9cdb8];

type Screen = ScreenName;

/** Active run bookkeeping. Pure data; the mode RNGs live in rng.ts. */
type RunState = {
  mode: GameMode;
  floor: number;
  floorTotal: number | null;
  weekly: WeeklyChallenge | null;
  seedText: string;
  rng: ModeRng;
  combatRng: Rng;
  lootRng: Rng;
  floorSeed: string;
  log: WeeklyRunLog;
};

function saveSyncLabel(status: SaveSyncStatus): string {
  switch (status) {
    case "synced":
      return "Synced";
    case "syncing":
      return "Syncing";
    case "offline":
      return "Offline";
    case "signed-out":
      return "Local only";
    case "error":
      return "Sync paused";
    default:
      return "Local";
  }
}

type HudState = {
  playerHp: number;
  playerMaxHp: number;
  elapsed: number;
  rollCharge: number;
  rollReady: boolean;
  invulnerable: boolean;
  roomIndex: number;
  roomsTotal: number;
  roomName: string;
  roomsCleared: number;
  enemiesLeft: number;
  locked: boolean;
  bossActive: boolean;
  bossHp: number;
  bossMaxHp: number;
  patternKind: PatternKind;
  patternPhase: PatternPhase;
  patternCycle: number;
  hits: number;
  grazes: number;
  perfectDodges: number;
  dodges: number;
  accuracy: number;
  enemiesDefeated: number;
  seedLabel: string;
  mode: GameMode;
  floor: number;
  floorTotal: number | null;
  floorsCleared: number;
  weeklyWeek: string;
  weeklySeedLabel: string;
  telemetry: TelemetrySnapshot;
  configSource: "default" | "remote";
  configVersion: number;
  configPending: boolean;
  pendingVersion: number;
};

const INITIAL_HUD: HudState = {
  playerHp: DEFAULT_CONFIG.player.maxHp,
  playerMaxHp: DEFAULT_CONFIG.player.maxHp,
  elapsed: 0,
  rollCharge: 1,
  rollReady: true,
  invulnerable: false,
  roomIndex: 1,
  roomsTotal: 4,
  roomName: "Open arena",
  roomsCleared: 0,
  enemiesLeft: 0,
  locked: false,
  bossActive: false,
  bossHp: 0,
  bossMaxHp: DEFAULT_CONFIG.boss.maxHp,
  patternKind: "radial",
  patternPhase: "idle",
  patternCycle: 1,
  hits: 0,
  grazes: 0,
  perfectDodges: 0,
  dodges: 0,
  accuracy: 0,
  enemiesDefeated: 0,
  seedLabel: "—",
  mode: "story",
  floor: 1,
  floorTotal: 1,
  floorsCleared: 0,
  weeklyWeek: "—",
  weeklySeedLabel: "—",
  telemetry: telemetry.getSnapshot(),
  configSource: "default",
  configVersion: 0,
  configPending: false,
  pendingVersion: 0,
};

function formatTime(seconds: number): string {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  return `${String(minutes).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function round(value: number, digits = 2): number {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

function phaseLabel(phase: PatternPhase): string {
  if (phase === "windup") return "Wind-up";
  if (phase === "firing") return "Volley";
  return "Reading";
}

function telemetryPill(snapshot: TelemetrySnapshot): string {
  switch (snapshot.status) {
    case "synced":
      return "Telemetry synced";
    case "syncing":
      return "Linking telemetry";
    case "queued":
      return `Telemetry queued · ${snapshot.queuedCount}`;
    case "local":
      return "Local playtest";
    default:
      return "Telemetry ready";
  }
}

function telemetryValue(snapshot: TelemetrySnapshot): string {
  switch (snapshot.status) {
    case "synced":
      return "Synced";
    case "syncing":
      return "Linking";
    case "queued":
      return `Queued (${snapshot.queuedCount})`;
    case "local":
      return "Local only";
    default:
      return "Ready";
  }
}

function configValue(hud: HudState): string {
  if (hud.configPending) return `v${hud.pendingVersion} ready`;
  if (hud.configSource === "remote") return `Synced v${hud.configVersion}`;
  return "Local defaults";
}

function shortSession(sessionId: string): string {
  if (!sessionId) return "—";
  return sessionId.replace(/-/g, "").slice(0, 8).toUpperCase();
}

function shortSeed(seed: string): string {
  const trimmed = seed.trim();
  if (!trimmed) return "—";
  return trimmed.length > 12 ? `${trimmed.slice(0, 12)}…` : trimmed;
}

function summaryPayload(
  state: RoomCombatState,
  pattern: PatternState,
  configVersion: number,
  configSource: "default" | "remote",
  extra: Record<string, unknown> = {},
): Record<string, unknown> {
  const shots = state.stats.shotsFired;
  const clearedRooms = state.rooms.filter((room) => room.cleared).length;
  return {
    result: state.status,
    seed: state.seed,
    duration_sec: round(state.elapsed, 2),
    rooms_cleared: clearedRooms,
    rooms_total: state.rooms.length,
    exit_room_cleared:
      state.rooms.find((room) => room.id === state.exitRoomId)?.cleared ?? false,
    boss_hp_remaining: Math.ceil(state.boss.hp),
    boss_max_hp: state.boss.maxHp,
    player_hp_remaining: Math.ceil(state.player.hp),
    damage_dealt: Math.round(state.stats.damageDealt),
    damage_taken: Math.round(state.stats.damageTaken),
    hits_taken: state.stats.hitsTaken,
    enemies_defeated: state.stats.enemiesDefeated,
    barrels_broken: state.stats.barrelsBroken,
    tables_flipped: state.stats.tablesFlipped,
    room_transitions: state.stats.roomTransitions,
    shots_fired: shots,
    shots_hit: state.stats.shotsHit,
    accuracy: round(shots > 0 ? state.stats.shotsHit / shots : 0, 3),
    dodges: state.stats.dodges,
    perfect_dodges: state.stats.perfectDodges,
    grazes: state.stats.grazes,
    boss_bullets_spawned: state.stats.bossBulletsSpawned,
    enemy_bullets_spawned: state.stats.enemyBulletsSpawned,
    pattern_cycle: pattern.cycle,
    patterns_completed: Math.max(0, pattern.cycle - 1),
    config_version: configVersion,
    config_source: configSource,
    ...extra,
  };
}

function Sigil({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 48 48"
      className={className}
      aria-hidden="true"
      fill="none"
    >
      <circle
        cx="24"
        cy="24"
        r="21"
        stroke="currentColor"
        strokeOpacity="0.25"
      />
      <path
        d="M24 7c9.4 0 17 7.6 17 17 0 7.2-5.8 13-13 13-5 0-9-4-9-9 0-3.4 2.7-6.1 6.1-6.1 2.2 0 4 1.8 4 4"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
      />
      <path
        d="M7 24h4M37 24h4M24 7v4M24 37v4"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
        strokeOpacity="0.7"
      />
      <circle cx="29.1" cy="25.9" r="1.7" fill="currentColor" />
    </svg>
  );
}

export default function GameCanvas() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const inputRef = useRef<InputHandler | null>(null);
  const rendererRef = useRef<PixiRenderer | null>(null);

  const [screen, setScreenState] = useState<Screen>("intro");
  const screenRef = useRef<Screen>("intro");
  const [seedInput, setSeedInput] = useState("");
  const [mode, setModeState] = useState<GameMode>("story");
  const modeRef = useRef<GameMode>("story");
  const [weekly, setWeekly] = useState<WeeklyChallenge | null>(null);
  const weeklyRef = useRef<WeeklyChallenge | null>(null);
  const [saveView, setSaveView] = useState(() => playerSave.getSnapshot());
  const [leaderboard, setLeaderboard] = useState<LeaderboardSnapshot>(() =>
    weeklyLeaderboard.getSnapshot(),
  );
  const [rewardNote, setRewardNote] = useState("");

  const runRef = useRef<RunState | null>(null);
  const runConfigRef = useRef<GameConfig>(DEFAULT_CONFIG);
  const rewardTimerRef = useRef(0);

  const simRef = useRef<RoomCombatState>(createRoomCombatState(DEFAULT_CONFIG));
  const patternRef = useRef<PatternState>(createPatternState(DEFAULT_CONFIG));
  const configRef = useRef<GameConfig>(DEFAULT_CONFIG);
  const configSourceRef = useRef<"default" | "remote">("default");
  const configVersionRef = useRef(0);
  const pendingConfigRef = useRef<{ config: GameConfig; version: number } | null>(
    null,
  );

  const effectsRef = useRef<Effects>(createEffects());
  const audioRef = useRef<AudioManager | null>(null);
  if (!audioRef.current) audioRef.current = new AudioManager();
  const combatTelemetryRef = useRef(createCombatTelemetry());
  const [debugSnapshot, setDebugSnapshot] = useState<DebugSnapshot | null>(null);
  const trailRef = useRef<TrailPoint[]>([]);
  const shakeRef = useRef(0);
  const hitstopRef = useRef(0);
  const prevShotsRef = useRef(0);
  const rollDustClockRef = useRef(0);
  const endAtRef = useRef(0);
  const endedAtRef = useRef(0);

  const [hud, setHud] = useState<HudState>(INITIAL_HUD);

  const setScreen = useCallback((next: Screen) => {
    screenRef.current = next;
    setScreenState(next);
  }, []);

  const chooseMode = useCallback((next: GameMode) => {
    modeRef.current = next;
    setModeState(next);
  }, []);

  const buyUpgrade = useCallback((id: UpgradeId) => {
    const activeMode = modeRef.current;
    playerSave.update((save) => purchaseUpgrade(save, activeMode, id).save);
  }, []);

  const buildHud = useCallback(
    (state: RoomCombatState, pattern: PatternState, cfg: GameConfig): HudState => {
      const pending = pendingConfigRef.current;
      const shots = state.stats.shotsFired;
      const room = currentRoom(state);
      const bossActive = isBossActive(state, room);
      const roomIndex = Math.max(
        1,
        state.rooms.findIndex((entry) => entry.id === room.id) + 1,
      );
      const roomsCleared = state.rooms.filter((entry) => entry.cleared).length;
      const enemiesLeft =
        state.enemies.filter((enemy) => enemy.hp > 0).length +
        (bossActive ? 1 : 0);
      const run = runRef.current;
      const activeMode = run?.mode ?? modeRef.current;
      const floor = run?.floor ?? 1;
      const floorTotal =
        run !== null ? run.floorTotal : activeMode === "story" ? 1 : null;
      const floorsCleared = run
        ? run.mode === "tower"
          ? run.log.length
          : run.mode === "endless"
            ? Math.max(0, run.floor - (state.status === "defeat" ? 1 : 0))
            : state.status === "victory"
              ? 1
              : 0
        : 0;
      const activeWeekly = run?.weekly ?? weeklyRef.current;
      return {
        playerHp: Math.max(0, Math.ceil(state.player.hp)),
        playerMaxHp: state.player.maxHp,
        elapsed: state.elapsed,
        rollCharge: clamp01(
          1 -
            state.player.rollCooldown /
              Math.max(0.001, cfg.player.rollCooldown),
        ),
        rollReady: state.player.rollCooldown <= 0.001,
        invulnerable: state.player.iFrameTimer > 0,
        roomIndex,
        roomsTotal: state.rooms.length,
        roomName: templateLabel(room.template),
        roomsCleared,
        enemiesLeft,
        locked: room.doors.some((door) => door.locked),
        bossActive,
        bossHp: bossActive ? Math.max(0, Math.ceil(state.boss.hp)) : 0,
        bossMaxHp: state.boss.maxHp,
        patternKind: pattern.kind,
        patternPhase: pattern.phase,
        patternCycle: pattern.cycle,
        hits: state.stats.hitsTaken,
        grazes: state.stats.grazes,
        perfectDodges: state.stats.perfectDodges,
        dodges: state.stats.dodges,
        accuracy: shots > 0 ? state.stats.shotsHit / shots : 0,
        enemiesDefeated: state.stats.enemiesDefeated,
        seedLabel: state.seed,
        mode: activeMode,
        floor,
        floorTotal,
        floorsCleared,
        weeklyWeek: activeWeekly?.weekKey ?? "—",
        weeklySeedLabel: activeWeekly?.seed ?? "—",
        telemetry: telemetry.getSnapshot(),
        configSource: configSourceRef.current,
        configVersion: configVersionRef.current,
        configPending: pending !== null,
        pendingVersion: pending?.version ?? 0,
      };
    },
    [],
  );

  const beginFloor = useCallback(
    (
      run: RunState,
      floor: number,
      carry: {
        hp: number;
        elapsed: number;
        stats: RoomCombatState["stats"];
      } | null,
    ): RoomCombatState => {
      run.floor = floor;
      if (run.mode === "tower" && run.weekly) {
        run.combatRng = towerFloorRng(run.weekly.seed, floor, "combat");
        run.lootRng = towerFloorRng(run.weekly.seed, floor, "loot");
        run.floorSeed = towerFloorSeed(run.weekly.seed, floor);
      } else {
        run.combatRng = run.rng.rng;
        run.lootRng = run.rng.rng;
        run.floorSeed =
          floor === 1 && run.seedText.length > 0
            ? run.seedText
            : randomSeed(run.rng.rng);
      }

      // Only the active mode's bonuses apply here. Tower gets none.
      const cfg = applyModeBonuses(
        configRef.current,
        getModeBonuses(playerSave.getSave(), run.mode),
      );
      const state = createRoomCombatState(cfg, run.floorSeed, run.combatRng);
      const pattern = createPatternState(cfg);
      if (carry) {
        state.elapsed = carry.elapsed;
        const heal = Math.round(state.player.maxHp * 0.25);
        state.player.hp = Math.min(state.player.maxHp, carry.hp + heal);
        state.stats = { ...carry.stats };
      }
      runConfigRef.current = cfg;
      simRef.current = state;
      patternRef.current = pattern;
      combatTelemetryRef.current = createCombatTelemetry();
      syncTelemetryStats(combatTelemetryRef.current, state.stats);
      trailRef.current = [];
      hitstopRef.current = 0;
      prevShotsRef.current = 0;
      rollDustClockRef.current = 0;
      setHud(buildHud(state, pattern, cfg));
      return state;
    },
    [buildHud],
  );

  const startRun = useCallback(() => {
    const pending = pendingConfigRef.current;
    if (pending) {
      configRef.current = pending.config;
      configSourceRef.current = "remote";
      configVersionRef.current = pending.version;
      pendingConfigRef.current = null;
    }

    const runMode = modeRef.current;
    const seedText = seedInput.trim();
    const challenge =
      runMode === "tower" ? (weeklyRef.current ?? localWeeklyChallenge()) : null;
    const rngInfo = createModeRng(runMode, {
      seed: runMode === "tower" ? null : seedText.length > 0 ? seedText : null,
      weeklySeed: challenge?.seed ?? null,
    });
    const run: RunState = {
      mode: runMode,
      floor: 1,
      floorTotal:
        runMode === "tower"
          ? (challenge?.floorCount ?? 8)
          : runMode === "story"
            ? 1
            : null,
      weekly: challenge,
      seedText,
      rng: rngInfo,
      combatRng: rngInfo.rng,
      lootRng: rngInfo.rng,
      floorSeed: "",
      log: [],
    };
    runRef.current = run;
    effectsRef.current = createEffects();
    trailRef.current = [];
    shakeRef.current = 0;
    endAtRef.current = 0;
    endedAtRef.current = 0;
    setRewardNote("");
    if (rewardTimerRef.current) {
      window.clearTimeout(rewardTimerRef.current);
      rewardTimerRef.current = 0;
    }
    inputRef.current?.reset();

    const state = beginFloor(run, 1, null);
    setScreen("playing");

    void telemetry.logEvent("run_start", {
      mode: run.mode,
      seed: state.seed,
      seeded: run.mode === "tower" ? true : seedText.length > 0,
      rng_kind: rngInfo.kind,
      weekly_seed: challenge?.seed ?? null,
      week_key: challenge?.weekKey ?? null,
      floor_total: run.floorTotal,
      config_source: configSourceRef.current,
      config_version: configVersionRef.current,
      rooms_total: state.rooms.length,
      boss_max_hp: runConfigRef.current.boss.maxHp,
      templates: state.rooms.map((room) => room.template),
    });
  }, [beginFloor, seedInput, setScreen]);

  // Supabase config sync: on mount and every 20 seconds.
  useEffect(() => {
    telemetry.init();
    let cancelled = false;

    const syncConfig = async () => {
      const result = await telemetry.fetchConfig();
      if (cancelled || result.source !== "remote") return;

      const activeVersion =
        configSourceRef.current === "remote" ? configVersionRef.current : null;
      const pending = pendingConfigRef.current;

      if (pending && pending.version === result.version) return;
      if (!pending && activeVersion === result.version) return;

      if (screenRef.current === "intro") {
        configRef.current = result.config;
        configSourceRef.current = "remote";
        configVersionRef.current = result.version;
        pendingConfigRef.current = null;
        const idleState = createRoomCombatState(result.config);
        const idlePattern = createPatternState(result.config);
        simRef.current = idleState;
        patternRef.current = idlePattern;
        setHud(buildHud(idleState, idlePattern, result.config));
      } else {
        pendingConfigRef.current = {
          config: result.config,
          version: result.version,
        };
        setHud(
          buildHud(
            simRef.current,
            patternRef.current,
            runRef.current ? runConfigRef.current : configRef.current,
          ),
        );
      }
    };

    void syncConfig();
    const timer = window.setInterval(() => {
      void syncConfig();
    }, 20000);

    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [buildHud]);

  // Offline-first progression, weekly challenge and leaderboard clients.
  useEffect(() => {
    playerSave.init();
    weeklyLeaderboard.init();
    setSaveView(playerSave.getSnapshot());
    setLeaderboard(weeklyLeaderboard.getSnapshot());
    const unsubscribeSave = playerSave.subscribe((snapshot) =>
      setSaveView(snapshot),
    );
    const unsubscribeBoard = weeklyLeaderboard.subscribe((snapshot) =>
      setLeaderboard(snapshot),
    );

    let cancelled = false;
    const earlyWeekly = getCachedWeeklyChallenge() ?? localWeeklyChallenge();
    weeklyRef.current = earlyWeekly;
    setWeekly(earlyWeekly);

    const loadWeekly = async () => {
      const fresh = await fetchWeeklyChallenge();
      if (cancelled) return;
      weeklyRef.current = fresh;
      setWeekly(fresh);
    };
    void loadWeekly();
    const weeklyTimer = window.setInterval(() => {
      void loadWeekly();
    }, 15 * 60 * 1000);

    return () => {
      cancelled = true;
      unsubscribeSave();
      unsubscribeBoard();
      window.clearInterval(weeklyTimer);
      if (rewardTimerRef.current) {
        window.clearTimeout(rewardTimerRef.current);
        rewardTimerRef.current = 0;
      }
    };
  }, []);

  // Create the Pixi renderer once per mount.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let cancelled = false;
    let created: PixiRenderer | null = null;

    const start = async () => {
      // Yield first so React Strict Mode's mount/unmount cycle settles
      // before a WebGL context is attached to the canvas.
      await Promise.resolve();
      if (cancelled) return;
      const renderer = await PixiRenderer.create(canvas);
      if (cancelled) {
        renderer.destroy();
        return;
      }
      created = renderer;
      rendererRef.current = renderer;
    };

    void start().catch((error) => {
      console.error(
        "[shell-and-shadow] Pixi renderer failed to start.",
        error,
      );
    });

    return () => {
      cancelled = true;
      if (rendererRef.current === created) rendererRef.current = null;
      if (created) {
        created.destroy();
        created = null;
      }
    };
  }, []);

  // Attach input only during active play.
  useEffect(() => {
    if (screen !== "playing") return;
    const canvas = canvasRef.current;
    if (!canvas) return;

    const handler = new InputHandler();
    handler.attach(canvas);
    inputRef.current = handler;

    return () => {
      handler.detach();
      if (inputRef.current === handler) inputRef.current = null;
    };
  }, [screen]);

  // Enter/Space starts a run from the intro and result screens.
  useEffect(() => {
    if (screen === "playing") return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "BUTTON")
      ) {
        return;
      }
      if (event.code === "Enter" || event.code === "Space") {
        event.preventDefault();
        startRun();
      }
    };
    window.addEventListener("keydown", onKey, { passive: false });
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, startRun]);

  // Main loop: input -> pure room combat -> Pixi render.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    let raf = 0;
    let last = performance.now();
    let hudClock = 0;
    let wasRolling = false;
    let fpsSmooth = 60;
    const debugAllowed = isDebugEnabled(
      typeof window !== "undefined" ? window.location.search : "",
      process.env.NODE_ENV === "production",
    );

    const handleCombatEvents = (
      events: RoomCombatEvent[],
      state: RoomCombatState,
    ) => {
      const effects = effectsRef.current;
      const room = currentRoom(state);

      for (const event of events) {
        recordCombatTelemetry(
          combatTelemetryRef.current,
          event,
          state.elapsed,
        );
        switch (event.type) {
          case "dodge":
            shakeRef.current = Math.max(shakeRef.current, 1);
            addSparks(effects, event.x, event.y, 7, {
              colors: DUST_COLORS,
              speedMin: 14,
              speedMax: 70,
              life: 0.3,
              sizeMin: 0.6,
              sizeMax: 1.4,
              drag: 3.4,
            });
            void telemetry.logEvent("dodge", {
              at_sec: round(state.elapsed),
              room: room.id,
              direction: `${round(event.dirX, 2)},${round(event.dirY, 2)}`,
            });
            break;

          case "graze":
            addSparks(effects, event.x, event.y, 2, {
              colors: [0xffe4b2, 0xe8b86c],
              speedMin: 12,
              speedMax: 55,
              life: 0.22,
              sizeMin: 0.4,
              sizeMax: 1,
            });
            break;

          case "perfect-dodge":
            shakeRef.current = Math.max(shakeRef.current, 1.6);
            addGlow(effects, {
              x: event.x,
              y: event.y,
              r: 26,
              color: 0xffe6b0,
              alpha: 0.5,
              maxLife: 0.22,
            });
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 8,
              r1: 44,
              maxLife: 0.36,
              color: 0xffe6b0,
              alpha: 0.85,
              width: 1.6,
            });
            addSparks(effects, event.x, event.y, 9, {
              colors: [0xfff4dc, 0xffe4b2],
              speedMin: 25,
              speedMax: 110,
              life: 0.32,
              sizeMin: 0.6,
              sizeMax: 1.5,
            });
            void telemetry.logEvent("perfect_dodge", {
              at_sec: round(state.elapsed),
              room: room.id,
            });
            break;

          case "player-hit":
            hitstopRef.current = Math.max(hitstopRef.current, 0.06);
            shakeRef.current = Math.max(shakeRef.current, 6);
            audioRef.current?.play("player-hit");
            addDamageNumber(effects, event.x, event.y - 14, event.damage);
            addGlow(effects, {
              x: event.x,
              y: event.y,
              r: 32,
              color: 0xff6c5c,
              alpha: 0.55,
              maxLife: 0.22,
            });
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 9,
              r1: 40,
              maxLife: 0.36,
              color: 0xff6c5c,
              alpha: 0.9,
              width: 2.4,
            });
            addSparks(effects, event.x, event.y, 12, {
              colors: [0xff7a5c, 0xffb9a5, 0xfff0e2, 0x6e7f82],
              speedMin: 36,
              speedMax: 170,
              life: 0.42,
              sizeMin: 0.7,
              sizeMax: 2,
            });
            void telemetry.logEvent("player_hit", {
              at_sec: round(state.elapsed),
              room: room.id,
              source: event.source,
              damage: event.damage,
              hp_after: Math.ceil(event.hpAfter),
            });
            break;

          case "enemy-hit": {
            const critical = event.critical === true;
            audioRef.current?.play("enemy-hit");
            addDamageNumber(effects, event.x, event.y - 12, event.damage, critical);
            addGlow(effects, {
              x: event.x,
              y: event.y,
              r: critical ? 16 : 10,
              color: critical ? 0xffe6a8 : 0xffd792,
              alpha: critical ? 0.55 : 0.36,
              maxLife: critical ? 0.12 : 0.08,
            });
            addSparks(effects, event.x, event.y, critical ? 6 : 3, {
              colors: critical
                ? [0xfff4dc, 0xffd07a, 0xff8a5c]
                : [0xffe4b2, 0xe8b86c, 0xfff7e6],
              speedMin: critical ? 40 : 25,
              speedMax: critical ? 150 : 100,
              life: critical ? 0.3 : 0.22,
              sizeMin: 0.5,
              sizeMax: critical ? 1.8 : 1.4,
            });
            break;
          }

          case "enemy-killed":
            hitstopRef.current = Math.max(hitstopRef.current, 0.05);
            shakeRef.current = Math.max(shakeRef.current, 2.2);
            audioRef.current?.play("enemy-death");
            addGlow(effects, {
              x: event.x,
              y: event.y,
              r: 30,
              color: 0xff8a5c,
              alpha: 0.5,
              maxLife: 0.24,
            });
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 6,
              r1: 32,
              maxLife: 0.36,
              color: 0xffe6b0,
              alpha: 0.7,
              width: 1.6,
            });
            addSparks(effects, event.x, event.y, 10, {
              colors: [0xff7a5c, 0xffd792, 0xfff4dc, 0x6e7f82],
              speedMin: 32,
              speedMax: 170,
              life: 0.46,
              sizeMin: 0.8,
              sizeMax: 2.2,
              drag: 2,
            });
            void telemetry.logEvent("enemy_killed", {
              at_sec: round(state.elapsed),
              room: room.id,
              kind: event.kind,
            });
            break;

          case "boss-hit":
            hitstopRef.current = Math.max(hitstopRef.current, 0.03);
            audioRef.current?.play("enemy-hit");
            addDamageNumber(
              effects,
              event.x,
              event.y - 14,
              event.damage,
              event.critical === true,
            );
            addGlow(effects, {
              x: event.x,
              y: event.y,
              r: 13,
              color: 0xffb066,
              alpha: 0.42,
              maxLife: 0.1,
            });
            addSparks(effects, event.x, event.y, 4, {
              colors: [0xffe4b2, 0xe8b86c, 0xfff7e6],
              speedMin: 30,
              speedMax: 120,
              life: 0.26,
              sizeMin: 0.6,
              sizeMax: 1.6,
            });
            break;

          case "prop-hit":
            addSparks(effects, event.x, event.y, 5, {
              colors: [0xb08050, 0xe0b47a, 0xffe6b0],
              speedMin: 25,
              speedMax: 110,
              life: 0.3,
              sizeMin: 0.4,
              sizeMax: 1.2,
            });
            break;

          case "prop-destroyed":
            hitstopRef.current = Math.max(hitstopRef.current, 0.035);
            shakeRef.current = Math.max(shakeRef.current, 2.4);
            audioRef.current?.play("prop-destroy");
            addGlow(effects, {
              x: event.x,
              y: event.y,
              r: 30,
              color: 0xffb07a,
              alpha: 0.5,
              maxLife: 0.24,
            });
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 4,
              r1: 28,
              maxLife: 0.34,
              color: 0xffb07a,
              alpha: 0.75,
              width: 1.8,
            });
            addSparks(effects, event.x, event.y, 14, {
              colors: [0xd9a05a, 0xffd28a, 0x6e5a4a, 0xfff0d0],
              speedMin: 30,
              speedMax: 165,
              life: 0.5,
              sizeMin: 0.7,
              sizeMax: 2.2,
              drag: 2.1,
            });
            void telemetry.logEvent("prop_destroyed", {
              at_sec: round(state.elapsed),
              room: room.id,
              kind: event.kind,
            });
            break;

          case "table-flipped":
            shakeRef.current = Math.max(shakeRef.current, 1.4);
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 4,
              r1: 20,
              maxLife: 0.26,
              color: 0xe8b86c,
              alpha: 0.55,
              width: 1.2,
            });
            addSparks(effects, event.x, event.y, 7, {
              colors: [0xb08050, 0xe0b47a, 0xffe6b0],
              speedMin: 18,
              speedMax: 80,
              life: 0.3,
              sizeMin: 0.4,
              sizeMax: 1.2,
            });
            void telemetry.logEvent("table_flipped", {
              at_sec: round(state.elapsed),
              room: room.id,
            });
            break;

          case "room-entered":
            trailRef.current = [];
            addSparks(effects, state.player.x, state.player.y, 4, {
              colors: DUST_COLORS,
              speedMin: 12,
              speedMax: 38,
              life: 0.32,
              sizeMin: 0.5,
              sizeMax: 1.3,
              drag: 3.4,
            });
            addRing(effects, {
              x: state.player.x,
              y: state.player.y,
              r0: 8,
              r1: 52,
              maxLife: 0.45,
              color: 0xffe6b0,
              alpha: 0.55,
              width: 1.4,
            });
            void telemetry.logEvent("room_entered", {
              at_sec: round(state.elapsed),
              room: event.roomId,
              template: event.template,
              locked: event.locked,
            });
            break;

          case "wave-spawned":
            shakeRef.current = Math.max(shakeRef.current, 1.4);
            void telemetry.logEvent("wave_spawned", {
              at_sec: round(state.elapsed),
              room: event.roomId,
              count: event.count,
              boss: event.boss,
            });
            break;

          case "room-cleared":
            shakeRef.current = Math.max(shakeRef.current, 1.6);
            audioRef.current?.play("room-clear");
            addRing(effects, {
              x: state.player.x,
              y: state.player.y,
              r0: 12,
              r1: 110,
              maxLife: 0.6,
              color: 0xffd792,
              alpha: 0.7,
              width: 2,
            });
            void telemetry.logEvent("room_cleared", {
              at_sec: round(state.elapsed),
              room: event.roomId,
              rooms_cleared: state.rooms.filter((entry) => entry.cleared)
                .length,
            });
            {
              const run = runRef.current;
              if (run) {
                // Loot uses the mode's loot stream, never gameplay state.
                const reward = rollChestReward({
                  mode: run.mode,
                  rng: run.lootRng,
                  save: playerSave.getSave(),
                  floor: run.floor,
                  weekly: run.weekly
                    ? {
                        weekKey: run.weekly.weekKey,
                        seed: run.weekly.seed,
                        itemPool: run.weekly.itemPool,
                        artifactPool: run.weekly.artifactPool,
                      }
                    : null,
                });
                playerSave.update((save) =>
                  applyChestReward(save, run.mode, reward),
                );
                setRewardNote(describeChestReward(reward));
                if (rewardTimerRef.current) {
                  window.clearTimeout(rewardTimerRef.current);
                }
                rewardTimerRef.current = window.setTimeout(() => {
                  setRewardNote("");
                  rewardTimerRef.current = 0;
                }, 2600);
                void telemetry.logEvent("chest_reward", {
                  mode: run.mode,
                  floor: run.floor,
                  reward: reward.type,
                });
              }
            }
            break;

          case "bullet-blocked":
            addSparks(effects, event.x, event.y, 2, {
              colors: [0x9fb6b2, 0xe8b86c],
              speedMin: 10,
              speedMax: 45,
              life: 0.2,
              sizeMin: 0.4,
              sizeMax: 1,
            });
            break;

          case "victory":
            hitstopRef.current = Math.max(hitstopRef.current, 0.09);
            shakeRef.current = Math.max(shakeRef.current, 9);
            addGlow(effects, {
              x: event.x,
              y: event.y,
              r: 64,
              color: 0xffb066,
              alpha: 0.55,
              maxLife: 0.5,
            });
            addGlow(effects, {
              x: event.x,
              y: event.y,
              r: 30,
              color: 0xff8a64,
              alpha: 0.5,
              maxLife: 0.34,
            });
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 16,
              r1: 170,
              maxLife: 0.95,
              color: 0xffd692,
              alpha: 0.9,
              width: 3,
            });
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 8,
              r1: 120,
              maxLife: 0.72,
              color: 0xff7a5c,
              alpha: 0.75,
              width: 2,
            });
            addSparks(effects, event.x, event.y, 36, {
              colors: [0xffd792, 0xff8a64, 0xfff4dc, 0xe8b86c, 0xff6b7c],
              speedMin: 50,
              speedMax: 260,
              life: 1.05,
              sizeMin: 0.9,
              sizeMax: 3,
              drag: 1.7,
            });
            break;

          case "defeat":
            shakeRef.current = Math.max(shakeRef.current, 8);
            addGlow(effects, {
              x: event.x,
              y: event.y,
              r: 44,
              color: 0xff5c5c,
              alpha: 0.5,
              maxLife: 0.34,
            });
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 8,
              r1: 90,
              maxLife: 0.7,
              color: 0xff5c5c,
              alpha: 0.85,
              width: 2.6,
            });
            addSparks(effects, event.x, event.y, 22, {
              colors: [0xff7a5c, 0xffc6b4, 0x8d9a9c, 0xfff4e6],
              speedMin: 35,
              speedMax: 210,
              life: 0.9,
              sizeMin: 0.8,
              sizeMax: 2.6,
            });
            break;
        }
      }

    };

    const handlePatternEvents = (
      events: PatternEvent[],
      state: RoomCombatState,
      pattern: PatternState,
    ) => {
      const effects = effectsRef.current;
      const boss = state.boss;
      const cfg = configRef.current;

      for (const event of events) {
        if (event.type === "pattern-start") {
          const progress = clamp01(
            pattern.timer / Math.max(0.001, pattern.phaseTotal),
          );
          addGlow(effects, {
            x: boss.x,
            y: boss.y,
            r: 26,
            color: event.pattern === "radial" ? 0xff8460 : 0xff5c7c,
            alpha: 0.36,
            maxLife: 0.3,
          });
          addRing(effects, {
            x: boss.x,
            y: boss.y,
            r0: boss.radius + 18,
            r1: boss.radius + 36,
            maxLife: 0.5,
            color: event.pattern === "radial" ? 0xff8460 : 0xff5c7c,
            alpha: 0.6,
            width: 1.4,
          });
          void telemetry.logEvent("pattern_start", {
            pattern: event.pattern,
            cycle: event.cycle,
            at_sec: round(state.elapsed),
            boss_hp_ratio: round(boss.hp / Math.max(1, boss.maxHp), 3),
            windup_sec: round(
              (event.pattern === "radial"
                ? cfg.patterns.radial.windup
                : cfg.patterns.burst.windup) * progress,
              2,
            ),
          });
        } else if (event.type === "volley") {
          if (event.pattern === "radial") {
            shakeRef.current = Math.max(shakeRef.current, 1.2);
            addGlow(effects, {
              x: boss.x,
              y: boss.y,
              r: 42,
              color: 0xff7e5c,
              alpha: 0.34,
              maxLife: 0.18,
            });
            addRing(effects, {
              x: boss.x,
              y: boss.y,
              r0: boss.radius + 12,
              r1: 150,
              maxLife: 0.5,
              color: 0xff7e5c,
              alpha: 0.5,
              width: 1.6,
              delay: 0.2,
            });
          } else {
            shakeRef.current = Math.max(shakeRef.current, 1.2);
            for (const turret of turretPositions(boss)) {
              addGlow(effects, {
                x: turret.x,
                y: turret.y,
                r: 14,
                color: 0xff607c,
                alpha: 0.55,
                maxLife: 0.1,
              });
              addRing(effects, {
                x: turret.x,
                y: turret.y,
                r0: 6,
                r1: 22,
                maxLife: 0.22,
                color: 0xff607c,
                alpha: 0.7,
                width: 1.4,
              });
              addSparks(effects, turret.x, turret.y, 3, {
                colors: [0xff8a9c, 0xffd0c6],
                speedMin: 20,
                speedMax: 90,
                life: 0.24,
                sizeMin: 0.5,
                sizeMax: 1.4,
              });
            }
          }
        }
      }
    };

    const finishRun = (
      state: RoomCombatState,
      pattern: PatternState,
      outcome: "victory" | "defeat",
    ) => {
      inputRef.current?.detach();
      inputRef.current = null;
      endAtRef.current = performance.now() + 1200;
      endedAtRef.current = performance.now();
      const run = runRef.current;
      const activeCfg = run ? runConfigRef.current : configRef.current;
      let extra: Record<string, unknown> = {};

      if (run) {
        const durationMs = Math.max(0, Math.round(state.elapsed * 1000));
        let floorReached = 0;
        if (run.mode === "story") {
          floorReached = outcome === "victory" ? 1 : 0;
        } else if (run.mode === "tower") {
          floorReached = run.log.length;
        } else {
          floorReached = Math.max(
            0,
            run.floor - (outcome === "defeat" ? 1 : 0),
          );
        }

        playerSave.update((save) =>
          recordRunFinished(save, run.mode, {
            completed: outcome === "victory",
            floorReached,
            durationMs,
            weekKey: run.weekly?.weekKey ?? null,
          }),
        );

        if (run.mode === "tower" && run.weekly && floorReached > 0) {
          weeklyLeaderboard.submit({
            weekKey: run.weekly.weekKey,
            seed: run.weekly.seed,
            floorReached,
            durationMs,
            floorCount: run.weekly.floorCount,
            minStageMs: run.weekly.minStageMs,
            validation: buildWeeklyValidation(run.weekly.seed, run.log),
          });
        }

        extra = {
          mode: run.mode,
          floor_reached: floorReached,
          weekly_seed: run.weekly?.seed ?? null,
          week_key: run.weekly?.weekKey ?? null,
        };
      }

      setHud(buildHud(state, pattern, activeCfg));
      void telemetry.logEvent(
        "run_end",
        summaryPayload(
          state,
          pattern,
          configVersionRef.current,
          configSourceRef.current,
          extra,
        ),
      );
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.033, Math.max(0.001, (now - last) / 1000));
      last = now;
      fpsSmooth += (1 / dt - fpsSmooth) * 0.05;

      const currentScreen = screenRef.current;
      const cfg = runRef.current ? runConfigRef.current : configRef.current;

      if (currentScreen !== "playing") wasRolling = false;
      if (currentScreen === "playing") {
        if (simRef.current.status === "playing") {
          if (hitstopRef.current > 0) {
            // Hitstop: 2-3 frames of frozen action on heavy hits.
            hitstopRef.current = Math.max(0, hitstopRef.current - dt);
          } else {
            const handler = inputRef.current;
            const snapshot = handler
              ? handler.getSnapshot()
              : { moveX: 0, moveY: 0, attack: false };
            const rollDir = handler ? handler.consumeRoll() : null;

            const result = stepRoomCombat(
              simRef.current,
              patternRef.current,
              {
                moveX: snapshot.moveX,
                moveY: snapshot.moveY,
                attack: snapshot.attack,
                rollDir,
              },
              dt,
              cfg,
              runRef.current?.combatRng ?? fallbackRng,
            );
            simRef.current = result.state;
            patternRef.current = result.pattern;
            handleCombatEvents(result.events, result.state);
            handlePatternEvents(
              result.patternEvents,
              result.state,
              result.pattern,
            );

            const state = result.state;
            const effects = effectsRef.current;
            syncTelemetryStats(combatTelemetryRef.current, state.stats);

            // Muzzle flash and sparks each time the hero fires a bolt.
            if (state.stats.shotsFired > prevShotsRef.current) {
              prevShotsRef.current = state.stats.shotsFired;
              audioRef.current?.play("weapon-fire", now);
              const p = state.player;
              const mx = p.x + p.facingX * 12;
              const my = p.y - 10 + p.facingY * 9;
              addGlow(effects, {
                x: mx,
                y: my,
                r: 9,
                color: 0xffe2a0,
                alpha: 0.6,
                maxLife: 0.07,
              });
              addSparks(effects, mx, my, 2, {
                colors: [0xfff4dc, 0xffd07a],
                speedMin: 30,
                speedMax: 90,
                life: 0.12,
                sizeMin: 0.5,
                sizeMax: 1.2,
                drag: 4,
              });
            }

            // Roll dust at the feet, plus a small landing puff.
            const rollingNow = state.player.rollTimer > 0;
            if (rollingNow) {
              rollDustClockRef.current -= dt;
              if (rollDustClockRef.current <= 0) {
                rollDustClockRef.current = 0.05;
                addSparks(
                  effects,
                  state.player.x - state.player.rollDirX * 5,
                  state.player.y - state.player.rollDirY * 5,
                  1,
                  {
                    colors: DUST_COLORS,
                    speedMin: 8,
                    speedMax: 26,
                    life: 0.26,
                    sizeMin: 0.5,
                    sizeMax: 1.3,
                    drag: 3.5,
                  },
                );
              }
            } else {
              rollDustClockRef.current = 0;
            }
            if (wasRolling && !rollingNow) {
              addSparks(effects, state.player.x, state.player.y, 5, {
                colors: DUST_COLORS,
                speedMin: 14,
                speedMax: 46,
                life: 0.3,
                sizeMin: 0.5,
                sizeMax: 1.4,
                drag: 3.4,
              });
            }
            wasRolling = rollingNow;

            // Endless and Weekly Tower Climb advance to the next floor when a
            // room is cleared; Story ends on victory or defeat.
            const activeRun = runRef.current;
            const cleared =
              activeRun !== null &&
              activeRun.mode !== "story" &&
              state.status === "victory";
            if (cleared && activeRun) {
              if (activeRun.mode === "tower" && activeRun.weekly) {
                activeRun.log = appendWeeklyStage(
                  activeRun.log,
                  activeRun.weekly.seed,
                  activeRun.floor,
                  Math.round(result.state.elapsed * 1000),
                );
              }
              const total = activeRun.floorTotal;
              if (total !== null && activeRun.floor >= total) {
                finishRun(state, result.pattern, "victory");
              } else {
                const clearedFloor = activeRun.floor;
                const carry = {
                  hp: state.player.hp,
                  elapsed: state.elapsed,
                  stats: state.stats,
                };
                inputRef.current?.reset();
                wasRolling = false;
                beginFloor(activeRun, clearedFloor + 1, carry);
                void telemetry.logEvent("floor_cleared", {
                  mode: activeRun.mode,
                  floor: clearedFloor,
                  elapsed: round(state.elapsed),
                });
              }
            } else if (state.status !== "playing" && activeRun) {
              finishRun(state, result.pattern, state.status);
            }

            // Afterimages for dodges and quick movement.
            const trail = trailRef.current;
            for (const point of trail) point.life -= dt;
            while (trail.length > 0 && trail[0].life <= 0) trail.shift();
            const speed = Math.hypot(state.player.vx, state.player.vy);
            if (
              state.status === "playing" &&
              (state.player.rollTimer > 0 || speed > 80)
            ) {
              trail.push({
                x: state.player.x,
                y: state.player.y,
                life: 0.22,
                maxLife: 0.22,
                rolling: state.player.rollTimer > 0,
              });
              if (trail.length > 40) trail.shift();
            }
          }
        } else if (now >= endAtRef.current) {
          const next: Screen =
            simRef.current.status === "victory" ? "victory" : "defeat";
          setHud(
            buildHud(
            simRef.current,
            patternRef.current,
            runRef.current ? runConfigRef.current : configRef.current,
          ),
          );
          setScreen(next);
        }
      }

      updateEffects(effectsRef.current, dt);
      shakeRef.current *= Math.exp(-dt * 7.5);
      if (shakeRef.current < 0.05) shakeRef.current = 0;

      rendererRef.current?.render({
        state: simRef.current,
        pattern: patternRef.current,
        config: cfg,
        nowMs: now,
        controls: inputRef.current?.getControlsVisual() ?? IDLE_CONTROLS,
        effects: effectsRef.current,
        trail: trailRef.current,
        shake: shakeRef.current,
        screen: screenRef.current,
        endedAtMs: endedAtRef.current,
        debugRects: debugAllowed ? debugSnapshot?.collisionRects : undefined,
      });

      hudClock += dt;
      const waitingForResult =
        screenRef.current === "playing" && simRef.current.status !== "playing";
      const hudInterval = screenRef.current === "playing" ? 0.066 : 0.25;
      if (hudClock >= hudInterval && !waitingForResult) {
        hudClock = 0;
        setHud(
          buildHud(
            simRef.current,
            patternRef.current,
            runRef.current ? runConfigRef.current : configRef.current,
          ),
        );
        if (debugAllowed) {
          setDebugSnapshot(
            buildDebugSnapshot({
              state: simRef.current,
              pattern: patternRef.current,
              config: runRef.current
                ? runConfigRef.current
                : configRef.current,
              fps: fpsSmooth,
              telemetry: combatTelemetryRef.current,
            }),
          );
        }
      }
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [buildHud, setScreen]);

  const playerPercent = Math.max(
    0,
    Math.min(100, (hud.playerHp / Math.max(1, hud.playerMaxHp)) * 100),
  );
  const bossPercent = Math.max(
    0,
    Math.min(100, (hud.bossHp / Math.max(1, hud.bossMaxHp)) * 100),
  );
  const clearedPercent = Math.max(
    0,
    Math.min(100, (hud.roomsCleared / Math.max(1, hud.roomsTotal)) * 100),
  );
  const victory = screen === "victory";
  const topPercent = hud.bossActive ? bossPercent : clearedPercent;

  return (
    <main className="page">
      <div className="ambient" aria-hidden="true" />

      <header className="topbar">
        <div className="brand">
          <Sigil className="brand-mark" />
          <div className="brand-text">
            <span className="brand-name">
              Shell <i>&amp;</i> Shadow
            </span>
            <span className="brand-sub">Field test · Phase 01</span>
          </div>
        </div>
        <div className="topbar-right">
          <span className={`sync-pill ${hud.telemetry.status}`}>
            <i />
            {telemetryPill(hud.telemetry)}
          </span>
          <span className="build-tag">Build 0.2</span>
        </div>
      </header>

      <div className="workspace">
        <section className="stage-column" aria-label="Game">
          <div className="stage-shell">
            <canvas
              ref={canvasRef}
              className="game-canvas"
              aria-label="Shell and Shadow chambers. Move with the lower-left joystick or WASD. Hold the lower-right attack button to fire at the closest foe in range. Dodge with a joystick flick, a right-side swipe, Space or Shift. Doors lock until each chamber is clear."
            />

            <span className="frame-corner tl" aria-hidden="true" />
            <span className="frame-corner tr" aria-hidden="true" />
            <span className="frame-corner bl" aria-hidden="true" />
            <span className="frame-corner br" aria-hidden="true" />

            {screen !== "intro" && (
              <>
                <div className="hud hud-top">
                  <div className="boss-meter">
                    <div className="meter-head">
                      <span className="meter-name">
                        {hud.bossActive ? "The Hollow Warden" : hud.roomName}
                      </span>
                      <span className="meter-value">
                        {hud.bossActive ? (
                          <>
                            {hud.bossHp.toLocaleString()} /{" "}
                            {hud.bossMaxHp.toLocaleString()}
                          </>
                        ) : (
                          `${hud.roomsCleared} / ${hud.roomsTotal} chambers cleared`
                        )}
                      </span>
                    </div>
                    <div
                      className="bar boss-bar"
                      role="progressbar"
                      aria-label={
                        hud.bossActive ? "Warden health" : "Chambers cleared"
                      }
                      aria-valuemin={0}
                      aria-valuemax={
                        hud.bossActive ? hud.bossMaxHp : hud.roomsTotal
                      }
                      aria-valuenow={
                        hud.bossActive ? hud.bossHp : hud.roomsCleared
                      }
                    >
                      <span style={{ width: `${topPercent}%` }} />
                    </div>
                    <div className="meter-foot">
                      <span>
                        {hud.mode === "story"
                          ? `Chamber ${hud.roomIndex} of ${hud.roomsTotal}`
                          : `Floor ${hud.floor}${hud.floorTotal ? ` of ${hud.floorTotal}` : ""} · Chamber ${hud.roomIndex} of ${hud.roomsTotal}`}
                        {hud.locked ? ` · Doors locked` : " · Doors open"}
                      </span>
                      <span>Bolt Caster · 10 dmg · 0.35 s</span>
                      <span>{formatTime(hud.elapsed)}</span>
                    </div>
                  </div>

                  <div
                    className={`pattern-chip ${
                      hud.bossActive
                        ? `${hud.patternKind} ${hud.patternPhase}`
                        : hud.locked
                          ? "burst windup"
                          : "radial"
                    }`}
                  >
                    <i className="pattern-pip" />
                    <div>
                      <span>
                        {hud.bossActive
                          ? `Pattern ${String(hud.patternCycle).padStart(2, "0")}`
                          : hud.mode === "story"
                            ? `Chamber ${String(hud.roomIndex).padStart(2, "0")}`
                            : `${MODE_INFO[hud.mode].shortLabel} · Floor ${String(hud.floor).padStart(2, "0")}`}
                      </span>
                      <strong>
                        {hud.bossActive
                          ? patternLabel(hud.patternKind)
                          : hud.roomName}
                      </strong>
                    </div>
                    <em>
                      {hud.bossActive
                        ? phaseLabel(hud.patternPhase)
                        : hud.locked
                          ? `Locked · ${hud.enemiesLeft}`
                          : "Clear"}
                    </em>
                  </div>
                </div>

                <div className="hud hud-bottom">
                  <div className="vital">
                    <div className="vital-head">
                      <span>Shell integrity</span>
                      <b>
                        {hud.playerHp}
                        <small> / {hud.playerMaxHp}</small>
                      </b>
                    </div>
                    <div className="bar player-bar">
                      <span style={{ width: `${playerPercent}%` }} />
                    </div>
                  </div>

                  <div
                    className={`dodge-meter ${
                      hud.invulnerable
                        ? "is-invuln"
                        : hud.rollReady
                          ? "is-ready"
                          : ""
                    }`}
                  >
                    <div className="dodge-head">
                      <span>
                        {hud.invulnerable
                          ? "Untouchable"
                          : hud.rollReady
                            ? "Dodge ready"
                            : "Dodge recovering"}
                      </span>
                      <span>
                        {hud.hits} hit{hud.hits === 1 ? "" : "s"}
                      </span>
                    </div>
                    <div className="bar dodge-bar">
                      <span
                        style={{
                          width: `${Math.round(
                            (hud.invulnerable ? 1 : hud.rollCharge) * 100,
                          )}%`,
                        }}
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            {screen === "playing" && rewardNote && (
              <div className="reward-toast" role="status">
                {rewardNote}
              </div>
            )}

            {screen === "intro" && (
              <div className="overlay overlay-intro">
                <Sigil className="intro-sigil" />
                <p className="eyebrow">Field test 01 · The sunken chambers</p>
                <h1>
                  Shell <span className="amp">&amp;</span>
                  <em>Shadow</em>
                </h1>
                <p className="intro-lede">
                  Four sealed chambers wait below the ring. Cross a doorway and
                  its gates fall shut until every foe is down. Use cover, flip
                  tables, break barrels, and end the Hollow Warden in the last
                  chamber.
                </p>
                <div className="mode-row" role="tablist" aria-label="Game mode">
                  {GAME_MODES.map((entry) => (
                    <button
                      key={entry}
                      type="button"
                      role="tab"
                      aria-selected={mode === entry}
                      className={`mode-btn ${mode === entry ? "is-active" : ""}`}
                      onClick={() => chooseMode(entry)}
                    >
                      <strong>{MODE_INFO[entry].shortLabel}</strong>
                      <span>{MODE_INFO[entry].blurb}</span>
                    </button>
                  ))}
                </div>
                {mode === "tower" ? (
                  <div className="weekly-line">
                    <span>Week {weekly?.weekKey ?? "—"}</span>
                    <span>Seed {shortSeed(weekly?.seed ?? "—")}</span>
                    <span>
                      {weekly
                        ? weekly.source === "remote"
                          ? "Live weekly challenge"
                          : weekly.source === "cache"
                            ? "Cached challenge"
                            : "Offline seed"
                        : "Loading challenge…"}
                    </span>
                  </div>
                ) : (
                  <div className="seed-row">
                    <label className="seed-label" htmlFor="run-seed">
                      Seed
                    </label>
                    <input
                      id="run-seed"
                      className="seed-input"
                      type="text"
                      value={seedInput}
                      onChange={(event) => setSeedInput(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          startRun();
                        }
                      }}
                      placeholder="Optional practice seed · same seed, same rooms"
                      maxLength={48}
                      autoComplete="off"
                      spellCheck={false}
                    />
                  </div>
                )}
                <button
                  type="button"
                  className="btn-primary"
                  onClick={startRun}
                >
                  <span>{MODE_INFO[mode].startLabel}</span>
                  <span className="btn-key">Enter</span>
                </button>
                <p className="intro-note">
                  Move and attack at once · Roll through danger · Touch or keys
                </p>
              </div>
            )}

            {(screen === "victory" || screen === "defeat") && (
              <div className={`overlay overlay-result ${screen}`}>
                <p className="eyebrow">
                  {hud.mode === "story"
                    ? victory
                      ? "The Warden yields"
                      : "The chambers go quiet"
                    : hud.mode === "tower"
                      ? victory
                        ? "Weekly tower cleared"
                        : "Weekly climb ended"
                      : victory
                        ? "The climb goes on"
                        : "The endless climb ends"}
                </p>
                <h2>
                  {hud.mode === "story"
                    ? victory
                      ? "The shell holds."
                      : "The dark closes in."
                    : victory
                      ? "The summit holds."
                      : "The climb ends here."}
                </h2>
                <p className="result-copy">
                  {hud.mode === "story"
                    ? victory
                      ? "Every gate stands open. The last ring breaks into embers, and the old stones remember your name."
                      : "The Warden still turns. Watch the gaps. Roll when the light gathers, and keep cover between you and the storm."
                    : hud.mode === "tower"
                      ? `${MODE_INFO.tower.label} · week ${hud.weeklyWeek}. ${victory ? "Every floor of this week's tower fell to you." : "The weekly seed is the same for every climber until the week turns."}`
                      : `${victory ? "The floor is yours." : "The climb ends here."} Endless keeps going while you stand, and every cleared floor pays embers for the next climb.`}
                </p>
                <div className="result-stats">
                  <div>
                    <span>Time</span>
                    <strong>{formatTime(hud.elapsed)}</strong>
                  </div>
                  <div>
                    <span>Shell left</span>
                    <strong>
                      {hud.playerHp}
                      <small> / {hud.playerMaxHp}</small>
                    </strong>
                  </div>
                  {hud.mode === "story" ? (
                    <div>
                      <span>Chambers cleared</span>
                      <strong>
                        {hud.roomsCleared}
                        <small> / {hud.roomsTotal}</small>
                      </strong>
                    </div>
                  ) : (
                    <div>
                      <span>Floors cleared</span>
                      <strong>
                        {hud.floorsCleared}
                        {hud.floorTotal ? (
                          <small> / {hud.floorTotal}</small>
                        ) : null}
                      </strong>
                    </div>
                  )}
                  <div>
                    <span>Foes felled</span>
                    <strong>{hud.enemiesDefeated}</strong>
                  </div>
                  <div>
                    <span>Perfect dodges</span>
                    <strong>{hud.perfectDodges}</strong>
                  </div>
                  <div>
                    <span>Shard accuracy</span>
                    <strong>
                      {Math.round(hud.accuracy * 100)}
                      <small>%</small>
                    </strong>
                  </div>
                </div>
                {hud.mode === "tower" && (
                  <p className="weekly-line result-weekly">
                    <span>Leaderboard · {leaderboard.message}</span>
                  </p>
                )}
                <button type="button" className="btn-primary" onClick={startRun}>
                  <span>{MODE_INFO[hud.mode].startLabel}</span>
                  <span className="btn-arrow">→</span>
                </button>
                <p className="intro-note">
                  Press Enter or Space ·{" "}
                  {hud.mode === "tower"
                    ? `Weekly seed ${shortSeed(hud.weeklySeedLabel)} · Floor seed ${shortSeed(hud.seedLabel)}`
                    : `Seed ${shortSeed(hud.seedLabel)}`}
                </p>
              </div>
            )}
          </div>

          {debugSnapshot && (
            <pre
              aria-label="Debug overlay"
              style={{
                position: "absolute",
                left: 8,
                top: 8,
                zIndex: 20,
                margin: 0,
                padding: "6px 8px",
                background: "rgba(4,10,12,0.84)",
                color: "#cfe8e0",
                font: "10px/1.4 monospace",
                pointerEvents: "none",
                whiteSpace: "pre-wrap",
                maxWidth: 340,
              }}
            >
              {`FPS ${debugSnapshot.fps} | enemies ${debugSnapshot.activeEnemies} | projectiles ${debugSnapshot.activeProjectiles}\n` +
                `room ${debugSnapshot.room.id}/${debugSnapshot.room.template} locked=${debugSnapshot.room.locked} remaining=${debugSnapshot.room.enemiesRemaining}\n` +
                `player ${debugSnapshot.player.x},${debugSnapshot.player.y} hp ${debugSnapshot.player.hp}/${debugSnapshot.player.maxHp}\n` +
                `target ${debugSnapshot.targeting.kind ?? "none"} range ${debugSnapshot.targeting.range} | colliders ${debugSnapshot.collisionRects.length}\n` +
                `AI ${debugSnapshot.aiStates.map((a) => `${a.id}:${a.state}`).join(" ") || "none"}\n` +
                `dmg ${Math.round(debugSnapshot.combatStats.damageDealt)} taken ${Math.round(debugSnapshot.combatStats.damageTaken)} shots ${debugSnapshot.combatStats.shotsFired} hits ${debugSnapshot.combatStats.shotsHit} acc ${Math.round(debugSnapshot.telemetry.accuracy * 100)}%`}
            </pre>
          )}

          <div className="stage-caption" aria-hidden="true">
            <span>Left stick to move</span>
            <span>Hold ATTACK to fire</span>
            <span>DODGE button or flick to roll</span>
          </div>
        </section>

        <aside className="side-panel" aria-label="Field test notes">
          <section className="side-block side-lead">
            <p className="eyebrow">Phase 01 · Chamber study</p>
            <h2>
              Four chambers.
              <br />
              <span>One way out.</span>
            </h2>
            <p>
              Cross a doorway and the gates seal until the chamber is clear.
              Pillars, crates and tables stop shots. Barrels break. Tables flip
              under a dodge roll. The Hollow Warden waits in the last chamber.
            </p>
          </section>

          <section className="side-block">
            <div className="block-title">
              <span>Read the Warden</span>
              <span className="block-index">01—02</span>
            </div>
            <div
              className={`pattern-row ${
                hud.bossActive && hud.patternKind === "radial" ? "is-active" : ""
              }`}
            >
              <div className="pattern-glyph radial" aria-hidden="true" />
              <div>
                <div className="pattern-name">
                  <strong>Radial ring</strong>
                  <span>Pattern 01</span>
                </div>
                <p>
                  Two slow rings spin out from both turrets. Slip between the
                  spokes or duck behind cover.
                </p>
              </div>
            </div>
            <div
              className={`pattern-row ${
                hud.bossActive && hud.patternKind === "burst" ? "is-active" : ""
              }`}
            >
              <div className="pattern-glyph burst" aria-hidden="true" />
              <div>
                <div className="pattern-name">
                  <strong>Aimed burst</strong>
                  <span>Pattern 02</span>
                </div>
                <p>
                  Fast aimed fans. Move sideways, then roll if the gap closes.
                </p>
              </div>
            </div>
          </section>

          <section className="side-block">
            <div className="block-title">
              <span>Controls</span>
              <span className="block-index">Touch · Keys</span>
            </div>
            <ul className="controls">
              <li>
                <span className="key-chip">L</span>
                <div>
                  <strong>Move</strong>
                  <p>Lower-left joystick · WASD or arrows</p>
                </div>
              </li>
              <li>
                <span className="key-chip gold">✦</span>
                <div>
                  <strong>Attack</strong>
                  <p>Hold the lower-right ATTACK button · J. Shards aim at the closest foe in range. Move while firing.</p>
                </div>
              </li>
              <li>
                <span className="key-chip wide">↯</span>
                <div>
                  <strong>Dodge roll</strong>
                  <p>Flick joystick, swipe right side · Space or Shift</p>
                </div>
              </li>
            </ul>
          </section>

          <section className="side-block progression-block">
            <div className="block-title">
              <span>Progression</span>
              <span className="block-index">{MODE_INFO[mode].shortLabel}</span>
            </div>
            <div className="telemetry-grid">
              <div>
                <span>Save sync</span>
                <strong>
                  {saveSyncLabel(saveView.sync)}
                  {saveView.pendingPush ? " · pending" : ""}
                </strong>
              </div>
              <div>
                <span>Story embers</span>
                <strong>{saveView.save.story_meta.currency}</strong>
              </div>
              <div>
                <span>Endless embers</span>
                <strong>{saveView.save.endless_meta.currency}</strong>
              </div>
              <div>
                <span>Tower tokens</span>
                <strong>{saveView.save.tower_meta.tokens}</strong>
              </div>
              <div>
                <span>Endless best</span>
                <strong>Floor {saveView.save.endless_meta.bestFloor}</strong>
              </div>
              <div>
                <span>Tower best</span>
                <strong>Floor {saveView.save.tower_meta.bestFloor}</strong>
              </div>
              <div>
                <span>Unlocked items</span>
                <strong>
                  {saveView.save.unlocked_items.length} / {ITEMS.length}
                </strong>
              </div>
              <div>
                <span>Artifacts</span>
                <strong>
                  {saveView.save.discovered_artifacts.length} /{" "}
                  {ARTIFACTS.length}
                </strong>
              </div>
            </div>
            {mode === "tower" ? (
              <p className="telemetry-note">
                Weekly {weekly?.weekKey ?? "—"} · seed{" "}
                {shortSeed(weekly?.seed ?? "—")} ·{" "}
                {weekly
                  ? weekly.source === "remote"
                    ? "live challenge"
                    : weekly.source === "cache"
                      ? "cached challenge"
                      : "offline seed"
                  : "loading"}
                . Tower runs use no stat upgrades, so every climb is fair.
                Leaderboard: {leaderboard.message}
              </p>
            ) : (
              <>
                <p className="telemetry-note">
                  Upgrades apply only to {MODE_INFO[mode].label} and spend{" "}
                  {mode === "story" ? "story embers" : "endless embers"}.
                  Unlocked items and artifacts are shared by eligible modes.
                </p>
                {listUpgrades(mode).map((def) => {
                  const level = upgradeLevel(saveView.save, def.id);
                  const cost = upgradeCost(def.id, level);
                  const currency =
                    mode === "story"
                      ? saveView.save.story_meta.currency
                      : saveView.save.endless_meta.currency;
                  const maxed = level >= def.maxLevel;
                  return (
                    <div className="upgrade-row" key={def.id}>
                      <div>
                        <strong>
                          {def.label}{" "}
                          <small>
                            Lv {level}/{def.maxLevel}
                          </small>
                        </strong>
                        <span>
                          {def.blurb} · {maxed ? "Max level" : `${cost} embers`}
                        </span>
                      </div>
                      <button
                        type="button"
                        className="upgrade-btn"
                        disabled={maxed || currency < cost}
                        onClick={() => buyUpgrade(def.id)}
                      >
                        {maxed ? "Max" : "Buy"}
                      </button>
                    </div>
                  );
                })}
              </>
            )}
          </section>

          <section className="side-block telemetry-block">
            <div className="block-title">
              <span>Playtest link</span>
              <span
                className={`live-dot ${hud.telemetry.status}`}
                aria-hidden="true"
              />
            </div>
            <div className="telemetry-grid">
              <div>
                <span>Sync</span>
                <strong>{telemetryValue(hud.telemetry)}</strong>
              </div>
              <div>
                <span>Events sent</span>
                <strong>
                  {hud.telemetry.sentCount}
                  {hud.telemetry.queuedCount > 0
                    ? ` +${hud.telemetry.queuedCount}`
                    : ""}
                </strong>
              </div>
              <div>
                <span>Config</span>
                <strong>{configValue(hud)}</strong>
              </div>
              <div>
                <span>Chambers</span>
                <strong>
                  {hud.roomsCleared} / {hud.roomsTotal}
                </strong>
              </div>
              <div>
                <span>Seed</span>
                <strong>{shortSeed(hud.seedLabel)}</strong>
              </div>
              <div>
                <span>Session</span>
                <strong>{shortSession(hud.telemetry.sessionId)}</strong>
              </div>
            </div>
            <p className="telemetry-note">
              Anonymous run data goes to Supabase when the schema is live.
              Otherwise it waits on this device.
            </p>
          </section>
        </aside>
      </div>

      <footer className="footline">
        <span>Shell &amp; Shadow · Phase 01 field test</span>
        <span>Touch first · Supabase playtest link</span>
      </footer>
    </main>
  );
}

function templateLabel(templateId: keyof typeof ROOM_TEMPLATES): string {
  return ROOM_TEMPLATES[templateId]?.name ?? templateId;
}
