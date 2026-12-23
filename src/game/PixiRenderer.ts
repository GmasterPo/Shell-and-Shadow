import type {
  Container,
  Graphics,
  Sprite,
  Text,
  Texture,
  WebGLRenderer,
} from "pixi.js";
import { AnimationManager } from "./AnimationManager";
import { Camera } from "./Camera";
import type { GameConfig } from "./config";
import type { Effects, TrailPoint } from "./effects";
import type { ControlsVisual } from "./inputHandler";
import { ENEMY_DEFS } from "./enemies";
import { ProceduralAssets } from "./pixelArt";
import {
  ROOM_HEIGHT,
  ROOM_WIDTH,
  TILE_SIZE,
  TileType,
  type DoorEntity,
  type Prop,
  type Room,
} from "./roomGenerator";
import {
  currentRoom,
  isBossActive,
  type EnemyState,
  type RoomCombatState,
} from "./roomSim";
import { turretPositions, type PatternState } from "./turretPatterns";

/**
 * PixiRenderer: pixel-art sprite renderer for the 2.5D room combat.
 *
 * The game is drawn in a fixed 480x270 virtual space on integer-scaled
 * texture sprites, with nearest-neighbor filtering and no antialiasing.
 * Every sprite comes from the canvases in pixelArt.ts and is reused for the
 * whole session. Room tiles, doors, props, actor shadows, Y-sorted actors,
 * projectiles and light effects each get their own layer.
 *
 * Y-sorting: props, the hero, enemies, the Warden and its turrets sit in one
 * sorted container and use `zIndex = ground y` (bottom of the footprint).
 * Fake height (dodge rolls, spawn rises, hit hops) only moves the visual
 * lift container; shadows stay on the ground.
 *
 * The renderer reads game state and never changes it, so gameplay logic and
 * visual work stay separate.
 */

export type ScreenName = "intro" | "playing" | "victory" | "defeat";

export type PixiFrameInput = {
  state: RoomCombatState;
  pattern: PatternState;
  config: GameConfig;
  nowMs: number;
  /** Touch control visuals: anchored joystick and attack button. */
  controls: ControlsVisual;
  effects: Effects;
  trail: TrailPoint[];
  shake: number;
  screen: ScreenName;
  endedAtMs: number;
  /** Developer-only collision rectangles drawn when ?debug=1 in dev builds. */
  debugRects?: ReadonlyArray<{ x: number; y: number; width: number; height: number }>;
};

/** Fixed virtual resolution. All scene coordinates live in this space. */
export const VIEW_W = 480;
export const VIEW_H = 270;

const ROOM_OX = (VIEW_W - ROOM_WIDTH) / 2;
const ROOM_OY = (VIEW_H - ROOM_HEIGHT) / 2;

const SMOKE_COLORS = {
  amber: 0xff8a3c,
  rose: 0xff4f8f,
  orange: 0xff7a2e,
};

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));

function computePixelScale(cssW: number, cssH: number): number {
  const dpr =
    typeof window !== "undefined"
      ? Math.min(2, window.devicePixelRatio || 1)
      : 1;
  const fit = Math.min((cssW * dpr) / VIEW_W, (cssH * dpr) / VIEW_H);
  return Math.max(1, Math.min(3, Math.floor(fit)));
}

type TextureSet = {
  floors: Texture[];
  bridge: Texture;
  wallTops: Texture[];
  wallFronts: Texture[];
  wallSides: Texture[];
  doorFloorV: Texture;
  doorFloorH: Texture;
  pits: Texture[];
  propPillar: Texture;
  propCrate: Texture;
  propTable: Texture;
  propTableFlipped: Texture;
  propBarrel: Texture;
  shadow: Texture;
  pIdle: Texture[];
  pRun: Texture[];
  pIdleFlash: Texture[];
  pRunFlash: Texture[];
  pRoll: Texture;
  pRollFlash: Texture;
  pHand: Texture;
  pGun: Texture;
  grunt: Texture[];
  gruntFlash: Texture[];
  spitter: Texture[];
  spitterFlash: Texture[];
  boss: Texture[];
  bossFlash: Texture[];
  bossTurret: Texture;
  glow: Texture;
  bolt: Texture;
  orbAmber: Texture;
  orbRose: Texture;
  orbOrange: Texture;
};

type PropNode = {
  sprite: Sprite;
  state: string;
};

type EnemyNode = {
  node: Container;
  lift: Container;
  body: Sprite;
  shadow: Sprite;
};

type GlowRequest = {
  x: number;
  y: number;
  r: number;
  color: number;
  alpha: number;
};

const AMBIENT_SCONCES = [
  { x: 52, y: 36 },
  { x: 122, y: 36 },
  { x: 230, y: 36 },
  { x: 300, y: 36 },
];

/* ------------------------------------------------------------------ */
/* Door gate drawing (a few rectangles, redrawn only when locks change) */
/* ------------------------------------------------------------------ */

function drawDoor(g: Graphics, door: DoorEntity): void {
  const frame = 0x1c2c31;
  const frameHi = 0x3d5f66;
  const gold = 0xc19350;
  const goldHi = 0xe6c17c;
  const goldLo = 0x7d5c2f;
  const dark = 0x0a1114;
  const bar = 0x9a7a45;

  if (door.side === "north" || door.side === "south") {
    const x0 = door.rect.x;
    const x1 = door.rect.x + door.rect.width;
    const north = door.side === "north";
    const yTop = north ? 2 : door.rect.y + 1;
    const yBot = north ? 30 : door.rect.y + 12;

    g.rect(x0 - 3, yTop, 4, yBot - yTop).fill({ color: frame });
    g.rect(x0 - 3, yTop, 4, 2).fill({ color: goldHi });
    g.rect(x0 - 3, yTop, 1, yBot - yTop).fill({ color: frameHi });
    g.rect(x1 - 1, yTop, 4, yBot - yTop).fill({ color: frame });
    g.rect(x1 - 1, yTop, 4, 2).fill({ color: frameHi });

    if (!door.locked) {
      g.rect(x0, yBot - 1, x1 - x0, 1).fill({ color: goldLo, alpha: 0.5 });
      return;
    }

    g.rect(x0, yTop, x1 - x0, yBot - yTop).fill({ color: dark, alpha: 0.86 });
    for (let bx = x0 + 3; bx < x1 - 1; bx += 5) {
      g.rect(bx, yTop, 2, yBot - yTop).fill({ color: bar });
      g.rect(bx, yTop, 1, yBot - yTop).fill({ color: gold });
    }
    g.rect(x0, yTop + 5, x1 - x0, 2).fill({ color: goldHi });
    g.rect(x0, yBot - 8, x1 - x0, 2).fill({ color: gold });
    const cx = (x0 + x1) / 2;
    const cy = (yTop + yBot) / 2;
    g.rect(cx - 5, cy - 4, 10, 9).fill({ color: dark });
    g.rect(cx - 4, cy - 3, 8, 7).fill({ color: goldHi });
    g.rect(cx - 1, cy - 1, 2, 3).fill({ color: dark });
    return;
  }

  const y0 = door.rect.y;
  const y1 = door.rect.y + door.rect.height;
  const west = door.side === "west";
  const xL = west ? 2 : door.rect.x + 1;
  const xR = west ? 14 : door.rect.x + 13;

  g.rect(xL, y0 - 3, xR - xL, 4).fill({ color: frame });
  g.rect(xL, y0 - 3, xR - xL, 2).fill({ color: frameHi });
  g.rect(xL, y1 - 1, xR - xL, 4).fill({ color: frame });
  g.rect(xL, y1 - 1, xR - xL, 2).fill({ color: frameHi });

  if (!door.locked) {
    g.rect(xL, (y0 + y1) / 2, xR - xL, 1).fill({ color: goldLo, alpha: 0.5 });
    return;
  }

  g.rect(xL, y0, xR - xL, y1 - y0).fill({ color: dark, alpha: 0.86 });
  for (let by = y0 + 3; by < y1 - 1; by += 5) {
    g.rect(xL, by, xR - xL, 2).fill({ color: bar });
    g.rect(xL, by, xR - xL, 1).fill({ color: gold });
  }
  g.rect(xL + 6, y0, 2, y1 - y0).fill({ color: goldHi });
  g.rect(xL + 1, y0, 2, y1 - y0).fill({ color: gold });
  const cx = (xL + xR) / 2;
  const cy = (y0 + y1) / 2;
  g.rect(cx - 5, cy - 5, 10, 10).fill({ color: dark });
  g.rect(cx - 4, cy - 4, 8, 8).fill({ color: goldHi });
  g.rect(cx - 1, cy - 1, 2, 3).fill({ color: dark });
}

