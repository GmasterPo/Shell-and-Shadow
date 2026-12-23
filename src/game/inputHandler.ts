import type { Vec2 } from "./combatSim";

export type JoystickVisual = {
  /** True while a finger holds the joystick. */
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
  baseRadius: number;
  knobRadius: number;
  /** Dead zone as a fraction of the base radius. */
  deadZone: number;
};

export type AttackButtonVisual = {
  pressed: boolean;
  x: number;
  y: number;
  radius: number;
};

export type DodgeButtonVisual = {
  pressed: boolean;
  x: number;
  y: number;
  radius: number;
};

export type ControlsVisual = {
  joystick: JoystickVisual;
  attack: AttackButtonVisual;
  dodge: DodgeButtonVisual;
};

export type InputSnapshot = {
  moveX: number;
  moveY: number;
  attack: boolean;
};

/** Layout of the anchored touch controls, in CSS pixels. */
export type TouchLayout = {
  joystickX: number;
  joystickY: number;
  baseRadius: number;
  knobRadius: number;
  attackX: number;
  attackY: number;
  attackRadius: number;
  attackHitRadius: number;
  dodgeX: number;
  dodgeY: number;
  dodgeRadius: number;
  dodgeHitRadius: number;
};

/** Fraction of the joystick radius ignored to avoid accidental movement. */
export const JOYSTICK_DEAD_ZONE = 0.15;
/** Touch this many base radii away from the joystick still grabs it. */
const JOYSTICK_GRAB_SCALE = 2.2;
/** Dragging an attack finger past this many radii releases the button. */
const ATTACK_CANCEL_SCALE = 1.8;

const MOVE_KEYS: Record<string, Vec2> = {
  KeyW: { x: 0, y: -1 },
  KeyA: { x: -1, y: 0 },
  KeyS: { x: 0, y: 1 },
  KeyD: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowDown: { x: 0, y: 1 },
  ArrowRight: { x: 1, y: 0 },
};

const ROLL_KEYS = new Set(["Space", "ShiftLeft", "ShiftRight", "KeyK"]);
/** Keyboard fallback for the attack button (desktop testing). */
const ATTACK_KEYS = new Set(["KeyJ"]);

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function normalize(x: number, y: number): Vec2 | null {
  const length = Math.hypot(x, y);
  if (length < 0.001) return null;
  return { x: x / length, y: y / length };
}

/**
 * Compute the anchored control layout from the canvas size in CSS pixels.
 * The joystick stays in the lower-left area and the attack button in the
 * lower-right area, both clear of the bottom HUD bars.
 */
export function computeTouchLayout(width: number, height: number): TouchLayout {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const minSide = Math.min(w, h);
  const baseRadius = clamp(minSide * 0.12, 30, 62);
  const knobRadius = clamp(baseRadius * 0.42, 13, 26);
  const attackRadius = clamp(minSide * 0.11, 28, 56);
  const dodgeRadius = clamp(attackRadius * 0.8, 24, 46);
  const gap = clamp(minSide * 0.03, 8, 18);
  const edge = clamp(minSide * 0.065, 12, 32);
  const lift = clamp(h * 0.06, 10, 34);
  const attackX = w - edge - attackRadius;
  const attackY = h - edge - lift - attackRadius;

  return {
    joystickX: edge + baseRadius,
    joystickY: h - edge - lift - baseRadius,
    baseRadius,
    knobRadius,
    attackX,
    attackY,
    attackRadius,
    attackHitRadius: attackRadius * 1.35,
    dodgeX: attackX - attackRadius - gap - dodgeRadius,
    dodgeY: attackY,
    dodgeRadius,
    dodgeHitRadius: dodgeRadius * 1.35,
  };
}

/**
 * Turn a joystick offset (CSS pixels from the base center) into a movement
 * vector. Direction is preserved, magnitude is scaled from 0 at the dead
 * zone to 1 at the base rim, and the result never exceeds magnitude 1.
 */
export function joystickInput(
  dx: number,
  dy: number,
  radius: number,
  deadZone: number,
): Vec2 {
  if (!(radius > 0)) return { x: 0, y: 0 };
  const length = Math.hypot(dx, dy);
  const dead = clamp(deadZone, 0, 0.9) * radius;
  if (length <= dead || length < 0.001) return { x: 0, y: 0 };
  const span = Math.max(1, radius - dead);
  const magnitude = Math.min(1, (length - dead) / span);
  return { x: (dx / length) * magnitude, y: (dy / length) * magnitude };
}

