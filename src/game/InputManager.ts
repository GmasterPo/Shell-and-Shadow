/**
 * InputManager module entry. The concrete implementation lives in
 * `inputHandler.ts` (pointer events, keyboard fallback, per-pointer
 * ownership) and is re-exported under the spec name so gameplay code never
 * depends on browser events directly. Future gamepad support plugs in here.
 */
export {
  InputHandler as InputManager,
  InputHandler,
  computeTouchLayout,
  joystickInput,
  JOYSTICK_DEAD_ZONE,
  type AttackButtonVisual,
  type ControlsVisual,
  type DodgeButtonVisual,
  type InputSnapshot,
  type JoystickVisual,
  type TouchLayout,
} from "./inputHandler";
