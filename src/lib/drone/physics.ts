/**
 * FPV quadcopter: 6-DOF rigid body, four motors with spool lag, a rate (acro) controller with optional
 * self-levelling, anisotropic air drag and ground effect. Fixed 2 ms steps. No DOM, no renderer.
 *
 * Body axes follow the three.js camera: +X right, +Y up, -Z forward.
 * Stick signs: roll + = right, pitch + = nose down (stick forward), yaw + = nose right.
 *
 * The numbers in DRONE_PRESETS are estimates for typical builds, not measurements of a particular quad.
 */
import * as THREE from "three";

export const DRONE_DT = 0.002;
const G = 9.81;
const AIR_FRAME_FRICTION = 6;

export interface DronePreset {
  name: string;
  massKg: number;
  /** Motor offset from the centre along X and along Z (m) */
  armM: number;
  propRadiusM: number;
  maxThrustPerMotorN: number;
  /** Motor + prop spool time constant (s) */
  motorTauS: number;
  /** Prop reaction torque per newton of thrust (N·m/N) */
  yawTorquePerN: number;
  /** Body inertia about X (pitch), Y (yaw), Z (roll) (kg·m²) */
  inertia: readonly [number, number, number];
  /** Quadratic drag along body X, Y, Z (N per (m/s)²) */
  drag: readonly [number, number, number];
  maxRpm: number;
}

export const DRONE_PRESETS = {
  freestyle5: {
    name: '5" freestyle',
    massKg: 0.65,
    armM: 0.078,
    propRadiusM: 0.064,
    maxThrustPerMotorN: 11,
    motorTauS: 0.03,
    yawTorquePerN: 0.016,
    inertia: [0.0032, 0.0058, 0.003],
    drag: [0.012, 0.028, 0.01],
    maxRpm: 28000,
  },
  cinewhoop35: {
    name: '3.5" cinewhoop',
    massKg: 0.42,
    armM: 0.055,
    propRadiusM: 0.045,
    maxThrustPerMotorN: 4.2,
    motorTauS: 0.035,
    yawTorquePerN: 0.012,
    inertia: [0.0011, 0.0019, 0.001],
    drag: [0.016, 0.03, 0.015],
    maxRpm: 34000,
  },
} satisfies Record<string, DronePreset>;

export type DronePresetId = keyof typeof DRONE_PRESETS;

export interface DroneSticks {
  /** 0..1 */
  throttle: number;
  /** -1..1 */
  roll: number;
  pitch: number;
  yaw: number;
}

/** Betaflight "Actual" rates: deg/s at centre and at full stick, and expo */
export interface Rates {
  centre: number;
  max: number;
  expo: number;
}

export const DEFAULT_RATES: Rates = { centre: 70, max: 670, expo: 0 };

export function actualRateDegS(stick: number, r: Rates): number {
  const x = Math.max(-1, Math.min(1, stick));
  const ax = Math.abs(x);
  const shaped = ax * (x ** 5 * r.expo + x * (1 - r.expo));
  return x * r.centre + Math.max(0, r.max - r.centre) * shaped;
}

/** Height of the ground (world Y) under (x, z), looked for from probeY down; null when there is none */
export type GroundAt = (x: number, z: number, probeY: number) => number | null;
/** True when a sphere of this radius at p touches an obstacle */
export type HitsObstacle = (p: THREE.Vector3, radius: number) => boolean;

export interface DroneWorld {
  groundAt: GroundAt;
  hitsObstacle?: HitsObstacle;
}

export class DronePhysics {
  readonly position = new THREE.Vector3();
  readonly velocity = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  /** Body-frame angular velocity (rad/s) */
  readonly omega = new THREE.Vector3();
  /** Motor speed as a share of full, 0..1: front-right, front-left, rear-right, rear-left */
  readonly motors: [number, number, number, number] = [0, 0, 0, 0];
  armed = false;
  crashed = false;
  angleMode = false;
  onGround = true;
  rates: Rates = { ...DEFAULT_RATES };

  private readonly integral = new THREE.Vector3();
  private readonly lastOmega = new THREE.Vector3();
  private accumulatorS = 0;
  private readonly v = new THREE.Vector3();
  private readonly f = new THREE.Vector3();
  private readonly q = new THREE.Quaternion();
  private readonly inv = new THREE.Quaternion();
  private readonly up = new THREE.Vector3();
  private readonly euler = new THREE.Euler();

  constructor(public preset: DronePreset = DRONE_PRESETS.freestyle5) {}