function propTextureFor(prop: Prop, tex: TextureSet): Texture {
  switch (prop.kind) {
    case "pillar":
      return tex.propPillar;
    case "crate":
      return tex.propCrate;
    case "table":
      return prop.state === "flipped" ? tex.propTableFlipped : tex.propTable;
    case "barrel":
      return tex.propBarrel;
  }
}

/* ------------------------------------------------------------------ */
/* Renderer                                                            */
/* ------------------------------------------------------------------ */

export class PixiRenderer {
  private readonly P: typeof import("pixi.js");
  private readonly renderer: WebGLRenderer;
  private readonly canvas: HTMLCanvasElement;
  private readonly stage: Container;
  private readonly root: Container;
  private readonly roomRoot: Container;
  private readonly staticLayer: Container;
  private readonly doorLayer: Graphics;
  private readonly shadowLayer: Container;
  private readonly ambientGlowLayer: Container;
  private readonly worldLayer: Container;
  private readonly fxLayer: Graphics;
  private readonly telegraphLayer: Graphics;
  private readonly bulletGlowLayer: Container;
  private readonly bulletLayer: Container;
  private readonly glowLayer: Container;
  private readonly controlsLayer: Container;
  private readonly joystickLayer: Graphics;
  private readonly attackLayer: Graphics;
  private readonly attackLabel: Text;
  private readonly dodgeLayer: Graphics;
  private readonly dodgeLabel: Text;
  private readonly damageLayer: Container;
  private readonly damageTexts: Text[] = [];
  private attackPressAnim = 0;
  private readonly textures: TextureSet;
  private readonly textureList: Texture[] = [];

  /* visual-only memory */
  private backW: number;
  private backH: number;
  private pixelScale: number;
  private cssW = 0;
  private cssH = 0;
  private lastNowMs = 0;
  private playerAnim = 0;
  private wasRolling = false;
  private landSquash = 0;
  private renderedRoomId: string | null = null;
  private doorSignature = "";

  /* room nodes */
  private readonly propNodes = new Map<string, PropNode>();
  private readonly enemyNodes = new Map<number, EnemyNode>();
  private readonly enemyNodePool: EnemyNode[] = [];

  /* player */
  private readonly playerNode: Container;
  private readonly playerLift: Container;
  private readonly playerBody: Sprite;
  private readonly playerWeapon: Sprite;
  private readonly playerHand: Sprite;
  private readonly playerShadow: Sprite;

  /* boss */
  private readonly bossNode: Container;
  private readonly bossLift: Container;
  private readonly bossBody: Sprite;
  private readonly bossShadow: Sprite;
  private readonly bossTurrets: Sprite[];

  /* pooled sprites */
  private readonly bulletSprites: Sprite[] = [];
  private readonly bulletGlowSprites: Sprite[] = [];
  private readonly fxGlowSprites: Sprite[] = [];
  private readonly ambientGlows: Sprite[] = [];
  private readonly frameGlows: GlowRequest[] = [];
  private destroyed = false;

