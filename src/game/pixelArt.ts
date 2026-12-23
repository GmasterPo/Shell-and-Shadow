/**
 * Pixel-art texture sources for the Pixi renderer.
 *
 * Every sprite is painted once into a tiny canvas at native pixel size.
 * The renderer wraps these canvases in nearest-neighbor Pixi textures, so
 * textures and animation frames are built one time and reused for the whole
 * session. This module only uses the 2D canvas API and stays out of gameplay
 * logic.
 *
 * Environment colors are muted and slightly desaturated. Actors use a little
 * more contrast, and projectile textures use bright, saturated fills with
 * dark outlines so they stay readable over the floor.
 */

type Ctx = CanvasRenderingContext2D;

const mk = (w: number, h: number): { canvas: HTMLCanvasElement; ctx: Ctx } => {
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("2D canvas is not available for pixel art.");
  ctx.imageSmoothingEnabled = false;
  return { canvas, ctx };
};

const rect = (
  ctx: Ctx,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
): void => {
  ctx.fillStyle = color;
  ctx.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h));
};

const oval = (
  ctx: Ctx,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
  color: string,
): void => {
  ctx.fillStyle = color;
  for (let dy = -ry; dy <= ry; dy += 1) {
    const t = dy / (ry + 0.5);
    const half = Math.round(rx * Math.sqrt(Math.max(0, 1 - t * t)));
    if (half <= 0) continue;
    ctx.fillRect(Math.round(cx - half), Math.round(cy + dy), half * 2, 1);
  }
};

const softShadow = (
  ctx: Ctx,
  cx: number,
  cy: number,
  rx: number,
  ry: number,
): void => {
  ctx.save();
  ctx.globalAlpha = 0.36;
  oval(ctx, cx, cy, rx, ry, "#04080a");
  ctx.restore();
};

/* Muted, slightly desaturated palette for rooms and props. */
const P = {
  ink: "#0c1114",
  floor: "#1b2b2f",
  floorLo: "#142023",
  floorHi: "#253a3f",
  grout: "#111b1e",
  wallTop: "#2e464d",
  wallTopHi: "#48696f",
  wallTopLo: "#203339",
  wallFace: "#33525a",
  wallFaceHi: "#5a848b",
  wallFaceLo: "#243c42",
  mortar: "#1c3036",
  wallSide: "#294249",
  wallSideHi: "#3d6067",
  wallSideLo: "#1d3137",
  pit: "#060b0d",
  pitRim: "#0f1719",
  pitGlint: "#1d4446",
  stone: "#4a5d63",
  stoneHi: "#6b8086",
  stoneLo: "#2c3a3f",
  wood: "#6b5137",
  woodHi: "#8b6e4b",
  woodLo: "#463322",
  woodDark: "#30221a",
  gold: "#c19350",
  goldHi: "#e6c17c",
  goldLo: "#7d5c2f",
  cloth: "#2f4f5b",
  clothLo: "#1f3640",
  clothHi: "#41697a",
  helm: "#efe0c2",
  helmHi: "#fff5df",
  helmLo: "#bfa57d",
  boot: "#a88a60",
  /* actors */
  eye: "#2a1c12",
  grunt: "#3c3549",
  gruntHi: "#5c536d",
  gruntLo: "#241f2f",
  gruntOut: "#120f18",
  gruntEye: "#ff8a3c",
  gruntEyeHi: "#ffd074",
  plum: "#4c2e46",
  plumHi: "#714665",
  plumLo: "#2d1a2a",
  plumOut: "#150c14",
  mask: "#dcb069",
  maskHi: "#f6d795",
  maskLo: "#96703f",
  maskEye: "#ff4f7f",
  maskEyeHi: "#ffd0de",
  iron: "#38323c",
  ironHi: "#5a515f",
  ironLo: "#211c25",
  ironOut: "#110d14",
  maroon: "#43272e",
  maroonLo: "#2a181d",
  ember: "#d85f3e",
  emberHi: "#ffb266",
  emberCore: "#fff0c8",
  /* projectile fills: bright and saturated */
  bolt: "#ffe9a8",
  boltCore: "#ffffff",
  boltOut: "#5a3210",
  amber: "#ff9a3c",
  amberHi: "#ffd27a",
  amberOut: "#2a1406",
  rose: "#ff4f8f",
  roseHi: "#ffa5c0",
  roseOut: "#2a0a1c",
  orange: "#ff7a2e",
  orangeHi: "#ffc25a",
  orangeOut: "#2a0e06",
} as const;

type BodyColors = {
  out: string;
  helm: string;
  helmHi: string;
  helmLo: string;
  boot: string;
  leg: string;
  cloth: string;
  clothLo: string;
  clothHi: string;
  gold: string;
  goldHi: string;
  goldLo: string;
  eye: string;
  crest: string;
};

const PLAYER_COLORS: BodyColors = {
  out: P.ink,
  helm: P.helm,
  helmHi: P.helmHi,
  helmLo: P.helmLo,
  boot: P.boot,
  leg: P.woodLo,
  cloth: P.cloth,
  clothLo: P.clothLo,
  clothHi: P.clothHi,
  gold: P.gold,
  goldHi: P.goldHi,
  goldLo: P.goldLo,
  eye: P.eye,
  crest: P.gold,
};

