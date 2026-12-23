/**
 * ProceduralAssets entry module. Textures are painted by `pixelArt.ts` into
 * offscreen canvases (no Pixi import); the renderer wraps them in textures.
 * Keeping this file separate gives renderers one stable asset namespace.
 */
export { ProceduralAssets } from "./pixelArt";
export type { PixelArt } from "./pixelArt";