  private constructor(
    P: typeof import("pixi.js"),
    renderer: WebGLRenderer,
    canvas: HTMLCanvasElement,
    backW: number,
    backH: number,
    pixelScale: number,
  ) {
    this.P = P;
    this.renderer = renderer;
    this.canvas = canvas;
    this.backW = backW;
    this.backH = backH;
    this.pixelScale = pixelScale;

    this.textures = this.buildTextures(ProceduralAssets.build());

    this.stage = new P.Container();
    this.root = new P.Container();
    this.root.scale.set(pixelScale);
    this.roomRoot = new P.Container();
    this.roomRoot.position.set(ROOM_OX, ROOM_OY);
    this.root.addChild(this.roomRoot);
    this.stage.addChild(this.root);

    const backdrop = new P.Graphics();
    backdrop.rect(0, 0, VIEW_W, VIEW_H).fill({ color: 0x060b0e });
    this.root.addChildAt(backdrop, 0);

    this.staticLayer = new P.Container();
    this.doorLayer = new P.Graphics();
    this.shadowLayer = new P.Container();
    this.ambientGlowLayer = new P.Container();
    this.worldLayer = new P.Container();
    this.worldLayer.sortableChildren = true;
    this.fxLayer = new P.Graphics();
    this.telegraphLayer = new P.Graphics();
    this.bulletGlowLayer = new P.Container();
    this.bulletLayer = new P.Container();
    this.glowLayer = new P.Container();
    this.roomRoot.addChild(
      this.staticLayer,
      this.doorLayer,
      this.shadowLayer,
      this.ambientGlowLayer,
      this.worldLayer,
      this.fxLayer,
      this.telegraphLayer,
      this.bulletGlowLayer,
      this.bulletLayer,
      this.glowLayer,
    );

    this.controlsLayer = new P.Container();
    this.joystickLayer = new P.Graphics();
    this.attackLayer = new P.Graphics();
    this.dodgeLayer = new P.Graphics();
    this.attackLabel = new P.Text({
      text: "ATTACK",
      style: {
        fontFamily: "monospace",
        fontSize: 10,
        fontWeight: "700",
        letterSpacing: 1.2,
        fill: "#f6e8cc",
      },
    });
    this.attackLabel.anchor.set(0.5, 0.5);
    this.dodgeLabel = new P.Text({
      text: "DODGE",
      style: {
        fontFamily: "monospace",
        fontSize: 8,
        fontWeight: "700",
        letterSpacing: 0.8,
        fill: "#cfe8e0",
      },
    });
    this.dodgeLabel.anchor.set(0.5, 0.5);
    this.damageLayer = new P.Container();
    this.roomRoot.addChild(this.damageLayer);
    this.controlsLayer.addChild(
      this.joystickLayer,
      this.attackLayer,
      this.attackLabel,
      this.dodgeLayer,
      this.dodgeLabel,
    );
    this.stage.addChild(this.controlsLayer);

    // Ambient sconce light sprites, reused every frame.
    for (let i = 0; i < AMBIENT_SCONCES.length; i += 1) {
      const glow = new P.Sprite(this.textures.glow);
      glow.anchor.set(0.5, 0.5);
      glow.blendMode = "add";
      glow.tint = 0xffb668;
      this.ambientGlowLayer.addChild(glow);
      this.ambientGlows.push(glow);
    }

    // Player: modular body, weapon and hand in one lifted container.
    this.playerNode = new P.Container();
    this.playerLift = new P.Container();
    this.playerBody = new P.Sprite(this.textures.pIdle[0]);
    this.playerBody.anchor.set(0.5, 0.5);
    this.playerBody.position.set(0, -9);
    this.playerWeapon = new P.Sprite(this.textures.pGun);
    this.playerWeapon.anchor.set(4 / 13, 0.5);
    this.playerHand = new P.Sprite(this.textures.pHand);
    this.playerHand.anchor.set(0.5, 0.5);
    this.playerLift.addChild(this.playerBody, this.playerWeapon, this.playerHand);
    this.playerNode.addChild(this.playerLift);
    this.worldLayer.addChild(this.playerNode);
    this.playerShadow = new P.Sprite(this.textures.shadow);
    this.playerShadow.anchor.set(0.5, 0.5);
    this.shadowLayer.addChild(this.playerShadow);

    // Warden boss: body sprite, ground shadow and two rotating turrets.
    this.bossNode = new P.Container();
    this.bossLift = new P.Container();
    this.bossBody = new P.Sprite(this.textures.boss[0]);
    this.bossBody.anchor.set(0.5, 58 / 64);
    this.bossLift.addChild(this.bossBody);
    this.bossNode.addChild(this.bossLift);
    this.bossNode.visible = false;
    this.worldLayer.addChild(this.bossNode);
    this.bossShadow = new P.Sprite(this.textures.shadow);
    this.bossShadow.anchor.set(0.5, 0.5);
    this.bossShadow.visible = false;
    this.shadowLayer.addChild(this.bossShadow);
    this.bossTurrets = [0, 1].map(() => {
      const turret = new P.Sprite(this.textures.bossTurret);
      turret.anchor.set(4.5 / 16, 0.5);
      turret.visible = false;
      this.worldLayer.addChild(turret);
      return turret;
    });
  }

  /**
   * Create a Pixi WebGL renderer on the given canvas. The Pixi module is
   * imported dynamically so server rendering never touches it, and the
   * renderer is created directly so no ticker or auto-detect step is needed.
   */
  static async create(canvas: HTMLCanvasElement): Promise<PixiRenderer> {
    const PIXI = await import("pixi.js");
    const host = canvas.parentElement;
    const cssW = Math.max(1, host?.clientWidth ?? canvas.clientWidth ?? 960);
    const cssH = Math.max(1, host?.clientHeight ?? canvas.clientHeight ?? 540);
    const pixelScale = computePixelScale(cssW, cssH);
    const renderer = new PIXI.WebGLRenderer();
    await renderer.init({
      canvas,
      width: VIEW_W * pixelScale,
      height: VIEW_H * pixelScale,
      backgroundColor: 0x05080a,
      antialias: false,
      resolution: 1,
      autoDensity: false,
    });
    return new PixiRenderer(
      PIXI,
      renderer,
      canvas,
      VIEW_W * pixelScale,
      VIEW_H * pixelScale,
      pixelScale,
    );
  }

  destroy(): void {
    if (this.destroyed) return;
    this.destroyed = true;
    this.enemyNodePool.length = 0;
    this.enemyNodes.clear();
    this.stage.destroy({ children: true });
    for (const texture of this.textureList) {
      texture.destroy(true);
    }
    this.textureList.length = 0;
    this.renderer.destroy({ removeView: false });
  }

  /* --------------------------- textures ---------------------------- */

  private buildTextures(
    art: ReturnType<typeof ProceduralAssets.build>,
  ): TextureSet {
    const make = (canvas: HTMLCanvasElement): Texture => {
      const texture = this.P.Texture.from(canvas);
      texture.source.scaleMode = "nearest";
      texture.source.autoGenerateMipmaps = false;
      this.textureList.push(texture);
      return texture;
    };

    return {
      floors: art.tiles.floors.map(make),
      bridge: make(art.tiles.bridge),
      wallTops: art.tiles.wallTops.map(make),
      wallFronts: art.tiles.wallFronts.map(make),
      wallSides: art.tiles.wallSides.map(make),
      doorFloorV: make(art.tiles.doorFloorV),
      doorFloorH: make(art.tiles.doorFloorH),
      pits: art.tiles.pits.map(make),
      propPillar: make(art.props.pillar),
      propCrate: make(art.props.crate),
      propTable: make(art.props.table),
      propTableFlipped: make(art.props.tableFlipped),
      propBarrel: make(art.props.barrel),
      shadow: make(art.props.shadow),
      pIdle: art.player.idle.map(make),
      pRun: art.player.run.map(make),
      pIdleFlash: art.player.idleFlash.map(make),
      pRunFlash: art.player.runFlash.map(make),
      pRoll: make(art.player.roll),
      pRollFlash: make(art.player.rollFlash),
      pHand: make(art.player.hand),
      pGun: make(art.player.gun),
      grunt: art.grunt.frames.map(make),
      gruntFlash: art.grunt.flash.map(make),
      spitter: art.spitter.frames.map(make),
      spitterFlash: art.spitter.flash.map(make),
      boss: art.boss.frames.map(make),
      bossFlash: art.boss.flash.map(make),
      bossTurret: make(art.boss.turret),
      glow: make(art.fx.glow),
      bolt: make(art.fx.bolt),
      orbAmber: make(art.fx.orbAmber),
      orbRose: make(art.fx.orbRose),
      orbOrange: make(art.fx.orbOrange),
    };
  }

  /* ----------------------------- frame ----------------------------- */