const FLASH_COLORS: BodyColors = {
  out: "#fff8ea",
  helm: "#fff8ea",
  helmHi: "#ffffff",
  helmLo: "#ffe9c8",
  boot: "#fff0d8",
  leg: "#ffe0b8",
  cloth: "#fffaf0",
  clothLo: "#ffe6c4",
  clothHi: "#ffffff",
  gold: "#ffffff",
  goldHi: "#ffffff",
  goldLo: "#fff0d4",
  eye: "#ffffff",
  crest: "#ffffff",
};

/* ------------------------------------------------------------------ */
/* Tiles                                                               */
/* ------------------------------------------------------------------ */

function tileCanvas(draw: (ctx: Ctx) => void): HTMLCanvasElement {
  const { canvas, ctx } = mk(16, 16);
  draw(ctx);
  return canvas;
}

function buildTiles() {
  const floors = [0, 1, 2].map((variant) =>
    tileCanvas((ctx) => {
      rect(ctx, 0, 0, 16, 16, P.floor);
      rect(ctx, 0, 0, 16, 1, P.floorHi);
      rect(ctx, 0, 0, 1, 16, P.floorHi);
      rect(ctx, 0, 15, 16, 1, P.grout);
      rect(ctx, 15, 0, 1, 16, P.grout);
      if (variant === 0) {
        rect(ctx, 4, 5, 2, 1, P.floorLo);
        rect(ctx, 10, 9, 1, 1, P.floorHi);
        rect(ctx, 6, 11, 1, 1, P.floorLo);
      } else if (variant === 1) {
        rect(ctx, 3, 3, 1, 2, P.floorLo);
        rect(ctx, 11, 6, 2, 1, P.floorLo);
        rect(ctx, 7, 12, 1, 1, P.floorHi);
        rect(ctx, 12, 12, 1, 1, P.floorHi);
      } else {
        rect(ctx, 5, 4, 4, 1, P.floorLo);
        rect(ctx, 8, 5, 1, 2, P.floorLo);
        rect(ctx, 11, 10, 2, 1, P.floorHi);
        rect(ctx, 2, 9, 1, 1, P.floorHi);
      }
    }),
  );

  const bridge = tileCanvas((ctx) => {
    rect(ctx, 0, 0, 16, 16, P.wood);
    rect(ctx, 0, 0, 16, 1, P.woodLo);
    rect(ctx, 0, 4, 16, 1, P.woodLo);
    rect(ctx, 0, 9, 16, 1, P.woodLo);
    rect(ctx, 0, 14, 16, 1, P.woodLo);
    rect(ctx, 1, 1, 14, 1, P.woodHi);
    rect(ctx, 1, 6, 12, 1, P.woodHi);
    rect(ctx, 2, 11, 13, 1, P.woodHi);
    rect(ctx, 2, 2, 1, 1, P.goldLo);
    rect(ctx, 13, 7, 1, 1, P.goldLo);
    rect(ctx, 3, 12, 1, 1, P.goldLo);
    rect(ctx, 0, 15, 16, 1, P.woodDark);
  });

  const wallTops = [0, 1].map((variant) =>
    tileCanvas((ctx) => {
      rect(ctx, 0, 0, 16, 16, P.wallTop);
      rect(ctx, 0, 0, 16, 2, P.wallTopHi);
      rect(ctx, 0, 2, 16, 1, P.wallTopLo);
      rect(ctx, 0, 9, 16, 1, P.wallTopLo);
      const j = variant === 0 ? 4 : 10;
      rect(ctx, j, 3, 1, 6, P.wallTopLo);
      rect(ctx, (j + 8) % 16, 10, 1, 4, P.wallTopLo);
      rect(ctx, 2, 5, 3, 1, "#365159");
      rect(ctx, 11, 11, 3, 1, "#365159");
      rect(ctx, 0, 14, 16, 2, P.wallTopLo);
    }),
  );

  const wallFronts = [0, 1].map((variant) =>
    tileCanvas((ctx) => {
      rect(ctx, 0, 0, 16, 16, P.wallFace);
      rect(ctx, 0, 0, 16, 1, P.wallFaceHi);
      rect(ctx, 0, 1, 16, 2, "#3f6268");
      rect(ctx, 0, 3, 16, 1, P.mortar);
      rect(ctx, 0, 7, 16, 1, P.mortar);
      rect(ctx, 0, 11, 16, 1, P.mortar);
      const j1 = variant === 0 ? 4 : 10;
      const j2 = variant === 0 ? 12 : 3;
      const j3 = variant === 0 ? 7 : 13;
      rect(ctx, j1, 4, 1, 3, P.mortar);
      rect(ctx, j2, 4, 1, 3, P.mortar);
      rect(ctx, j2, 8, 1, 3, P.mortar);
      rect(ctx, j3, 8, 1, 3, P.mortar);
      rect(ctx, j1, 12, 1, 3, P.mortar);
      rect(ctx, j3, 12, 1, 3, P.mortar);
      rect(ctx, 1, 4, 2, 1, P.wallFaceHi);
      rect(ctx, 6, 8, 3, 1, P.wallFaceHi);
      rect(ctx, 10, 12, 3, 1, P.wallFaceHi);
      rect(ctx, 0, 14, 16, 2, P.wallFaceLo);
      rect(ctx, 0, 15, 16, 1, P.grout);
    }),
  );

  const wallSides = [0, 1].map((variant) =>
    tileCanvas((ctx) => {
      rect(ctx, 0, 0, 16, 16, P.wallSide);
      rect(ctx, 0, 0, 16, 1, P.wallSideHi);
      rect(ctx, 0, 1, 16, 1, "#35555c");
      rect(ctx, 0, 3, 16, 1, P.wallSideLo);
      rect(ctx, 0, 8, 16, 1, P.wallSideLo);
      rect(ctx, 0, 13, 16, 1, P.wallSideLo);
      const j = variant === 0 ? 5 : 11;
      rect(ctx, j, 4, 1, 4, P.wallSideLo);
      rect(ctx, (j + 7) % 16, 9, 1, 4, P.wallSideLo);
      rect(ctx, 2, 5, 2, 1, P.wallSideHi);
      rect(ctx, 8, 10, 2, 1, P.wallSideHi);
      rect(ctx, 14, 1, 2, 14, "#1a2d32");
    }),
  );

  const doorFloorV = tileCanvas((ctx) => {
    rect(ctx, 0, 0, 16, 16, P.stoneLo);
    rect(ctx, 0, 0, 5, 16, P.stone);
    rect(ctx, 1, 0, 1, 16, P.stoneHi);
    rect(ctx, 11, 0, 5, 16, P.stoneLo);
    rect(ctx, 5, 0, 6, 16, P.wood);
    rect(ctx, 5, 0, 1, 16, P.woodHi);
    rect(ctx, 10, 0, 1, 16, P.woodLo);
    rect(ctx, 6, 4, 4, 1, P.woodLo);
    rect(ctx, 6, 9, 4, 1, P.woodLo);
    rect(ctx, 6, 13, 4, 1, P.woodLo);
    rect(ctx, 8, 1, 1, 1, P.goldLo);
    rect(ctx, 8, 11, 1, 1, P.goldLo);
  });

  const doorFloorH = tileCanvas((ctx) => {
    rect(ctx, 0, 0, 16, 16, P.stoneLo);
    rect(ctx, 0, 0, 16, 5, P.stone);
    rect(ctx, 0, 1, 16, 1, P.stoneHi);
    rect(ctx, 0, 11, 16, 5, P.stoneLo);
    rect(ctx, 0, 6, 16, 6, P.wood);
    rect(ctx, 0, 6, 16, 1, P.woodHi);
    rect(ctx, 0, 11, 16, 1, P.woodLo);
    rect(ctx, 4, 7, 1, 4, P.woodLo);
    rect(ctx, 9, 7, 1, 4, P.woodLo);
    rect(ctx, 13, 7, 1, 4, P.woodLo);
    rect(ctx, 1, 8, 1, 1, P.goldLo);
    rect(ctx, 11, 8, 1, 1, P.goldLo);
  });

  const pits = [0, 1].map((variant) =>
    tileCanvas((ctx) => {
      rect(ctx, 0, 0, 16, 16, P.pit);
      rect(ctx, 0, 0, 16, 2, P.pitRim);
      rect(ctx, 0, 0, 1, 16, "#0a1113");
      rect(ctx, 0, 13, 16, 3, "#04080a");
      if (variant === 0) {
        rect(ctx, 5, 6, 3, 1, P.pitGlint);
        rect(ctx, 11, 10, 1, 1, "#153234");
      } else {
        rect(ctx, 9, 5, 2, 1, P.pitGlint);
        rect(ctx, 3, 10, 1, 1, "#153234");
      }
    }),
  );

  return {
    floors,
    bridge,
    wallTops,
    wallFronts,
    wallSides,
    doorFloorV,
    doorFloorH,
    pits,
  };
}

