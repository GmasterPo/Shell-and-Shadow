import type { CombatState } from "./combatSim";
import type { GameConfig } from "./config";
import type { JoystickVisual } from "./inputHandler";
import { turretPositions, type PatternState } from "./turretPatterns";

export type Spark = {
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  maxLife: number;
  size: number;
  color: string;
  drag: number;
};

export type RingEffect = {
  x: number;
  y: number;
  r0: number;
  r1: number;
  life: number;
  maxLife: number;
  color: string;
  width: number;
  delay: number;
};

export type Effects = {
  sparks: Spark[];
  rings: RingEffect[];
};

export type TrailPoint = {
  x: number;
  y: number;
  life: number;
  maxLife: number;
  rolling: boolean;
};

export type ScreenName = "intro" | "playing" | "victory" | "defeat";

export type RenderInput = {
  state: CombatState;
  pattern: PatternState;
  config: GameConfig;
  nowMs: number;
  joystick: JoystickVisual;
  effects: Effects;
  trail: TrailPoint[];
  shake: number;
  screen: ScreenName;
  endedAtMs: number;
};

const TAU = Math.PI * 2;
const CORAL = "255,122,92";
const ROSE = "255,86,118";
const GOLD = "235,184,102";
const IVORY = "246,238,222";

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

function hash(n: number): number {
  const value = Math.sin(n * 127.1 + 311.7) * 43758.5453;
  return value - Math.floor(value);
}

const DUST = Array.from({ length: 58 }, (_, index) => ({
  x: hash(index * 3 + 1) * 900,
  y: hash(index * 3 + 2) * 900,
  radius: 0.6 + hash(index * 3 + 3) * 1.7,
  phase: hash(index * 3 + 4) * TAU,
  speed: 0.25 + hash(index * 3 + 5) * 0.55,
  warm: hash(index * 3 + 6) > 0.68,
  alpha: 0.16 + hash(index * 3 + 7) * 0.24,
}));

const PARTICLE_COLORS = ["#ffe4b2", "#e8b86c", "#ffb07a", "#fff7e6"];

export function createEffects(): Effects {
  return { sparks: [], rings: [] };
}

export function addRing(
  effects: Effects,
  ring: Omit<RingEffect, "life" | "delay"> & { delay?: number },
): void {
  effects.rings.push({
    ...ring,
    life: ring.maxLife,
    delay: ring.delay ?? 0,
  });
  if (effects.rings.length > 24) {
    effects.rings.splice(0, effects.rings.length - 24);
  }
}

export function addSparks(
  effects: Effects,
  x: number,
  y: number,
  count: number,
  options: {
    colors?: string[];
    speedMin?: number;
    speedMax?: number;
    life?: number;
    sizeMin?: number;
    sizeMax?: number;
    drag?: number;
  } = {},
): void {
  const colors = options.colors ?? PARTICLE_COLORS;
  const speedMin = options.speedMin ?? 40;
  const speedMax = options.speedMax ?? 220;
  const life = options.life ?? 0.5;
  const sizeMin = options.sizeMin ?? 0.8;
  const sizeMax = options.sizeMax ?? 2.4;
  const drag = options.drag ?? 2.2;

  for (let i = 0; i < count; i += 1) {
    const angle = Math.random() * TAU;
    const speed = speedMin + Math.random() * (speedMax - speedMin);
    const sparkLife = life * (0.55 + Math.random() * 0.45);
    effects.sparks.push({
      x,
      y,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      life: sparkLife,
      maxLife: sparkLife,
      size: sizeMin + Math.random() * (sizeMax - sizeMin),
      color: colors[Math.floor(Math.random() * colors.length)],
      drag,
    });
  }

  if (effects.sparks.length > 320) {
    effects.sparks.splice(0, effects.sparks.length - 320);
  }
}

export function updateEffects(effects: Effects, dt: number): void {
  for (const spark of effects.sparks) {
    spark.life -= dt;
    spark.x += spark.vx * dt;
    spark.y += spark.vy * dt;
    const damping = Math.exp(-spark.drag * dt);
    spark.vx *= damping;
    spark.vy *= damping;
  }
  effects.sparks = effects.sparks.filter((spark) => spark.life > 0);

  for (const ring of effects.rings) {
    ring.life -= dt;
  }
  effects.rings = effects.rings.filter((ring) => ring.life > 0);
}