  render(input: PixiFrameInput): void {
    if (this.destroyed) return;
    const { state, pattern, config, nowMs, screen } = input;
    const time = nowMs / 1000;
    const dt =
      this.lastNowMs > 0
        ? Math.min(0.05, Math.max(0.001, (nowMs - this.lastNowMs) / 1000))
        : 0.016;
    this.lastNowMs = nowMs;
    const room = currentRoom(state);

    // Integer pixel scaling: backing store is a whole multiple of 480x270.
    const host = this.canvas.parentElement;
    const cssW = Math.max(1, host?.clientWidth ?? this.canvas.clientWidth ?? 960);
    const cssH = Math.max(1, host?.clientHeight ?? this.canvas.clientHeight ?? 540);
    if (cssW !== this.cssW || cssH !== this.cssH) {
      this.cssW = cssW;
      this.cssH = cssH;
      const scale = computePixelScale(cssW, cssH);
      const backW = VIEW_W * scale;
      const backH = VIEW_H * scale;
      if (scale !== this.pixelScale || backW !== this.backW || backH !== this.backH) {
        this.pixelScale = scale;
        this.backW = backW;
        this.backH = backH;
        this.renderer.resize(backW, backH);
        this.root.scale.set(scale);
      }
    }

    // Subtle screen shake, snapped to whole virtual pixels via Camera.
    const shake = Camera.shakeOffset(input.shake, nowMs);
    this.root.position.set(
      shake.x * this.pixelScale,
      shake.y * this.pixelScale,
    );

    this.frameGlows.length = 0;

    this.syncRoom(room);
    this.drawDoors(room);
    this.updateProps(room);
    this.drawDamageNumbers(input.effects);

    const playerAlpha = this.syncPlayer(input, dt, time);
    this.syncEnemies(state, time);
    const bossVisible = this.syncBoss(state, pattern, time, nowMs, input.endedAtMs);
    this.updateAmbient(time);

    this.drawEffects(input.trail, input.effects);
    this.drawTelegraphs(state, pattern, bossVisible);
    if (input.debugRects) {
      for (const rect of input.debugRects) {
        this.telegraphLayer
          .rect(rect.x, rect.y, rect.width, rect.height)
          .stroke({ width: 1, color: 0x7dffb2, alpha: 0.85 });
      }
    }
    this.syncBullets(state, time);

    // Glows from combat events (muzzle flashes, explosions, pickups).
    for (const glow of input.effects.glows) {
      const t = clamp01(glow.life / glow.maxLife);
      this.frameGlows.push({
        x: glow.x,
        y: glow.y,
        r: glow.r,
        color: glow.color,
        alpha: glow.alpha * t,
      });
    }
    this.flushGlows();

    this.drawControls(input.controls, screen === "playing", dt);

    // One synchronous render per frame; the game loop drives all timing.
    this.renderer.render({ container: this.stage });
  }

  /* ----------------------------- room ------------------------------ */

  private syncRoom(room: Room): void {
    if (room.id === this.renderedRoomId) return;
    this.renderedRoomId = room.id;
    this.doorSignature = "";
    this.wasRolling = false;
    this.landSquash = 0;
    this.playerAnim = 0;

    this.staticLayer.removeChildren().forEach((child) => child.destroy());
    for (const entry of this.propNodes.values()) {
      entry.sprite.destroy();
    }
    this.propNodes.clear();
    for (const entry of this.enemyNodes.values()) {
      this.releaseEnemyNode(entry);
    }
    this.enemyNodes.clear();

    const tex = this.textures;
    // One sprite per tile, all sharing the small tile texture set.
    for (let ty = 0; ty < room.rows; ty += 1) {
      for (let tx = 0; tx < room.cols; tx += 1) {
        const tile = room.tiles[ty * room.cols + tx];
        let texture: Texture;
        if (tile === TileType.FLOOR) {
          const onBridge = room.bridges.some(
            (rect) =>
              tx >= rect.x &&
              tx < rect.x + rect.w &&
              ty >= rect.y &&
              ty < rect.y + rect.h,
          );
          texture = onBridge
            ? tex.bridge
            : tex.floors[(tx * 7 + ty * 13) % tex.floors.length];
        } else if (tile === TileType.PIT) {
          texture = tex.pits[(tx + ty) % tex.pits.length];
        } else if (tile === TileType.DOOR) {
          const verticalPassage = ty <= 1 || ty === room.rows - 1;
          texture = verticalPassage ? tex.doorFloorV : tex.doorFloorH;
        } else if (tile === TileType.WALL_TOP) {
          texture = tex.wallTops[(tx + ty) % tex.wallTops.length];
        } else if (tx === 0 || tx === room.cols - 1) {
          texture = tex.wallSides[(ty + tx) % tex.wallSides.length];
        } else {
          texture = tex.wallFronts[(tx + ty) % tex.wallFronts.length];
        }
        const sprite = new this.P.Sprite(texture);
        sprite.position.set(tx * TILE_SIZE, ty * TILE_SIZE);
        this.staticLayer.addChild(sprite);
      }
    }
  }

  private drawDoors(room: Room): void {
    const signature =
      room.id +
      "|" +
      room.doors.map((door) => `${door.side}:${door.locked ? 1 : 0}`).join(",");
    if (signature === this.doorSignature) return;
    this.doorSignature = signature;
    this.doorLayer.clear();
    for (const door of room.doors) {
      drawDoor(this.doorLayer, door);
    }
  }

  private createPropNode(prop: Prop): PropNode {
    const sprite = new this.P.Sprite(propTextureFor(prop, this.textures));
    sprite.anchor.set(0.5, 1);
    sprite.position.set(prop.x, prop.y);
    // Y-sort key: the bottom y coordinate of the prop footprint.
    sprite.zIndex = prop.sortY;
    this.worldLayer.addChild(sprite);
    return { sprite, state: prop.state };
  }

  private updateProps(room: Room): void {
    for (const prop of room.props) {
      let entry = this.propNodes.get(prop.id);
      if (prop.state === "destroyed") {
        if (entry) entry.sprite.visible = false;
        continue;
      }
      if (!entry) {
        entry = this.createPropNode(prop);
        this.propNodes.set(prop.id, entry);
      }
      entry.sprite.visible = true;
      if (entry.state !== prop.state) {
        entry.state = prop.state;
        entry.sprite.texture = propTextureFor(prop, this.textures);
        entry.sprite.scale.x =
          prop.state === "flipped" && prop.flippedDirX < 0 ? -1 : 1;
      }
      // Damaged barrels read slightly darker until they break.
      entry.sprite.tint =
        prop.kind === "barrel" && prop.hp < prop.maxHp ? 0xcfc0b2 : 0xffffff;
    }
  }

  /* ---------------------------- player ----------------------------- */