/* ------------------------------------------------------------------ */
/* Props (2.5D: top face + front face, bottom-center anchor)            */
/* ------------------------------------------------------------------ */

function buildProps() {
  const pillar = (() => {
    const { canvas, ctx } = mk(18, 48);
    softShadow(ctx, 9, 44, 7, 3);
    rect(ctx, 3, 38, 12, 8, P.ink);
    rect(ctx, 4, 39, 10, 6, P.stoneLo);
    rect(ctx, 4, 39, 10, 1, P.stone);
    rect(ctx, 4, 10, 10, 29, P.ink);
    rect(ctx, 5, 11, 8, 27, P.stone);
    rect(ctx, 5, 11, 2, 27, P.stoneHi);
    rect(ctx, 11, 11, 2, 27, P.stoneLo);
    rect(ctx, 5, 20, 8, 2, P.gold);
    rect(ctx, 5, 20, 8, 1, P.goldHi);
    rect(ctx, 8, 14, 1, 4, P.stoneLo);
    rect(ctx, 7, 26, 3, 1, P.stoneLo);
    rect(ctx, 9, 31, 2, 3, P.stoneLo);
    rect(ctx, 2, 4, 14, 7, P.ink);
    rect(ctx, 3, 5, 12, 5, P.wallTopHi);
    rect(ctx, 3, 5, 12, 1, "#6f9298");
    rect(ctx, 3, 9, 12, 1, P.stoneLo);
    rect(ctx, 4, 11, 10, 2, P.stoneLo);
    rect(ctx, 6, 2, 6, 2, P.stone);
    return canvas;
  })();

  const crate = (() => {
    const { canvas, ctx } = mk(18, 20);
    softShadow(ctx, 9, 17, 8, 2);
    rect(ctx, 1, 2, 16, 17, P.ink);
    rect(ctx, 2, 2, 14, 4, P.woodHi);
    rect(ctx, 2, 2, 14, 1, "#a5875f");
    rect(ctx, 2, 6, 14, 12, P.wood);
    rect(ctx, 2, 6, 14, 1, P.woodDark);
    rect(ctx, 3, 7, 12, 1, P.woodHi);
    rect(ctx, 2, 11, 14, 1, P.woodLo);
    rect(ctx, 2, 16, 14, 2, P.woodLo);
    for (let i = 0; i < 5; i += 1) {
      rect(ctx, 4 + i, 8 + i, 1, 1, P.woodDark);
      rect(ctx, 12 - i, 8 + i, 1, 1, P.woodDark);
    }
    rect(ctx, 2, 7, 1, 10, P.goldLo);
    rect(ctx, 15, 7, 1, 10, P.goldLo);
    rect(ctx, 8, 3, 2, 1, P.goldLo);
    return canvas;
  })();

  const table = (() => {
    const { canvas, ctx } = mk(34, 22);
    softShadow(ctx, 17, 18, 14, 3);
    rect(ctx, 2, 13, 4, 7, P.ink);
    rect(ctx, 3, 14, 2, 5, P.woodDark);
    rect(ctx, 28, 13, 4, 7, P.ink);
    rect(ctx, 29, 14, 2, 5, P.woodDark);
    rect(ctx, 1, 4, 32, 14, P.ink);
    rect(ctx, 2, 5, 30, 4, P.woodHi);
    rect(ctx, 2, 5, 30, 1, "#a5875f");
    rect(ctx, 2, 8, 30, 1, P.goldLo);
    rect(ctx, 2, 9, 30, 6, P.wood);
    rect(ctx, 2, 9, 30, 1, P.woodLo);
    rect(ctx, 2, 13, 30, 2, P.woodLo);
    rect(ctx, 4, 10, 2, 2, P.woodHi);
    rect(ctx, 16, 10, 2, 2, P.woodHi);
    rect(ctx, 28, 10, 2, 2, P.woodHi);
    rect(ctx, 9, 6, 3, 1, P.wood);
    rect(ctx, 20, 6, 4, 1, P.wood);
    return canvas;
  })();

  const tableFlipped = (() => {
    const { canvas, ctx } = mk(34, 24);
    softShadow(ctx, 17, 20, 14, 3);
    rect(ctx, 4, 1, 4, 8, P.ink);
    rect(ctx, 5, 2, 2, 6, P.woodDark);
    rect(ctx, 26, 1, 4, 8, P.ink);
    rect(ctx, 27, 2, 2, 6, P.woodDark);
    rect(ctx, 4, 1, 4, 2, P.goldLo);
    rect(ctx, 26, 1, 4, 2, P.goldLo);
    rect(ctx, 2, 8, 30, 11, P.ink);
    rect(ctx, 3, 9, 28, 9, P.wood);
    rect(ctx, 3, 9, 28, 3, P.woodHi);
    rect(ctx, 3, 9, 28, 1, "#a5875f");
    rect(ctx, 3, 12, 28, 1, P.goldLo);
    rect(ctx, 3, 16, 28, 2, P.woodLo);
    rect(ctx, 6, 13, 2, 3, P.woodDark);
    rect(ctx, 16, 13, 2, 3, P.woodDark);
    rect(ctx, 26, 13, 2, 3, P.woodDark);
    rect(ctx, 8, 10, 4, 1, P.wood);
    rect(ctx, 21, 10, 5, 1, P.wood);
    return canvas;
  })();

  const barrel = (() => {
    const { canvas, ctx } = mk(16, 24);
    softShadow(ctx, 8, 21, 6, 2);
    rect(ctx, 2, 5, 12, 17, P.ink);
    rect(ctx, 3, 8, 10, 12, P.wood);
    rect(ctx, 2, 9, 12, 10, P.wood);
    rect(ctx, 2, 10, 2, 8, P.woodHi);
    rect(ctx, 5, 9, 1, 10, P.woodLo);
    rect(ctx, 8, 9, 1, 10, P.woodLo);
    rect(ctx, 11, 10, 2, 8, P.woodLo);
    rect(ctx, 2, 10, 12, 2, P.goldLo);
    rect(ctx, 2, 10, 12, 1, P.gold);
    rect(ctx, 2, 17, 12, 2, P.goldLo);
    rect(ctx, 2, 17, 12, 1, P.gold);
    rect(ctx, 3, 5, 10, 4, P.ink);
    rect(ctx, 4, 4, 8, 5, P.woodDark);
    rect(ctx, 5, 4, 6, 3, P.woodHi);
    rect(ctx, 7, 5, 2, 1, P.woodDark);
    rect(ctx, 13, 13, 1, 3, P.ember);
    rect(ctx, 12, 14, 3, 1, P.ember);
    return canvas;
  })();

  const shadow = (() => {
    const { canvas, ctx } = mk(24, 12);
    ctx.save();
    ctx.globalAlpha = 0.22;
    oval(ctx, 12, 6, 11, 5, "#03070a");
    ctx.restore();
    ctx.save();
    ctx.globalAlpha = 0.3;
    oval(ctx, 12, 6, 8, 3.5, "#03070a");
    ctx.restore();
    return canvas;
  })();

  return { pillar, crate, table, tableFlipped, barrel, shadow };
}