/**
 * Touch-first input controller.
 *
 * - Left side: an anchored virtual analog joystick for movement.
 * - Right side: a dedicated attack button that can be held while moving.
 * - Each pointer has one owner (joystick, attack or swipe-roll). Owners are
 *   tracked by pointerId, so two thumbs work at the same time and releasing
 *   one finger never clears the other input.
 * - Swipe/flick rolls stay available on the right side outside the attack
 *   button, plus joystick flicks and Space/Shift on desktop.
 * - Pointer events are the only pointer path, so overlapping touch and mouse
 *   events cannot fire an attack twice.
 */
export class InputHandler {
  private element: HTMLCanvasElement | null = null;

  private keys = new Set<string>();
  private lastMoveDir: Vec2 = { x: 0, y: -1 };
  private rollRequest: Vec2 | null = null;

  private layout: TouchLayout = computeTouchLayout(960, 540);

  private joyPointerId: number | null = null;
  private joyKnob: Vec2 = { x: 0, y: 0 };
  private joyStartedAt = 0;
  private joyFlickUsed = false;

  private attackPointerId: number | null = null;
  /** True while the attack button pointer or keyboard fallback is held. */
  private attackHeld = false;
  /** Pointer currently holding the dedicated dodge button. */
  private dodgePointerId: number | null = null;

  private swipePointerId: number | null = null;
  private swipeStart: Vec2 = { x: 0, y: 0 };
  private swipeStartedAt = 0;

  attach(element: HTMLCanvasElement): void {
    this.detach();
    this.element = element;
    this.syncLayout();

    window.addEventListener("keydown", this.onKeyDown, { passive: false });
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("resize", this.onResize);
    window.addEventListener("orientationchange", this.onResize);
    window.addEventListener("pointerup", this.onWindowPointerUp);
    window.addEventListener("pointercancel", this.onWindowPointerUp);
    document.addEventListener("visibilitychange", this.onVisibilityChange);

    element.addEventListener("pointerdown", this.onPointerDown, {
      passive: false,
    });
    element.addEventListener("pointermove", this.onPointerMove, {
      passive: false,
    });
    element.addEventListener("pointerup", this.onPointerEnd);
    element.addEventListener("pointercancel", this.onPointerEnd);
    element.addEventListener("lostpointercapture", this.onPointerEnd);
    element.addEventListener("contextmenu", this.onContextMenu);
    element.addEventListener("gesturestart", this.onContextMenu);
    element.addEventListener("dragstart", this.onContextMenu);
  }

  detach(): void {
    const element = this.element;
    if (element) {
      element.removeEventListener("pointerdown", this.onPointerDown);
      element.removeEventListener("pointermove", this.onPointerMove);
      element.removeEventListener("pointerup", this.onPointerEnd);
      element.removeEventListener("pointercancel", this.onPointerEnd);
      element.removeEventListener("lostpointercapture", this.onPointerEnd);
      element.removeEventListener("contextmenu", this.onContextMenu);
      element.removeEventListener("gesturestart", this.onContextMenu);
      element.removeEventListener("dragstart", this.onContextMenu);
    }

    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("resize", this.onResize);
    window.removeEventListener("orientationchange", this.onResize);
    window.removeEventListener("pointerup", this.onWindowPointerUp);
    window.removeEventListener("pointercancel", this.onWindowPointerUp);
    document.removeEventListener("visibilitychange", this.onVisibilityChange);

    this.element = null;
    this.reset();
  }

  /** Clear every held input. Safe to call on focus loss or a floor change. */
  reset(): void {
    this.keys.clear();
    this.joyPointerId = null;
    this.attackPointerId = null;
    this.dodgePointerId = null;
    this.swipePointerId = null;
    this.rollRequest = null;
    this.attackHeld = false;
  }

  /** Keep the held flag in sync with its two input sources. */
  private syncAttackHeld(): void {
    this.attackHeld = this.attackPointerId !== null || this.keys.has("KeyJ");
  }

  consumeRoll(): Vec2 | null {
    const request = this.rollRequest;
    this.rollRequest = null;
    return request;
  }

  getSnapshot(): InputSnapshot {
    const layout = this.layout;

    let keyX = 0;
    let keyY = 0;
    for (const code of this.keys) {
      const dir = MOVE_KEYS[code];
      if (dir) {
        keyX += dir.x;
        keyY += dir.y;
      }
    }
    const keyDir = normalize(keyX, keyY);

    let joyX = 0;
    let joyY = 0;
    if (this.joyPointerId !== null) {
      const vector = joystickInput(
        this.joyKnob.x - layout.joystickX,
        this.joyKnob.y - layout.joystickY,
        layout.baseRadius,
        JOYSTICK_DEAD_ZONE,
      );
      joyX = vector.x;
      joyY = vector.y;
    }

    let moveX = keyX + joyX;
    let moveY = keyY + joyY;
    const length = Math.hypot(moveX, moveY);
    if (length > 1) {
      moveX /= length;
      moveY /= length;
    }

    if (keyDir) {
      this.lastMoveDir = keyDir;
    } else {
      const joyDir = normalize(joyX, joyY);
      if (joyDir) this.lastMoveDir = joyDir;
    }

    return { moveX, moveY, attack: this.attackHeld };
  }

