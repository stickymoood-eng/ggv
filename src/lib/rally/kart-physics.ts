/**
 * Go-kart physics: a lightweight, low-CG, rear-drive direct-drive kart.
 * Shares the RallyWorld and GroundHit interfaces but uses kart-specific parameters.
 * No differential, no gearbox — single-speed centrifugal clutch to a live rear axle.
 * Very responsive steering, low mass, tiny wheelbase.
 *
 * Body axes: +X right, +Y up, -Z forward. SI units.
 */
import * as THREE from "three";
import { type GroundHit, type RallyInput, type RallyWorld, type WheelState } from "./physics";
import { SURFACES, type SurfaceId } from "./surfaces";

export const KART = {
  mass: 185, // kart + driver
  inertia: new THREE.Vector3(55, 65, 30), // very low inertia
  frontZ: -0.56,
  rearZ: 0.56,
  halfTrack: 0.56,
  mountY: 0.0,
  reach: 0.26,
  wheelRadius: 0.13,
  spring: 15000,
  bumpDamping: 800,
  reboundDamping: 1200,
  antiRoll: 0, // karts have no anti-roll bar — they lift a wheel instead
  maxSteer: 0.4,
  // Single gear: centrifugal clutch engages ~2500 rpm
  gearRatio: 3.6,
  finalDrive: 1, // combined into gearRatio
  idleRpm: 1800,
  maxRpm: 12000,
  clutchEngageRpm: 2800,
};

const KART_DT = 0.001;

/** Kart engine: peaky 125cc 2-stroke torque curve */
const TORQUE: readonly (readonly [number, number])[] = [
  [1800, 5],
  [3000, 9],
  [5000, 14],
  [7500, 18],
  [9000, 19.5],
  [10500, 18],
  [11500, 15],
  [12200, 11],
];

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

export class KartCar {
  readonly position = new THREE.Vector3();
  readonly quaternion = new THREE.Quaternion();
  readonly velocity = new THREE.Vector3();
  readonly omega = new THREE.Vector3();
  gear = 1; // always 1 — single speed
  rpm = KART.idleRpm;
  throttle = 0;
  steerAngle = 0;
  impact = 0;
  readonly wheels: WheelState[];

  private readonly hit: GroundHit = { y: 0, normal: new THREE.Vector3(0, 1, 0), surface: "asphalt" };
  private readonly force = new THREE.Vector3();
  private readonly torque = new THREE.Vector3();

  constructor() {
    const c = KART;
    this.wheels = [
      [-c.halfTrack, c.frontZ],
      [c.halfTrack, c.frontZ],
      [-c.halfTrack, c.rearZ],
      [c.halfTrack, c.rearZ],
    ].map(([x, z]) => ({
      local: new THREE.Vector3(x, c.mountY, z),
      front: z < 0,
      spin: 0,
      angle: 0,
      compression: 0,
      load: 0,
      slipRatio: 0,
      slipAngle: 0,
      sliding: 0,
      surface: "asphalt" as SurfaceId,
      contact: false,
      position: new THREE.Vector3(),
    }));
  }