/* ------------------------------------------------------------------ */
/* Player: modular body, hands and weapon                              */
/* ------------------------------------------------------------------ */

const RUN_POSES = [
  { ldx: 0, rdx: 0, ldy: 0, rdy: 0 },
  { ldx: -1, rdx: 1, ldy: 0, rdy: 1 },
  { ldx: -2, rdx: 2, ldy: 0, rdy: 0 },
  { ldx: 0, rdx: 0, ldy: 1, rdy: 0 },
  { ldx: 2, rdx: -2, ldy: 0, rdy: 0 },
  { ldx: 1, rdx: -1, ldy: 1, rdy: 0 },
];

function drawBoot(
  ctx: Ctx,
  x: number,
  y: number,
  c: BodyColors,
): void {
  rect(ctx, x - 1, y, 1, 2, c.out);
  rect(ctx, x + 4, y, 1, 2, c.out);
  rect(ctx, x, y + 1, 4, 1, c.out);
  rect(ctx, x, y, 4, 1, c.boot);
  rect(ctx, x + 2, y, 2, 1, c.helmLo);
}

function drawPlayerBody(
  ctx: Ctx,
  frame: number,
  running: boolean,
  c: BodyColors,
): void {
  const bob = running
    ? [0, -1, -1, 0, -1, -1][frame % 6]
    : [0, 0, 1, 1][frame % 4];
  const sway = running ? [0, 1, 2, 1, 0, 1][frame % 6] : [0, 1, 1, 0][frame % 4];
  const pose = running
    ? RUN_POSES[frame % 6]
    : { ldx: 0, rdx: 0, ldy: 0, rdy: 0 };
  const dy = bob;

  // Feet stay on the ground line (row 17).
  rect(ctx, 5 + pose.ldx, 14 - pose.ldy, 2, 2, c.leg);
  rect(ctx, 9 + pose.rdx, 14 - pose.rdy, 2, 2, c.leg);
  drawBoot(ctx, 4 + pose.ldx, 16 - pose.ldy, c);
  drawBoot(ctx, 9 + pose.rdx, 16 - pose.rdy, c);

  // Cloak and trailing cape.
  rect(ctx, 2 - sway, 11 + dy, 3, 5, c.out);
  rect(ctx, 2 - sway, 11 + dy, 2, 4, c.clothLo);
  oval(ctx, 7.5, 11 + dy, 5.5, 4, c.out);
  oval(ctx, 7.5, 11 + dy, 4.5, 3, c.cloth);
  rect(ctx, 5, 9 + dy, 3, 1, c.clothHi);
  rect(ctx, 8, 14 + dy, 3, 2, c.clothLo);
  rect(ctx, 3 - sway, 15 + dy, 2, 1, c.clothLo);

  // Gold chest plate and belt.
  rect(ctx, 7, 12 + dy, 3, 2, c.gold);
  rect(ctx, 7, 12 + dy, 1, 1, c.goldHi);

  // Scarf, with a tail that flutters with the run cycle.
  rect(ctx, 5, 10 + dy, 5, 2, c.out);
  rect(ctx, 5, 10 + dy, 4, 1, c.gold);
  rect(ctx, 4 - sway, 11 + dy, 2, 1, c.goldLo);

  // Helmet and crest.
  const crestY = Math.max(0, dy);
  rect(ctx, 7, crestY, 2, 2, c.crest);
  rect(ctx, 7, crestY, 1, 1, c.goldHi);
  oval(ctx, 8, 6 + dy, 6, 5, c.out);
  oval(ctx, 8, 6 + dy, 5, 4, c.helm);
  rect(ctx, 5, 3 + dy, 3, 1, c.helmHi);
  rect(ctx, 4, 4 + dy, 1, 2, c.helmHi);
  rect(ctx, 5, 8 + dy, 6, 1, c.helmLo);
  rect(ctx, 4, 7 + dy, 1, 1, c.helmLo);
  rect(ctx, 11, 7 + dy, 1, 1, c.helmLo);
  // Visor slit toward the facing side.
  rect(ctx, 9, 6 + dy, 3, 1, c.eye);
  rect(ctx, 10, 6 + dy, 1, 1, c.clothHi);
  rect(ctx, 4, 6 + dy, 1, 1, c.goldLo);
}

