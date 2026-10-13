/** Keyboard, gamepad and touch, folded into one input byte per tick. */
import { INPUT_DOWN, INPUT_DRIFT, INPUT_LEFT, INPUT_RIGHT, INPUT_UP } from '../../../shared/sim.ts';

const KEYS: Record<string, number> = {
  ArrowUp: INPUT_UP,
  KeyW: INPUT_UP,
  ArrowDown: INPUT_DOWN,
  KeyS: INPUT_DOWN,
  ArrowLeft: INPUT_LEFT,
  KeyA: INPUT_LEFT,
  ArrowRight: INPUT_RIGHT,
  KeyD: INPUT_RIGHT,
  Space: INPUT_DRIFT,
  ShiftLeft: INPUT_DRIFT,
  ShiftRight: INPUT_DRIFT,
};

export class Controls {
  private keys = 0;
  /** Bits held by on-screen touch buttons. */
  touch = 0;
  private readonly onDown = (e: KeyboardEvent) => {
    const bit = KEYS[e.code];
    if (bit === undefined) return;
    if (e.target instanceof HTMLInputElement) return;
    this.keys |= bit;
    e.preventDefault();
  };
  private readonly onUp = (e: KeyboardEvent) => {
    const bit = KEYS[e.code];
    if (bit === undefined) return;
    this.keys &= ~bit;
  };
  private readonly onBlur = () => {
    this.keys = 0;
    this.touch = 0;
  };

  constructor() {
    window.addEventListener('keydown', this.onDown);
    window.addEventListener('keyup', this.onUp);
    window.addEventListener('blur', this.onBlur);
  }

  dispose(): void {
    window.removeEventListener('keydown', this.onDown);
    window.removeEventListener('keyup', this.onUp);
    window.removeEventListener('blur', this.onBlur);
  }

  read(): number {
    let bits = this.keys | this.touch;
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad) continue;
      const x = pad.axes[0] ?? 0;
      if (x < -0.35) bits |= INPUT_LEFT;
      if (x > 0.35) bits |= INPUT_RIGHT;
      if ((pad.buttons[7]?.value ?? 0) > 0.3 || pad.buttons[0]?.pressed) bits |= INPUT_UP;
      if ((pad.buttons[6]?.value ?? 0) > 0.3 || pad.buttons[1]?.pressed) bits |= INPUT_DOWN;
      if (pad.buttons[5]?.pressed || pad.buttons[2]?.pressed) bits |= INPUT_DRIFT;
      if (pad.buttons[14]?.pressed) bits |= INPUT_LEFT;
      if (pad.buttons[15]?.pressed) bits |= INPUT_RIGHT;
    }
    // Left and right together cancel out.
    if ((bits & INPUT_LEFT) && (bits & INPUT_RIGHT)) bits &= ~(INPUT_LEFT | INPUT_RIGHT);
    return bits;
  }
}