  /** Level, stopped and disarmed, resting on the ground at (x, groundY, z), nose along headingRad (0 = -Z) */
  reset(x: number, groundY: number, z: number, headingRad = 0): void {
    this.position.set(x, groundY + this.restHeightM, z);
    this.velocity.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.lastOmega.set(0, 0, 0);
    this.integral.set(0, 0, 0);
    this.quaternion.setFromAxisAngle(this.up.set(0, 1, 0), headingRad);
    this.motors.fill(0);
    this.armed = false;
    this.crashed = false;
    this.onGround = true;
    this.accumulatorS = 0;
  }

  get restHeightM(): number {
    return this.preset.propRadiusM * 0.6;
  }

  /** Advance by a frame's time in fixed steps */
  update(frameS: number, sticks: DroneSticks, world: DroneWorld): void {
    this.accumulatorS = Math.min(this.accumulatorS + Math.max(0, frameS), 0.25);
    while (this.accumulatorS >= DRONE_DT) {
      this.accumulatorS -= DRONE_DT;
      this.step(sticks, world);
    }
  }

  step(sticks: DroneSticks, world: DroneWorld, dt = DRONE_DT): void {
    const p = this.preset;
    const flying = this.armed && !this.crashed;
    const throttle = flying ? Math.max(0, Math.min(1, sticks.throttle)) : 0;
    const cmd = this.mix(flying, throttle, sticks, dt);

    const blend = 1 - Math.exp(-dt / p.motorTauS);
    let total = 0;
    let tx = 0;
    let ty = 0;
    let tz = 0;
    const ground = world.groundAt(this.position.x, this.position.z, this.position.y + 0.3);
    const height = ground === null ? Infinity : Math.max(this.position.y - ground, p.propRadiusM * 0.5);
    // Cheeseman-Bennett ground effect, capped
    const ge = Math.min(1.35, 1 / (1 - (p.propRadiusM / (4 * height)) ** 2));
    for (let i = 0; i < 4; i++) {
      // Motor speed follows the command with lag; thrust goes with speed squared
      this.motors[i] += (Math.sqrt(cmd[i]) - this.motors[i]) * blend;
      const t = p.maxThrustPerMotorN * this.motors[i] ** 2;
      total += t;
      const right = i === 0 || i === 2 ? 1 : -1;
      const front = i < 2 ? 1 : -1;
      tx += front * p.armM * t; // front motors raise the nose
      tz += -right * p.armM * t; // right motors roll the quad left (about +Z)
      ty += right * front * p.yawTorquePerN * t;
    }

    // Forces in world space
    this.up.set(0, 1, 0).applyQuaternion(this.quaternion);
    this.f.copy(this.up).multiplyScalar(total * ge);
    this.inv.copy(this.quaternion).invert();
    this.v.copy(this.velocity).applyQuaternion(this.inv);
    this.v.set(
      -p.drag[0] * this.v.x * Math.abs(this.v.x) - 0.08 * p.massKg * this.v.x,
      -p.drag[1] * this.v.y * Math.abs(this.v.y),
      -p.drag[2] * this.v.z * Math.abs(this.v.z) - 0.08 * p.massKg * this.v.z
    );
    this.f.add(this.v.applyQuaternion(this.quaternion));
    this.f.y -= p.massKg * G;
    this.velocity.addScaledVector(this.f, dt / p.massKg);
    this.position.addScaledVector(this.velocity, dt);

    // Euler's equations in the body frame
    const [ix, iy, iz] = p.inertia;
    const w = this.omega;
    const ax = (tx - (iz - iy) * w.y * w.z - ix * AIR_FRAME_FRICTION * 0.1 * w.x) / ix;
    const ay = (ty - (ix - iz) * w.z * w.x - iy * AIR_FRAME_FRICTION * 0.1 * w.y) / iy;
    const az = (tz - (iy - ix) * w.x * w.y - iz * AIR_FRAME_FRICTION * 0.1 * w.z) / iz;
    w.x += ax * dt;
    w.y += ay * dt;
    w.z += az * dt;
    const angle = w.length() * dt;
    if (angle > 1e-9) {
      this.q.setFromAxisAngle(this.v.copy(w).normalize(), angle);
      this.quaternion.multiply(this.q).normalize();
    }

    this.collide(world, dt);
  }