function drawPlayerRoll(ctx: Ctx, c: BodyColors): void {
  oval(ctx, 8, 11, 7, 6, c.out);
  oval(ctx, 8, 10, 6, 5, c.cloth);
  oval(ctx, 7, 9, 4, 3, c.clothHi);
  oval(ctx, 9, 12, 4, 3, c.helm);
  oval(ctx, 8, 11, 2, 2, c.helmLo);
  rect(ctx, 5, 8, 4, 1, c.gold);
  rect(ctx, 10, 13, 3, 2, c.boot);
  rect(ctx, 3, 12, 2, 2, c.boot);
  rect(ctx, 7, 4, 2, 1, c.crest);
}

function buildPlayer() {
  const makeBody = (frame: number, running: boolean, flash: boolean) => {
    const { canvas, ctx } = mk(16, 18);
    drawPlayerBody(ctx, frame, running, flash ? FLASH_COLORS : PLAYER_COLORS);
    return canvas;
  };
  const makeRoll = (flash: boolean) => {
    const { canvas, ctx } = mk(16, 18);
    drawPlayerRoll(ctx, flash ? FLASH_COLORS : PLAYER_COLORS);
    return canvas;
  };

  const hand = (() => {
    const { canvas, ctx } = mk(5, 5);
    rect(ctx, 1, 0, 3, 5, P.ink);
    rect(ctx, 3, 1, 2, 3, P.ink);
    rect(ctx, 1, 1, 3, 3, P.helm);
    rect(ctx, 1, 1, 2, 1, P.helmHi);
    rect(ctx, 2, 3, 2, 1, P.helmLo);
    return canvas;
  })();

  const gun = (() => {
    const { canvas, ctx } = mk(13, 7);
    rect(ctx, 1, 2, 11, 3, P.ink);
    rect(ctx, 2, 5, 3, 2, P.ink);
    rect(ctx, 6, 1, 7, 1, P.ink);
    rect(ctx, 12, 2, 1, 3, P.goldHi);
    rect(ctx, 6, 2, 5, 1, P.stoneHi);
    rect(ctx, 6, 3, 5, 1, P.ironHi);
    rect(ctx, 2, 2, 4, 2, P.gold);
    rect(ctx, 2, 2, 3, 1, P.goldHi);
    rect(ctx, 2, 4, 1, 1, P.goldLo);
    rect(ctx, 3, 5, 1, 2, P.woodDark);
    rect(ctx, 5, 3, 1, 1, P.ember);
    return canvas;
  })();

  return {
    idle: [0, 1, 2, 3].map((f) => makeBody(f, false, false)),
    run: [0, 1, 2, 3, 4, 5].map((f) => makeBody(f, true, false)),
    idleFlash: [0, 1, 2, 3].map((f) => makeBody(f, false, true)),
    runFlash: [0, 1, 2, 3, 4, 5].map((f) => makeBody(f, true, true)),
    roll: makeRoll(false),
    rollFlash: makeRoll(true),
    hand,
    gun,
  };
}