  reset(x: number, y: number, z: number, heading: number): void {
    this.position.set(x, y + 0.22, z);
    this.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), heading);
    this.velocity.set(0, 0, 0);
    this.omega.set(0, 0, 0);
    this.rpm = KART.idleRpm;
    for (const w of this.wheels) Object.assign(w, { spin: 0, compression: 0, load: 0, sliding: 0, contact: false });
  }

  forward(out = new THREE.Vector3()): THREE.Vector3 {
    return out.set(0, 0, -1).applyQuaternion(this.quaternion);
  }

  forwardSpeed(): number {
    return this.velocity.dot(this.forward());
  }

  update(dtS: number, input: RallyInput, world: RallyWorld): void {
    const steps = Math.max(1, Math.round(dtS / KART_DT));
    for (let i = 0; i < steps; i++) this.step(dtS / steps, input, world);
  }

  private step(dt: number, input: RallyInput, world: RallyWorld): void {
    const c = KART;
    this.throttle = input.throttle;
    // Kart steering: very direct, no progressive ramp like rally
    this.steerAngle = input.steer * c.maxSteer;

    // ---- centrifugal clutch + direct drive ----
    const ratio = c.gearRatio;
    const rearWheels = [this.wheels[2], this.wheels[3]];
    const meanRearSpin = (rearWheels[0].spin + rearWheels[1].spin) / 2;
    const wheelRpm = (meanRearSpin * ratio * 60) / (2 * Math.PI);

    // Centrifugal clutch: progressive engagement between idle and clutchEngageRpm
    const clutchSlip = clamp((this.rpm - KART.idleRpm) / (KART.clutchEngageRpm - KART.idleRpm), 0, 1);
    this.rpm = clamp(
      KART.idleRpm + clutchSlip * Math.max(0, wheelRpm - KART.idleRpm) + (1 - clutchSlip) * input.throttle * 4000,
      KART.idleRpm,
      KART.maxRpm + 200,
    );

    const engine = this.rpm >= KART.maxRpm ? 0 : engineTorque(this.rpm) * input.throttle * clutchSlip;
    // Engine braking when off throttle (2-stroke has less engine braking)
    const engineBrake = clutchSlip > 0.5 && input.throttle < 0.1 ? this.rpm * 0.0005 * clutchSlip : 0;
    const driveTotal = (engine - engineBrake) * ratio * 0.92;

    this.force.set(0, -c.mass * 9.81, 0);
    this.torque.set(0, 0, 0);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(this.quaternion);

    // ---- suspension (kart has very stiff, short travel) ----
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
      const isRear = !w.front;
      // Drive only goes to rear wheels (live axle — both locked together)
      let drive = 0;
      if (isRear) {
        // Live axle: both rear wheels spin at the same speed
        drive = driveTotal / 2;
      }
      // Braking on all four wheels, but karts rely on rear brakes mainly
      let brake = input.brake * (w.front ? 300 : 1200);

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
        // No anti-roll bar — karts get inside-wheel lift from chassis flex
        // Bump stop
        if (w.compression > 0.08) load += (w.compression - 0.08) * 300000;
        load = clamp(load, 0, 12000);
        w.load = load;

        const steer = w.front ? this.steerAngle : 0;
        const fwd = new THREE.Vector3(Math.sin(steer), 0, -Math.cos(steer)).applyQuaternion(this.quaternion);
        fwd.addScaledVector(normal, -fwd.dot(normal)).normalize();
        const right = new THREE.Vector3().crossVectors(fwd, normal);
        const vx = v.dot(fwd);
        const vy = v.dot(right);
        const ref = Math.max(Math.abs(vx), 2.0);
        w.slipRatio = (w.spin * c.wheelRadius - vx) / ref;
        w.slipAngle = Math.atan2(vy, ref);
        // Kart tyres: smaller, harder compound, less forgiving
        const kartSlipPeak = surface.slipPeak * 0.9;
        const kartAnglePeak = surface.anglePeak * 0.85;
        const sx = w.slipRatio / kartSlipPeak;
        const sy = w.slipAngle / kartAnglePeak;
        const s = Math.hypot(sx, sy);
        const b = Math.tan(Math.PI / (2 * surface.shape));
        const mu = surface.mu * clamp(1.12 - load * 0.00008, 0.7, 1.12);
        const grip = mu * load * Math.sin(surface.shape * Math.atan(b * s));
        const fx = s > 1e-6 ? (grip * sx) / s : 0;
        const fy = s > 1e-6 ? (-grip * sy) / s : 0;
        w.sliding = clamp((s - 1) / 1.5, 0, 1) * clamp(v.length() / 3, 0, 1);
        tyreForce = fx;
        stiffness = (mu * load * surface.shape * b * c.wheelRadius) / (kartSlipPeak * ref);

        const rolling = -surface.rolling * load * clamp(vx / 0.5, -1, 1);
        const f = normal.clone().multiplyScalar(load).addScaledVector(fwd, fx + rolling).addScaledVector(right, fy);
        this.force.add(f);
        this.torque.add(arm.cross(f));
      }

      const inertia = 0.3 + (isRear ? 0.01 * ratio * ratio : 0);
      w.spin += (dt * (drive - tyreForce * c.wheelRadius)) / (inertia + dt * stiffness * c.wheelRadius);
      const stop = (brake * dt) / inertia;
      w.spin = Math.abs(w.spin) <= stop ? 0 : w.spin - Math.sign(w.spin) * stop;
      w.angle = (w.angle + w.spin * dt) % (Math.PI * 2);
    });

    // ---- air drag (kart has high drag for its mass) ----
    const v = this.velocity.length();
    this.force.addScaledVector(this.velocity, -0.5 * 1.2 * 0.6 * v);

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
    w.multiplyScalar(1 - 0.08 * dt); // higher angular damping for stability
    this.omega.copy(w.applyQuaternion(this.quaternion));
    const angle = this.omega.length() * dt;
    if (angle > 1e-9) this.quaternion.premultiply(new THREE.Quaternion().setFromAxisAngle(this.omega.clone().normalize(), angle)).normalize();

    this.walls(world);
  }

  private bodyContacts(world: RallyWorld): void {
    // Kart body is much smaller
    for (const x of [-0.46, 0.46]) {
      for (const y of [-0.08, 0.35]) {
        for (const z of [-0.85, 0.85]) {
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
          const push = clamp(50000 * depth - 4000 * vn, 0, 30000);
          const slide = v.addScaledVector(n, -vn);
          const f = n.clone().multiplyScalar(push);
          if (slide.lengthSq() > 1e-4) f.addScaledVector(slide.normalize(), -0.45 * push);
          this.force.add(f);
          this.torque.add(arm.cross(f));
        }
      }
    }
  }

  private walls(world: RallyWorld): void {
    for (const z of [-0.6, 0, 0.6]) {
      const arm = new THREE.Vector3(0, 0, z).applyQuaternion(this.quaternion);
      const hit = world.collide(this.position.x + arm.x, this.position.z + arm.z, 0.5);
      if (!hit) continue;
      this.position.x += hit.nx * hit.depth;
      this.position.z += hit.nz * hit.depth;
      const n = new THREE.Vector3(hit.nx, 0, hit.nz);
      const v = this.omega.clone().cross(arm).add(this.velocity);
      const vn = v.dot(n);
      if (vn >= 0) continue;
      this.impact = Math.max(this.impact, -vn);
      const rn = new THREE.Vector3().crossVectors(arm, n).y;
      const j = (-1.2 * vn) / (1 / KART.mass + (rn * rn) / KART.inertia.y);
      this.velocity.addScaledVector(n, j / KART.mass);
      this.omega.y += (rn * j) / KART.inertia.y;
      const along = new THREE.Vector3(-hit.nz, 0, hit.nx);
      this.velocity.addScaledVector(along, -clamp(this.velocity.dot(along), -0.3 * -vn, 0.3 * -vn));
    }
  }
}
