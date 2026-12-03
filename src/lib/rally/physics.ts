/**
 * Rally car: a rigid body on four sprung wheels, with combined-slip tyres read from the surface under each wheel, an
 * all-wheel-drive gearbox with limited-slip differentials and a handbrake. It shares no code with the F1, GT3 or drone
 * physics. Body axes: +X right, +Y up, -Z forward. SI units. Parameters are estimates for a compact turbo rally car.
 */
import * as THREE from "three";
import { SURFACES, type SurfaceId } from "./surfaces";

export interface GroundHit {
  y: number;
  normal: THREE.Vector3;
  surface: SurfaceId;
}

export interface RallyWorld {
  ground(x: number, z: number, out: GroundHit): GroundHit;
  /** Push (unit normal, depth) out of a barrier or obstacle that a circle at x, z overlaps, or null */
  collide(x: number, z: number, radius: number): { nx: number; nz: number; depth: number } | null;
}

export interface RallyInput {
  throttle: number;
  brake: number;
  /** -1 left … 1 right */
  steer: number;
  handbrake: boolean;
}

export const RALLY_CAR = {
  mass: 1260,
  inertia: new THREE.Vector3(1650, 1850, 520), // pitch (x), yaw (y), roll (z)
  frontZ: -1.18,
  rearZ: 1.37,
  halfTrack: 0.8,
  mountY: 0.07,
  /** Mount to contact patch with the wheel hanging free */
  reach: 0.64,
  wheelRadius: 0.32,
  spring: 43000,
  bumpDamping: 3600,
  reboundDamping: 4800,
  antiRoll: 16000,
  maxSteer: 0.55,
  gears: [3.15, 2.25, 1.72, 1.37, 1.13, 0.95],
  reverse: 3.0,
  finalDrive: 4.3,
  idleRpm: 1300,
  maxRpm: 7500,
};

export const RALLY_DT = 0.001;

const TORQUE: readonly (readonly [number, number])[] = [[1000, 180], [2000, 270], [3000, 390], [4500, 410], [6000, 345], [7000, 290], [7600, 220]];