/* ------------------------------------------------------------------ */
/* Enemies                                                             */
/* ------------------------------------------------------------------ */

type EnemyColors = {
  out: string;
  body: string;
  bodyHi: string;
  bodyLo: string;
  eye: string;
  eyeHi: string;
  eyeOut: string;
  boot: string;
};

const GRUNT_COLORS: EnemyColors = {
  out: P.gruntOut,
  body: P.grunt,
  bodyHi: P.gruntHi,
  bodyLo: P.gruntLo,
  eye: P.gruntEye,
  eyeHi: P.gruntEyeHi,
  eyeOut: P.gruntOut,
  boot: P.gruntLo,
};

const SPITTER_COLORS: EnemyColors = {
  out: P.plumOut,
  body: P.plum,
  bodyHi: P.plumHi,
  bodyLo: P.plumLo,
  eye: P.maskEye,
  eyeHi: P.maskEyeHi,
  eyeOut: P.plumOut,
  boot: P.plumLo,
};

function drawGrunt(ctx: Ctx, frame: number, c: EnemyColors): void {
  const dy = [0, 0, 1, 1][frame % 4];
  const step = [-1, 0, 1, 0][frame % 4];
  // Horns.
  rect(ctx, 2, 2 + dy, 1, 4, c.out);
  rect(ctx, 11, 2 + dy, 1, 4, c.out);
  rect(ctx, 2, 3 + dy, 1, 2, c.bodyHi);
  rect(ctx, 11, 3 + dy, 1, 2, c.bodyHi);
  // Feet.
  rect(ctx, 3 + step, 12, 3, 2, c.out);
  rect(ctx, 8 - step, 12, 3, 2, c.out);
  rect(ctx, 3 + step, 12, 3, 1, c.boot);
  rect(ctx, 8 - step, 12, 3, 1, c.boot);
  // Claws.
  rect(ctx, 0, 8 + dy - step, 2, 3, c.out);
  rect(ctx, 1, 9 + dy - step, 1, 2, c.bodyHi);
  rect(ctx, 12, 8 + dy + step, 2, 3, c.out);
  rect(ctx, 12, 9 + dy + step, 1, 2, c.bodyHi);
  // Body.
  oval(ctx, 7, 7 + dy, 6, 5, c.out);
  oval(ctx, 7, 7 + dy, 5, 4, c.body);
  rect(ctx, 4, 5 + dy, 4, 1, c.bodyHi);
  rect(ctx, 4, 11 + dy, 6, 1, c.bodyLo);
  rect(ctx, 8, 9 + dy, 3, 2, c.bodyLo);
  // Eye sockets with bright glow.
  rect(ctx, 4, 6 + dy, 6, 2, c.eyeOut);
  rect(ctx, 5, 6 + dy, 2, 2, c.eye);
  rect(ctx, 8, 6 + dy, 2, 2, c.eye);
  rect(ctx, 5, 6 + dy, 1, 1, c.eyeHi);
  rect(ctx, 8, 6 + dy, 1, 1, c.eyeHi);
  // Fangs.
  rect(ctx, 6, 9 + dy, 1, 1, c.eyeHi);
  rect(ctx, 8, 9 + dy, 1, 1, c.eyeHi);
}

function drawSpitter(ctx: Ctx, frame: number, c: EnemyColors): void {
  const dy = [0, 0, 1, 1][frame % 4];
  const sway = [0, 1, 1, 0][frame % 4];
  // Cloak.
  oval(ctx, 7, 9 + dy, 6, 5, c.out);
  oval(ctx, 7, 10 + dy, 5, 4, c.body);
  rect(ctx, 4, 7 + dy, 2, 1, c.bodyHi);
  rect(ctx, 3, 12 + dy, 8, 2, c.bodyLo);
  rect(ctx, 2, 13 + dy, 2, 2, c.out);
  rect(ctx, 10, 13 + dy, 2, 2, c.out);
  // Sleeves.
  rect(ctx, 1 + sway, 10 + dy, 2, 2, c.bodyLo);
  rect(ctx, 11 - sway, 10 + dy, 2, 2, c.bodyLo);
  // Hood.
  rect(ctx, 6, 0 + dy, 2, 2, c.out);
  oval(ctx, 7, 4 + dy, 4, 4, c.out);
  oval(ctx, 7, 4 + dy, 3, 3, c.body);
  rect(ctx, 5, 2 + dy, 3, 1, c.bodyHi);
  oval(ctx, 7, 6 + dy, 3, 3, c.out);
  // Gold mask with glowing eyes.
  rect(ctx, 5, 6 + dy, 4, 1, P.maskHi);
  rect(ctx, 5, 7 + dy, 4, 3, P.mask);
  rect(ctx, 5, 10 + dy, 4, 1, P.maskLo);
  rect(ctx, 5, 6 + dy, 1, 5, c.out);
  rect(ctx, 9, 6 + dy, 1, 5, c.out);
  rect(ctx, 6, 8 + dy, 1, 2, c.eye);
  rect(ctx, 8, 8 + dy, 1, 2, c.eye);
  rect(ctx, 6, 8 + dy, 1, 1, c.eyeHi);
  rect(ctx, 8, 8 + dy, 1, 1, c.eyeHi);
}

