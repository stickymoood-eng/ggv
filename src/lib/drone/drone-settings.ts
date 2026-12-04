/**
 * Persistent, user-configurable drone settings: keyboard bindings, gamepad tuning (deadzone, expo,
 * rates), camera tilt, and flight behaviour. Stored in localStorage alongside the radio calibration.
 *
 * Every field has a sensible default; the settings screen overrides only what the pilot changes.
 */

// ---------------------------------------------------------------------------
// Key bindings
// ---------------------------------------------------------------------------

/** Every keyboard action the drone recognises */
export type DroneKeyAction =
  | "throttleUp"
  | "throttleDown"
  | "yawLeft"
  | "yawRight"
  | "pitchForward"
  | "pitchBack"
  | "rollLeft"
  | "rollRight"
  | "throttleCut"
  | "respawn"
  | "toggleView"
  | "preset1"
  | "preset2"
  | "toggleAngleMode"
  | "calibrateRadio"
  | "arm";

export type DroneKeyMap = Record<DroneKeyAction, string>;

/** Mode 2 layout (default for most FPV pilots) */
export const DEFAULT_DRONE_KEYS: DroneKeyMap = {
  throttleUp: "KeyW",
  throttleDown: "KeyS",
  yawLeft: "KeyA",
  yawRight: "KeyD",
  pitchForward: "ArrowUp",
  pitchBack: "ArrowDown",
  rollLeft: "ArrowLeft",
  rollRight: "ArrowRight",
  throttleCut: "Space",
  respawn: "KeyR",
  toggleView: "KeyC",
  preset1: "Digit1",
  preset2: "Digit2",
  toggleAngleMode: "Digit3",
  calibrateRadio: "Digit0",
  arm: "KeyF",
};

/** Human-readable labels for the settings UI */
export const DRONE_KEY_LABELS: Record<DroneKeyAction, string> = {
  throttleUp: "Throttle Up",
  throttleDown: "Throttle Down",
  yawLeft: "Yaw Left",
  yawRight: "Yaw Right",
  pitchForward: "Pitch Forward",
  pitchBack: "Pitch Back",
  rollLeft: "Roll Left",
  rollRight: "Roll Right",
  throttleCut: "Throttle Cut (kill)",
  respawn: "Respawn / Reset",
  toggleView: "Toggle Chase View",
  preset1: "Drone Preset 1 (5″)",
  preset2: "Drone Preset 2 (3.5″)",
  toggleAngleMode: "Toggle Acro / Angle",
  calibrateRadio: "Calibrate Radio",
  arm: "Arm / Disarm",
};

/** Which actions are grouped as "sticks" (continuous hold) versus "toggle" (single press) */
export const DRONE_STICK_ACTIONS: DroneKeyAction[] = [
  "throttleUp", "throttleDown", "yawLeft", "yawRight",
  "pitchForward", "pitchBack", "rollLeft", "rollRight",
];

export const DRONE_TOGGLE_ACTIONS: DroneKeyAction[] = [
  "throttleCut", "respawn", "toggleView", "preset1", "preset2",
  "toggleAngleMode", "calibrateRadio", "arm",
];

// ---------------------------------------------------------------------------
// Rates & expo (gamepad / radio tuning)
// ---------------------------------------------------------------------------

export interface DroneRates {
  /** Centre sensitivity (°/s per unit stick) */
  rcRate: number;
  /** Max angular velocity at full deflection (°/s) */
  superRate: number;
  /** Expo curve 0–1 (0 = linear, 1 = very soft centre) */
  expo: number;
}

export interface DroneGamepadSettings {
  /** Stick deadzone 0.00–0.30 */
  deadzone: number;
  /** Per-axis rates & expo */
  roll: DroneRates;
  pitch: DroneRates;
  yaw: DroneRates;
  /** Throttle expo 0–1 */
  throttleExpo: number;
  /** Throttle mid-point (0.0–1.0, 0.5 = centred) */
  throttleMid: number;
}

// ---------------------------------------------------------------------------
// Flight / camera settings
// ---------------------------------------------------------------------------

export interface DroneCameraSettings {
  /** FPV camera tilt in degrees (0 = level, 45 = racing tilt) */
  tiltDeg: number;
  /** Field of view in degrees */
  fovDeg: number;
}

export interface DroneFlightSettings {
  /** Start in angle mode (self-levelling) for keyboard */
  keyboardAngleMode: boolean;
  /** Start in angle mode for radio/gamepad */
  radioAngleMode: boolean;
  /** Throttle responsiveness for keyboard (rate of change per second, 0.1–2.0) */
  keyThrottleRate: number;
  /** Keyboard stick return speed (smoothing time constant in seconds) */
  keyStickSmoothing: number;
}

// ---------------------------------------------------------------------------
// Combined settings object
// ---------------------------------------------------------------------------

export interface DroneSettings {
  keys: DroneKeyMap;
  gamepad: DroneGamepadSettings;
  camera: DroneCameraSettings;
  flight: DroneFlightSettings;
}

export const DEFAULT_DRONE_RATES: DroneRates = {
  rcRate: 1.0,
  superRate: 0.7,
  expo: 0.2,
};

export const DEFAULT_DRONE_SETTINGS: DroneSettings = {
  keys: { ...DEFAULT_DRONE_KEYS },
  gamepad: {
    deadzone: 0.02,
    roll: { ...DEFAULT_DRONE_RATES },
    pitch: { ...DEFAULT_DRONE_RATES },
    yaw: { rcRate: 1.0, superRate: 0.65, expo: 0.1 },
    throttleExpo: 0.0,
    throttleMid: 0.5,
  },
  camera: {
    tiltDeg: 25,
    fovDeg: 100,
  },
  flight: {
    keyboardAngleMode: true,
    radioAngleMode: false,
    keyThrottleRate: 0.7,
    keyStickSmoothing: 0.09,
  },
};

// ---------------------------------------------------------------------------
// Persistence
// ---------------------------------------------------------------------------

const STORAGE_KEY = "bugesera.droneSettings";

export function loadDroneSettings(): DroneSettings {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return { ...DEFAULT_DRONE_SETTINGS };
    const parsed = JSON.parse(raw);
    // Deep merge with defaults so new fields added in updates are present
    return deepMerge(
      DEFAULT_DRONE_SETTINGS as unknown as Record<string, unknown>,
      parsed as Record<string, unknown>,
    ) as unknown as DroneSettings;
  } catch {
    return { ...DEFAULT_DRONE_SETTINGS };
  }
}

export function saveDroneSettings(settings: DroneSettings): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Best-effort
  }
}

/** Apply Betaflight-style expo curve: `f(x) = x * |x|^expo` softens the centre */
export function applyExpo(stick: number, expo: number): number {
  if (expo <= 0) return stick;
  return stick * (1 - expo + expo * Math.abs(stick));
}

/** Apply rates to a stick value → angular velocity multiplier */
export function applyRates(stick: number, rates: DroneRates): number {
  const withExpo = applyExpo(stick, rates.expo);
  const base = withExpo * rates.rcRate;
  const super_ = rates.superRate > 0 ? withExpo * Math.abs(withExpo) * rates.superRate : 0;
  return base + super_;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function deepMerge(target: Record<string, unknown>, source: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = { ...target };
  for (const key of Object.keys(target)) {
    if (key in source) {
      const tv = target[key];
      const sv = source[key];
      if (tv && sv && typeof tv === "object" && typeof sv === "object" && !Array.isArray(tv)) {
        out[key] = deepMerge(tv as Record<string, unknown>, sv as Record<string, unknown>);
      } else {
        out[key] = sv;
      }
    }
  }
  return out;
}
