import assert from 'node:assert/strict';
import { test } from 'node:test';
import { INPUT_DOWN, INPUT_DRIFT, INPUT_LEFT, INPUT_RIGHT, INPUT_UP } from '../shared/sim.ts';
import { Controls, describePad } from '../client/src/game/input.ts';

// Controls listens for keyboard events on window. Node has no window, so give it a stand-in.
Object.assign(globalThis, { window: { addEventListener() {}, removeEventListener() {} } });

const HAT_CENTRE = 3.2857;
const hat = (k: number) => -1 + (2 * k) / 7;

function pad(opts: { mapping?: string; axes?: number[]; buttons?: number[]; id?: string }): Gamepad {
  const buttons = Array.from({ length: 16 }, (_, i) => {
    const value = opts.buttons?.includes(i) ? 1 : 0;
    return { pressed: value > 0, touched: value > 0, value };
  });
  const fake = {
    id: opts.id ?? 'SPEEDLINK COMPETITION PRO Game Controller for Android (Vendor: 0079 Product: 181c)',
    index: 0,
    connected: true,
    mapping: opts.mapping ?? '',
    axes: opts.axes ?? [0, 0, 0, 0],
    buttons,
    timestamp: 0,
  };
  return fake as unknown as Gamepad;
}

function withPads(pads: Gamepad[], fn: () => void): void {
  Object.defineProperty(navigator, 'getGamepads', { value: () => pads, configurable: true });
  try {
    fn();
  } finally {
    Object.defineProperty(navigator, 'getGamepads', { value: () => [], configurable: true });
  }
}

test('arcade stick: stick steers and pedals, fire 1 is gas, fire 2 drifts', () => {
  const c = new Controls();
  assert.equal(c.padBits(pad({ axes: [-1, 0, 0, 0] })), INPUT_LEFT);
  assert.equal(c.padBits(pad({ axes: [1, -1, 0, 0] })), INPUT_RIGHT | INPUT_UP);
  assert.equal(c.padBits(pad({ axes: [0, 1, 0, 0] })), INPUT_DOWN);
  assert.equal(c.padBits(pad({ buttons: [0] })), INPUT_UP);
  assert.equal(c.padBits(pad({ buttons: [1] })), INPUT_DRIFT);
  // Small wobble around the centre does nothing.
  assert.equal(c.padBits(pad({ axes: [0.2, -0.3, 0, 0] })), 0);
});

test('a hat switch reported as an axis is read as eight directions', () => {
  const c = new Controls();
  const axes = (v: number) => [0, 0, 0, 0, 0, 0, 0, 0, 0, v];
  // The centred value marks axis 9 as a hat.
  assert.equal(c.padBits(pad({ axes: axes(HAT_CENTRE) })), 0);
  assert.equal(c.padBits(pad({ axes: axes(hat(0)) })), INPUT_UP);
  assert.equal(c.padBits(pad({ axes: axes(hat(1)) })), INPUT_UP | INPUT_RIGHT);
  assert.equal(c.padBits(pad({ axes: axes(hat(4)) })), INPUT_DOWN);
  assert.equal(c.padBits(pad({ axes: axes(hat(6)) })), INPUT_LEFT);
});

test('standard pads keep the Xbox-style layout', () => {
  const c = new Controls();
  const std = (o: { axes?: number[]; buttons?: number[] }) => pad({ ...o, mapping: 'standard', id: 'Xbox Wireless Controller (STANDARD GAMEPAD)' });
  assert.equal(c.padBits(std({ buttons: [7] })), INPUT_UP);
  assert.equal(c.padBits(std({ buttons: [6] })), INPUT_DOWN);
  assert.equal(c.padBits(std({ buttons: [5] })), INPUT_DRIFT);
  assert.equal(c.padBits(std({ buttons: [14] })), INPUT_LEFT);
  // The left stick's vertical axis does not work the pedals on a gamepad.
  assert.equal(c.padBits(std({ axes: [0, -1, 0, 0] })), 0);
});

test('menu buttons fire once per press', () => {
  const c = new Controls();
  withPads([pad({ buttons: [0] })], () => {
    assert.equal(c.menu().confirm, true);
    assert.equal(c.menu().confirm, false, 'holding the button does not repeat');
  });
  withPads([pad({})], () => assert.equal(c.menu().confirm, false));
  withPads([pad({ buttons: [3], axes: [1, 0, 0, 0] })], () => {
    const a = c.menu();
    assert.equal(a.pause, true);
    assert.equal(a.right, true);
  });
});

test('menu up and down come from the stick or d-pad, never from the throttle buttons', () => {
  const c = new Controls();
  const std = (o: { axes?: number[]; buttons?: number[] }) => pad({ ...o, mapping: 'standard', id: 'Xbox Wireless Controller (STANDARD GAMEPAD)' });
  withPads([std({ buttons: [13] })], () => assert.equal(c.menu().down, true));
  withPads([std({ buttons: [12] })], () => assert.equal(c.menu().up, true));
  // A is confirm and throttle. It must not also move the car picker.
  withPads([std({ buttons: [0] })], () => {
    const a = c.menu();
    assert.equal(a.confirm, true);
    assert.equal(a.up, false);
  });
  withPads([pad({})], () => c.menu());
  // Arcade stick: pushing up is throttle in a race and "previous" in the menu.
  withPads([pad({ axes: [0, -1, 0, 0] })], () => assert.equal(c.menu().up, true));
  withPads([pad({ axes: [0, 0, 0, 0, 0, 0, 0, 0, 0, HAT_CENTRE] })], () => c.menu());
  withPads([pad({ axes: [0, 0, 0, 0, 0, 0, 0, 0, 0, hat(4)] })], () => assert.equal(c.menu().down, true));
});

test('keyboard and controller combine, and opposite steering cancels', () => {
  const c = new Controls();
  c.touch = INPUT_LEFT;
  withPads([pad({ axes: [1, 0, 0, 0], buttons: [0] })], () => assert.equal(c.read(), INPUT_UP));
});

test('controller names drop the vendor suffix', () => {
  assert.equal(describePad(pad({})).name, 'SPEEDLINK COMPETITION PRO Game Controller for Android');
  assert.equal(describePad(pad({})).standard, false);
});
