"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  DEFAULT_CONFIG,
  type GameConfig,
} from "@/game/config";
import {
  createInitialState,
  stepCombat,
  type CombatEvent,
  type CombatState,
  type Rng,
} from "@/game/combatSim";
import { InputHandler } from "@/game/inputHandler";
import {
  createEffects,
  addRing,
  addSparks,
  renderGame,
  updateEffects,
  type Effects,
  type TrailPoint,
} from "@/game/renderer";
import {
  createPatternState,
  patternLabel,
  stepTurretPatterns,
  turretPositions,
  type PatternEvent,
  type PatternKind,
  type PatternPhase,
  type PatternState,
} from "@/game/turretPatterns";
import {
  telemetry,
  type TelemetrySnapshot,
} from "@/services/telemetry";

// Swap this for your own RNG module when integrating. Both the combat sim
// and the turret patterns read randomness from this one function.
const rng: Rng = Math.random;

type Screen = "intro" | "playing" | "victory" | "defeat";

type HudState = {
  bossHp: number;
  bossMaxHp: number;
  playerHp: number;
  playerMaxHp: number;
  elapsed: number;
  rollCharge: number;
  rollReady: boolean;
  invulnerable: boolean;
  patternKind: PatternKind;
  patternPhase: PatternPhase;
  patternCycle: number;
  hits: number;
  grazes: number;
  perfectDodges: number;
  dodges: number;
  accuracy: number;
  telemetry: TelemetrySnapshot;
  configSource: "default" | "remote";
  configVersion: number;
  configPending: boolean;
  pendingVersion: number;
};