  getControlsVisual(): ControlsVisual {
    const layout = this.layout;
    const active = this.joyPointerId !== null;
    return {
      joystick: {
        active,
        originX: layout.joystickX,
        originY: layout.joystickY,
        knobX: active ? this.joyKnob.x : layout.joystickX,
        knobY: active ? this.joyKnob.y : layout.joystickY,
        baseRadius: layout.baseRadius,
        knobRadius: layout.knobRadius,
        deadZone: JOYSTICK_DEAD_ZONE,
      },
      attack: {
        pressed: this.attackHeld,
        x: layout.attackX,
        y: layout.attackY,
        radius: layout.attackRadius,
      },
      dodge: {
        pressed: this.dodgePointerId !== null,
        x: layout.dodgeX,
        y: layout.dodgeY,
        radius: layout.dodgeRadius,
      },
    };
  }

  private syncLayout(): void {
    const element = this.element;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    if (rect.width > 0 && rect.height > 0) {
      this.layout = computeTouchLayout(rect.width, rect.height);
    }
  }

  private issueRoll(x: number, y: number): void {
    const dir = normalize(x, y);
    if (dir) this.rollRequest = dir;
  }

  private clampKnob(x: number, y: number): Vec2 {
    const layout = this.layout;
    const dx = x - layout.joystickX;
    const dy = y - layout.joystickY;
    const length = Math.hypot(dx, dy);
    if (length > layout.baseRadius && length > 0.001) {
      const scale = layout.baseRadius / length;
      return {
        x: layout.joystickX + dx * scale,
        y: layout.joystickY + dy * scale,
      };
    }
    return { x, y };
  }

  private capture(element: HTMLCanvasElement, pointerId: number): void {
    try {
      element.setPointerCapture(pointerId);
    } catch {
      // Capture can fail if the pointer is already gone.
    }
  }

  private releaseCapture(pointerId: number): void {
    try {
      this.element?.releasePointerCapture(pointerId);
    } catch {
      // Ignore release failure.
    }
  }

  private releasePointer(pointerId: number): void {
    if (pointerId === this.joyPointerId) {
      this.joyPointerId = null;
    }
    if (pointerId === this.attackPointerId) {
      this.attackPointerId = null;
    }
    if (pointerId === this.dodgePointerId) {
      this.dodgePointerId = null;
    }
    if (pointerId === this.swipePointerId) {
      this.swipePointerId = null;
    }
    this.syncAttackHeld();
    this.releaseCapture(pointerId);
  }

  private localPoint(
    event: PointerEvent,
  ): { x: number; y: number; rect: DOMRect } | null {
    const element = this.element;
    if (!element) return null;
    const rect = element.getBoundingClientRect();
    return {
      x: event.clientX - rect.left,
      y: event.clientY - rect.top,
      rect,
    };
  }

  private onKeyDown = (event: KeyboardEvent): void => {
    const isMove = event.code in MOVE_KEYS;
    const isRoll = ROLL_KEYS.has(event.code);
    const isAttack = ATTACK_KEYS.has(event.code);
    if (!isMove && !isRoll && !isAttack) return;

    if (
      event.code === "Space" ||
      event.code.startsWith("Arrow") ||
      isAttack
    ) {
      event.preventDefault();
    }

    this.keys.add(event.code);
    if (isAttack) this.syncAttackHeld();

    if (isRoll && !event.repeat) {
      const snap = this.getSnapshot();
      const dir =
        normalize(snap.moveX, snap.moveY) ?? this.lastMoveDir ?? { x: 0, y: -1 };
      this.issueRoll(dir.x, dir.y);
    }
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
    if (ATTACK_KEYS.has(event.code)) this.syncAttackHeld();
  };

  private onBlur = (): void => {
    this.reset();
  };

  private onVisibilityChange = (): void => {
    if (document.visibilityState === "hidden") this.reset();
  };

  private onResize = (): void => {
    this.syncLayout();
    if (this.joyPointerId !== null) {
      this.joyKnob = this.clampKnob(this.joyKnob.x, this.joyKnob.y);
    }
  };

  private onContextMenu = (event: Event): void => {
    event.preventDefault();
  };