function engineTorque(rpm: number): number {
  if (rpm <= TORQUE[0][0]) return TORQUE[0][1];
  for (let i = 1; i < TORQUE.length; i++) {
    const [r1, t1] = TORQUE[i];
    if (rpm <= r1) {
      const [r0, t0] = TORQUE[i - 1];
      return t0 + ((t1 - t0) * (rpm - r0)) / (r1 - r0);
    }
  }
  return TORQUE[TORQUE.length - 1][1];
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

export interface WheelState {
  readonly local: THREE.Vector3;
  readonly front: boolean;
  spin: number;
  angle: number;
  compression: number;
  load: number;
  slipRatio: number;
  slipAngle: number;
  /** 0 gripping … 1 sliding well past the peak */
  sliding: number;
  surface: SurfaceId;
  contact: boolean;
  readonly position: THREE.Vector3;
}

export class RallyCar {
  readonly position = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();
  /** World angular velocity (rad/s) */
  readonly omega = new THREE.Vector3();
  gear = 1;
  rpm = RALLY_CAR.idleRpm;
  throttle = 0;
  steerAngle = 0;
  /** Hardest hit since the last read, m/s (for sound) */
  impact = 0;
  private shiftS = 0;
  private reversing = false;
  readonly wheels: WheelState[];

  private readonly hit: GroundHit = { y: 0, normal: new THREE.Vector3(0, 1, 0), surface: "asphalt" };
  private readonly force = new THREE.Vector3();
  private readonly torque = new THREE.Vector3();

  constructor() {
    const c = RALLY_CAR;
    this.wheels = [
      [-c.halfTrack, c.frontZ], [c.halfTrack, c.frontZ], [-c.halfTrack, c.rearZ], [c.halfTrack, c.rearZ],
    ].map(([x, z]) => ({ local: new THREE.Vector3(x, c.mountY, z), front: z < 0, spin: 0, angle: 0, compression: 0, load: 0, slipRatio: 0, slipAngle: 0, sliding: 0, surface: "asphalt" as SurfaceId, contact: false, position: new THREE.Vector3() }));
  }

  reset(x: number, y: number, z: number, heading: number): void {
    this.position.set(x, y + 0.52, z);
    this.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    this.velocity.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.gear = 1;
    this.reversing = false;
    this.rpm = RALLY_CAR.idleRpm;
    for (const w of this.wheels) Object.assign(w, { spin: 0, compression: 0, load: 0, sliding: 0, contact: false });
  }

  forward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(0, 0, -1).applyQuaternion(this.quaternion);
  }

  /** Speed along the nose, m/s (negative going backwards) */
  forwardSpeed(): number {
    return this.velocity.dot(this.forward());
  }

  /** Advance by dtS in fixed steps */
  update(dtS: number, input: RallyInput, world: RallyWorld): void {
    const steps = Math.max(1, Math.round(dtS / RALLY_DT));
    for (let i = 0; i < steps; i++) this.step(dtS / steps, input, world);
  }

  private step(dt: number, input: RallyInput, world: RallyWorld): void {
    const c = RALLY_CAR;
    const speed = this.forwardSpeed();
    // Brake held at a standstill selects reverse; throttle selects forward again
    if (!this.reversing && input.brake > 0.1 && input.throttle < 0.1 && speed < 0.5 && speed > -1) this.reversing = true;
    else if (this.reversing && input.throttle > 0.1 && speed > -1) {
      this.reversing = false;
      this.gear = 1;
    }
    const drivePedal = this.reversing ? input.brake : input.throttle;
    const brakePedal = this.reversing ? input.throttle : input.brake;
    this.throttle = drivePedal;
    this.steerAngle += clamp(input.steer * c.maxSteer - this.steerAngle, -3.2 * dt, 3.2 * dt);

    // ---- gearbox and engine ----
    this.shiftS = Math.max(0, this.shiftS - dt);
    const ratio = (this.reversing ? -c.reverse : c.gears[this.gear - 1]) * c.finalDrive;
    const driven = input.handbrake ? this.wheels.slice(0, 2) : this.wheels;
    const meanSpin = driven.reduce((s, w) => s + w.spin, 0) / driven.length;
    const wheelRpm = (meanSpin * ratio * 60) / (2 * Math.PI);
    // The clutch slips below the launch revs
    const launch = c.idleRpm + drivePedal * 2700;
    this.rpm = clamp(Math.max(wheelRpm, launch), c.idleRpm, c.maxRpm + 200);
    if (!this.reversing && this.shiftS === 0) {
      if (this.rpm > 6900 && this.gear < c.gears.length) {
        this.gear++;
        this.shiftS = 0.18;
      } else if (this.gear > 1 && wheelRpm * (c.gears[this.gear - 2] / c.gears[this.gear - 1]) < 5600) {
        this.gear--;
        this.shiftS = 0.12;
      }
    }
    const cut = this.shiftS > 0.05 || this.rpm >= c.maxRpm;
    const engine = (cut ? 0 : engineTorque(this.rpm) * drivePedal) - (wheelRpm > launch ? (1 - drivePedal) * this.rpm * 0.009 : 0);
    const driveTotal = engine * ratio * 0.9;

    const frontSpin = (this.wheels[0].spin + this.wheels[1].spin) / 2;
    const rearSpin = (this.wheels[2].spin + this.wheels[3].spin) / 2;
    const centre = input.handbrake ? 0 : clamp((rearSpin - frontSpin) * 60, -600, 600);

    this.force.set(0, -c.mass * 9.81, 0);
    this.torque.set(0, 0, 0);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.quaternion);

    // ---- suspension ----
    const mounts = this.wheels.map((w) => w.local.clone().applyQuaternion(this.quaternion).add(this.position));
    this.wheels.forEach((w, i) => {
      const mount = mounts[i];
      let d = c.reach;
      if (up.y > 0.3) {
        world.ground(mount.x, mount.z, this.hit);
        d = (mount.y - this.hit.y) / up.y;
        world.ground(mount.x - up.x * d, mount.z - up.z * d, this.hit);
        d = (mount.y - this.hit.y) / up.y;
      }
      w.contact = up.y > 0.3 && d < c.reach;
      w.compression = w.contact ? c.reach - d : 0;
      w.position.copy(mount).addScaledVector(up, -(c.reach - w.compression - c.wheelRadius));
    });

    this.wheels.forEach((w, i) => {
      const other = this.wheels[i ^ 1];
      let drive = 0;
      if (!(input.handbrake && !w.front)) {
        const axle = driveTotal * (input.handbrake ? 1 : 0.5) + (w.front ? centre : -centre);
        drive = axle / 2 + clamp((other.spin - w.spin) * 45, -350, 350);
      }
      let brake = brakePedal * (w.front ? 2300 : 1350);
      if (input.handbrake && !w.front) brake = 3600;

      let tyreForce = 0;
      let stiffness = 0;
      w.load = 0;
      w.sliding = 0;
      if (w.contact) {
        const mount = mounts[i];
        const contact = mount.clone().addScaledVector(up, -(c.reach - w.compression));
        world.ground(contact.x, contact.z, this.hit);
        const surface = SURFACES[this.hit.surface];
        w.surface = this.hit.surface;
        const normal = this.hit.normal;
        const arm = contact.clone().sub(this.position);
        const v = this.omega.clone().cross(arm).add(this.velocity);
        const closing = -v.dot(normal);
        let load = c.spring * w.compression + closing * (closing > 0 ? c.bumpDamping : c.reboundDamping);
        load += (w.compression - other.compression) * c.antiRoll;
        // Bump stop over the last of the travel
        if (w.compression > 0.2) load += (w.compression - 0.2) * 220000;
        load = clamp(load, 0, 40000);
        w.load = load;

        const steer = w.front ? this.steerAngle : 0;
        const fwd = new THREE.Vector3(Math.sin(steer), 0, -Math.cos(steer)).applyQuaternion(this.quaternion);
        fwd.addScaledVector(normal, -fwd.dot(normal)).normalize();
        const right = new THREE.Vector3().crossVectors(fwd, normal);
        const vx = v.dot(fwd);
        const vy = v.dot(right);
        const ref = Math.max(Math.abs(vx), 2.5);
        w.slipRatio = (w.spin * c.wheelRadius - vx) / ref;
        w.slipAngle = Math.atan2(vy, ref);
        const sx = w.slipRatio / surface.slipPeak;
        const sy = w.slipAngle / surface.anglePeak;
        const s = Math.hypot(sx, sy);
        const b = Math.tan(Math.PI / (2 * surface.shape));
        const mu = surface.mu * clamp(1.08 - load * 0.000028, 0.75, 1.08);
        const grip = mu * load * Math.sin(surface.shape * Math.atan(b * s));
        const fx = s > 1e-6 ? (grip * sx) / s : 0;
        const fy = s > 1e-6 ? (-grip * sy) / s : 0;
        w.sliding = clamp((s - 1) / 1.5, 0, 1) * clamp(v.length() / 4, 0, 1);
        tyreForce = fx;
        stiffness = (mu * load * surface.shape * b * c.wheelRadius) / (surface.slipPeak * ref);

        const rolling = -surface.rolling * load * clamp(vx / 0.5, -1, 1);
        const f = normal.clone().multiplyScalar(load).addScaledVector(fwd, fx + rolling).addScaledVector(right, fy);
        this.force.add(f);
        this.torque.add(arm.cross(f));
      }

      // Wheel spin, implicit in the tyre's stiffness so a stiff tyre cannot oscillate
      const inertia = 1.5 + (w.front || !input.handbrake ? 0.02 * ratio * ratio : 0);
      w.spin += (dt * (drive - tyreForce * c.wheelRadius)) / (inertia + dt * stiffness * c.wheelRadius);
      const stop = (brake * dt) / inertia;
      w.spin = Math.abs(w.spin) <= stop ? 0 : w.spin - Math.sign(w.spin) * stop;
      w.angle = (w.angle + w.spin * dt) % (Math.PI * 2);
    });

    // ---- air ----
    const v = this.velocity.length();
    this.force.addScaledVector(this.velocity, -0.5 * 1.2 * 0.85 * v);

    this.bodyContacts(world);

    // ---- integrate ----
    this.velocity.addScaledVector(this.force, dt / c.mass);
    this.position.addScaledVector(this.velocity, dt);
    const inverse = this.quaternion.clone().invert();
    const w = this.omega.clone().applyQuaternion(inverse);
    const t = this.torque.clone().applyQuaternion(inverse);
    const gyro = new THREE.Vector3().crossVectors(w, new THREE.Vector3().copy(w).multiply(c.inertia));
    t.sub(gyro);
    w.addScaledVector(t.divide(c.inertia), dt);
    w.multiplyScalar(1 - 0.05 * dt);
    this.omega.copy(w.applyQuaternion(this.quaternion));
    const angle = this.omega.length() * dt;
    if (angle > 1e-9) this.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(this.omega.clone().normalize(), angle)).normalize();

    this.walls(world);
  }

  /** The shell touching the ground (landings, rollovers) */
  private bodyContacts(world: RallyWorld): void {
    for (const x of [-0.85, 0.85]) {
      for (const y of [-0.22, 0.85]) {
        for (const z of [-1.9, 1.9]) {
          const arm = new THREE.Vector3(x, y, z).applyQuaternion(this.quaternion);
          const px = this.position.x + arm.x;
          const pz = this.position.z + arm.z;
          world.ground(px, pz, this.hit);
          const depth = this.hit.y - (this.position.y + arm.y);
          if (depth <= 0) continue;
          const n = this.hit.normal;
          const v = this.omega.clone().cross(arm).add(this.velocity);
          const vn = v.dot(n);
          if (-vn > this.impact) this.impact = -vn;
          const push = clamp(90000 * depth - 7000 * vn, 0, 60000);
          const slide = v.addScaledVector(n, -vn);
          const f = n.clone().multiplyScalar(push);
          if (slide.lengthSq() > 1e-4) f.addScaledVector(slide.normalize(), -0.5 * push);
          this.force.add(f);
          this.torque.add(arm.cross(f));
        }
      }
    }
  }

  /** Barriers, trees and rocks: three circles along the car */
  private walls(world: RallyWorld): void {
    for (const z of [-1.3, 0, 1.3]) {
      const arm = new THREE.Vector3(0, 0, z).applyQuaternion(this.quaternion);
      const hit = world.collide(this.position.x + arm.x, this.position.z + arm.z, 0.85);
      if (!hit) continue;
      this.position.x += hit.nx * hit.depth;
      this.position.z += hit.nz * hit.depth;
      const n = new THREE.Vector3(hit.nx, 0, hit.nz);
      const v = this.omega.clone().cross(arm).add(this.velocity);
      const vn = v.dot(n);
      if (vn >= 0) continue;
      this.impact = Math.max(this.impact, -vn);
      const rn = new THREE.Vector3().crossVectors(arm, n).y;
      const j = (-1.2 * vn) / (1 / RALLY_CAR.mass + (rn * rn) / RALLY_CAR.inertia.y);
      this.velocity.addScaledVector(n, j / RALLY_CAR.mass);
      this.omega.y += (rn * j) / RALLY_CAR.inertia.y;
      // The barrier scrubs speed along itself
      const along = new THREE.Vector3(-hit.nz, 0, hit.nx);
      this.velocity.addScaledVector(along, -clamp(this.velocity.dot(along), -0.25 * -vn, 0.25 * -vn));
    }
  }
}