  private syncPlayer(
    input: PixiFrameInput,
    dt: number,
    time: number,
  ): number {
    const { state, config } = input;
    const player = state.player;
    const tex = this.textures;
    const rolling = player.rollTimer > 0;
    const speed = Math.hypot(player.vx, player.vy);
    const moving = speed > 18;
    const z = player.z;

    if (this.wasRolling && !rolling) this.landSquash = 1;
    this.wasRolling = rolling;
    if (this.landSquash > 0) {
      this.landSquash = Math.max(0, this.landSquash - dt * 6.5);
    }

    this.playerAnim += dt * (rolling ? 14 : moving ? 12.5 : 4.5);
    const flash = player.hitFlash > 0.05;

    // Body frame: 4-frame idle, 6-frame run, compact roll frame.
    if (rolling) {
      this.playerBody.texture = flash ? tex.pRollFlash : tex.pRoll;
      const rollT = clamp01(player.rollElapsed / Math.max(0.05, player.rollDuration));
      const dir = player.rollDirX < 0 ? -1 : 1;
      this.playerBody.rotation = rollT * Math.PI * 2 * dir;
    } else {
      this.playerBody.rotation = 0;
      if (moving) {
        const frame = Math.floor(this.playerAnim) % 6;
        this.playerBody.texture = flash ? tex.pRunFlash[frame] : tex.pRun[frame];
      } else {
        const frame = Math.floor(this.playerAnim) % 4;
        this.playerBody.texture = flash ? tex.pIdleFlash[frame] : tex.pIdle[frame];
      }
    }

    // Squash and stretch: breathing, run lean, roll tuck, landing squash.
    let sx = 1;
    let sy = 1;
    if (rolling) {
      sx = 0.88;
      sy = 0.86;
    } else {
      if (moving) {
        sy += 0.05 + 0.025 * Math.sin(time * 15);
        sx -= 0.04;
      } else {
        sy += 0.02 * Math.sin(time * 3.2);
      }
      if (this.landSquash > 0) {
        const k = this.landSquash;
        sx += 0.18 * k;
        sy -= 0.18 * k;
      }
      if (player.hitFlash > 0) {
        sx += 0.12 * player.hitFlash;
        sy -= 0.1 * player.hitFlash;
      }
    }
    const facing = player.facingX < 0 ? -1 : 1;
    this.playerBody.scale.set(sx * facing, sy);
    this.playerBody.position.set(0, -9);

    // Fake height: the roll arc lifts the body, weapon and hand together.
    this.playerLift.position.set(0, -z);

    // Weapon and hand rotate toward the aim direction.
    const aim = Math.atan2(player.facingY, player.facingX);
    const recoilWindow = 0.06;
    const sinceShot = config.player.fireInterval - player.fireTimer;
    const recoil =
      sinceShot >= 0 && sinceShot <= recoilWindow
        ? 2.2 * (1 - sinceShot / recoilWindow)
        : 0;
    const dirX = Math.cos(aim);
    const dirY = Math.sin(aim);
    const wx = player.facingX * 4.5 - dirX * recoil;
    const wy = -10 + player.facingY * 2.5 - dirY * recoil;
    this.playerWeapon.position.set(wx, wy);
    this.playerWeapon.rotation = aim;
    this.playerWeapon.visible = true;
    this.playerHand.position.set(wx + dirX * 1.5, wy + dirY * 1.5);
    this.playerHand.rotation = aim;
    this.playerHand.visible = true;

    // Ground position, sorting and flicker states.
    this.playerNode.position.set(Math.round(player.x), Math.round(player.y));
    this.playerNode.zIndex = player.y;
    this.playerNode.visible = true;
    let alpha = 1;
    if (player.hurtInvuln > 0) {
      alpha *= 0.68 + 0.32 * Math.sin(time * 46);
    }
    if (player.iFrameTimer > 0) alpha *= 0.88;
    if (state.status === "defeat" && input.endedAtMs > 0) {
      alpha *= 1 - clamp01((input.nowMs - input.endedAtMs - 120) / 700);
    }
    this.playerLift.alpha = alpha;

    // Shadow stays on the ground and shrinks as the hero rises.
    this.playerShadow.position.set(Math.round(player.x), Math.round(player.y));
    const shadowScale = 0.66 * (1 - Math.min(0.42, z * 0.028));
    this.playerShadow.scale.set(shadowScale, shadowScale);
    this.playerShadow.alpha = alpha * (1 - Math.min(0.35, z * 0.022));
    return alpha;
  }

  /* ---------------------------- enemies ---------------------------- */

  private createEnemyNode(): EnemyNode {
    const node = new this.P.Container();
    const lift = new this.P.Container();
    const body = new this.P.Sprite(this.textures.grunt[0]);
    body.anchor.set(0.5, 1);
    lift.addChild(body);
    node.addChild(lift);
    this.worldLayer.addChild(node);
    const shadow = new this.P.Sprite(this.textures.shadow);
    shadow.anchor.set(0.5, 0.5);
    this.shadowLayer.addChild(shadow);
    return { node, lift, body, shadow };
  }

  /** Reuse a pooled enemy node (container, lift, body, shadow) or make one. */
  private acquireEnemyNode(): EnemyNode {
    const pooled = this.enemyNodePool.pop();
    if (!pooled) return this.createEnemyNode();
    pooled.node.visible = true;
    pooled.node.alpha = 1;
    pooled.shadow.visible = true;
    return pooled;
  }

  /** Hide a dead enemy's node and keep it for reuse; cap the pool at 32. */
  private releaseEnemyNode(entry: EnemyNode): void {
    if (this.enemyNodePool.length >= 32) {
      entry.node.destroy({ children: true });
      entry.shadow.destroy();
      return;
    }
    entry.node.visible = false;
    entry.node.alpha = 0;
    entry.shadow.visible = false;
    this.enemyNodePool.push(entry);
  }

