/**
 * Camera: pure virtual-camera helpers (480x270 space, viewport scaling and
 * pixel-snapped screen shake). No Pixi imports; PixiRenderer applies values.
 */

export const VIRTUAL_WIDTH = 480;
export const VIRTUAL_HEIGHT = 270;

export type CameraShakeOffset = { x: number; y: number };

export const Camera = {
  /** Pixel-snapped shake offset from a 0..6+ shake amplitude and time in ms. */
  shakeOffset(shake: number, nowMs: number): CameraShakeOffset {
    const amp = Math.min(6, Math.max(0, shake)) * 0.45;
    if (amp <= 0.05) return { x: 0, y: 0 };
    return {
      x: Math.round(
        (Math.sin(nowMs * 0.085) + Math.sin(nowMs * 0.19 + 1.3) * 0.4) * amp,
      ),
      y: Math.round(
        (Math.cos(nowMs * 0.11) + Math.sin(nowMs * 0.23 + 0.7) * 0.4) * amp,
      ),
    };
  },

  /** Integer pixel scale that keeps the 480x270 view sharp. */
  integerScale(cssWidth: number, cssHeight: number, dpr: number): number {
    const raw = Math.min(
      (Math.max(1, cssWidth) * Math.max(1, dpr)) / VIRTUAL_WIDTH,
      (Math.max(1, cssHeight) * Math.max(1, dpr)) / VIRTUAL_HEIGHT,
    );
    return Math.max(1, Math.floor(raw));
  },

  /** Center a scaled virtual view inside a backing store. */
  centerOffset(
    backingWidth: number,
    backingHeight: number,
    scale: number,
  ): { x: number; y: number } {
    return {
      x: Math.round((backingWidth - VIRTUAL_WIDTH * scale) / 2),
      y: Math.round((backingHeight - VIRTUAL_HEIGHT * scale) / 2),
    };
  },
} as const;
