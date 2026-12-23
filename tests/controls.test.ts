import {
  InputHandler,
  computeTouchLayout,
  joystickInput,
} from "../src/game/inputHandler";
import { approx, check, section } from "./harness";

section("joystick math and layout");

{
  const dead = joystickInput(3, 0, 60, 0.15);
  check("dead zone stops movement", dead.x === 0 && dead.y === 0);
  const full = joystickInput(200, 40, 60, 0.15);
  check("joystick clamps to magnitude 1", approx(Math.hypot(full.x, full.y), 1));
  const diagonal = joystickInput(60 / Math.SQRT2, 60 / Math.SQRT2, 60, 0.15);
  check("diagonal normalized", approx(Math.hypot(diagonal.x, diagonal.y), 1, 0.001) && approx(diagonal.x, diagonal.y));
  const half = joystickInput(30, 0, 60, 0.15);
  check("analog intensity", half.x > 0.2 && half.x < 0.6);

  const layout = computeTouchLayout(960, 540);
  check("joystick anchored lower-left", layout.joystickX < 480 && layout.joystickY > 270);
  check("attack anchored lower-right", layout.attackX > 480 && layout.attackY > 270);
  check(
    "dodge button left of attack and clear of it",
    layout.dodgeX < layout.attackX &&
      layout.dodgeX + layout.dodgeRadius < layout.attackX &&
      layout.dodgeY === layout.attackY &&
      layout.dodgeRadius >= 24,
  );
  const small = computeTouchLayout(360, 202);
  check("small layout stays usable", small.baseRadius >= 28 && small.attackRadius >= 28);
}

section("touch ownership and hold-to-fire input");

{
  type Listener = (event: unknown) => void;
  const makeTarget = () => {
    const map = new Map<string, Set<Listener>>();
    return {
      addEventListener(type: string, fn: Listener) {
        if (!map.has(type)) map.set(type, new Set());
        map.get(type)!.add(fn);
      },
      removeEventListener(type: string, fn: Listener) {
        map.get(type)?.delete(fn);
      },
      emit(type: string, event: unknown) {
        for (const fn of map.get(type) ?? []) fn(event);
      },
    };
  };
  const win = makeTarget();
  const doc = { ...makeTarget(), visibilityState: "visible" };
  (globalThis as unknown as { window: unknown }).window = win;
  (globalThis as unknown as { document: unknown }).document = doc;

  const el = {
    ...makeTarget(),
    getBoundingClientRect: () => ({ width: 960, height: 540, left: 0, top: 0 }),
    setPointerCapture: () => {},
    releasePointerCapture: () => {},
  };
  const handler = new InputHandler();
  handler.attach(el as unknown as HTMLCanvasElement);
  const layout = computeTouchLayout(960, 540);

  const ev = (id: number, x: number, y: number) => ({
    pointerId: id,
    clientX: x,
    clientY: y,
    pointerType: "touch",
    button: 0,
    preventDefault() {},
  });
  const down = (id: number, x: number, y: number) => el.emit("pointerdown", ev(id, x, y));
  const move = (id: number, x: number, y: number) => el.emit("pointermove", ev(id, x, y));
  const up = (id: number) => el.emit("pointerup", ev(id, 0, 0));
  const cancel = (id: number) => el.emit("pointercancel", ev(id, 0, 0));

  // Finger 1: joystick right. Finger 2: hold attack.
  down(1, layout.joystickX, layout.joystickY);
  move(1, layout.joystickX + layout.baseRadius, layout.joystickY);
  let snap = handler.getSnapshot();
  check("joystick moves player right", snap.moveX > 0.99 && approx(snap.moveY, 0) && !snap.attack);
  down(2, layout.attackX, layout.attackY);
  snap = handler.getSnapshot();
  check("attack held with joystick active", snap.attack && snap.moveX > 0.99);
  check("attack visual pressed", handler.getControlsVisual().attack.pressed);

  // Joystick finger moves: attack stays held.
  move(1, layout.joystickX, layout.joystickY - layout.baseRadius);
  snap = handler.getSnapshot();
  check("joystick movement keeps attack", snap.attack && snap.moveY < -0.99);

  // Release attack only: movement continues, firing input stops at once.
  up(2);
  snap = handler.getSnapshot();
  check("release attack stops attack input", !snap.attack && snap.moveY < -0.99);
  check("attack visual released", !handler.getControlsVisual().attack.pressed);

  // Unrelated pointer release does not clear held inputs.
  down(2, layout.attackX, layout.attackY);
  up(99);
  check("unrelated pointer up ignored", handler.getSnapshot().attack && handler.getSnapshot().moveY < -0.99);
  cancel(2);
  snap = handler.getSnapshot();
  check("attack cancel keeps movement", !snap.attack && snap.moveY < -0.99);

  up(1);
  snap = handler.getSnapshot();
  check("joystick release stops movement", snap.moveX === 0 && snap.moveY === 0 && !snap.attack);

  // Attack-only touch does not move the player.
  down(3, layout.attackX, layout.attackY);
  snap = handler.getSnapshot();
  check("attack does not move player", snap.attack && snap.moveX === 0 && snap.moveY === 0);
  up(3);

  // Dedicated dodge button: multitouch roll while moving and holding attack.
  down(1, layout.joystickX, layout.joystickY);
  move(1, layout.joystickX + layout.baseRadius, layout.joystickY);
  down(2, layout.attackX, layout.attackY);
  check("dodge not pressed before touch", !handler.getControlsVisual().dodge.pressed);
  down(6, layout.dodgeX, layout.dodgeY);
  const roll = handler.consumeRoll();
  snap = handler.getSnapshot();
  check(
    "dodge button rolls in movement direction",
    !!roll && roll.x > 0.99 && approx(roll.y, 0),
  );
  check(
    "dodge keeps move and attack held",
    snap.attack && snap.moveX > 0.99 && handler.getControlsVisual().dodge.pressed,
  );
  check("dodge roll requested once per press", handler.consumeRoll() === null);
  up(6);
  snap = handler.getSnapshot();
  check(
    "dodge release keeps move and attack",
    snap.attack && snap.moveX > 0.99 && !handler.getControlsVisual().dodge.pressed,
  );
  up(1);
  up(2);

  // Focus loss clears held inputs.
  down(4, layout.attackX, layout.attackY);
  down(5, layout.joystickX + layout.baseRadius, layout.joystickY);
  win.emit("blur", {});
  snap = handler.getSnapshot();
  check("focus loss resets inputs", !snap.attack && snap.moveX === 0 && snap.moveY === 0);

  // Keyboard fallback: J holds attack, WASD moves.
  win.emit("keydown", { code: "KeyD", repeat: false, preventDefault() {} });
  win.emit("keydown", { code: "KeyJ", repeat: false, preventDefault() {} });
  snap = handler.getSnapshot();
  check("keyboard move and attack", snap.moveX > 0.99 && snap.attack);
  win.emit("keyup", { code: "KeyJ" });
  win.emit("keyup", { code: "KeyD" });
  snap = handler.getSnapshot();
  check("keyboard release stops", !snap.attack && snap.moveX === 0);

  handler.detach();
  check("detach clears state", !handler.getSnapshot().attack);
}