  private onPointerDown = (event: PointerEvent): void => {
    const element = this.element;
    const point = this.localPoint(event);
    if (!element || !point) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    const { x, y, rect } = point;
    this.layout = computeTouchLayout(rect.width, rect.height);
    const layout = this.layout;

    // 1. Attack button owns its pointer first: it sits on the right side.
    const attackDx = x - layout.attackX;
    const attackDy = y - layout.attackY;
    if (
      this.attackPointerId === null &&
      attackDx * attackDx + attackDy * attackDy <=
        layout.attackHitRadius * layout.attackHitRadius
    ) {
      event.preventDefault();
      this.attackPointerId = event.pointerId;
      this.syncAttackHeld();
      this.capture(element, event.pointerId);
      return;
    }

    // 1b. Dedicated dodge button: sits left of ATTACK, owns its pointer too.
    const dodgeDx = x - layout.dodgeX;
    const dodgeDy = y - layout.dodgeY;
    if (
      this.dodgePointerId === null &&
      dodgeDx * dodgeDx + dodgeDy * dodgeDy <=
        layout.dodgeHitRadius * layout.dodgeHitRadius
    ) {
      event.preventDefault();
      this.dodgePointerId = event.pointerId;
      const snap = this.getSnapshot();
      const dir =
        normalize(snap.moveX, snap.moveY) ?? this.lastMoveDir ?? { x: 0, y: -1 };
      this.issueRoll(dir.x, dir.y);
      this.capture(element, event.pointerId);
      return;
    }

    // 2. Joystick: a generous grab circle around the anchored lower-left base.
    const joyDx = x - layout.joystickX;
    const joyDy = y - layout.joystickY;
    const grabRadius = layout.baseRadius * JOYSTICK_GRAB_SCALE;
    if (
      this.joyPointerId === null &&
      joyDx * joyDx + joyDy * joyDy <= grabRadius * grabRadius
    ) {
      event.preventDefault();
      this.joyPointerId = event.pointerId;
      this.joyKnob = this.clampKnob(x, y);
      this.joyStartedAt = performance.now();
      this.joyFlickUsed = false;
      this.capture(element, event.pointerId);
      return;
    }

    // 3. Swipe-to-roll stays on the right half, outside the attack button.
    if (this.swipePointerId === null && x > rect.width * 0.5) {
      event.preventDefault();
      this.swipePointerId = event.pointerId;
      this.swipeStart = { x, y };
      this.swipeStartedAt = performance.now();
      this.capture(element, event.pointerId);
    }
  };

  private onPointerMove = (event: PointerEvent): void => {
    const point = this.localPoint(event);
    if (!point) return;
    const now = performance.now();
    const { x, y, rect } = point;

    if (event.pointerId === this.joyPointerId) {
      event.preventDefault();
      const layout = this.layout;
      this.joyKnob = this.clampKnob(x, y);
      const dx = this.joyKnob.x - layout.joystickX;
      const dy = this.joyKnob.y - layout.joystickY;
      const length = Math.hypot(dx, dy);
      const flickThreshold = layout.baseRadius * 0.75;
      if (
        !this.joyFlickUsed &&
        now - this.joyStartedAt <= 200 &&
        length >= flickThreshold
      ) {
        this.joyFlickUsed = true;
        this.issueRoll(dx, dy);
      }
      return;
    }

    if (event.pointerId === this.attackPointerId) {
      event.preventDefault();
      const layout = this.layout;
      const dx = x - layout.attackX;
      const dy = y - layout.attackY;
      const cancelRadius = layout.attackRadius * ATTACK_CANCEL_SCALE;
      if (dx * dx + dy * dy > cancelRadius * cancelRadius) {
        // Slid off the button: release only the attack finger.
        this.releasePointer(event.pointerId);
      }
      return;
    }

    if (event.pointerId === this.dodgePointerId) {
      event.preventDefault();
      const layout = this.layout;
      const dx = x - layout.dodgeX;
      const dy = y - layout.dodgeY;
      const cancelRadius = layout.dodgeRadius * ATTACK_CANCEL_SCALE;
      if (dx * dx + dy * dy > cancelRadius * cancelRadius) {
        this.releasePointer(event.pointerId);
      }
      return;
    }

    if (event.pointerId === this.swipePointerId) {
      event.preventDefault();
      const dx = x - this.swipeStart.x;
      const dy = y - this.swipeStart.y;
      const length = Math.hypot(dx, dy);
      const swipeThreshold = Math.max(40, Math.min(64, rect.width * 0.09));
      const quickEnough = now - this.swipeStartedAt <= 420;

      if (length >= swipeThreshold && quickEnough) {
        this.issueRoll(dx, dy);
        this.swipePointerId = null;
      }
    }
  };

  private onPointerEnd = (event: PointerEvent): void => {
    this.releasePointer(event.pointerId);
  };

  private onWindowPointerUp = (event: PointerEvent): void => {
    this.releasePointer(event.pointerId);
  };
}