  private syncEnemies(state: RoomCombatState, time: number): void {
    const tex = this.textures;
    const live = new Set<number>();

    for (const enemy of state.enemies) {
      if (enemy.hp <= 0) continue;
      live.add(enemy.id);
      let entry = this.enemyNodes.get(enemy.id);
      if (!entry) {
        entry = this.acquireEnemyNode();
        this.enemyNodes.set(enemy.id, entry);
      }
      const def = ENEMY_DEFS[enemy.kind];
      const spitter = def.behavior === "ranged";
      const spitterFamily = spitter || def.behavior === "area";
      const flash = enemy.hitFlash > 0.08;
      const frames = spitterFamily
        ? flash
          ? tex.spitterFlash
          : tex.spitter
        : flash
          ? tex.gruntFlash
          : tex.grunt;
      const speed = Math.hypot(enemy.vx, enemy.vy);
      const frame = AnimationManager.frameFor(
        time,
        speed > 8 ? 10 : 5,
        4,
        enemy.id * 0.7,
      );
      entry.body.texture = frames[frame];

      // Status and kind tints keep enemies readable in pixel art.
      const frozen = enemy.statuses.some(
        (effect) => effect.kind === "freeze" && effect.remaining > 0,
      );
      const burning = enemy.statuses.some(
        (effect) =>
          (effect.kind === "burn" || effect.kind === "poison") &&
          effect.remaining > 0,
      );
      let tint = 0xffffff;
      if (frozen) tint = 0xa8e4ff;
      else if (burning) tint = 0xffb27a;
      else if (enemy.kind === "fast_grunt") tint = 0xa8e0c8;
      else if (enemy.kind === "heavy_grunt") tint = 0xd99a8a;
      else if (enemy.kind === "charger") tint = 0xffc98c;
      else if (enemy.kind === "bloater") tint = 0xb9e08e;
      entry.body.tint = tint;

      // Spawn rise uses the same fake-height offset as the hero's roll.
      const rise = clamp01(1 - enemy.spawnDelay / 0.45);
      const liftZ = (1 - rise) * 9 + (enemy.hitFlash > 0 ? enemy.hitFlash * 2.2 : 0);
      const kindScale =
        enemy.kind === "fast_grunt"
          ? 0.86
          : enemy.kind === "heavy_grunt"
            ? 1.32
            : enemy.kind === "charger"
              ? 1.08
              : enemy.kind === "bloater"
                ? 1.14
                : 1;
      const grow = (0.72 + 0.28 * rise) * kindScale;
      const flip = enemy.facingX < 0 ? -1 : 1;
      entry.lift.position.set(0, -liftZ);
      entry.body.scale.set(grow * flip, grow);
      entry.node.position.set(Math.round(enemy.x), Math.round(enemy.y));
      entry.node.zIndex = enemy.y;
      entry.node.alpha = 0.3 + 0.7 * rise;

      entry.shadow.position.set(Math.round(enemy.x), Math.round(enemy.y));
      const shadowScale = 0.62 * grow * (1 - Math.min(0.35, liftZ * 0.025));
      entry.shadow.scale.set(shadowScale, shadowScale);
      entry.shadow.alpha = 0.9 * (0.35 + 0.65 * rise);

      // Spitter charge: a small glow gathers in front of the mask.
      if (spitter && rise >= 1 && enemy.fireTimer > 0 && enemy.fireTimer < 0.45) {
        const charge = 1 - enemy.fireTimer / 0.45;
        this.frameGlows.push({
          x: enemy.x + enemy.facingX * 4,
          y: enemy.y - 9,
          r: 7 + charge * 5,
          color: SMOKE_COLORS.rose,
          alpha: 0.25 + charge * 0.4,
        });
      }

      // Charger/Heavy Grunt wind-up: amber glow marks the dash telegraph.
      if (def.behavior === "charger" && rise >= 1 && enemy.aiPhase === "windup") {
        const windup = Math.max(0.001, def.chargeWindup);
        const charge = 1 - clamp01(enemy.aiTimer / windup);
        this.frameGlows.push({
          x: enemy.x + enemy.facingX * 5,
          y: enemy.y - 9,
          r: 8 + charge * 7,
          color: SMOKE_COLORS.amber,
          alpha: 0.28 + charge * 0.45,
        });
      }

      // Bloater fuse: a growing glow and ring warn of the blast.
      if (def.behavior === "area" && rise >= 1 && enemy.aiPhase === "fuse") {
        const fuse = Math.max(0.001, def.fuseTime);
        const charge = 1 - clamp01(enemy.aiTimer / fuse);
        const radius = def.blastRadius;
        this.frameGlows.push({
          x: enemy.x,
          y: enemy.y - 6,
          r: 10 + charge * radius * 0.55,
          color: SMOKE_COLORS.orange,
          alpha: 0.24 + charge * 0.4,
        });
        this.frameGlows.push({
          x: enemy.x,
          y: enemy.y,
          r: radius * (0.25 + 0.75 * charge),
          color: SMOKE_COLORS.rose,
          alpha: 0.15 + charge * 0.35,
        });
      }
    }

    for (const [id, entry] of this.enemyNodes) {
      if (live.has(id)) continue;
      this.releaseEnemyNode(entry);
      this.enemyNodes.delete(id);
    }
  }

  /* ----------------------------- boss ------------------------------ */

  private syncBoss(
    state: RoomCombatState,
    pattern: PatternState,
    time: number,
    nowMs: number,
    endedAtMs: number,
  ): boolean {
    const tex = this.textures;
    const boss = state.boss;
    const inBossRoom = state.bossRoomId !== null;
    const active = inBossRoom && boss.hp > 0;
    const victoryT =
      inBossRoom && state.status === "victory" && endedAtMs > 0
        ? clamp01((nowMs - endedAtMs) / 1000)
        : 0;
    const visible = active || victoryT > 0;

    this.bossNode.visible = visible;
    this.bossShadow.visible = visible;
    for (const turret of this.bossTurrets) turret.visible = visible && active;
    if (!visible) return false;

    const groundY = boss.y + boss.radius * 0.72;
    const flash = boss.hitFlash > 0.08;
    const frames = flash ? tex.bossFlash : tex.boss;
    const frame = active ? Math.floor(time * 6) % 4 : 0;
    this.bossBody.texture = frames[frame];
    const breathe = active ? 1 + 0.012 * Math.sin(time * 3) : 1;
    this.bossBody.scale.set(breathe, breathe);

    const liftZ = active && boss.hitFlash > 0 ? boss.hitFlash * 2.2 : 0;
    this.bossLift.position.set(0, -liftZ);
    this.bossNode.position.set(Math.round(boss.x), Math.round(groundY));
    this.bossNode.zIndex = groundY;
    this.bossNode.alpha = 1 - victoryT * 0.85;
    this.bossLift.scale.set(1 + victoryT * 0.14, 1 + victoryT * 0.14);

    this.bossShadow.position.set(Math.round(boss.x), Math.round(groundY - 2));
    const shadowGrow = 1 + victoryT * 0.14;
    this.bossShadow.scale.set(2.3 * shadowGrow, 1.9 * shadowGrow);
    this.bossShadow.alpha = 0.95 * (1 - victoryT * 0.85);

    const turrets = turretPositions(boss);
    for (let i = 0; i < this.bossTurrets.length; i += 1) {
      const turret = this.bossTurrets[i];
      const pos = turrets[i];
      turret.position.set(Math.round(pos.x), Math.round(pos.y - liftZ));
      turret.rotation = boss.turretAngle + i * Math.PI;
      turret.zIndex = groundY + 1;
      turret.alpha = 1 - victoryT * 0.85;
    }

    // Charge glow and aim telegraph during the Warden's wind-up.
    if (active && pattern.phase === "windup") {
      const charge = clamp01(pattern.timer / Math.max(0.001, pattern.phaseTotal));
      const color =
        pattern.kind === "radial" ? SMOKE_COLORS.amber : SMOKE_COLORS.rose;
      for (const pos of turrets) {
        this.frameGlows.push({
          x: pos.x,
          y: pos.y,
          r: 10 + charge * 14,
          color,
          alpha: 0.25 + charge * 0.45,
        });
      }
    }

    return active;
  }