function buildGruntSet() {
  const draw = (frame: number, flash: boolean) => {
    const { canvas, ctx } = mk(14, 14);
    const base = flash ? FLASH_COLORS : null;
    const c = base
      ? {
          out: base.out,
          body: base.cloth,
          bodyHi: base.helmHi,
          bodyLo: base.clothLo,
          eye: base.helmHi,
          eyeHi: "#ffffff",
          eyeOut: base.out,
          boot: base.boot,
        }
      : GRUNT_COLORS;
    drawGrunt(ctx, frame, c);
    return canvas;
  };
  return {
    frames: [0, 1, 2, 3].map((f) => draw(f, false)),
    flash: [0, 1, 2, 3].map((f) => draw(f, true)),
  };
}

function buildSpitterSet() {
  const draw = (frame: number, flash: boolean) => {
    const { canvas, ctx } = mk(14, 16);
    const base = flash ? FLASH_COLORS : null;
    const c = base
      ? {
          out: base.out,
          body: base.cloth,
          bodyHi: base.helmHi,
          bodyLo: base.clothLo,
          eye: "#ffffff",
          eyeHi: "#ffffff",
          eyeOut: base.out,
          boot: base.boot,
        }
      : SPITTER_COLORS;
    drawSpitter(ctx, frame, c);
    return canvas;
  };
  return {
    frames: [0, 1, 2, 3].map((f) => draw(f, false)),
    flash: [0, 1, 2, 3].map((f) => draw(f, true)),
  };
}

/* ------------------------------------------------------------------ */
/* Boss: the Hollow Warden                                             */
/* ------------------------------------------------------------------ */

type BossColors = {
  out: string;
  iron: string;
  ironHi: string;
  ironLo: string;
  gold: string;
  goldHi: string;
  maroon: string;
  ember: string;
  emberHi: string;
  emberCore: string;
};

const BOSS_COLORS: BossColors = {
  out: P.ironOut,
  iron: P.iron,
  ironHi: P.ironHi,
  ironLo: P.ironLo,
  gold: P.gold,
  goldHi: P.goldHi,
  maroon: P.maroon,
  ember: P.ember,
  emberHi: P.emberHi,
  emberCore: P.emberCore,
};

const BOSS_FLASH: BossColors = {
  out: "#fff8ea",
  iron: "#fff5e2",
  ironHi: "#ffffff",
  ironLo: "#ffe6c0",
  gold: "#ffffff",
  goldHi: "#ffffff",
  maroon: "#fff0d6",
  ember: "#ffffff",
  emberHi: "#ffffff",
  emberCore: "#ffffff",
};

function drawBoss(ctx: Ctx, frame: number, c: BossColors): void {
  const cx = 32;
  const cy = 34;
  const pulse = [5, 6, 6, 5][frame % 4];
  const spin = frame * 0.28;

  // Outer armor shell.
  oval(ctx, cx, cy, 27, 24, c.out);
  oval(ctx, cx, cy, 25, 22, c.iron);
  oval(ctx, cx - 1, cy - 7, 18, 9, c.ironHi);
  oval(ctx, cx, cy + 8, 23, 12, c.ironLo);

  // Gold trim ring, then the maroon inner shell.
  oval(ctx, cx, cy, 20, 17, c.out);
  oval(ctx, cx, cy, 19, 16, c.gold);
  oval(ctx, cx, cy - 1, 18, 14, c.goldHi);
  oval(ctx, cx, cy, 17, 14, c.maroon);
  oval(ctx, cx, cy + 4, 14, 9, c.out);

  // Core and ember eye.
  oval(ctx, cx, cy, 12, 10, c.out);
  oval(ctx, cx, cy, 11, 9, c.ironLo);
  oval(ctx, cx, cy, pulse + 2, pulse + 1, c.ember);
  oval(ctx, cx, cy, pulse, pulse - 1, c.emberHi);
  oval(ctx, cx, cy, Math.max(2, pulse - 3), Math.max(1, pulse - 3), c.emberCore);
  rect(ctx, cx - 1, cy - 3, 2, 6, c.out);

  // Rotating armor plates and rivets.
  for (let k = 0; k < 3; k += 1) {
    const a = spin + (k * Math.PI * 2) / 3 - Math.PI / 2;
    const px = Math.round(cx + Math.cos(a) * 21);
    const py = Math.round(cy + Math.sin(a) * 18);
    rect(ctx, px - 4, py - 3, 8, 7, c.out);
    rect(ctx, px - 3, py - 2, 6, 5, c.ironHi);
    rect(ctx, px - 3, py - 2, 6, 1, c.gold);
    rect(ctx, px - 1, py, 2, 2, c.goldHi);
  }
  for (let k = 0; k < 6; k += 1) {
    const a = spin * 0.5 + (k * Math.PI) / 3 + 0.4;
    const px = Math.round(cx + Math.cos(a) * 23);
    const py = Math.round(cy + Math.sin(a) * 20);
    rect(ctx, px, py, 2, 2, c.gold);
  }

  // Crown horns.
  rect(ctx, 18, 9, 3, 5, c.out);
  rect(ctx, 43, 9, 3, 5, c.out);
  rect(ctx, 19, 10, 1, 3, c.gold);
  rect(ctx, 44, 10, 1, 3, c.gold);

  // Cracks with ember glow.
  rect(ctx, 14, 42, 4, 1, c.out);
  rect(ctx, 17, 43, 1, 3, c.out);
  rect(ctx, 16, 42, 2, 1, c.ember);
  rect(ctx, 45, 26, 1, 4, c.out);
  rect(ctx, 44, 28, 2, 1, c.emberHi);
}

