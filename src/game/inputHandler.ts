import type { Vec2 } from "./combatSim";

export type JoystickVisual = {
  active: boolean;
  originX: number;
  originY: number;
  knobX: number;
  knobY: number;
  maxRadius: number;
};

export type InputSnapshot = {
  moveX: number;
  moveY: number;
};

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

const ROLL_KEYS = new Set(["Space", "ShiftLeft", "ShiftRight"]);

function normalize(x: number, y: number): Vec2 | null {
  const length = Math.hypot(x, y);
  if (length < 0.001) return null;
  return { x: x / length, y: y / length };
}

/**
 * Touch-first input: a dynamic left-side joystick, swipe/flick roll on the right side,
 * joystick flick rolls, and WASD/arrow keys plus Space/Shift for desktop testing.
 */
export class InputHandler {
  private element: HTMLCanvasElement | null = null;

  private keys = new Set<string>();
  private lastMoveDir: Vec2 = { x: 0, y: -1 };
  private rollRequest: Vec2 | null = null;

  private joyPointerId: number | null = null;
  private joyOrigin: Vec2 = { x: 0, y: 0 };
  private joyKnob: Vec2 = { x: 0, y: 0 };
  private joyStartedAt = 0;
  private joyFlickUsed = false;
  private joyMaxRadius = 52;

  private swipePointerId: number | null = null;
  private swipeStart: Vec2 = { x: 0, y: 0 };
  private swipeStartedAt = 0;

  attach(element: HTMLCanvasElement): void {
    this.detach();
    this.element = element;

    window.addEventListener("keydown", this.onKeyDown, { passive: false });
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);

    element.addEventListener("pointerdown", this.onPointerDown, { passive: false });
    element.addEventListener("pointermove", this.onPointerMove, { passive: false });
    element.addEventListener("pointerup", this.onPointerUp);
    element.addEventListener("pointercancel", this.onPointerUp);
    element.addEventListener("contextmenu", this.onContextMenu);
  }

  detach(): void {
    const element = this.element;
    if (element) {
      element.removeEventListener("pointerdown", this.onPointerDown);
      element.removeEventListener("pointermove", this.onPointerMove);
      element.removeEventListener("pointerup", this.onPointerUp);
      element.removeEventListener("pointercancel", this.onPointerUp);
      element.removeEventListener("contextmenu", this.onContextMenu);
    }

    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);

    this.element = null;
    this.keys.clear();
    this.joyPointerId = null;
    this.swipePointerId = null;
    this.rollRequest = null;
  }

  reset(): void {
    this.keys.clear();
    this.joyPointerId = null;
    this.swipePointerId = null;
    this.rollRequest = null;
  }

  consumeRoll(): Vec2 | null {
    const request = this.rollRequest;
    this.rollRequest = null;
    return request;
  }

  getSnapshot(): InputSnapshot {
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
      const dx = this.joyKnob.x - this.joyOrigin.x;
      const dy = this.joyKnob.y - this.joyOrigin.y;
      const length = Math.hypot(dx, dy);
      const deadZone = this.joyMaxRadius * 0.16;
      if (length > deadZone) {
        const magnitude = Math.min(
          1,
          (length - deadZone) / Math.max(1, this.joyMaxRadius - deadZone),
        );
        joyX = (dx / length) * magnitude;
        joyY = (dy / length) * magnitude;
      }
    }

    let moveX = keyX + joyX;
    let moveY = keyY + joyY;
    const combined = normalize(moveX, moveY);
    if (combined && Math.hypot(moveX, moveY) > 1) {
      moveX = combined.x;
      moveY = combined.y;
    }

    if (keyDir) {
      this.lastMoveDir = keyDir;
    } else {
      const joyDir = normalize(joyX, joyY);
      if (joyDir) this.lastMoveDir = joyDir;
    }

    return { moveX, moveY };
  }

  getJoystickVisual(): JoystickVisual {
    return {
      active: this.joyPointerId !== null,
      originX: this.joyOrigin.x,
      originY: this.joyOrigin.y,
      knobX: this.joyKnob.x,
      knobY: this.joyKnob.y,
      maxRadius: this.joyMaxRadius,
    };
  }

  private issueRoll(x: number, y: number): void {
    const dir = normalize(x, y);
    if (dir) this.rollRequest = dir;
  }

  private localPoint(event: PointerEvent): { x: number; y: number; rect: DOMRect } | null {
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
    if (!isMove && !isRoll) return;

    if (event.code === "Space" || event.code.startsWith("Arrow")) {
      event.preventDefault();
    }

    this.keys.add(event.code);

    if (isRoll && !event.repeat) {
      const snap = this.getSnapshot();
      const dir =
        normalize(snap.moveX, snap.moveY) ?? this.lastMoveDir ?? { x: 0, y: -1 };
      this.issueRoll(dir.x, dir.y);
    }
  };

  private onKeyUp = (event: KeyboardEvent): void => {
    this.keys.delete(event.code);
  };

  private onBlur = (): void => {
    this.reset();
  };

  private onContextMenu = (event: Event): void => {
    event.preventDefault();
  };

  private onPointerDown = (event: PointerEvent): void => {
    const element = this.element;
    const point = this.localPoint(event);
    if (!element || !point) return;
    if (event.pointerType === "mouse" && event.button !== 0) return;

    event.preventDefault();
    const { x, y, rect } = point;

    if (this.joyPointerId === null && x <= rect.width * 0.56) {
      this.joyPointerId = event.pointerId;
      this.joyOrigin = { x, y };
      this.joyKnob = { x, y };
      this.joyStartedAt = performance.now();
      this.joyFlickUsed = false;
      this.joyMaxRadius = Math.max(42, Math.min(64, rect.width * 0.14));
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // Capture can fail if the pointer is already gone.
      }
    } else if (this.swipePointerId === null) {
      this.swipePointerId = event.pointerId;
      this.swipeStart = { x, y };
      this.swipeStartedAt = performance.now();
      try {
        element.setPointerCapture(event.pointerId);
      } catch {
        // Ignore capture failure.
      }
    }
  };

  private onPointerMove = (event: PointerEvent): void => {
    const point = this.localPoint(event);
    if (!point) return;
    const now = performance.now();
    const { x, y, rect } = point;

    if (event.pointerId === this.joyPointerId) {
      event.preventDefault();
      const dx = x - this.joyOrigin.x;
      const dy = y - this.joyOrigin.y;
      const length = Math.hypot(dx, dy);

      if (length > this.joyMaxRadius) {
        this.joyKnob = {
          x: this.joyOrigin.x + (dx / length) * this.joyMaxRadius,
          y: this.joyOrigin.y + (dy / length) * this.joyMaxRadius,
        };
      } else {
        this.joyKnob = { x, y };
      }

      const flickThreshold = Math.max(38, Math.min(56, rect.width * 0.1));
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

  private onPointerUp = (event: PointerEvent): void => {
    if (event.pointerId === this.joyPointerId) {
      this.joyPointerId = null;
    }
    if (event.pointerId === this.swipePointerId) {
      this.swipePointerId = null;
    }
    try {
      this.element?.releasePointerCapture(event.pointerId);
    } catch {
      // Ignore release failure.
    }
  };
}