  private updateAmbient(time: number): void {
    for (let i = 0; i < this.ambientGlows.length; i += 1) {
      const sprite = this.ambientGlows[i];
      const pos = AMBIENT_SCONCES[i];
      const flicker = 0.5 + 0.5 * Math.sin(time * 5.5 + i * 1.9);
      sprite.position.set(pos.x, pos.y);
      sprite.alpha = 0.14 + 0.06 * flicker;
      const s = (30 + 4 * flicker) / 16;
      sprite.scale.set(s, s);
    }
  }

  /* --------------------------- telegraphs -------------------------- */

  private drawTelegraphs(
    state: RoomCombatState,
    pattern: PatternState,
    bossActive: boolean,
  ): void {
    const g = this.telegraphLayer;
    g.clear();
    if (!bossActive || pattern.phase !== "windup") return;
    const boss = state.boss;
    const charge = clamp01(pattern.timer / Math.max(0.001, pattern.phaseTotal));
    if (pattern.kind === "radial") {
      g.circle(boss.x, boss.y, boss.radius + 12 + 26 * charge).stroke({
        width: 2,
        color: 0xff9a5c,
        alpha: 0.22 + 0.4 * charge,
      });
      return;
    }
    const color = 0xff5c8c;
    for (const pos of turretPositions(boss)) {
      const dx = Math.cos(pattern.aimAngle);
      const dy = Math.sin(pattern.aimAngle);
      g.moveTo(pos.x, pos.y)
        .lineTo(pos.x + dx * 46, pos.y + dy * 46)
        .stroke({ width: 1.5, color, alpha: 0.28 + 0.45 * charge });
    }
  }

  /* ------------------------------ FX ------------------------------- */

  private drawDamageNumbers(effects: Effects): void {
    const numbers = effects.numbers;
    let used = 0;
    for (const number of numbers) {
      let text = this.damageTexts[used];
      if (!text) {
        text = new this.P.Text({
          text: "",
          style: {
            fontFamily: "monospace",
            fontSize: 9,
            fontWeight: "700",
            fill: "#fff4dc",
            stroke: { color: "#14100c", width: 2 },
          },
        });
        text.anchor.set(0.5, 0.5);
        this.damageLayer.addChild(text);
        this.damageTexts.push(text);
      }
      const t = clamp01(number.life / Math.max(0.001, number.maxLife));
      text.text = number.critical ? `${number.value}!` : `${number.value}`;
      text.tint = number.critical ? 0xffe6a8 : 0xfff4dc;
      text.style.fontSize = number.critical ? 11 : 9;
      text.alpha = Math.min(1, t * 1.8);
      text.position.set(Math.round(number.x), Math.round(number.y));
      text.visible = true;
      used += 1;
      if (used >= 24) break;
    }
    for (let i = used; i < this.damageTexts.length; i += 1) {
      this.damageTexts[i].visible = false;
    }
  }

  private drawEffects(trail: TrailPoint[], effects: Effects): void {
    const g = this.fxLayer;
    g.clear();

    for (const point of trail) {
      const alpha = clamp01(point.life / Math.max(0.001, point.maxLife)) * 0.22;
      g.circle(point.x, point.y, point.rolling ? 6 : 4).fill({
        color: 0xffe6b0,
        alpha,
      });
    }

    for (const ring of effects.rings) {
      const total = Math.max(0.001, ring.maxLife - ring.delay);
      const t = 1 - ring.life / total;
      if (t < 0) continue;
      const tc = clamp01(t);
      const eased = 1 - (1 - tc) * (1 - tc);
      const r = ring.r0 + (ring.r1 - ring.r0) * eased;
      g.circle(ring.x, ring.y, r).stroke({
        width: ring.width,
        color: ring.color,
        alpha: ring.alpha * (1 - tc * tc),
      });
    }

    for (const spark of effects.sparks) {
      const alpha = clamp01(spark.life / Math.max(0.001, spark.maxLife));
      const size = Math.max(1, Math.round(spark.size));
      const x = spark.x - size / 2;
      const y = spark.y - size / 2;
      g.rect(x, y, size, size).fill({ color: spark.color, alpha });
    }
  }

  /* ---------------------------- bullets ---------------------------- */

  private acquirePooled(
    pool: Sprite[],
    index: number,
    layer: Container,
    additive: boolean,
  ): Sprite {
    let sprite = pool[index];
    if (!sprite) {
      sprite = new this.P.Sprite(this.textures.glow);
      sprite.anchor.set(0.5, 0.5);
      if (additive) sprite.blendMode = "add";
      layer.addChild(sprite);
      pool[index] = sprite;
    }
    sprite.visible = true;
    return sprite;
  }

  private syncBullets(state: RoomCombatState, time: number): void {
    const tex = this.textures;
    let count = 0;
    let glowCount = 0;

    for (const bullet of state.bullets) {
      const sprite = this.acquirePooled(
        this.bulletSprites,
        count,
        this.bulletLayer,
        false,
      );
      let glowColor = 0;
      if (bullet.owner === "player") {
        sprite.texture = tex.bolt;
        sprite.rotation = Math.atan2(bullet.vy, bullet.vx);
        sprite.scale.set(1, 1);
      } else if (bullet.owner === "boss") {
        const ring = bullet.kind === "ring";
        sprite.texture = ring ? tex.orbAmber : tex.orbRose;
        sprite.rotation = 0;
        glowColor = ring ? SMOKE_COLORS.amber : SMOKE_COLORS.rose;
      } else {
        sprite.texture = tex.orbOrange;
        sprite.rotation = 0;
        glowColor = SMOKE_COLORS.orange;
      }
      const pulse =
        bullet.owner === "player"
          ? 1
          : 1 + 0.05 * Math.sin(time * 18 + bullet.seed * 6.28);
      const sizeScale =
        bullet.owner === "player" ? 1 : Math.max(0.8, bullet.radius / 4.2);
      sprite.scale.set(sizeScale * pulse, sizeScale * pulse);
      sprite.position.set(Math.round(bullet.x), Math.round(bullet.y));
      count += 1;

      if (glowColor !== 0) {
        const glow = this.acquirePooled(
          this.bulletGlowSprites,
          glowCount,
          this.bulletGlowLayer,
          true,
        );
        glow.tint = glowColor;
        glow.alpha = 0.26;
        const gs = Math.max(0.2, (bullet.radius * 5) / 32);
        glow.scale.set(gs, gs);
        glow.position.set(Math.round(bullet.x), Math.round(bullet.y));
        glowCount += 1;
      }
    }

    for (let i = count; i < this.bulletSprites.length; i += 1) {
      this.bulletSprites[i].visible = false;
    }
    for (let i = glowCount; i < this.bulletGlowSprites.length; i += 1) {
      this.bulletGlowSprites[i].visible = false;
    }
  }