function buildBossSet() {
  const make = (frame: number, flash: boolean) => {
    const { canvas, ctx } = mk(64, 64);
    drawBoss(ctx, frame, flash ? BOSS_FLASH : BOSS_COLORS);
    return canvas;
  };
  const turret = (() => {
    const { canvas, ctx } = mk(16, 10);
    rect(ctx, 6, 3, 9, 4, P.ironOut);
    rect(ctx, 7, 4, 7, 2, P.ironHi);
    rect(ctx, 7, 5, 6, 1, P.ironLo);
    rect(ctx, 13, 4, 2, 2, P.ember);
    rect(ctx, 13, 4, 1, 1, P.emberHi);
    oval(ctx, 4, 5, 4, 4, P.ironOut);
    oval(ctx, 4, 5, 4, 3, P.iron);
    oval(ctx, 3, 4, 2, 1, P.ironHi);
    rect(ctx, 2, 7, 5, 1, P.goldLo);
    return canvas;
  })();
  return {
    frames: [0, 1, 2, 3].map((f) => make(f, false)),
    flash: [0, 1, 2, 3].map((f) => make(f, true)),
    turret,
  };
}

/* ------------------------------------------------------------------ */
/* FX: glow, projectiles, shadow                                       */
/* ------------------------------------------------------------------ */

function buildFx() {
  const glow = (() => {
    const { canvas, ctx } = mk(32, 32);
    ctx.fillStyle = "#ffffff";
    for (let r = 15; r >= 1; r -= 1) {
      ctx.globalAlpha = 0.05;
      for (let dy = -r; dy <= r; dy += 1) {
        const t = dy / (r + 0.5);
        const half = Math.round(r * Math.sqrt(Math.max(0, 1 - t * t)));
        if (half <= 0) continue;
        ctx.fillRect(16 - half, 16 + dy, half * 2, 1);
      }
    }
    ctx.globalAlpha = 1;
    return canvas;
  })();

  const orb = (size: number, fill: string, hi: string, out: string, core: string) => {
    const { canvas, ctx } = mk(size, size);
    const c = size / 2;
    oval(ctx, c, c, c - 1, c - 1, out);
    oval(ctx, c, c, c - 2, c - 2, fill);
    oval(ctx, c - 1, c - 1, Math.max(1, c - 3.5), Math.max(1, c - 3.5), hi);
    oval(ctx, c - 1, c - 1, Math.max(1, c - 4.5), Math.max(1, c - 4.5), core);
    return canvas;
  };

  const bolt = (() => {
    const { canvas, ctx } = mk(11, 7);
    rect(ctx, 1, 3, 9, 1, P.boltOut);
    rect(ctx, 2, 2, 6, 3, P.boltOut);
    rect(ctx, 4, 1, 4, 5, P.boltOut);
    rect(ctx, 8, 2, 2, 3, P.boltOut);
    rect(ctx, 3, 2, 5, 1, P.bolt);
    rect(ctx, 3, 4, 4, 1, "#d9a85a");
    rect(ctx, 4, 2, 4, 2, P.bolt);
    rect(ctx, 5, 3, 3, 1, P.boltCore);
    rect(ctx, 8, 3, 1, 1, P.boltCore);
    return canvas;
  })();

  return {
    glow,
    bolt,
    orbAmber: orb(11, P.amber, P.amberHi, P.amberOut, "#fff6dc"),
    orbRose: orb(11, P.rose, P.roseHi, P.roseOut, "#fff0f6"),
    orbOrange: orb(9, P.orange, P.orangeHi, P.orangeOut, "#fff3d0"),
  };
}

/* ------------------------------------------------------------------ */
/* Public factory                                                      */
/* ------------------------------------------------------------------ */

export type PixelArt = {
  tiles: ReturnType<typeof buildTiles>;
  props: ReturnType<typeof buildProps>;
  player: ReturnType<typeof buildPlayer>;
  grunt: ReturnType<typeof buildGruntSet>;
  spitter: ReturnType<typeof buildSpitterSet>;
  boss: ReturnType<typeof buildBossSet>;
  fx: ReturnType<typeof buildFx>;
};

export function buildPixelArt(): PixelArt {
  return {
    tiles: buildTiles(),
    props: buildProps(),
    player: buildPlayer(),
    grunt: buildGruntSet(),
    spitter: buildSpitterSet(),
    boss: buildBossSet(),
    fx: buildFx(),
  };
}

/**
 * ProceduralAssets: the single entry point the renderer uses to build all
 * generated textures at startup. Pure canvas drawing, no Pixi import.
 */
export const ProceduralAssets = {
  build: buildPixelArt,
} as const;