function drawBackdrop(
  ctx: CanvasRenderingContext2D,
  config: GameConfig,
  time: number,
): void {
  const { width, height } = config.world;
  const { cx, cy } = config.arena;

  ctx.fillStyle = "#05080a";
  ctx.fillRect(-48, -48, width + 96, height + 96);

  const backdrop = ctx.createRadialGradient(
    cx,
    cy,
    70,
    cx,
    cy,
    Math.max(width, height) * 0.76,
  );
  backdrop.addColorStop(0, "#0d2025");
  backdrop.addColorStop(0.48, "#081318");
  backdrop.addColorStop(1, "#05080a");
  ctx.fillStyle = backdrop;
  ctx.fillRect(-48, -48, width + 96, height + 96);

  // Dust motes that drift in the dark outside the ring.
  for (const mote of DUST) {
    const drift = (mote.x + time * 5 * mote.speed) % width;
    const x = drift < 0 ? drift + width : drift;
    const y = mote.y + Math.sin(time * mote.speed + mote.phase) * 11;
    const twinkle =
      mote.alpha * (0.55 + 0.45 * Math.sin(time * mote.speed * 1.7 + mote.phase));
    ctx.fillStyle = mote.warm
      ? `rgba(${GOLD},${twinkle})`
      : `rgba(170,205,200,${twinkle * 0.8})`;
    ctx.beginPath();
    ctx.arc(x, y, mote.radius, 0, TAU);
    ctx.fill();
  }
}

function drawArena(
  ctx: CanvasRenderingContext2D,
  config: GameConfig,
  time: number,
): void {
  const { cx, cy, radius: R } = config.arena;

  // Floor.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R, 0, TAU);
  ctx.clip();

  const floor = ctx.createRadialGradient(cx, cy - 60, 16, cx, cy, R);
  floor.addColorStop(0, "#142c30");
  floor.addColorStop(0.5, "#0c1b20");
  floor.addColorStop(1, "#070e12");
  ctx.fillStyle = floor;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  const sheen = ctx.createLinearGradient(cx - R, cy - R, cx + R, cy + R);
  sheen.addColorStop(0, "rgba(150,210,200,.055)");
  sheen.addColorStop(0.42, "rgba(150,210,200,0)");
  sheen.addColorStop(1, "rgba(255,150,100,.03)");
  ctx.fillStyle = sheen;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);

  // Concentric guides.
  for (let k = 1; k <= 4; k += 1) {
    ctx.beginPath();
    ctx.arc(cx, cy, (R * k) / 5, 0, TAU);
    ctx.strokeStyle = `rgba(168,206,200,${0.032 + k * 0.006})`;
    ctx.lineWidth = 1;
    ctx.stroke();
  }

  // Floor spokes.
  ctx.beginPath();
  for (let i = 0; i < 16; i += 1) {
    const angle = (i / 16) * TAU + 0.04;
    ctx.moveTo(cx + Math.cos(angle) * R * 0.2, cy + Math.sin(angle) * R * 0.2);
    ctx.lineTo(cx + Math.cos(angle) * R, cy + Math.sin(angle) * R);
  }
  ctx.strokeStyle = "rgba(160,200,195,.03)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Broken astrolabe arcs.
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(time * 0.03);
  ctx.setLineDash([5, 15]);
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.73, 0, TAU);
  ctx.strokeStyle = "rgba(232,184,108,.12)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.rotate(-time * 0.065);
  ctx.setLineDash([26, 22]);
  ctx.beginPath();
  ctx.arc(0, 0, R * 0.55, 0.4, TAU);
  ctx.strokeStyle = "rgba(150,202,195,.1)";
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.restore();

  // Darken the rim from the inside.
  const edgeShade = ctx.createRadialGradient(cx, cy, R * 0.58, cx, cy, R);
  edgeShade.addColorStop(0, "rgba(0,0,0,0)");
  edgeShade.addColorStop(1, "rgba(0,0,0,.52)");
  ctx.fillStyle = edgeShade;
  ctx.fillRect(cx - R, cy - R, R * 2, R * 2);
  ctx.restore();

  // Rim rings.
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R + 1, 0, TAU);
  ctx.strokeStyle = "rgba(240,196,132,.4)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, R - 11, 0, TAU);
  ctx.strokeStyle = "rgba(255,255,255,.045)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(cx, cy, R + 27, 0, TAU);
  ctx.strokeStyle = "rgba(232,184,108,.09)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Tick marks.
  for (let i = 0; i < 72; i += 1) {
    const major = i % 6 === 0;
    const angle = (i / 72) * TAU + time * 0.008;
    const inner = R + 8;
    const outer = R + (major ? 23 : 15);
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(angle) * inner, cy + Math.sin(angle) * inner);
    ctx.lineTo(cx + Math.cos(angle) * outer, cy + Math.sin(angle) * outer);
    ctx.strokeStyle = major
      ? "rgba(240,200,142,.42)"
      : "rgba(240,200,142,.16)";
    ctx.lineWidth = major ? 1.5 : 0.8;
    ctx.stroke();
  }

  // Slow gold arcs on the rim.
  ctx.globalCompositeOperation = "lighter";
  const arcs = [
    { offset: 0, length: 0.5, alpha: 0.5, width: 2.2 },
    { offset: 2.3, length: 0.2, alpha: 0.32, width: 1.5 },
    { offset: 4.2, length: 0.7, alpha: 0.22, width: 1.2 },
  ];
  for (const arc of arcs) {
    ctx.beginPath();
    ctx.arc(
      cx,
      cy,
      R + 1,
      time * 0.06 + arc.offset,
      time * 0.06 + arc.offset + arc.length,
    );
    ctx.strokeStyle = `rgba(255,210,146,${arc.alpha})`;
    ctx.lineWidth = arc.width;
    ctx.lineCap = "round";
    ctx.stroke();
  }
  ctx.restore();
}