  private flushGlows(): void {
    let count = 0;
    for (const req of this.frameGlows) {
      if (count >= 32) break;
      const sprite = this.acquirePooled(
        this.fxGlowSprites,
        count,
        this.glowLayer,
        true,
      );
      sprite.texture = this.textures.glow;
      sprite.tint = req.color;
      sprite.alpha = clamp01(req.alpha);
      sprite.position.set(req.x, req.y);
      const s = Math.max(0.15, (req.r * 2) / 32);
      sprite.scale.set(s, s);
      sprite.position.set(Math.round(req.x), Math.round(req.y));
      count += 1;
    }
    for (let i = count; i < this.fxGlowSprites.length; i += 1) {
      this.fxGlowSprites[i].visible = false;
    }
  }

  /* ------------------------- touch controls ------------------------- */

  /**
   * Draw the anchored virtual joystick (lower-left) and attack button
   * (lower-right). Visual coordinates arrive in CSS pixels and are mapped to
   * the backing store here, so input stays free of renderer code.
   */
  private drawControls(
    controls: ControlsVisual,
    playing: boolean,
    dt: number,
  ): void {
    const joy = this.joystickLayer;
    const atk = this.attackLayer;
    const dodge = this.dodgeLayer;
    joy.clear();
    atk.clear();
    dodge.clear();
    this.attackLabel.visible = false;
    this.dodgeLabel.visible = false;
    if (!playing) {
      this.attackPressAnim = 0;
      return;
    }

    const toBacking = this.cssW > 0 ? this.backW / this.cssW : 1;
    const px = toBacking;
    const j = controls.joystick;
    const a = controls.attack;
    const d = controls.dodge;

    // Pressed feedback: scale-down eases in and out, frame-rate independent.
    const target = a.pressed ? 1 : 0;
    this.attackPressAnim +=
      (target - this.attackPressAnim) * Math.min(1, dt * 24);
    const press = this.attackPressAnim;

    // Joystick: fixed base, thumb follows the finger inside the base radius.
    const jx = j.originX * px;
    const jy = j.originY * px;
    const baseR = j.baseRadius * px;
    const knobR = j.knobRadius * px;
    const kx = j.knobX * px;
    const ky = j.knobY * px;
    joy.circle(jx, jy, baseR).fill({
      color: 0x081013,
      alpha: j.active ? 0.4 : 0.24,
    });
    joy.circle(jx, jy, baseR).stroke({
      width: 2 * px,
      color: 0xf6e8cc,
      alpha: j.active ? 0.6 : 0.32,
    });
    joy.circle(jx, jy, baseR * 0.62).stroke({
      width: 1 * px,
      color: 0xf6e8cc,
      alpha: 0.14,
    });
    joy.circle(jx, jy, baseR * Math.max(0.04, j.deadZone)).stroke({
      width: 1 * px,
      color: 0xf6e8cc,
      alpha: 0.1,
    });
    joy.circle(kx, ky, knobR).fill({
      color: 0xf6e8cc,
      alpha: j.active ? 0.38 : 0.2,
    });
    joy.circle(kx, ky, knobR).stroke({
      width: 2 * px,
      color: j.active ? 0xffd98c : 0xebb866,
      alpha: j.active ? 0.95 : 0.6,
    });
    joy.circle(kx, ky, knobR * 0.34).fill({
      color: 0xffd98c,
      alpha: j.active ? 0.75 : 0.4,
    });

    // Attack button: draws down when pressed and shows a reticle plus label.
    const scale = 1 - 0.12 * press;
    const ax = a.x * px;
    const ay = a.y * px;
    const ar = a.radius * px * scale;
    atk.circle(ax, ay, ar * 1.08).stroke({
      width: 2 * px,
      color: 0xffb668,
      alpha: 0.18 + 0.42 * press,
    });
    atk.circle(ax, ay, ar).fill({
      color: a.pressed ? 0x3a2418 : 0x0b1416,
      alpha: a.pressed ? 0.58 : 0.36,
    });
    atk.circle(ax, ay, ar).stroke({
      width: 3 * px,
      color: a.pressed ? 0xffe2a8 : 0xebb866,
      alpha: a.pressed ? 0.95 : 0.72,
    });
    atk.circle(ax, ay, ar * 0.82).stroke({
      width: 1 * px,
      color: 0xf6e8cc,
      alpha: a.pressed ? 0.5 : 0.24,
    });

    const iconColor = a.pressed ? 0xffe6b0 : 0xf6e8cc;
    const iconAlpha = a.pressed ? 0.95 : 0.74;
    const icx = ax;
    const icy = ay - ar * 0.2;
    const ir = ar * 0.27;
    atk.circle(icx, icy, ir).stroke({
      width: 2 * px,
      color: iconColor,
      alpha: iconAlpha,
    });
    atk.circle(icx, icy, Math.max(1.5 * px, ir * 0.26)).fill({
      color: iconColor,
      alpha: iconAlpha,
    });
    atk.rect(icx - ir * 0.55, icy - 1 * px, ir * 1.1, 2 * px).fill({
      color: iconColor,
      alpha: iconAlpha * 0.9,
    });
    atk.rect(icx - 1 * px, icy - ir * 0.55, 2 * px, ir * 1.1).fill({
      color: iconColor,
      alpha: iconAlpha * 0.9,
    });

    this.attackLabel.position.set(ax, ay + ar * 0.46);
    this.attackLabel.scale.set(px * scale);
    this.attackLabel.alpha = a.pressed ? 1 : 0.8;
    this.attackLabel.visible = true;

    // Dedicated dodge button: smaller teal ring left of ATTACK.
    const dx = d.x * px;
    const dy = d.y * px;
    const dr = d.radius * px * (1 - 0.12 * (d.pressed ? 1 : 0));
    dodge.circle(dx, dy, dr).fill({
      color: d.pressed ? 0x163030 : 0x0a1718,
      alpha: d.pressed ? 0.6 : 0.34,
    });
    dodge.circle(dx, dy, dr).stroke({
      width: 2 * px,
      color: d.pressed ? 0xd8fff2 : 0x8fd4c4,
      alpha: d.pressed ? 0.95 : 0.7,
    });
    dodge.circle(dx, dy, dr * 0.82).stroke({
      width: 1 * px,
      color: 0xf6e8cc,
      alpha: d.pressed ? 0.45 : 0.2,
    });
    // Small forward chevrons mark the roll direction icon.
    const chevColor = d.pressed ? 0xd8fff2 : 0xcfe8e0;
    for (let i = 0; i < 2; i += 1) {
      const ox = dx + (i - 0.5) * dr * 0.26;
      const oy = dy - dr * 0.16;
      dodge.rect(ox - dr * 0.05, oy, dr * 0.1, dr * 0.3).fill({
        color: chevColor,
        alpha: d.pressed ? 0.95 : 0.7,
      });
    }
    this.dodgeLabel.position.set(dx, dy + dr * 0.48);
    this.dodgeLabel.scale.set(px);
    this.dodgeLabel.alpha = d.pressed ? 1 : 0.78;
    this.dodgeLabel.visible = true;
  }
}
