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

const STICK_DEAD = 0.35;
const STICK_PEDAL = 0.5;

/** Hat switch directions, clockwise from up. */
const HAT_DIRS = [
  INPUT_UP,
  INPUT_UP | INPUT_RIGHT,
  INPUT_RIGHT,
  INPUT_DOWN | INPUT_RIGHT,
  INPUT_DOWN,
  INPUT_DOWN | INPUT_LEFT,
  INPUT_LEFT,
  INPUT_UP | INPUT_LEFT,
];

/**
 * Chrome exposes a hat switch on a non-standard pad as one axis: -1 + 2k/7 for direction k,
 * and a value outside [-1, 1] (about 3.29) when the hat is centred.
 */
function hatBits(v: number): number {
  if (v > 1.01 || v < -1.01) return 0;
  return HAT_DIRS[Math.round(((v + 1) * 7) / 2)] ?? 0;
}

/** Menu buttons, edge-triggered: true only on the frame a button goes down. */
export interface PadActions {
  confirm: boolean;
  back: boolean;
  pause: boolean;
  left: boolean;
  right: boolean;
  up: boolean;
  down: boolean;
}

export interface PadInfo {
  name: string;
  /** Browser-provided "standard" layout (Xbox-style). Anything else is read as an arcade stick. */
  standard: boolean;
}

/** Human name for a pad: the id up to the vendor/product suffix. */
export function describePad(pad: Gamepad): PadInfo {
  const name = pad.id.replace(/\s*\(.*$/, '').replace(/\s+/g, ' ').trim() || 'Controller';
  return { name, standard: pad.mapping === 'standard' };
}

export function firstPad(): Gamepad | null {
  for (const pad of navigator.getGamepads?.() ?? []) if (pad?.connected) return pad;
  return null;
}

const pressed = (pad: Gamepad, i: number, threshold = 0.5): boolean => {
  const b = pad.buttons[i];
  return !!b && (b.pressed || b.value > threshold);
};

export class Controls {
  private keys = 0;
  /** Bits held by on-screen touch buttons. */
  touch = 0;
  /** Axes per pad that have reported a hat-switch value, so they are read as a hat. */
  private readonly hatAxes = new Map<number, Set<number>>();
  /** Menu buttons held on the previous poll, per pad. */
  private readonly lastMenu = new Map<number, number>();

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
      if (pad?.connected) bits |= this.padBits(pad);
    }
    // Left and right together cancel out.
    if ((bits & INPUT_LEFT) && (bits & INPUT_RIGHT)) bits &= ~(INPUT_LEFT | INPUT_RIGHT);
    return bits;
  }

  /** Driving bits from one pad. */
  padBits(pad: Gamepad): number {
    let bits = 0;
    const hats = this.hats(pad);
    for (const i of hats) bits |= hatBits(pad.axes[i]);
    const x = hats.has(0) ? 0 : (pad.axes[0] ?? 0);
    if (x < -STICK_DEAD) bits |= INPUT_LEFT;
    if (x > STICK_DEAD) bits |= INPUT_RIGHT;

    if (pad.mapping === 'standard') {
      // Xbox-style: right trigger or A for gas, left trigger or B to brake, RB or X to drift, d-pad steers.
      if (pressed(pad, 7, 0.3) || pressed(pad, 0)) bits |= INPUT_UP;
      if (pressed(pad, 6, 0.3) || pressed(pad, 1)) bits |= INPUT_DOWN;
      if (pressed(pad, 5) || pressed(pad, 2)) bits |= INPUT_DRIFT;
      if (pressed(pad, 14)) bits |= INPUT_LEFT;
      if (pressed(pad, 15)) bits |= INPUT_RIGHT;
    } else {
      // Arcade stick: up or fire 1 for gas, down to brake, fire 2 to drift.
      const y = hats.has(1) ? 0 : (pad.axes[1] ?? 0);
      if (y < -STICK_PEDAL || pressed(pad, 0)) bits |= INPUT_UP;
      if (y > STICK_PEDAL) bits |= INPUT_DOWN;
      if (pressed(pad, 1)) bits |= INPUT_DRIFT;
    }
    return bits;
  }

  /** Menu buttons that went down since the last call. Call once per frame. */
  menu(): PadActions {
    const out: PadActions = { confirm: false, back: false, pause: false, left: false, right: false, up: false, down: false };
    for (const pad of navigator.getGamepads?.() ?? []) {
      if (!pad?.connected) continue;
      // Standard: A confirms, Back/View goes back, Start pauses. Arcade stick: fire 1, button 3, button 4.
      const std = pad.mapping === 'standard';
      const steer = this.padBits(pad);
      const vertical = this.vertical(pad);
      const held =
        (pressed(pad, 0) ? 1 : 0) |
        (pressed(pad, std ? 8 : 2) ? 2 : 0) |
        (pressed(pad, std ? 9 : 3) ? 4 : 0) |
        (steer & INPUT_LEFT ? 8 : 0) |
        (steer & INPUT_RIGHT ? 16 : 0) |
        (vertical < 0 ? 32 : 0) |
        (vertical > 0 ? 64 : 0);
      const down = held & ~(this.lastMenu.get(pad.index) ?? 0);
      this.lastMenu.set(pad.index, held);
      out.confirm ||= (down & 1) !== 0;
      out.back ||= (down & 2) !== 0;
      out.pause ||= (down & 4) !== 0;
      out.left ||= (down & 8) !== 0;
      out.right ||= (down & 16) !== 0;
      out.up ||= (down & 32) !== 0;
      out.down ||= (down & 64) !== 0;
    }
    return out;
  }

  /**
   * Stick or d-pad up (-1) or down (1) for the menus. Read apart from the
   * driving bits, because A and fire 1 also mean throttle there.
   */
  private vertical(pad: Gamepad): number {
    const hats = this.hats(pad);
    let v = 0;
    for (const i of hats) {
      const b = hatBits(pad.axes[i]);
      if (b & INPUT_UP) v = -1;
      if (b & INPUT_DOWN) v = 1;
    }
    const y = hats.has(1) ? 0 : (pad.axes[1] ?? 0);
    if (y < -STICK_PEDAL) v = -1;
    if (y > STICK_PEDAL) v = 1;
    if (pad.mapping === 'standard') {
      if (pressed(pad, 12)) v = -1;
      if (pressed(pad, 13)) v = 1;
    }
    return v;
  }

  private hats(pad: Gamepad): Set<number> {
    let set = this.hatAxes.get(pad.index);
    if (!set) {
      set = new Set();
      this.hatAxes.set(pad.index, set);
    }
    if (pad.mapping !== 'standard') {
      pad.axes.forEach((v, i) => {
        if (Math.abs(v) > 1.01) set.add(i);
      });
    }
    return set;
  }
}