function drawTelegraphs(
  ctx: CanvasRenderingContext2D,
  input: RenderInput,
  time: number,
): void {
  const { state, pattern } = input;
  if (input.screen !== "playing" || pattern.phase !== "windup") return;

  const boss = state.boss;
  const player = state.player;
  const progress = 1 - clamp01(pattern.timer / Math.max(0.001, pattern.phaseTotal));

  if (pattern.kind === "radial") {
    ctx.save();
    ctx.translate(boss.x, boss.y);
    ctx.globalCompositeOperation = "lighter";
    for (let k = 0; k < 3; k += 1) {
      const radius = 96 + k * 30 + progress * 20;
      ctx.beginPath();
      ctx.arc(0, 0, radius, 0, TAU);
      ctx.setLineDash([2, 12 + k * 3]);
      ctx.lineDashOffset = (k % 2 === 0 ? 1 : -1) * time * (26 + k * 10);
      ctx.strokeStyle = `rgba(${CORAL},${(0.07 + progress * 0.19) * (1 - k * 0.2)})`;
      ctx.lineWidth = 1.4;
      ctx.stroke();
    }
    ctx.restore();
    return;
  }

  // Burst telegraph: dotted aim lines from both turrets.
  ctx.save();
  ctx.setLineDash([2, 11]);
  ctx.lineDashOffset = -time * 64;
  const turrets = turretPositions(boss);
  for (let index = 0; index < turrets.length; index += 1) {
    const turret = turrets[index];
    const angle = Math.atan2(player.y - turret.y, player.x - turret.x);
    const startX = turret.x + Math.cos(angle) * 24;
    const startY = turret.y + Math.sin(angle) * 24;
    const endX = startX + Math.cos(angle) * 640;
    const endY = startY + Math.sin(angle) * 640;
    const gradient = ctx.createLinearGradient(startX, startY, endX, endY);
    gradient.addColorStop(0, `rgba(${ROSE},${0.16 + progress * 0.32})`);
    gradient.addColorStop(0.55, `rgba(${ROSE},${0.05 + progress * 0.1})`);
    gradient.addColorStop(1, `rgba(${ROSE},0)`);
    ctx.beginPath();
    ctx.moveTo(startX, startY);
    ctx.lineTo(endX, endY);
    ctx.strokeStyle = gradient;
    ctx.lineWidth = 1.25;
    ctx.stroke();
  }
  ctx.restore();
}