const INITIAL_HUD: HudState = {
  bossHp: DEFAULT_CONFIG.boss.maxHp,
  bossMaxHp: DEFAULT_CONFIG.boss.maxHp,
  playerHp: DEFAULT_CONFIG.player.maxHp,
  playerMaxHp: DEFAULT_CONFIG.player.maxHp,
  elapsed: 0,
  rollCharge: 1,
  rollReady: true,
  invulnerable: false,
  patternKind: "radial",
  patternPhase: "idle",
  patternCycle: 1,
  hits: 0,
  grazes: 0,
  perfectDodges: 0,
  dodges: 0,
  accuracy: 0,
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

function summaryPayload(
  state: CombatState,
  pattern: PatternState,
  configVersion: number,
  configSource: "default" | "remote",
): Record<string, unknown> {
  const shots = state.stats.shotsFired;
  return {
    result: state.status,
    duration_sec: round(state.elapsed, 2),
    boss_hp_remaining: Math.ceil(state.boss.hp),
    boss_max_hp: state.boss.maxHp,
    player_hp_remaining: Math.ceil(state.player.hp),
    damage_dealt: Math.round(state.stats.damageDealt),
    damage_taken: Math.round(state.stats.damageTaken),
    hits_taken: state.stats.hitsTaken,
    shots_fired: shots,
    shots_hit: state.stats.shotsHit,
    accuracy: round(shots > 0 ? state.stats.shotsHit / shots : 0, 3),
    dodges: state.stats.dodges,
    perfect_dodges: state.stats.perfectDodges,
    grazes: state.stats.grazes,
    boss_bullets_spawned: state.stats.bossBulletsSpawned,
    pattern_cycle: pattern.cycle,
    patterns_completed: Math.max(0, pattern.cycle - 1),
    config_version: configVersion,
    config_source: configSource,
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

  const [screen, setScreenState] = useState<Screen>("intro");
  const screenRef = useRef<Screen>("intro");

  const simRef = useRef<CombatState>(createInitialState(DEFAULT_CONFIG));
  const patternRef = useRef<PatternState>(createPatternState(DEFAULT_CONFIG));
  const configRef = useRef<GameConfig>(DEFAULT_CONFIG);
  const configSourceRef = useRef<"default" | "remote">("default");
  const configVersionRef = useRef(0);
  const pendingConfigRef = useRef<{ config: GameConfig; version: number } | null>(
    null,
  );

  const effectsRef = useRef<Effects>(createEffects());
  const trailRef = useRef<TrailPoint[]>([]);
  const shakeRef = useRef(0);
  const endAtRef = useRef(0);
  const endedAtRef = useRef(0);

  const [hud, setHud] = useState<HudState>(INITIAL_HUD);

  const setScreen = useCallback((next: Screen) => {
    screenRef.current = next;
    setScreenState(next);
  }, []);

  const buildHud = useCallback(
    (state: CombatState, pattern: PatternState, cfg: GameConfig): HudState => {
      const pending = pendingConfigRef.current;
      const shots = state.stats.shotsFired;
      return {
        bossHp: Math.max(0, Math.ceil(state.boss.hp)),
        bossMaxHp: state.boss.maxHp,
        playerHp: Math.max(0, Math.ceil(state.player.hp)),
        playerMaxHp: state.player.maxHp,
        elapsed: state.elapsed,
        rollCharge: clamp01(
          1 - state.player.rollCooldown / Math.max(0.001, cfg.player.rollCooldown),
        ),
        rollReady: state.player.rollCooldown <= 0.001,
        invulnerable: state.player.iFrameTimer > 0,
        patternKind: pattern.kind,
        patternPhase: pattern.phase,
        patternCycle: pattern.cycle,
        hits: state.stats.hitsTaken,
        grazes: state.stats.grazes,
        perfectDodges: state.stats.perfectDodges,
        dodges: state.stats.dodges,
        accuracy: shots > 0 ? state.stats.shotsHit / shots : 0,
        telemetry: telemetry.getSnapshot(),
        configSource: configSourceRef.current,
        configVersion: configVersionRef.current,
        configPending: pending !== null,
        pendingVersion: pending?.version ?? 0,
      };
    },
    [],
  );

  const startRun = useCallback(() => {
    const pending = pendingConfigRef.current;
    if (pending) {
      configRef.current = pending.config;
      configSourceRef.current = "remote";
      configVersionRef.current = pending.version;
      pendingConfigRef.current = null;
    }

    const cfg = configRef.current;
    const state = createInitialState(cfg);
    const pattern = createPatternState(cfg);

    simRef.current = state;
    patternRef.current = pattern;
    effectsRef.current = createEffects();
    trailRef.current = [];
    shakeRef.current = 0;
    endAtRef.current = 0;
    endedAtRef.current = 0;
    inputRef.current?.reset();

    setHud(buildHud(state, pattern, cfg));
    setScreen("playing");

    void telemetry.logEvent("run_start", {
      config_source: configSourceRef.current,
      config_version: configVersionRef.current,
      arena_radius: cfg.arena.radius,
      boss_max_hp: cfg.boss.maxHp,
    });
  }, [buildHud, setScreen]);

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
        const idleState = createInitialState(result.config);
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
          buildHud(simRef.current, patternRef.current, configRef.current),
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
      if (event.code === "Enter" || event.code === "Space") {
        event.preventDefault();
        startRun();
      }
    };
    window.addEventListener("keydown", onKey, { passive: false });
    return () => window.removeEventListener("keydown", onKey);
  }, [screen, startRun]);

  // Main loop: input -> pure combat -> turret patterns -> render.
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let raf = 0;
    let last = performance.now();
    let hudClock = 0;

    const handleCombatEvents = (
      events: CombatEvent[],
      state: CombatState,
      pattern: PatternState,
    ) => {
      const effects = effectsRef.current;
      const player = state.player;

      for (const event of events) {
        switch (event.type) {
          case "dodge":
            shakeRef.current = Math.max(shakeRef.current, 1.3);
            addSparks(effects, event.x, event.y, 8, {
              colors: ["#f2e2c4", "#e8b86c", "#8f7a5a"],
              speedMin: 20,
              speedMax: 110,
              life: 0.32,
              sizeMin: 0.7,
              sizeMax: 1.8,
              drag: 3.2,
            });
            void telemetry.logEvent("dodge", {
              at_sec: round(state.elapsed),
              direction: `${round(event.dirX, 2)},${round(event.dirY, 2)}`,
            });
            break;

          case "graze":
            addSparks(effects, event.x, event.y, 2, {
              colors: ["#ffe4b2", "#e8b86c"],
              speedMin: 15,
              speedMax: 70,
              life: 0.24,
              sizeMin: 0.6,
              sizeMax: 1.4,
            });
            break;

          case "perfect-dodge":
            shakeRef.current = Math.max(shakeRef.current, 2.4);
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 14,
              r1: 84,
              maxLife: 0.42,
              color: "rgba(255,230,176,.85)",
              width: 2,
            });
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 8,
              r1: 50,
              maxLife: 0.3,
              color: "rgba(255,255,255,.75)",
              width: 1.2,
            });
            addSparks(effects, event.x, event.y, 9, {
              colors: ["#fff4dc", "#ffe4b2"],
              speedMin: 35,
              speedMax: 150,
              life: 0.36,
              sizeMin: 0.8,
              sizeMax: 2,
            });
            void telemetry.logEvent("perfect_dodge", {
              at_sec: round(state.elapsed),
            });
            break;

          case "player-hit":
            shakeRef.current = Math.max(shakeRef.current, 11);
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 14,
              r1: 74,
              maxLife: 0.42,
              color: "rgba(255,108,92,.9)",
              width: 3,
            });
            addSparks(effects, event.x, event.y, 24, {
              colors: ["#ff7a5c", "#ffb9a5", "#fff0e2", "#6e7f82"],
              speedMin: 60,
              speedMax: 290,
              life: 0.5,
              sizeMin: 1,
              sizeMax: 2.8,
            });
            void telemetry.logEvent("player_hit", {
              at_sec: round(state.elapsed),
              source: event.source,
              damage: event.damage,
              hp_after: Math.ceil(event.hpAfter),
            });
            break;

          case "boss-hit":
            addSparks(effects, event.x, event.y, 3, {
              colors: ["#ffe4b2", "#e8b86c", "#fff7e6"],
              speedMin: 40,
              speedMax: 160,
              life: 0.28,
              sizeMin: 0.7,
              sizeMax: 2,
            });
            break;

          case "victory":
            shakeRef.current = Math.max(shakeRef.current, 17);
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 30,
              r1: 370,
              maxLife: 0.95,
              color: "rgba(255,214,146,.9)",
              width: 4,
            });
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 10,
              r1: 260,
              maxLife: 0.72,
              color: "rgba(255,122,92,.75)",
              width: 2.4,
            });
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 4,
              r1: 170,
              maxLife: 0.52,
              color: "rgba(255,247,228,.85)",
              width: 2,
            });
            addSparks(effects, event.x, event.y, 84, {
              colors: ["#ffd792", "#ff8a64", "#fff4dc", "#e8b86c", "#ff6b7c"],
              speedMin: 80,
              speedMax: 520,
              life: 1.1,
              sizeMin: 1.2,
              sizeMax: 4.2,
              drag: 1.7,
            });
            break;

          case "defeat":
            shakeRef.current = Math.max(shakeRef.current, 14);
            addRing(effects, {
              x: event.x,
              y: event.y,
              r0: 10,
              r1: 155,
              maxLife: 0.72,
              color: "rgba(255,92,92,.85)",
              width: 3,
            });
            addSparks(effects, event.x, event.y, 46, {
              colors: ["#ff7a5c", "#ffc6b4", "#8d9a9c", "#fff4e6"],
              speedMin: 50,
              speedMax: 330,
              life: 0.95,
              sizeMin: 1.1,
              sizeMax: 3.4,
            });
            break;
        }
      }

      if (state.status !== "playing") {
        inputRef.current?.detach();
        inputRef.current = null;
        endAtRef.current = performance.now() + 1100;
        endedAtRef.current = performance.now();
        setHud(buildHud(state, pattern, configRef.current));
        void telemetry.logEvent(
          "run_end",
          summaryPayload(
            state,
            pattern,
            configVersionRef.current,
            configSourceRef.current,
          ),
        );
      } else if (player.hurtInvuln > 0) {
        // No extra work here; hit flash is handled by the sim state.
      }
    };

    const handlePatternEvents = (
      events: PatternEvent[],
      state: CombatState,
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
          addRing(effects, {
            x: boss.x,
            y: boss.y,
            r0: 96,
            r1: 124,
            maxLife: 0.55,
            color:
              event.pattern === "radial"
                ? "rgba(255,132,96,.6)"
                : "rgba(255,92,124,.6)",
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
            shakeRef.current = Math.max(shakeRef.current, 1.8);
            addRing(effects, {
              x: boss.x,
              y: boss.y,
              r0: 80,
              r1: cfg.arena.radius,
              maxLife: 0.55,
              color: "rgba(255,126,92,.5)",
              width: 1.6,
              delay: 0.22,
            });
          } else {
            shakeRef.current = Math.max(shakeRef.current, 1.2);
            for (const turret of turretPositions(boss)) {
              addRing(effects, {
                x: turret.x,
                y: turret.y,
                r0: 8,
                r1: 32,
                maxLife: 0.24,
                color: "rgba(255,96,124,.7)",
                width: 1.4,
              });
              addSparks(effects, turret.x, turret.y, 4, {
                colors: ["#ff8a9c", "#ffd0c6"],
                speedMin: 30,
                speedMax: 130,
                life: 0.24,
                sizeMin: 0.7,
                sizeMax: 1.8,
              });
            }
          }
        }
      }
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.033, Math.max(0.001, (now - last) / 1000));
      last = now;

      const currentScreen = screenRef.current;
      const cfg = configRef.current;

      if (currentScreen === "playing") {
        let state = simRef.current;
        let pattern = patternRef.current;

        if (state.status === "playing") {
          const handler = inputRef.current;
          const snapshot = handler
            ? handler.getSnapshot()
            : { moveX: 0, moveY: 0 };
          const rollDir = handler ? handler.consumeRoll() : null;

          const combat = stepCombat(
            state,
            { moveX: snapshot.moveX, moveY: snapshot.moveY, rollDir },
            dt,
            cfg,
            rng,
          );
          state = combat.state;
          simRef.current = state;
          handleCombatEvents(combat.events, state, pattern);

          if (state.status === "playing") {
            const patternStep = stepTurretPatterns(
              state,
              pattern,
              dt,
              cfg,
              rng,
            );
            state = patternStep.state;
            pattern = patternStep.pattern;
            simRef.current = state;
            patternRef.current = pattern;
            handlePatternEvents(patternStep.events, state, pattern);
          }

          // Afterimages for dodges and quick movement.
          const trail = trailRef.current;
          for (const point of trail) point.life -= dt;
          while (trail.length > 0 && trail[0].life <= 0) trail.shift();
          const speed = Math.hypot(state.player.vx, state.player.vy);
          if (state.status === "playing" && (state.player.rollTimer > 0 || speed > 120)) {
            trail.push({
              x: state.player.x,
              y: state.player.y,
              life: 0.22,
              maxLife: 0.22,
              rolling: state.player.rollTimer > 0,
            });
            if (trail.length > 40) trail.shift();
          }
        } else if (now >= endAtRef.current) {
          const next: Screen =
            state.status === "victory" ? "victory" : "defeat";
          setHud(buildHud(state, pattern, cfg));
          setScreen(next);
        }
      }

      updateEffects(effectsRef.current, dt);
      shakeRef.current *= Math.exp(-dt * 7.5);
      if (shakeRef.current < 0.05) shakeRef.current = 0;

      renderGame(ctx, canvas, {
        state: simRef.current,
        pattern: patternRef.current,
        config: cfg,
        nowMs: now,
        joystick:
          inputRef.current?.getJoystickVisual() ?? {
            active: false,
            originX: 0,
            originY: 0,
            knobX: 0,
            knobY: 0,
            maxRadius: 52,
          },
        effects: effectsRef.current,
        trail: trailRef.current,
        shake: shakeRef.current,
        screen: screenRef.current,
        endedAtMs: endedAtRef.current,
      });

      hudClock += dt;
      const waitingForResult =
        screenRef.current === "playing" && simRef.current.status !== "playing";
      const hudInterval = screenRef.current === "playing" ? 0.066 : 0.25;
      if (hudClock >= hudInterval && !waitingForResult) {
        hudClock = 0;
        setHud(
          buildHud(simRef.current, patternRef.current, configRef.current),
        );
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
  const victory = screen === "victory";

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
          <span className="build-tag">Build 0.1</span>
        </div>
      </header>

      <div className="workspace">
        <section className="stage-column" aria-label="Game">
          <div className="stage-shell">
            <canvas
              ref={canvasRef}
              className="game-canvas"
              aria-label="Shell and Shadow arena. Move with the joystick or WASD. Stop moving to auto-aim and fire. Dodge with a swipe, joystick flick, Space or Shift."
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
                      <span className="meter-name">The Hollow Warden</span>
                      <span className="meter-value">
                        {hud.bossHp.toLocaleString()} /{" "}
                        {hud.bossMaxHp.toLocaleString()}
                      </span>
                    </div>
                    <div
                      className="bar boss-bar"
                      role="progressbar"
                      aria-label="Warden health"
                      aria-valuemin={0}
                      aria-valuemax={hud.bossMaxHp}
                      aria-valuenow={hud.bossHp}
                    >
                      <span style={{ width: `${bossPercent}%` }} />
                    </div>
                    <div className="meter-foot">
                      <span>Phase I</span>
                      <span>{formatTime(hud.elapsed)}</span>
                    </div>
                  </div>

                  <div
                    className={`pattern-chip ${hud.patternKind} ${hud.patternPhase}`}
                  >
                    <i className="pattern-pip" />
                    <div>
                      <span>
                        Pattern {String(hud.patternCycle).padStart(2, "0")}
                      </span>
                      <strong>{patternLabel(hud.patternKind)}</strong>
                    </div>
                    <em>{phaseLabel(hud.patternPhase)}</em>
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

            {screen === "intro" && (
              <div className="overlay overlay-intro">
                <Sigil className="intro-sigil" />
                <p className="eyebrow">Field test 01 · The old ring</p>
                <h1>
                  Shell <span className="amp">&amp;</span>
                  <em>Shadow</em>
                </h1>
                <p className="intro-lede">
                  The Hollow Warden wakes beneath the ring. Read its two
                  patterns, slip through the dark, and outlast the storm.
                </p>
                <button
                  type="button"
                  className="btn-primary"
                  onClick={startRun}
                >
                  <span>Enter the ring</span>
                  <span className="btn-key">Enter</span>
                </button>
                <p className="intro-note">
                  Stop to fire · Roll through danger · Touch or keys
                </p>
              </div>
            )}

            {(screen === "victory" || screen === "defeat") && (
              <div className={`overlay overlay-result ${screen}`}>
                <p className="eyebrow">
                  {victory ? "The Warden yields" : "The ring goes quiet"}
                </p>
                <h2>{victory ? "The shell holds." : "The dark closes in."}</h2>
                <p className="result-copy">
                  {victory
                    ? "Its last ring breaks into embers. The old floor remembers your name."
                    : "The Warden still turns. Watch the gaps. Roll when the light gathers."}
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
                  <div>
                    <span>Hits taken</span>
                    <strong>{hud.hits}</strong>
                  </div>
                  <div>
                    <span>Perfect dodges</span>
                    <strong>{hud.perfectDodges}</strong>
                  </div>
                  <div>
                    <span>Grazes</span>
                    <strong>{hud.grazes}</strong>
                  </div>
                  <div>
                    <span>Shard accuracy</span>
                    <strong>
                      {Math.round(hud.accuracy * 100)}
                      <small>%</small>
                    </strong>
                  </div>
                </div>
                <button type="button" className="btn-primary" onClick={startRun}>
                  <span>Face it again</span>
                  <span className="btn-arrow">→</span>
                </button>
                <p className="intro-note">Press Enter or Space</p>
              </div>
            )}
          </div>

          <div className="stage-caption" aria-hidden="true">
            <span>Drag left to move</span>
            <span>Flick or swipe to roll</span>
            <span>Space / Shift on keys</span>
          </div>
        </section>

        <aside className="side-panel" aria-label="Field test notes">
          <section className="side-block side-lead">
            <p className="eyebrow">Phase 01 · Combat study</p>
            <h2>
              Two patterns.
              <br />
              <span>One way through.</span>
            </h2>
            <p>
              Every shot is readable. Rings leave spokes to slip between.
              Bursts aim where you stand. Keep moving to dodge, then stand still
              to fire back.
            </p>
          </section>

          <section className="side-block">
            <div className="block-title">
              <span>Read the Warden</span>
              <span className="block-index">01—02</span>
            </div>
            <div
              className={`pattern-row ${
                hud.patternKind === "radial" ? "is-active" : ""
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
                  spokes.
                </p>
              </div>
            </div>
            <div
              className={`pattern-row ${
                hud.patternKind === "burst" ? "is-active" : ""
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
                  <p>Left thumb joystick · WASD or arrows</p>
                </div>
              </li>
              <li>
                <span className="key-chip wide">↯</span>
                <div>
                  <strong>Dodge roll</strong>
                  <p>Flick joystick, swipe right side · Space or Shift</p>
                </div>
              </li>
              <li>
                <span className="key-chip gold">✦</span>
                <div>
                  <strong>Attack</strong>
                  <p>Stop moving. Shards seek the Warden.</p>
                </div>
              </li>
            </ul>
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

function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}
