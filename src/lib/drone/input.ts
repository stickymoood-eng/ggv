/**
 * Drone sticks from a radio in USB joystick mode, a game controller or the keyboard.
 * A radio's channel order differs between setups, so it can be calibrated (key 0); the default is AETR.
 *
 * Keyboard bindings and gamepad tuning (deadzone, expo, rates) are user-configurable via DroneSettings.
 */
import type { DroneSticks } from "./physics";
import {
  applyExpo,
  loadDroneSettings,
  type DroneKeyMap,
  type DroneGamepadSettings,
  type DroneSettings,
} from "./drone-settings";

export const DRONE_AXES_KEY = "bugesera.droneAxes";

/** The parts of a Gamepad the drone reads */
export type DronePad = { readonly axes: readonly number[]; readonly mapping: string };

export type StickName = "throttle" | "yaw" | "pitch" | "roll";
export interface AxisMap {
  index: number;
  /** +1 or -1: sign that makes throttle up, yaw right, pitch forward and roll right positive */
  sign: number;
}
export type RadioMap = Record<StickName, AxisMap>;

/** EdgeTX / OpenTX default order: aileron, elevator, throttle, rudder */
export const DEFAULT_RADIO_MAP: RadioMap = {
  roll: { index: 0, sign: 1 },
  pitch: { index: 1, sign: 1 },
  throttle: { index: 2, sign: 1 },
  yaw: { index: 3, sign: 1 },
};

const STEPS: readonly { stick: StickName; prompt: string }[] = [
  { stick: "throttle", prompt: "Hold THROTTLE fully UP" },
  { stick: "yaw", prompt: "Hold YAW fully RIGHT" },
  { stick: "pitch", prompt: "Hold PITCH fully FORWARD" },
  { stick: "roll", prompt: "Hold ROLL fully RIGHT" },
];

export class RadioCalibration {
  private step = 0;
  private base: number[] | null = null;
  private heldMs = 0;
  private waitRelease = false;
  private readonly map: Partial<RadioMap> = {};
  result: RadioMap | null = null;

  get prompt(): string {
    return this.waitRelease ? "Now centre the sticks, throttle down" : STEPS[this.step]?.prompt ?? "Done";
  }

  feed(axes: readonly number[], dtMs: number): void {
    if (this.result) return;
    if (!this.base) {
      this.base = [...axes];
      return;
    }
    let best = -1;
    let move = 0;
    axes.forEach((v, i) => {
      const d = v - this.base![i];
      if (Math.abs(d) > Math.abs(move)) {
        move = d;
        best = i;
      }
    });
    if (this.waitRelease) {
      if (Math.abs(move) < 0.25) this.waitRelease = false;
      return;
    }
    const used = Object.values(this.map).some((m) => m.index === best);
    this.heldMs = Math.abs(move) > 0.6 && !used ? this.heldMs + dtMs : 0;
    if (this.heldMs < 600) return;
    this.map[STEPS[this.step].stick] = { index: best, sign: Math.sign(move) };
    this.heldMs = 0;
    this.step++;
    this.waitRelease = true;
    if (this.step === STEPS.length) this.result = this.map as RadioMap;
  }
}

export function loadRadioMap(): RadioMap {
  try {
    const raw = JSON.parse(localStorage.getItem(DRONE_AXES_KEY) ?? "null");
    if (raw && STEPS.every(({ stick }) => Number.isInteger(raw[stick]?.index) && Math.abs(raw[stick]?.sign) === 1)) return raw;
  } catch {
    // Storage refused or damaged: the default map
  }
  return DEFAULT_RADIO_MAP;
}

export function saveRadioMap(map: RadioMap): void {
  try {
    localStorage.setItem(DRONE_AXES_KEY, JSON.stringify(map));
  } catch {
    // Kept for this session only
  }
}

const deadzone = (v: number, d: number) => (Math.abs(v) < d ? 0 : (v - Math.sign(v) * d) / (1 - d));
const clamp = (v: number) => Math.max(-1, Math.min(1, v));

/** A pad with the browser's standard mapping is a game controller; anything else with 4 axes is taken as a radio */
export function padSticks(pad: DronePad, map: RadioMap, gp?: DroneGamepadSettings): DroneSticks | null {
  const a = pad.axes;
  if (a.length < 4) return null;
  const dz = gp?.deadzone ?? 0.08;
  if (pad.mapping === "standard") {
    // Left stick: throttle (only above centre, the stick springs back) and yaw. Right stick: pitch and roll.
    return {
      throttle: Math.max(0, applyExpo(deadzone(-a[1], dz), gp?.throttleExpo ?? 0)),
      yaw: applyExpo(deadzone(a[0], dz), gp?.yaw.expo ?? 0),
      pitch: applyExpo(deadzone(-a[3], dz), gp?.pitch.expo ?? 0),
      roll: applyExpo(deadzone(a[2], dz), gp?.roll.expo ?? 0),
    };
  }
  const read = (m: AxisMap) => clamp((a[m.index] ?? 0) * m.sign);
  return {
    throttle: applyExpo((read(map.throttle) + 1) / 2, gp?.throttleExpo ?? 0),
    yaw: applyExpo(deadzone(read(map.yaw), dz), gp?.yaw.expo ?? 0),
    pitch: applyExpo(deadzone(read(map.pitch), dz), gp?.pitch.expo ?? 0),
    roll: applyExpo(deadzone(read(map.roll), dz), gp?.roll.expo ?? 0),
  };
}

/**
 * Keyboard drone sticks with user-configurable key bindings.
 * Bindings are read from DroneSettings; throttle rate and stick smoothing are also configurable.
 */
export class KeyboardSticks {
  readonly held = new Set<string>();
  private readonly s: DroneSticks = { throttle: 0, roll: 0, pitch: 0, yaw: 0 };
  private keys: DroneKeyMap;
  private throttleRate: number;
  private stickSmoothing: number;

  constructor(settings?: DroneSettings) {
    const cfg = settings ?? loadDroneSettings();
    this.keys = cfg.keys;
    this.throttleRate = cfg.flight.keyThrottleRate;
    this.stickSmoothing = cfg.flight.keyStickSmoothing;
  }

  /** Hot-reload settings without restarting the drone */
  updateSettings(settings: DroneSettings): void {
    this.keys = settings.keys;
    this.throttleRate = settings.flight.keyThrottleRate;
    this.stickSmoothing = settings.flight.keyStickSmoothing;
  }

  reset(): void {
    this.held.clear();
    this.s.throttle = this.s.roll = this.s.pitch = this.s.yaw = 0;
  }

  read(dtS: number): DroneSticks {
    const h = (code: string) => (this.held.has(code) ? 1 : 0);
    const k = this.keys;
    this.s.throttle = h(k.throttleCut)
      ? 0
      : Math.max(0, Math.min(1, this.s.throttle + (h(k.throttleUp) - h(k.throttleDown)) * this.throttleRate * dtS));
    const toward = (now: number, target: number) =>
      now + (target - now) * (1 - Math.exp(-dtS / this.stickSmoothing));
    this.s.yaw = toward(this.s.yaw, (h(k.yawRight) - h(k.yawLeft)) * 0.5);
    this.s.pitch = toward(this.s.pitch, (h(k.pitchForward) - h(k.pitchBack)) * 0.55);
    this.s.roll = toward(this.s.roll, (h(k.rollRight) - h(k.rollLeft)) * 0.55);
    return this.s;
  }
}