function drawBoss(
  ctx: CanvasRenderingContext2D,
  input: RenderInput,
  time: number,
): void {
  const { state, pattern, nowMs, endedAtMs } = input;
  const boss = state.boss;
  const player = state.player;
  const healthRatio = clamp01(boss.hp / Math.max(1, boss.maxHp));
  const damage = 1 - healthRatio;
  const victoryT =
    state.status === "victory" && endedAtMs > 0
      ? clamp01((nowMs - endedAtMs) / 1100)
      : 0;

  if (victoryT >= 1) return;

  ctx.save();
  if (victoryT > 0) {
    ctx.globalAlpha = 1 - victoryT * 0.84;
    ctx.translate(boss.x, boss.y);
    ctx.scale(1 + victoryT * 0.2, 1 + victoryT * 0.2);
    ctx.translate(-boss.x, -boss.y);
  }

  const windupProgress =
    pattern.phase === "windup"
      ? 1 - clamp01(pattern.timer / Math.max(0.001, pattern.phaseTotal))
      : pattern.phase === "firing"
        ? 1
        : 0;

  // Aura.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const aura = ctx.createRadialGradient(boss.x, boss.y, 20, boss.x, boss.y, 205);
  aura.addColorStop(0, `rgba(255,104,88,${0.16 + windupProgress * 0.08})`);
  aura.addColorStop(0.45, "rgba(255,94,84,.065)");
  aura.addColorStop(1, "rgba(255,94,84,0)");
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(boss.x, boss.y, 208, 0, TAU);
  ctx.fill();

  if (windupProgress > 0) {
    const charge = ctx.createRadialGradient(boss.x, boss.y, 20, boss.x, boss.y, 125);
    charge.addColorStop(0, `rgba(${CORAL},${0.16 * windupProgress})`);
    charge.addColorStop(1, `rgba(${CORAL},0)`);
    ctx.fillStyle = charge;
    ctx.beginPath();
    ctx.arc(boss.x, boss.y, 128, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  ctx.save();
  ctx.translate(boss.x, boss.y);

  // Outer shell fragments.
  ctx.save();
  ctx.rotate(time * 0.045);
  ctx.strokeStyle = "rgba(62,51,47,.94)";
  ctx.lineWidth = 7;
  ctx.setLineDash([62, 18, 26, 14, 88, 24]);
  ctx.beginPath();
  ctx.arc(0, 0, 94, 0, TAU);
  ctx.stroke();
  ctx.restore();

  ctx.save();
  ctx.rotate(-time * 0.11);
  ctx.strokeStyle = "rgba(235,184,102,.3)";
  ctx.lineWidth = 1.3;
  ctx.setLineDash([16, 10]);
  ctx.beginPath();
  ctx.arc(0, 0, 106, 0, TAU);
  ctx.stroke();
  ctx.restore();

  // Three heavy armor plates.
  ctx.save();
  ctx.rotate(time * 0.055);
  ctx.lineCap = "round";
  for (let i = 0; i < 3; i += 1) {
    const start = (i / 3) * TAU + 0.16;
    const end = start + 1.3;
    ctx.beginPath();
    ctx.arc(0, 0, 75, start, end);
    ctx.strokeStyle = "#2c2325";
    ctx.lineWidth = 13;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 75, start + 0.08, end - 0.12);
    ctx.strokeStyle = "rgba(235,184,102,.3)";
    ctx.lineWidth = 1.3;
    ctx.stroke();

    const rivetAngle = start + 0.16;
    ctx.beginPath();
    ctx.arc(Math.cos(rivetAngle) * 75, Math.sin(rivetAngle) * 75, 2.2, 0, TAU);
    ctx.fillStyle = `rgba(${CORAL},.65)`;
    ctx.fill();
  }
  ctx.restore();

  // Core sphere.
  const core = ctx.createRadialGradient(-15, -18, 3, 0, 0, boss.radius);
  core.addColorStop(0, "#47272b");
  core.addColorStop(0.52, "#1c1316");
  core.addColorStop(1, "#09090b");
  ctx.beginPath();
  ctx.arc(0, 0, boss.radius, 0, TAU);
  ctx.fillStyle = core;
  ctx.fill();
  ctx.strokeStyle = `rgba(255,138,106,${0.4 + windupProgress * 0.25})`;
  ctx.lineWidth = 1.5;
  ctx.stroke();

  // Inner rings.
  ctx.save();
  ctx.rotate(-time * 0.22);
  ctx.setLineDash([9, 7]);
  ctx.beginPath();
  ctx.arc(0, 0, 37, 0, TAU);
  ctx.strokeStyle = "rgba(255,160,126,.26)";
  ctx.lineWidth = 1.2;
  ctx.stroke();
  ctx.restore();

  ctx.beginPath();
  ctx.arc(0, 0, 26, 0, TAU);
  ctx.strokeStyle = "rgba(255,190,156,.14)";
  ctx.lineWidth = 1;
  ctx.stroke();

  // Cracks when the Warden is hurt.
  if (damage > 0.35) {
    const crackAlpha = clamp01((damage - 0.35) * 2.1);
    ctx.save();
    ctx.strokeStyle = `rgba(255,164,120,${0.35 + crackAlpha * 0.35})`;
    ctx.lineWidth = 1.1;
    ctx.lineCap = "round";
    for (let i = 0; i < 4; i += 1) {
      const base = i * 1.67 + 0.4;
      const r0 = 12 + hash(i + 3) * 6;
      const r1 = r0 + 13 + hash(i + 9) * 10;
      const a1 = base + (hash(i + 21) - 0.5) * 0.34;
      const r2 = r1 + 8 + hash(i + 31) * 8;
      const a2 = a1 + (hash(i + 41) - 0.5) * 0.42;
      ctx.beginPath();
      ctx.moveTo(Math.cos(base) * r0, Math.sin(base) * r0);
      ctx.lineTo(Math.cos(a1) * r1, Math.sin(a1) * r1);
      ctx.lineTo(Math.cos(a2) * r2, Math.sin(a2) * r2);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Eye, turned toward the player.
  const eyeAngle = Math.atan2(player.y - boss.y, player.x - boss.x);
  ctx.save();
  ctx.rotate(eyeAngle);
  ctx.globalCompositeOperation = "lighter";
  const eyeGlow = ctx.createRadialGradient(18, 0, 1, 18, 0, 34);
  eyeGlow.addColorStop(0, `rgba(255,124,96,${0.55 + windupProgress * 0.25})`);
  eyeGlow.addColorStop(1, "rgba(255,100,90,0)");
  ctx.fillStyle = eyeGlow;
  ctx.beginPath();
  ctx.arc(18, 0, 34, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.rotate(eyeAngle);
  ctx.beginPath();
  ctx.ellipse(18, 0, 13.5, 5.6, 0, 0, TAU);
  ctx.fillStyle = "#ff896f";
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(19, 0, 6.2, 3.4, 0, 0, TAU);
  ctx.fillStyle = "#fff0df";
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(20, 0, 1.7, 3.1, 0, 0, TAU);
  ctx.fillStyle = "#3a1518";
  ctx.fill();
  ctx.restore();

  if (boss.hitFlash > 0) {
    ctx.beginPath();
    ctx.arc(0, 0, boss.radius + 1, 0, TAU);
    ctx.fillStyle = `rgba(255,234,208,${boss.hitFlash * 0.32})`;
    ctx.fill();
  }

  // Connecting arms and the two turrets.
  const turrets = turretPositions(boss);
  for (let index = 0; index < turrets.length; index += 1) {
    const orbitAngle = boss.turretAngle + index * Math.PI;
    const tx = turrets[index].x - boss.x;
    const ty = turrets[index].y - boss.y;

    ctx.beginPath();
    ctx.moveTo(Math.cos(orbitAngle) * (boss.radius - 5), Math.sin(orbitAngle) * (boss.radius - 5));
    ctx.lineTo(tx, ty);
    ctx.strokeStyle = "rgba(196,158,110,.24)";
    ctx.lineWidth = 5;
    ctx.lineCap = "round";
    ctx.stroke();
    ctx.strokeStyle = "rgba(242,210,158,.22)";
    ctx.lineWidth = 1;
    ctx.stroke();

    let barrelAngle = orbitAngle;
    if (pattern.kind === "burst" && pattern.phase !== "idle") {
      barrelAngle = Math.atan2(player.y - turrets[index].y, player.x - turrets[index].x);
    }

    ctx.save();
    ctx.translate(tx, ty);

    ctx.beginPath();
    ctx.arc(0, 0, 13.5, 0, TAU);
    ctx.fillStyle = "#181d20";
    ctx.fill();
    ctx.strokeStyle = "rgba(160,130,98,.75)";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(0, 0, 6.2, 0, TAU);
    ctx.fillStyle = "#2b1418";
    ctx.fill();
    ctx.strokeStyle = `rgba(${CORAL},.7)`;
    ctx.lineWidth = 1.2;
    ctx.stroke();

    ctx.rotate(barrelAngle);
    ctx.fillStyle = "#23282b";
    ctx.strokeStyle = "rgba(150,124,96,.65)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(8, -4.5, 22, 9, 2.5);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = `rgba(${pattern.kind === "burst" ? ROSE : CORAL},.85)`;
    ctx.beginPath();
    ctx.roundRect(27, -5.5, 4.5, 11, 2);
    ctx.fill();

    if (windupProgress > 0) {
      ctx.globalCompositeOperation = "lighter";
      const chargeRadius = 4 + windupProgress * 8 + Math.sin(time * 28 + index) * 1.2;
      const charge = ctx.createRadialGradient(33, 0, 0, 33, 0, chargeRadius * 2.2);
      charge.addColorStop(0, `rgba(${pattern.kind === "burst" ? ROSE : CORAL},${0.55 + windupProgress * 0.3})`);
      charge.addColorStop(1, "rgba(255,120,100,0)");
      ctx.fillStyle = charge;
      ctx.beginPath();
      ctx.arc(33, 0, chargeRadius * 2.2, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.restore();
  ctx.restore();
}

function drawPlayer(
  ctx: CanvasRenderingContext2D,
  input: RenderInput,
  time: number,
): void {
  const { state, trail, config, nowMs, endedAtMs } = input;
  const p = state.player;
  const deadT =
    state.status === "defeat" && endedAtMs > 0
      ? clamp01((nowMs - endedAtMs - 100) / 780)
      : 0;
  const alive = 1 - deadT;
  if (alive <= 0) return;

  // Fake Z height: the body lifts off the floor during a roll while the
  // ground position (p.x, p.y) stays the source of truth for hitboxes.
  const z = Math.max(0, p.z);
  const lift = clamp01(z / Math.max(1, config.player.rollZHeight));
  const drawY = p.y - z;

  // Roll/movement afterimages.
  if (trail.length > 0) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const point of trail) {
      const a = clamp01(point.life / point.maxLife);
      ctx.fillStyle = `rgba(255,218,160,${a * (point.rolling ? 0.11 : 0.06)})`;
      ctx.beginPath();
      ctx.arc(point.x, point.y, (point.rolling ? 15 : 9) * a + 2, 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }

  ctx.save();
  ctx.globalAlpha = alive;
  ctx.fillStyle = `rgba(0,0,0,${0.34 * (1 - lift * 0.45)})`;
  ctx.beginPath();
  const shadowScale = 1 - lift * 0.32;
  ctx.ellipse(p.x, p.y + 14, 19 * shadowScale, 8 * shadowScale, 0, 0, TAU);
  ctx.fill();
  ctx.restore();

  ctx.save();
  const flicker = p.hurtInvuln > 0 ? 0.68 + 0.32 * Math.sin(time * 46) : 1;
  ctx.globalAlpha = alive * flicker * (p.iFrameTimer > 0 ? 0.86 : 1);

  // Soft glow.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  const glow = ctx.createRadialGradient(p.x, drawY, 2, p.x, drawY, 50);
  glow.addColorStop(0, "rgba(255,216,152,.3)");
  glow.addColorStop(0.45, "rgba(255,196,120,.1)");
  glow.addColorStop(1, "rgba(255,190,110,0)");
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(p.x, drawY, 52, 0, TAU);
  ctx.fill();
  ctx.restore();

  // Dodge streak lines while rolling.
  if (p.rollTimer > 0) {
    const dir = Math.atan2(p.rollDirY, p.rollDirX);
    ctx.save();
    ctx.translate(p.x, drawY);
    ctx.rotate(dir);
    ctx.strokeStyle = "rgba(255,234,198,.36)";
    ctx.lineWidth = 1.6;
    ctx.lineCap = "round";
    for (const side of [-1, 1]) {
      ctx.beginPath();
      ctx.moveTo(-8, side * 10);
      ctx.lineTo(-32, side * 16);
      ctx.stroke();
    }
    ctx.restore();
  }

  // Invulnerability ring.
  if (p.iFrameTimer > 0) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    const radius = 27 + Math.sin(time * 26) * 1.6;
    ctx.beginPath();
    ctx.arc(p.x, drawY, radius, 0, TAU);
    ctx.strokeStyle = "rgba(255,230,176,.82)";
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.setLineDash([3, 5]);
    ctx.lineDashOffset = -time * 40;
    ctx.beginPath();
    ctx.arc(p.x, drawY, radius + 5, 0, TAU);
    ctx.strokeStyle = "rgba(255,212,154,.42)";
    ctx.lineWidth = 1.2;
    ctx.stroke();
    ctx.restore();
  }

  // Orbiting shell plates.
  ctx.save();
  ctx.translate(p.x, drawY);
  ctx.rotate(time * 1.7);
  ctx.strokeStyle = "rgba(246,232,204,.9)";
  ctx.lineWidth = 2.2;
  ctx.lineCap = "round";
  for (let i = 0; i < 2; i += 1) {
    ctx.beginPath();
    ctx.arc(0, 0, 20.5, i * Math.PI - 0.52, i * Math.PI + 0.52);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(235,184,102,.5)";
  ctx.lineWidth = 1;
  ctx.setLineDash([2, 6]);
  ctx.beginPath();
  ctx.arc(0, 0, 25, 0, TAU);
  ctx.stroke();
  ctx.restore();

  // Cooldown arc.
  if (p.rollCooldown > 0) {
    const charge = 1 - clamp01(p.rollCooldown / Math.max(0.001, config.player.rollCooldown));
    ctx.save();
    ctx.strokeStyle = "rgba(255,255,255,.08)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(p.x, drawY, 25, 0, TAU);
    ctx.stroke();
    ctx.strokeStyle = "rgba(235,184,102,.8)";
    ctx.lineWidth = 2;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.arc(p.x, drawY, 25, -Math.PI / 2, -Math.PI / 2 + charge * TAU);
    ctx.stroke();
    ctx.restore();
  }

  // Body.
  const body = ctx.createRadialGradient(p.x - 5, drawY - 6, 1, p.x, drawY, 15);
  body.addColorStop(0, "#fffdf5");
  body.addColorStop(0.34, "#f8e4bd");
  body.addColorStop(0.74, "#dcaa64");
  body.addColorStop(1, "#875b2d");
  ctx.beginPath();
  ctx.arc(p.x, drawY, 13.5, 0, TAU);
  ctx.fillStyle = body;
  ctx.fill();
  ctx.strokeStyle = "rgba(255,248,232,.72)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  // Tiny eye toward the facing direction.
  ctx.beginPath();
  ctx.arc(p.x + p.facingX * 5.2, drawY + p.facingY * 5.2, 2.4, 0, TAU);
  ctx.fillStyle = "rgba(58,35,17,.72)";
  ctx.fill();

  if (p.hitFlash > 0) {
    ctx.beginPath();
    ctx.arc(p.x, drawY, 14.5, 0, TAU);
    ctx.fillStyle = `rgba(255,92,86,${p.hitFlash * 0.42})`;
    ctx.fill();
  }
  ctx.restore();
}

function drawBullets(
  ctx: CanvasRenderingContext2D,
  input: RenderInput,
  time: number,
): void {
  const { state, nowMs, endedAtMs } = input;
  const victoryT =
    state.status === "victory" && endedAtMs > 0
      ? clamp01((nowMs - endedAtMs) / 700)
      : 0;
  const fade = 1 - victoryT;
  if (fade <= 0) return;

  const bullets = state.bullets;

  ctx.save();
  ctx.globalAlpha = fade;
  ctx.globalCompositeOperation = "lighter";

  // Trails and glows.
  for (const b of bullets) {
    if (b.owner === "player") {
      const tailX = b.x - b.vx * 0.026;
      const tailY = b.y - b.vy * 0.026;
      const lineGrad = ctx.createLinearGradient(tailX, tailY, b.x, b.y);
      lineGrad.addColorStop(0, "rgba(235,184,102,0)");
      lineGrad.addColorStop(1, "rgba(255,230,178,.85)");
      ctx.strokeStyle = lineGrad;
      ctx.lineWidth = 3.2;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(tailX, tailY);
      ctx.lineTo(b.x, b.y);
      ctx.stroke();

      const halo = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, 16);
      halo.addColorStop(0, "rgba(255,222,160,.55)");
      halo.addColorStop(1, "rgba(255,200,120,0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(b.x, b.y, 16, 0, TAU);
      ctx.fill();
      continue;
    }

    const rgb = b.kind === "ring" ? CORAL : ROSE;
    const tail = b.kind === "ring" ? 0.05 : 0.062;
    const tailX = b.x - b.vx * tail;
    const tailY = b.y - b.vy * tail;
    const trailGrad = ctx.createLinearGradient(tailX, tailY, b.x, b.y);
    trailGrad.addColorStop(0, `rgba(${rgb},0)`);
    trailGrad.addColorStop(1, `rgba(${rgb},.55)`);
    ctx.strokeStyle = trailGrad;
    ctx.lineWidth = b.radius * 1.3;
    ctx.lineCap = "round";
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(b.x, b.y);
    ctx.stroke();

    const pulse = 1 + Math.sin(time * 9 + b.seed * 20 + b.age * 8) * 0.07;
    const glowRadius = b.radius * 3.8 * pulse;
    const halo = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, glowRadius);
    halo.addColorStop(0, `rgba(${rgb},.58)`);
    halo.addColorStop(0.42, `rgba(${rgb},.2)`);
    halo.addColorStop(1, `rgba(${rgb},0)`);
    ctx.fillStyle = halo;
    ctx.beginPath();
    ctx.arc(b.x, b.y, glowRadius, 0, TAU);
    ctx.fill();
  }
  ctx.restore();

  // Bullet cores.
  ctx.save();
  ctx.globalAlpha = fade;
  for (const b of bullets) {
    if (b.owner === "player") {
      ctx.beginPath();
      ctx.arc(b.x, b.y, 3.1, 0, TAU);
      ctx.fillStyle = "#fffaf0";
      ctx.fill();
      ctx.beginPath();
      ctx.arc(b.x, b.y, 1.4, 0, TAU);
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      continue;
    }

    ctx.beginPath();
    ctx.arc(b.x, b.y, b.radius * 0.82, 0, TAU);
    ctx.fillStyle = b.kind === "ring" ? "#ffb083" : "#ff7f99";
    ctx.fill();
    ctx.beginPath();
    ctx.arc(b.x - b.radius * 0.12, b.y - b.radius * 0.12, b.radius * 0.46, 0, TAU);
    ctx.fillStyle = b.kind === "ring" ? "#fff2df" : "#ffe6ea";
    ctx.fill();
  }
  ctx.restore();
}

function drawEffects(ctx: CanvasRenderingContext2D, effects: Effects): void {
  // Expanding rings.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  for (const ring of effects.rings) {
    const age = ring.maxLife - ring.life;
    if (age < ring.delay) continue;
    const t = clamp01((age - ring.delay) / Math.max(0.001, ring.maxLife - ring.delay));
    const eased = 1 - Math.pow(1 - t, 2.3);
    const radius = ring.r0 + (ring.r1 - ring.r0) * eased;
    const alpha = Math.pow(1 - t, 2) * 0.68;
    ctx.beginPath();
    ctx.arc(ring.x, ring.y, radius, 0, TAU);
    ctx.strokeStyle = ring.color;
    ctx.globalAlpha = alpha;
    ctx.lineWidth = Math.max(0.4, ring.width * (1 - t * 0.6));
    ctx.stroke();
  }
  ctx.restore();

  // Sparks.
  ctx.save();
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  for (const spark of effects.sparks) {
    const a = clamp01(spark.life / spark.maxLife);
    ctx.globalAlpha = a;
    ctx.strokeStyle = spark.color;
    ctx.lineWidth = Math.max(0.5, spark.size * a);
    ctx.beginPath();
    ctx.moveTo(spark.x, spark.y);
    ctx.lineTo(spark.x - spark.vx * 0.024, spark.y - spark.vy * 0.024);
    ctx.stroke();
  }
  ctx.restore();
}

function drawJoystick(
  ctx: CanvasRenderingContext2D,
  joystick: JoystickVisual,
  dpr: number,
): void {
  if (!joystick.active) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.save();

  const { originX, originY, knobX, knobY, maxRadius } = joystick;
  const base = ctx.createRadialGradient(
    originX,
    originY,
    maxRadius * 0.2,
    originX,
    originY,
    maxRadius,
  );
  base.addColorStop(0, "rgba(8,14,16,.38)");
  base.addColorStop(1, "rgba(8,14,16,.14)");
  ctx.fillStyle = base;
  ctx.beginPath();
  ctx.arc(originX, originY, maxRadius, 0, TAU);
  ctx.fill();

  ctx.strokeStyle = "rgba(242,228,204,.28)";
  ctx.lineWidth = 1.2;
  ctx.stroke();

  ctx.setLineDash([3, 7]);
  ctx.strokeStyle = "rgba(235,184,102,.3)";
  ctx.beginPath();
  ctx.arc(originX, originY, maxRadius - 7, 0, TAU);
  ctx.stroke();
  ctx.setLineDash([]);

  ctx.strokeStyle = "rgba(255,226,180,.2)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(originX, originY);
  ctx.lineTo(knobX, knobY);
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(knobX, knobY, 21, 0, TAU);
  ctx.fillStyle = "rgba(240,214,166,.25)";
  ctx.fill();
  ctx.strokeStyle = "rgba(255,238,206,.78)";
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.beginPath();
  ctx.arc(knobX, knobY, 3.2, 0, TAU);
  ctx.fillStyle = "rgba(255,236,198,.9)";
  ctx.fill();
  ctx.restore();
}

export function renderGame(
  ctx: CanvasRenderingContext2D,
  canvas: HTMLCanvasElement,
  input: RenderInput,
): void {
  const { config, nowMs } = input;
  const cssW = Math.max(1, canvas.clientWidth);
  const cssH = Math.max(1, canvas.clientHeight);
  const dpr =
    typeof window !== "undefined" ? Math.min(window.devicePixelRatio || 1, 2) : 1;
  const targetW = Math.max(1, Math.round(cssW * dpr));
  const targetH = Math.max(1, Math.round(cssH * dpr));

  if (canvas.width !== targetW || canvas.height !== targetH) {
    canvas.width = targetW;
    canvas.height = targetH;
  }

  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = "#05080a";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  const scale = Math.min(cssW / config.world.width, cssH / config.world.height);
  const offsetX = (cssW - config.world.width * scale) / 2;
  const offsetY = (cssH - config.world.height * scale) / 2;
  const shake = input.shake;
  const shakeX = shake > 0.08 ? (Math.random() * 2 - 1) * shake : 0;
  const shakeY = shake > 0.08 ? (Math.random() * 2 - 1) * shake : 0;

  ctx.setTransform(
    dpr * scale,
    0,
    0,
    dpr * scale,
    dpr * (offsetX + shakeX * scale),
    dpr * (offsetY + shakeY * scale),
  );

  const time = nowMs / 1000;
  drawBackdrop(ctx, config, time);
  drawArena(ctx, config, time);
  drawTelegraphs(ctx, input, time);
  drawBoss(ctx, input, time);
  drawPlayer(ctx, input, time);
  drawBullets(ctx, input, time);
  drawEffects(ctx, input.effects);

  if (input.screen === "playing") {
    drawJoystick(ctx, input.joystick, dpr);
  }
}