  /** Rate PID, then a quad-X mixer: motor thrust commands 0..1 */
  private mix(flying: boolean, throttle: number, s: DroneSticks, dt: number): [number, number, number, number] {
    if (!flying) {
      this.integral.set(0, 0, 0);
      return [0, 0, 0, 0];
    }
    const rad = Math.PI / 180;
    let pitchRate = -actualRateDegS(s.pitch, this.rates) * rad; // about +X, + = nose up
    const yawRate = -actualRateDegS(s.yaw, this.rates) * rad; // about +Y, + = nose left
    let rollRate = -actualRateDegS(s.roll, this.rates) * rad; // about +Z, + = left side down
    if (this.angleMode) {
      this.euler.setFromQuaternion(this.quaternion, "YXZ");
      const maxTilt = 45 * rad;
      pitchRate = 7 * (-s.pitch * maxTilt - this.euler.x);
      rollRate = 7 * (-s.roll * maxTilt - this.euler.z);
    }

    const w = this.omega;
    const errX = pitchRate - w.x;
    const errY = yawRate - w.y;
    const errZ = rollRate - w.z;
    if (throttle > 0.05 && !this.onGround) {
      const lim = 4;
      this.integral.x = THREE.MathUtils.clamp(this.integral.x + errX * dt, -lim, lim);
      this.integral.y = THREE.MathUtils.clamp(this.integral.y + errY * dt, -lim, lim);
      this.integral.z = THREE.MathUtils.clamp(this.integral.z + errZ * dt, -lim, lim);
    } else this.integral.set(0, 0, 0);

    // PID gives the wanted angular acceleration; inertia turns it into torque, the geometry into thrust shares
    const kp = 30;
    const ki = 12;
    const kd = 0.12;
    const accel = (err: number, i: number, now: number, last: number) => kp * err + ki * i - (kd * (now - last)) / dt;
    const [ix, iy, iz] = this.preset.inertia;
    const tx = ix * accel(errX, this.integral.x, w.x, this.lastOmega.x);
    const ty = iy * accel(errY, this.integral.y, w.y, this.lastOmega.y) * 0.6;
    const tz = iz * accel(errZ, this.integral.z, w.z, this.lastOmega.z);
    this.lastOmega.copy(w);

    const p = this.preset;
    const perMotor = p.maxThrustPerMotorN;
    const dx = tx / (4 * p.armM) / perMotor;
    const dz = tz / (4 * p.armM) / perMotor;
    const dy = THREE.MathUtils.clamp(ty / (4 * p.yawTorquePerN) / perMotor, -0.2, 0.2);
    const out: [number, number, number, number] = [
      dx - dz + dy, // front right
      dx + dz - dy, // front left
      -dx - dz - dy, // rear right
      -dx + dz + dy, // rear left
    ];
    // Air mode: keep the differential whole and move the collective so no motor clips. On the ground with the
    // throttle down the motors only idle.
    const idle = 0.02;
    const base = throttle ** 1.35;
    if (this.onGround && throttle < 0.05) return [idle, idle, idle, idle];
    const lo = Math.min(...out);
    const hi = Math.max(...out);
    const span = hi - lo;
    const scale = span > 1 - idle ? (1 - idle) / span : 1;
    const collective = THREE.MathUtils.clamp(base, idle - lo * scale, 1 - hi * scale);
    for (let i = 0; i < 4; i++) out[i] = THREE.MathUtils.clamp(collective + out[i] * scale, 0, 1);
    return out;
  }

  private collide(world: DroneWorld, dt: number): void {
    const radius = this.preset.armM + this.preset.propRadiusM * 0.5;
    if (!this.crashed && world.hitsObstacle?.(this.position, radius)) {
      if (this.velocity.length() > 2) this.crashed = true;
      this.velocity.multiplyScalar(-0.3);
      this.position.addScaledVector(this.velocity, dt * 4);
    }
    const ground = world.groundAt(this.position.x, this.position.z, this.position.y + 0.3);
    const floor = ground === null ? null : ground + this.restHeightM;
    if (floor === null || this.position.y > floor) {
      this.onGround = false;
      return;
    }
    this.up.set(0, 1, 0).applyQuaternion(this.quaternion);
    const impact = -this.velocity.y;
    const speed = this.velocity.length();
    if (!this.onGround && (impact > 6 || speed > 12 || (this.up.y < 0.4 && speed > 1.5))) this.crashed = true;
    this.position.y = floor;
    if (this.velocity.y < 0) this.velocity.y = 0;
    const grip = Math.exp(-8 * dt);
    this.velocity.x *= grip;
    this.velocity.z *= grip;
    this.onGround = true;
    // Resting on its feet (or after tumbling to a stop) the frame settles level
    if (this.velocity.y <= 0.01) {
      this.omega.multiplyScalar(Math.exp(-12 * dt));
      this.euler.setFromQuaternion(this.quaternion, "YXZ");
      const level = Math.exp(-6 * dt);
      this.euler.x *= level;
      this.euler.z *= level;
      this.quaternion.setFromEuler(this.euler);
    }
  }
}
